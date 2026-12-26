-- Costo final de un pedido recibido. Quien recibe anota cantidades sin ver precios; después el gerente confirma, una
-- sola vez, el precio final de cada producto que llegó, el descuento sobre el total y el flete (opcional). El descuento
-- y el flete se reparten entre los productos en proporción a su valor (precio final por unidades buenas). Queda por
-- línea el precio final, el costo por unidad (ya con el descuento) y el flete por unidad. Nada se borra.
-- EN: Final cost of a received order: final prices, discount and freight, prorated by value; confirmed once.
ALTER TABLE "Pedido"
  ADD COLUMN "PedCosEn"  timestamptz,
  ADD COLUMN "PedCosPor" uuid,
  ADD COLUMN "PedCosDes" bigint CONSTRAINT "Pedido_costo_descuento_check" CHECK ("PedCosDes" IS NULL OR "PedCosDes" >= 0),
  ADD COLUMN "PedCosFle" bigint CONSTRAINT "Pedido_costo_flete_check" CHECK ("PedCosFle" IS NULL OR "PedCosFle" >= 0),
  ADD COLUMN "PedCosNot" text CONSTRAINT "Pedido_costo_nota_check" CHECK ("PedCosNot" IS NULL OR length(btrim("PedCosNot")) BETWEEN 1 AND 500);
-- Todo va junto y solo en un pedido recibido. | EN: All together, and only on a received order.
ALTER TABLE "Pedido" ADD CONSTRAINT "Pedido_costo_check" CHECK (
  ("PedCosEn" IS NULL AND "PedCosPor" IS NULL AND "PedCosDes" IS NULL AND "PedCosFle" IS NULL AND "PedCosNot" IS NULL)
  OR ("PedCosEn" IS NOT NULL AND "PedCosPor" IS NOT NULL AND "PedCosDes" IS NOT NULL AND "PedCosFle" IS NOT NULL AND "PedEst" = 'recibida'));

ALTER TABLE "PedidoDetalle"
  ADD COLUMN "PedDetPreFin" integer CONSTRAINT "PedidoDetalle_precio_final_check" CHECK ("PedDetPreFin" IS NULL OR "PedDetPreFin" BETWEEN 1 AND 100000000),
  ADD COLUMN "PedDetCosUni" numeric(14,2) CONSTRAINT "PedidoDetalle_costo_check" CHECK ("PedDetCosUni" IS NULL OR "PedDetCosUni" >= 0),
  ADD COLUMN "PedDetFleUni" numeric(14,2) CONSTRAINT "PedidoDetalle_flete_check" CHECK ("PedDetFleUni" IS NULL OR "PedDetFleUni" >= 0);
-- Los tres van juntos. | EN: The three go together.
ALTER TABLE "PedidoDetalle" ADD CONSTRAINT "PedidoDetalle_costo_final_check" CHECK (
  ("PedDetPreFin" IS NULL) = ("PedDetCosUni" IS NULL) AND ("PedDetPreFin" IS NULL) = ("PedDetFleUni" IS NULL));
