-- Pedidos (órdenes de compra): un pedido es para un solo proveedor. Al armarlo con productos de varios proveedores se
-- crea uno por cada uno. Nace en «borrador» (se edita); después pasa a enviada, confirmada, recibida parcial y
-- recibida, o se anula con motivo. Nada se borra.
-- El número es consecutivo y guarda el prefijo que tenía Parámetros al crearlo (PED-0001).
-- Las tablas del prototipo (OrdenCompra y OrdenCompraDetalle) quedan sin tocar.
CREATE TABLE "Pedido" (
  "PedId"     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "PedNum"    integer NOT NULL CONSTRAINT "Pedido_numero_check" CHECK ("PedNum" > 0),
  "PedPre"    text NOT NULL CONSTRAINT "Pedido_prefijo_check" CHECK (length(btrim("PedPre")) BETWEEN 1 AND 10),
  "PedPrvId"  integer NOT NULL REFERENCES "Proveedor"("PrvId"),
  "PedEst"    text NOT NULL DEFAULT 'borrador' CONSTRAINT "Pedido_estado_check"
                CHECK ("PedEst" IN ('borrador', 'enviada', 'confirmada', 'recibida_parcial', 'recibida', 'anulada')),
  "PedFecEnt" date,
  "PedNot"    text CONSTRAINT "Pedido_nota_check" CHECK ("PedNot" IS NULL OR length(btrim("PedNot")) BETWEEN 1 AND 500),
  "PedCreEn"  timestamptz NOT NULL DEFAULT now(),
  "PedCrePor" uuid NOT NULL,
  "PedActEn"  timestamptz NOT NULL DEFAULT now(),
  "PedActPor" uuid NOT NULL,
  "PedAnuEn"  timestamptz,
  "PedAnuPor" uuid,
  "PedAnuMot" text CONSTRAINT "Pedido_motivo_check" CHECK ("PedAnuMot" IS NULL OR length(btrim("PedAnuMot")) BETWEEN 5 AND 300),
  CONSTRAINT "Pedido_anulado_check" CHECK (("PedEst" = 'anulada') = ("PedAnuEn" IS NOT NULL AND "PedAnuMot" IS NOT NULL))
);
CREATE UNIQUE INDEX "Pedido_numero_unico" ON "Pedido" ("PedNum");
CREATE INDEX "Pedido_proveedor" ON "Pedido" ("PedPrvId", "PedEst");

-- Cada producto una sola vez por pedido. El precio es el pactado (pesos enteros); el de catálogo queda para saber si se
-- cambió. El IVA se copia del producto al guardar, así el pedido no cambia si después cambia el producto.
CREATE TABLE "PedidoDetalle" (
  "PedDetId"       integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "PedDetPedId"    integer NOT NULL REFERENCES "Pedido"("PedId"),
  "PedDetProId"    integer NOT NULL REFERENCES "Producto"("ProId"),
  "PedDetPrvArtId" integer REFERENCES "ProveedorArticulo"("PrvArtId"),
  "PedDetCan"      integer NOT NULL CONSTRAINT "PedidoDetalle_cantidad_check" CHECK ("PedDetCan" BETWEEN 1 AND 100000),
  "PedDetPreUni"   integer NOT NULL CONSTRAINT "PedidoDetalle_precio_check" CHECK ("PedDetPreUni" BETWEEN 1 AND 100000000),
  "PedDetPreCat"   numeric(14,2),
  "PedDetPctIva"   numeric(5,2) NOT NULL CONSTRAINT "PedidoDetalle_iva_check" CHECK ("PedDetPctIva" BETWEEN 0 AND 100),
  "PedDetOrd"      integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX "PedidoDetalle_producto_unico" ON "PedidoDetalle" ("PedDetPedId", "PedDetProId");
