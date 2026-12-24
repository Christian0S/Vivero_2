-- Pasos del pedido: Borrador → Cotización → Pedido → Recibido en parte → Recibido (o Anulado). Un borrador todavía no
-- es un pedido: no tiene número. El consecutivo nace al enviarlo, a cotizar o como pedido urgente, con un código que
-- dice de quién salió y cuándo (PED-Empresa-ddmmaaaa-hhmm-0001). El precio es el neto que da el proveedor (ya incluye
-- impuestos): el pedido no calcula IVA ni lleva entrega deseada (el urgente lleva el lugar de entrega). Nada se borra.
-- Lo que ya existe: lo enviado pasa a Cotización (lo confirmado, a Pedido) con código; lo no enviado pierde el número.

-- Se quitan las reglas viejas para pasar los datos. | EN: Old rules go first so the data can move.
ALTER TABLE "Pedido" DROP CONSTRAINT "Pedido_estado_check", DROP CONSTRAINT "Pedido_envio_check";
ALTER TABLE "Pedido" ALTER COLUMN "PedNum" DROP NOT NULL, ALTER COLUMN "PedPre" DROP NOT NULL;
ALTER TABLE "Pedido"
  ADD COLUMN "PedCod" text CONSTRAINT "Pedido_codigo_check" CHECK ("PedCod" IS NULL OR "PedCod" ~ '^[A-Za-z0-9_-]{10,120}$'),
  ADD COLUMN "PedTip" text CONSTRAINT "Pedido_tipo_check" CHECK ("PedTip" IS NULL OR "PedTip" IN ('cotizacion', 'urgente')),
  ADD COLUMN "PedLugEnt" text CONSTRAINT "Pedido_lugar_check" CHECK ("PedLugEnt" IS NULL OR length(btrim("PedLugEnt")) BETWEEN 3 AND 200),
  ADD COLUMN "PedPedEn" timestamptz,
  ADD COLUMN "PedPedPor" uuid;

-- Lo no enviado se queda sin número. | EN: Unsent orders lose their number.
UPDATE "Pedido" SET "PedNum" = NULL, "PedPre" = NULL WHERE "PedEnvEn" IS NULL;
-- Lo enviado: Cotización (o Pedido si estaba confirmado), con código. | EN: Sent orders get their new state and code.
UPDATE "Pedido" SET "PedPedEn" = "PedEnvEn", "PedPedPor" = "PedEnvPor" WHERE "PedEst" IN ('confirmada', 'recibida_parcial', 'recibida');
UPDATE "Pedido" SET "PedEst" = CASE "PedEst" WHEN 'enviada' THEN 'cotizacion' WHEN 'confirmada' THEN 'pedido' ELSE "PedEst" END;
UPDATE "Pedido" o SET "PedTip" = 'cotizacion',
  "PedCod" = COALESCE(NULLIF(regexp_replace(o."PedPre", '[^A-Za-z0-9]', '', 'g'), ''), 'PED') || '-'
    || COALESCE(NULLIF(left(regexp_replace(initcap(translate(COALESCE(
         (SELECT "ParVal" FROM "Parametro" WHERE "ParCla" = 'empresa.nombre'), ''), 'áéíóúÁÉÍÓÚñÑüÜ', 'aeiouAEIOUnNuU')), '[^A-Za-z0-9]', '', 'g'), 40), ''), 'Empresa')
    || '-' || to_char(o."PedEnvEn" AT TIME ZONE 'America/Bogota', 'DDMMYYYY-HH24MI') || '-' || lpad(o."PedNum"::text, 4, '0')
WHERE o."PedEnvEn" IS NOT NULL;

ALTER TABLE "Pedido" ADD CONSTRAINT "Pedido_estado_check"
  CHECK ("PedEst" IN ('borrador', 'cotizacion', 'pedido', 'recibida_parcial', 'recibida', 'anulada'));
CREATE UNIQUE INDEX "Pedido_codigo_unico" ON "Pedido" ("PedCod");
-- Número, código, tipo y envío van juntos; un borrador no los tiene y lo enviado sí. El urgente lleva el lugar.
-- EN: Number, code, type and sending go together: drafts have none, sent orders have all. Urgent ones have a place.
ALTER TABLE "Pedido" ADD CONSTRAINT "Pedido_envio_check" CHECK (
  ("PedNum" IS NULL) = ("PedCod" IS NULL) AND ("PedNum" IS NULL) = ("PedPre" IS NULL)
  AND ("PedNum" IS NULL) = ("PedEnvEn" IS NULL) AND ("PedEnvEn" IS NULL) = ("PedEnvMed" IS NULL) AND ("PedEnvEn" IS NULL) = ("PedTip" IS NULL)
  AND ("PedEst" <> 'borrador' OR "PedEnvEn" IS NULL)
  AND ("PedEst" IN ('borrador', 'anulada') OR "PedEnvEn" IS NOT NULL)
  AND ("PedTip" IS DISTINCT FROM 'urgente' OR "PedLugEnt" IS NOT NULL));
