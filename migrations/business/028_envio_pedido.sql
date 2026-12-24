-- Envío del pedido al proveedor, por WhatsApp o por correo con el PDF. Un borrador pasa a «enviada» al tocar enviar
-- (WhatsApp no informa si de verdad se envió): queda cuándo, quién y por qué medio. Reenviarlo no cambia estos datos;
-- cada envío queda en el historial de contacto del proveedor y en la auditoría.
ALTER TABLE "Pedido"
  ADD COLUMN "PedEnvEn" timestamptz,
  ADD COLUMN "PedEnvPor" uuid,
  ADD COLUMN "PedEnvMed" text CONSTRAINT "Pedido_medio_envio_check" CHECK ("PedEnvMed" IS NULL OR "PedEnvMed" IN ('whatsapp', 'correo'));
-- Un borrador no tiene envío; uno enviado, confirmado o recibido sí (un anulado puede tenerlo o no).
-- EN: A draft has no send data; a sent, confirmed or received order does (a cancelled one may or may not).
ALTER TABLE "Pedido" ADD CONSTRAINT "Pedido_envio_check" CHECK (
  ("PedEnvEn" IS NULL) = ("PedEnvMed" IS NULL)
  AND ("PedEst" <> 'borrador' OR "PedEnvEn" IS NULL)
  AND ("PedEst" IN ('borrador', 'anulada') OR "PedEnvEn" IS NOT NULL));

-- Plantillas: el uso «pedido» y la plantilla inicial (se puede editar o desactivar en Plantillas).
-- EN: Templates: the «pedido» use and its starting template (editable on the Templates screen).
ALTER TABLE "PlantillaMensaje" DROP CONSTRAINT "PlantillaMensaje_uso_check";
ALTER TABLE "PlantillaMensaje" ADD CONSTRAINT "PlantillaMensaje_uso_check"
  CHECK ("PlaMenUso" IN ('saludo', 'disponibilidad', 'cotizacion', 'seguimiento', 'pedido', 'otro'));
INSERT INTO "PlantillaMensaje" ("PlaMenNom", "PlaMenUso", "PlaMenTex")
SELECT 'Pedido', 'pedido', E'Hola {contacto}, te escribe {mi_nombre} de *{empresa}*.\nTe enviamos el pedido *{pedido}*:\n{productos}\n\nEntrega deseada: {entrega}.\nNota: {nota}\n\n¿Nos confirmas la disponibilidad, el precio por unidad y la fecha de entrega?\n¡Gracias!'
WHERE NOT EXISTS (SELECT 1 FROM "PlantillaMensaje" WHERE lower(btrim("PlaMenNom")) = 'pedido');

-- Historial de contacto: el pedido que se envió (opcional). | EN: Contact history: the order that was sent.
ALTER TABLE "ContactoProveedor" ADD COLUMN "ConPrvPedId" integer REFERENCES "Pedido"("PedId");
CREATE INDEX "ContactoProveedor_pedido" ON "ContactoProveedor" ("ConPrvPedId") WHERE "ConPrvPedId" IS NOT NULL;
