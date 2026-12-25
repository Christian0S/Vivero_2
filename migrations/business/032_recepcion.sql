-- Recepción de pedidos: lo que llega de cada pedido, en una o varias entregas. Cada entrega queda con su fecha, quién
-- la recibió y una nota; por producto, cuántas llegaron buenas y cuántas en mal estado. Solo las buenas suman al stock
-- y cuentan para completar el pedido (las dañadas son un faltante que se reclama en la Fase 8).
-- Si algo nunca llega, el pedido se cierra con faltantes, con motivo. Nada se borra.
-- EN: Order receiving: one or more deliveries per order; only good units add to stock. Closing with shortages.
CREATE TABLE "Recepcion" (
  "RecId"    integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "RecPedId" integer NOT NULL REFERENCES "Pedido"("PedId"),
  "RecNot"   text CONSTRAINT "Recepcion_nota_check" CHECK ("RecNot" IS NULL OR length(btrim("RecNot")) BETWEEN 1 AND 500),
  "RecEn"    timestamptz NOT NULL DEFAULT now(),
  "RecPor"   uuid NOT NULL
);
CREATE INDEX "Recepcion_pedido" ON "Recepcion" ("RecPedId", "RecEn");

CREATE TABLE "RecepcionDetalle" (
  "RecDetId"       integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "RecDetRecId"    integer NOT NULL REFERENCES "Recepcion"("RecId"),
  "RecDetPedDetId" integer NOT NULL REFERENCES "PedidoDetalle"("PedDetId"),
  "RecDetCan"      integer NOT NULL CONSTRAINT "RecepcionDetalle_buenas_check" CHECK ("RecDetCan" BETWEEN 0 AND 100000),
  "RecDetMal"      integer NOT NULL DEFAULT 0 CONSTRAINT "RecepcionDetalle_mal_check" CHECK ("RecDetMal" BETWEEN 0 AND 100000),
  CONSTRAINT "RecepcionDetalle_algo_check" CHECK ("RecDetCan" + "RecDetMal" > 0)
);
CREATE UNIQUE INDEX "RecepcionDetalle_linea_unica" ON "RecepcionDetalle" ("RecDetRecId", "RecDetPedDetId");
CREATE INDEX "RecepcionDetalle_linea" ON "RecepcionDetalle" ("RecDetPedDetId");

-- Cierre con faltantes: solo un pedido recibido (lo que faltaba ya no llegará). | EN: Closed with shortages.
ALTER TABLE "Pedido"
  ADD COLUMN "PedCerEn"  timestamptz,
  ADD COLUMN "PedCerPor" uuid,
  ADD COLUMN "PedCerMot" text CONSTRAINT "Pedido_cierre_motivo_check" CHECK ("PedCerMot" IS NULL OR length(btrim("PedCerMot")) BETWEEN 5 AND 300),
  ADD CONSTRAINT "Pedido_cierre_check" CHECK (
    (("PedCerEn" IS NULL) = ("PedCerPor" IS NULL) AND ("PedCerEn" IS NULL) = ("PedCerMot" IS NULL))
    AND ("PedCerEn" IS NULL OR "PedEst" = 'recibida'));
