-- «Mis pedidos» del proveedor: responde la cotización (precio por unidad y cuántas puede entregar de cada producto,
-- con la fecha en que podría entregar) y confirma el pedido (fecha de entrega y faltantes). La respuesta se puede
-- corregir mientras siga en Cotización; la auditoría guarda cada versión. Los faltantes son un aviso: la cantidad
-- pedida no cambia. Nada se borra.

ALTER TABLE "Pedido"
  ADD COLUMN "PedResEn"     timestamptz,
  ADD COLUMN "PedResPor"    uuid,
  ADD COLUMN "PedResFecEnt" date,
  ADD COLUMN "PedResNot"    text CONSTRAINT "Pedido_respuesta_nota_check" CHECK ("PedResNot" IS NULL OR length(btrim("PedResNot")) BETWEEN 1 AND 500),
  ADD COLUMN "PedConEn"     timestamptz,
  ADD COLUMN "PedConPor"    uuid,
  ADD COLUMN "PedConFecEnt" date,
  ADD COLUMN "PedConNot"    text CONSTRAINT "Pedido_confirmacion_nota_check" CHECK ("PedConNot" IS NULL OR length(btrim("PedConNot")) BETWEEN 1 AND 500);

-- Respuesta: quién, cuándo y la fecha van juntos; solo en lo que se envió a cotizar.
-- EN: Response: who, when and date go together; only on orders sent for a quotation.
ALTER TABLE "Pedido" ADD CONSTRAINT "Pedido_respuesta_check" CHECK (
  ("PedResEn" IS NULL) = ("PedResPor" IS NULL) AND ("PedResEn" IS NULL) = ("PedResFecEnt" IS NULL)
  AND ("PedResEn" IS NULL OR "PedTip" = 'cotizacion')
  AND ("PedResNot" IS NULL OR "PedResEn" IS NOT NULL));
-- Confirmación: solo desde Pedido en adelante (o anulado después de confirmarlo).
-- EN: Confirmation: only from Pedido on (or cancelled after it).
ALTER TABLE "Pedido" ADD CONSTRAINT "Pedido_confirmacion_check" CHECK (
  ("PedConEn" IS NULL) = ("PedConPor" IS NULL) AND ("PedConEn" IS NULL) = ("PedConFecEnt" IS NULL)
  AND ("PedConEn" IS NULL OR "PedPedEn" IS NOT NULL)
  AND ("PedConNot" IS NULL OR "PedConEn" IS NOT NULL));

-- Por producto: lo que cotizó (cantidad que puede entregar y su precio; 0 = no disponible, sin precio) y lo que
-- confirma que entrega (menos que lo pedido = faltante).
-- EN: Per product: the quoted quantity and price (0 = unavailable, no price) and the confirmed quantity.
ALTER TABLE "PedidoDetalle"
  ADD COLUMN "PedDetResCan" integer CONSTRAINT "PedidoDetalle_respuesta_cantidad_check" CHECK ("PedDetResCan" IS NULL OR "PedDetResCan" BETWEEN 0 AND 100000),
  ADD COLUMN "PedDetResPre" integer CONSTRAINT "PedidoDetalle_respuesta_precio_check" CHECK ("PedDetResPre" IS NULL OR "PedDetResPre" BETWEEN 1 AND 100000000),
  ADD COLUMN "PedDetConCan" integer;
ALTER TABLE "PedidoDetalle" ADD CONSTRAINT "PedidoDetalle_respuesta_check" CHECK (
  CASE WHEN "PedDetResCan" IS NULL OR "PedDetResCan" = 0 THEN "PedDetResPre" IS NULL ELSE "PedDetResPre" IS NOT NULL END);
ALTER TABLE "PedidoDetalle" ADD CONSTRAINT "PedidoDetalle_confirmacion_check" CHECK (
  "PedDetConCan" IS NULL OR "PedDetConCan" BETWEEN 0 AND "PedDetCan");