-- Desde Pedido en adelante se sabe cuándo pasó a pedido. | EN: From Pedido on, when it became an order is known.
ALTER TABLE "Pedido" ADD CONSTRAINT "Pedido_pedido_check" CHECK (
  ("PedPedEn" IS NULL) = ("PedPedPor" IS NULL)
  AND ("PedEst" NOT IN ('pedido', 'recibida_parcial', 'recibida') OR "PedPedEn" IS NOT NULL)
  AND ("PedEst" NOT IN ('borrador', 'cotizacion') OR "PedPedEn" IS NULL));

-- Una vez puesto, el número no cambia (ni el código, ni cuándo se envió). | EN: Once set, the number never changes.
CREATE FUNCTION "Pedido_numero_fijo"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."PedNum" IS NOT NULL AND (NEW."PedNum" IS DISTINCT FROM OLD."PedNum" OR NEW."PedCod" IS DISTINCT FROM OLD."PedCod"
      OR NEW."PedPre" IS DISTINCT FROM OLD."PedPre" OR NEW."PedEnvEn" IS DISTINCT FROM OLD."PedEnvEn" OR NEW."PedTip" IS DISTINCT FROM OLD."PedTip") THEN
    RAISE EXCEPTION 'El número de un pedido enviado no cambia';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Pedido_numero_fijo" BEFORE UPDATE ON "Pedido" FOR EACH ROW EXECUTE FUNCTION "Pedido_numero_fijo"();

-- Sin entrega deseada ni IVA. | EN: No desired date and no VAT.
ALTER TABLE "Pedido" DROP COLUMN "PedFecEnt";
ALTER TABLE "PedidoDetalle" DROP COLUMN "PedDetPctIva";

-- Plantillas: usos «pedido» (confirmación) y «urgente», y una plantilla inicial para cada envío. Ninguna lleva el
-- número ni precios; {fecha} es el día en que se envía. La plantilla «Pedido» de antes usaba {pedido} y {entrega}, que
-- ya no existen: pasa a ser «Confirmación de pedido». Se pueden editar o desactivar en Plantillas.
-- EN: Templates: «pedido» and «urgente» uses and a starting template for each kind of send.
ALTER TABLE "PlantillaMensaje" DROP CONSTRAINT "PlantillaMensaje_uso_check";
ALTER TABLE "PlantillaMensaje" ADD CONSTRAINT "PlantillaMensaje_uso_check"
  CHECK ("PlaMenUso" IN ('saludo', 'disponibilidad', 'cotizacion', 'pedido', 'urgente', 'seguimiento', 'otro'));
UPDATE "PlantillaMensaje" SET "PlaMenNom" = 'Confirmación de pedido', "PlaMenActEn" = now(),
  "PlaMenTex" = E'Hola {contacto}, te escribe {mi_nombre} de *{empresa}*.\nHoy, {fecha}, te confirmamos el pedido de estos productos, con los precios que nos cotizaste:\n{productos}\n\nNota: {nota}\n\n¿Nos confirmas la fecha de entrega?\n¡Gracias!'
WHERE lower(btrim("PlaMenNom")) = 'pedido' AND "PlaMenUso" = 'pedido'
  AND NOT EXISTS (SELECT 1 FROM "PlantillaMensaje" p WHERE lower(btrim(p."PlaMenNom")) = 'confirmación de pedido');
INSERT INTO "PlantillaMensaje" ("PlaMenNom", "PlaMenUso", "PlaMenTex")
SELECT x.n, x.u, x.t FROM (VALUES
  ('Cotización de productos', 'cotizacion', E'Hola {contacto}, te escribe {mi_nombre} de *{empresa}*.\nHoy, {fecha}, queremos cotizar estos productos:\n{productos}\n\nNota: {nota}\n\n¿Nos indicas la disponibilidad, el precio por unidad y el tiempo de entrega?\n¡Gracias!'),
  ('Pedido urgente', 'urgente', E'Buenos días, {contacto}. Te escribe {mi_nombre} de *{empresa}*.\nHoy, {fecha}, necesito la entrega en *{lugar}* de estos productos:\n{productos}\n\nNota: {nota}\n\nAgradezco tu ayuda con esto de *urgencia*. ¡Gracias!'),
  ('Confirmación de pedido', 'pedido', E'Hola {contacto}, te escribe {mi_nombre} de *{empresa}*.\nHoy, {fecha}, te confirmamos el pedido de estos productos, con los precios que nos cotizaste:\n{productos}\n\nNota: {nota}\n\n¿Nos confirmas la fecha de entrega?\n¡Gracias!')
) AS x(n, u, t)
WHERE NOT EXISTS (SELECT 1 FROM "PlantillaMensaje" p WHERE lower(btrim(p."PlaMenNom")) = lower(x.n));
