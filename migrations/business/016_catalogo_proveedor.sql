-- Paso 5B.14: catálogo propio de cada proveedor (lo que ofrece), aparte del Inventario del vivero.
-- El proveedor (titular y personal) crea, edita y desactiva sus artículos; nada se borra (la app no tiene DELETE aquí).
-- La categoría es una de las del vivero; el precio es el precio por unidad del proveedor, tal cual (sin IVA ni ganancia).
CREATE TABLE "ProveedorArticulo" (
  "PrvArtId" integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "PrvArtPrvId" integer NOT NULL REFERENCES "Proveedor"("PrvId"),
  "PrvArtCatId" integer NOT NULL REFERENCES "Categoria"("CatId"),
  "PrvArtNom" text NOT NULL CONSTRAINT "ProveedorArticulo_nombre_check" CHECK (length(btrim("PrvArtNom")) BETWEEN 2 AND 120),
  "PrvArtDes" text CONSTRAINT "ProveedorArticulo_descripcion_check" CHECK ("PrvArtDes" IS NULL OR length("PrvArtDes") <= 500),
  "PrvArtUni" text NOT NULL,                 -- unidad de venta (de la lista de Parámetros: Unidad, Docena, Bulto…)
  "PrvArtPreUni" numeric(14,2) NOT NULL CONSTRAINT "ProveedorArticulo_precio_check" CHECK ("PrvArtPreUni" > 0),
  "PrvArtImaArc" text,                       -- foto (public/img/articulos/subidas/…), como el logo del proveedor
  "PrvArtAct" boolean NOT NULL DEFAULT true,
  "PrvArtCreEn" timestamptz NOT NULL DEFAULT now(),
  "PrvArtCrePor" uuid,
  "PrvArtActEn" timestamptz NOT NULL DEFAULT now(),
  "PrvArtActPor" uuid
);
-- Un proveedor no repite el nombre de un artículo (sin importar mayúsculas)
CREATE UNIQUE INDEX "ProveedorArticulo_nombre_unico" ON "ProveedorArticulo" ("PrvArtPrvId", lower(btrim("PrvArtNom")));
CREATE INDEX "ProveedorArticulo_categoria" ON "ProveedorArticulo" ("PrvArtCatId");

-- Historial de precios: cada cambio queda (antes, después, quién y cuándo). Solo se agregan filas.
CREATE TABLE "ProveedorArticuloPrecio" (
  "PrvArtPreId" integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "PrvArtPrePrvArtId" integer NOT NULL REFERENCES "ProveedorArticulo"("PrvArtId"),
  "PrvArtPreAnt" numeric(14,2),              -- vacío: precio con que se creó el artículo
  "PrvArtPreNue" numeric(14,2) NOT NULL,
  "PrvArtPreCueId" uuid,
  "PrvArtPreCreEn" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "ProveedorArticuloPrecio_articulo" ON "ProveedorArticuloPrecio" ("PrvArtPrePrvArtId", "PrvArtPreId" DESC);

-- Unidades de venta que pueden elegir los proveedores (todos escriben igual y se pueden comparar)
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParPub", "ParOrd", "ParAyu") VALUES
  ('proveedores.unidades', 'Unidad, Docena, Bulto, Kilo, Litro, Metro', 'parrafo', 'Inventario', 'Unidades del catálogo de proveedores', false, 430,
   'Separadas por coma. Son las que eligen los proveedores al registrar un artículo.')
ON CONFLICT ("ParCla") DO NOTHING;
