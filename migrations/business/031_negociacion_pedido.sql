-- Negociación de la cotización. Cada paso queda como un documento en "PedidoNegociacion" (nada se borra):
--   - respuesta: lo que cotizó el proveedor, sea desde su portal (medio «app») o registrada por la empresa cuando
--     llegó por fuera (WhatsApp, correo, llamada o en persona), con un archivo opcional (la foto o el PDF que mandó);
--   - rechazo: el proveedor dice que no puede cotizar, con el motivo;
--   - cambios: la empresa no está de acuerdo, pide cambios con una nota y puede ajustar cantidades; empieza otra ronda
--     y la cotización vuelve a «por responder».
-- El proveedor puede ofrecer más de lo pedido: la empresa decide cuántas pide al pasar a pedido.
-- EN: Quotation negotiation: every answer, refusal and change request is kept as a document; nothing is deleted.

ALTER TABLE "Pedido"
  ADD COLUMN "PedRon"    smallint NOT NULL DEFAULT 1 CONSTRAINT "Pedido_ronda_check" CHECK ("PedRon" BETWEEN 1 AND 100),
  ADD COLUMN "PedResMed" text CONSTRAINT "Pedido_respuesta_medio_check" CHECK ("PedResMed" IS NULL OR "PedResMed" IN ('app', 'whatsapp', 'correo', 'llamada', 'presencial')),
  ADD COLUMN "PedRecEn"  timestamptz,
  ADD COLUMN "PedRecPor" uuid,
  ADD COLUMN "PedRecMot" text CONSTRAINT "Pedido_rechazo_motivo_check" CHECK ("PedRecMot" IS NULL OR length(btrim("PedRecMot")) BETWEEN 5 AND 300);

-- Las respuestas que ya había llegaron por el portal. | EN: Existing answers came through the portal.
UPDATE "Pedido" SET "PedResMed" = 'app' WHERE "PedResEn" IS NOT NULL;

-- El medio va con la respuesta; el rechazo (quién, cuándo y motivo) va junto, solo en cotizaciones y nunca a la vez
-- que una respuesta. | EN: The medium goes with the answer; a refusal is all-or-nothing and never with an answer.
ALTER TABLE "Pedido" ADD CONSTRAINT "Pedido_respuesta_medio_junto" CHECK (("PedResEn" IS NULL) = ("PedResMed" IS NULL));
ALTER TABLE "Pedido" ADD CONSTRAINT "Pedido_rechazo_check" CHECK (
  ("PedRecEn" IS NULL) = ("PedRecPor" IS NULL) AND ("PedRecEn" IS NULL) = ("PedRecMot" IS NULL)
  AND ("PedRecEn" IS NULL OR ("PedTip" = 'cotizacion' AND "PedResEn" IS NULL)));

CREATE TABLE "PedidoNegociacion" (
  "PedNegId"     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "PedNegPedId"  integer NOT NULL REFERENCES "Pedido"("PedId"),
  "PedNegRon"    smallint NOT NULL CONSTRAINT "PedidoNegociacion_ronda_check" CHECK ("PedNegRon" BETWEEN 1 AND 100),
  "PedNegTip"    text NOT NULL CONSTRAINT "PedidoNegociacion_tipo_check" CHECK ("PedNegTip" IN ('respuesta', 'rechazo', 'cambios')),
  "PedNegOri"    text NOT NULL CONSTRAINT "PedidoNegociacion_origen_check" CHECK ("PedNegOri" IN ('proveedor', 'empresa')),
  "PedNegMed"    text NOT NULL CONSTRAINT "PedidoNegociacion_medio_check" CHECK ("PedNegMed" IN ('app', 'whatsapp', 'correo', 'llamada', 'presencial')),
  "PedNegFecEnt" date,
  "PedNegNot"    text CONSTRAINT "PedidoNegociacion_nota_check" CHECK ("PedNegNot" IS NULL OR length(btrim("PedNegNot")) BETWEEN 1 AND 500),
  -- Las líneas tal como quedaron: [{ producto_id, nombre, unidad, pedida, cantidad, precio }].
  -- EN: The lines as they were: [{ producto_id, nombre, unidad, pedida, cantidad, precio }].
  "PedNegLin"    jsonb NOT NULL CONSTRAINT "PedidoNegociacion_lineas_check" CHECK (jsonb_typeof("PedNegLin") = 'array'),
  "PedNegTot"    bigint CONSTRAINT "PedidoNegociacion_total_check" CHECK ("PedNegTot" IS NULL OR "PedNegTot" >= 0),
  "PedNegArcId"  uuid REFERENCES "Archivo"("ArcId"),
  "PedNegCreEn"  timestamptz NOT NULL DEFAULT now(),
  "PedNegCrePor" uuid NOT NULL,
  -- Respuesta: con fecha y total; registrada por la empresa solo si llegó por fuera. Rechazo: del proveedor, con
  -- motivo. Cambios: de la empresa, con nota. El archivo solo acompaña una respuesta registrada por la empresa.
  CONSTRAINT "PedidoNegociacion_forma_check" CHECK (CASE "PedNegTip"
    WHEN 'respuesta' THEN "PedNegFecEnt" IS NOT NULL AND "PedNegTot" IS NOT NULL AND ("PedNegOri" = 'proveedor') = ("PedNegMed" = 'app')
    WHEN 'rechazo' THEN "PedNegOri" = 'proveedor' AND "PedNegMed" = 'app' AND "PedNegNot" IS NOT NULL AND "PedNegFecEnt" IS NULL
    ELSE "PedNegOri" = 'empresa' AND "PedNegMed" = 'app' AND "PedNegNot" IS NOT NULL AND "PedNegFecEnt" IS NULL END),
  CONSTRAINT "PedidoNegociacion_archivo_check" CHECK ("PedNegArcId" IS NULL OR ("PedNegTip" = 'respuesta' AND "PedNegOri" = 'empresa'))
);
CREATE INDEX "PedidoNegociacion_pedido" ON "PedidoNegociacion" ("PedNegPedId", "PedNegId");

