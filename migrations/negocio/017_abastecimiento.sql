-- Paso 5B.15: un producto del inventario lo suministran uno o varios proveedores (y cada proveedor, muchos productos).
-- El stock del producto es uno solo, venga de quien venga. La relación puede apuntar al artículo del catálogo
-- del proveedor (5B.14) que corresponde, para ver su precio por unidad al lado del de los otros proveedores.
-- Nada se borra: quitar un proveedor de un producto desactiva la relación; volver a ponerlo la activa de nuevo.
-- La columna vieja Producto.ProPrvId no se borra (queda como dato histórico) y la app deja de usarla.

-- Para que el artículo enlazado sea del MISMO proveedor (llave compuesta)
CREATE UNIQUE INDEX "ProveedorArticulo_id_proveedor" ON "ProveedorArticulo" ("PrvArtId", "PrvArtPrvId");

CREATE TABLE "Abastecimiento" (
  "AbaId" integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "AbaProId" integer NOT NULL REFERENCES "Producto"("ProId"),
  "AbaPrvId" integer NOT NULL REFERENCES "Proveedor"("PrvId"),
  "AbaPrvArtId" integer,                     -- artículo del catálogo del proveedor (opcional)
  "AbaAct" boolean NOT NULL DEFAULT true,
  "AbaCreEn" timestamptz NOT NULL DEFAULT now(),
  "AbaCrePor" uuid,
  "AbaActEn" timestamptz NOT NULL DEFAULT now(),
  "AbaActPor" uuid,
  CONSTRAINT "Abastecimiento_articulo_fkey" FOREIGN KEY ("AbaPrvArtId", "AbaPrvId") REFERENCES "ProveedorArticulo"("PrvArtId", "PrvArtPrvId")
);
-- Una sola fila por producto y proveedor (se activa o desactiva)
CREATE UNIQUE INDEX "Abastecimiento_producto_proveedor" ON "Abastecimiento" ("AbaProId", "AbaPrvId");
CREATE INDEX "Abastecimiento_proveedor" ON "Abastecimiento" ("AbaPrvId") WHERE "AbaAct";

-- Datos de hoy: el proveedor de cada producto pasa a ser su primer proveedor
INSERT INTO "Abastecimiento" ("AbaProId", "AbaPrvId")
SELECT "ProId", "ProPrvId" FROM "Producto" WHERE "ProPrvId" IS NOT NULL;
