-- Paso 6C: desmonte de Parámetros.
--  * Las unidades de medida dejan de ser un texto separado por comas (parámetro «proveedores.unidades») y pasan a una
--    tabla paramétrica: sus registros se crean y se editan, nunca se desactivan ni se borran.
--  * Cada artículo del catálogo de un proveedor apunta al id de su unidad (antes guardaba el texto): al editar una
--    unidad, todos sus artículos la muestran corregida.
--  * Los datos de la empresa quedan en dos grupos, «Datos» e «Imagen», que son las pestañas de la pantalla Empresa.
-- EN: Step 6C: units of measure become a parametric table (create and edit only); supplier items point to the unit id;
-- company settings are regrouped into the Company screen tabs.

CREATE TABLE "UnidadMedida" (
  "UniMedId"     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "UniMedNom"    text NOT NULL CONSTRAINT "UnidadMedida_nombre_check" CHECK (length(btrim("UniMedNom")) BETWEEN 2 AND 30),
  "UniMedAbr"    text NOT NULL CONSTRAINT "UnidadMedida_abreviatura_check" CHECK (length(btrim("UniMedAbr")) BETWEEN 1 AND 8),
  "UniMedCreEn"  timestamptz NOT NULL DEFAULT now(),
  "UniMedCrePor" uuid,
  "UniMedActEn"  timestamptz NOT NULL DEFAULT now(),
  "UniMedActPor" uuid
);
-- Ni el nombre ni la abreviatura se repiten (sin importar mayúsculas).
-- EN: Neither the name nor the abbreviation repeats (case-insensitive).
CREATE UNIQUE INDEX "UnidadMedida_nombre_unico" ON "UnidadMedida" (lower(btrim("UniMedNom")));
CREATE UNIQUE INDEX "UnidadMedida_abreviatura_unica" ON "UnidadMedida" (lower(btrim("UniMedAbr")));

-- La lista de Parámetros pasa a la tabla, en su mismo orden; también las unidades que ya usa algún artículo aunque no
-- estén en la lista. Las abreviaturas conocidas van con su forma usual; las demás, con sus tres primeras letras.
-- EN: The Settings list moves to the table, in order, plus any unit already used by an item.
WITH lista AS (
  SELECT btrim(u) AS nombre, min(n) AS orden
  FROM "Parametro" p, unnest(string_to_array(p."ParVal", ',')) WITH ORDINALITY AS x(u, n)
  WHERE p."ParCla" = 'proveedores.unidades' AND btrim(u) <> ''
  GROUP BY lower(btrim(u)), btrim(u)
), usadas AS (
  SELECT DISTINCT btrim("PrvArtUni") AS nombre, 1000 AS orden FROM "ProveedorArticulo"
  WHERE NOT EXISTS (SELECT 1 FROM lista l WHERE lower(l.nombre) = lower(btrim("PrvArtUni")))
), todas AS (
  SELECT DISTINCT ON (lower(nombre)) nombre, orden FROM (SELECT * FROM lista UNION ALL SELECT * FROM usadas) t
  ORDER BY lower(nombre), orden
), abreviadas AS (
  SELECT nombre, orden, COALESCE((SELECT v.a FROM (VALUES ('unidad', 'und'), ('docena', 'doc'), ('bulto', 'bto'), ('kilo', 'kg'),
      ('kilogramo', 'kg'), ('litro', 'L'), ('metro', 'm'), ('gramo', 'g'), ('centímetro', 'cm'), ('mililitro', 'ml'), ('caja', 'cja'),
      ('paquete', 'paq'), ('bolsa', 'bls'), ('bandeja', 'bdj')) AS v(n, a) WHERE v.n = lower(nombre)), lower(left(nombre, 3))) AS abr
  FROM todas
)
INSERT INTO "UnidadMedida" ("UniMedNom", "UniMedAbr")
-- Si dos abreviaturas chocan, la segunda lleva su número. | EN: Clashing abbreviations get a number.
SELECT left(nombre, 30), CASE WHEN row_number() OVER (PARTITION BY lower(abr) ORDER BY orden, nombre) = 1 THEN abr
  ELSE left(abr, 6) || row_number() OVER (PARTITION BY lower(abr) ORDER BY orden, nombre) END
FROM abreviadas ORDER BY orden, nombre;

-- Si no quedó ninguna, al menos «Unidad». | EN: If none, at least «Unidad».
INSERT INTO "UnidadMedida" ("UniMedNom", "UniMedAbr") SELECT 'Unidad', 'und' WHERE NOT EXISTS (SELECT 1 FROM "UnidadMedida");

-- El artículo apunta a la unidad por su id. | EN: The item points to the unit by id.
ALTER TABLE "ProveedorArticulo" ADD COLUMN "PrvArtUniMedId" integer REFERENCES "UnidadMedida"("UniMedId");
UPDATE "ProveedorArticulo" a SET "PrvArtUniMedId" = u."UniMedId"
FROM "UnidadMedida" u WHERE lower(btrim(u."UniMedNom")) = lower(btrim(a."PrvArtUni"));
ALTER TABLE "ProveedorArticulo" ALTER COLUMN "PrvArtUniMedId" SET NOT NULL;
ALTER TABLE "ProveedorArticulo" DROP COLUMN "PrvArtUni";
CREATE INDEX "ProveedorArticulo_unidad" ON "ProveedorArticulo" ("PrvArtUniMedId");

-- El parámetro viejo ya vive en la tabla (como pasó con las redes sociales en la 011).
-- EN: The old setting now lives in the table (as social networks did in 011).
DELETE FROM "Parametro" WHERE "ParCla" = 'proveedores.unidades';

-- Pestañas de la pantalla Empresa: «Datos» (nombre, NIT, contacto y presentación) e «Imagen» (logo, ingreso, banner).
-- EN: Company screen tabs: «Datos» and «Imagen».
UPDATE "Parametro" SET "ParGru" = 'Datos' WHERE "ParCla" LIKE 'empresa.%' AND "ParTip" <> 'imagen';
UPDATE "Parametro" SET "ParGru" = 'Imagen' WHERE "ParTip" = 'imagen' AND ("ParCla" LIKE 'empresa.%' OR "ParCla" LIKE 'imagen.%');
-- La pestaña Imagen va después de todos los datos (antes estaba entre el NIT y el contacto).
-- EN: The Imagen tab goes after all the data (it used to sit between the NIT and the contact data).
UPDATE "Parametro" SET "ParOrd" = 250 + "ParOrd" WHERE "ParGru" = 'Imagen' AND "ParOrd" < 100;