-- Las respuestas que ya había quedan como su primer documento. | EN: Existing answers become their first document.
INSERT INTO "PedidoNegociacion" ("PedNegPedId", "PedNegRon", "PedNegTip", "PedNegOri", "PedNegMed", "PedNegFecEnt", "PedNegNot", "PedNegLin", "PedNegTot", "PedNegCreEn", "PedNegCrePor")
SELECT o."PedId", 1, 'respuesta', 'proveedor', 'app', o."PedResFecEnt", o."PedResNot",
  COALESCE((SELECT jsonb_agg(jsonb_build_object('producto_id', d."PedDetProId", 'nombre', COALESCE(x."PrvArtNom", p."ProNom"),
      'unidad', COALESCE(u."UniMedAbr", 'und'), 'pedida', d."PedDetCan", 'cantidad', d."PedDetResCan", 'precio', d."PedDetResPre") ORDER BY d."PedDetOrd", d."PedDetId")
    FROM "PedidoDetalle" d JOIN "Producto" p ON p."ProId" = d."PedDetProId"
    LEFT JOIN "ProveedorArticulo" x ON x."PrvArtId" = d."PedDetPrvArtId" LEFT JOIN "UnidadMedida" u ON u."UniMedId" = x."PrvArtUniMedId"
    WHERE d."PedDetPedId" = o."PedId"), '[]'::jsonb),
  (SELECT COALESCE(sum(d."PedDetResCan"::bigint * COALESCE(d."PedDetResPre", 0)), 0) FROM "PedidoDetalle" d WHERE d."PedDetPedId" = o."PedId"),
  o."PedResEn", o."PedResPor"
FROM "Pedido" o WHERE o."PedResEn" IS NOT NULL;

-- Lo que manda el proveedor por fuera (foto o PDF de su cotización) se guarda en su propio repositorio, en la misma
-- ubicación que los documentos de los usuarios (el administrador puede moverlo en Repositorios).
-- EN: Files the supplier sends outside the app get their own repository, next to the user documents.
ALTER TABLE "Archivo" DROP CONSTRAINT "Archivo_tipo_check";
ALTER TABLE "Archivo" ADD CONSTRAINT "Archivo_tipo_check"
  CHECK ("ArcTip" = ANY (ARRAY['foto_perfil', 'foto_producto', 'documento_usuario', 'logo_empresa', 'logo_proveedor', 'imagen_empresa', 'imagen_categoria', 'documento_pedido']));
INSERT INTO "Repositorio" ("RepCod", "RepNom", "RepCar", "RepMaxByt", "RepTip", "RepTipPos", "RepDes", "RepUbi")
SELECT 'DOCPED', 'Documentos de pedidos', 'pedidos', 5242880, '{pdf,jpg,png,webp,jpeg}', '{pdf,jpg,jpeg,png,webp}',
  'La cotización que el proveedor mandó por fuera del sistema (foto o PDF). Solo la ven quienes ven las órdenes de compra.', "RepUbi"
FROM "Repositorio" WHERE "RepCod" = 'DOCUSU' AND "RepEliEn" IS NULL;

-- «Cotizaciones» ya no es una pantalla aparte del proveedor: se responden en «Mis pedidos».
-- EN: «Cotizaciones» is no longer a separate supplier screen: quotations are answered in «Mis pedidos».
DELETE FROM "MenuPantalla" WHERE "MenPanRut" = 'cotizaciones';
