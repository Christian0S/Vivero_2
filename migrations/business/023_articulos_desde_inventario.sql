-- Paso 6C.1: productos del inventario en el catálogo de su proveedor.
--  * La unidad de cada característica (antes un texto escrito a mano: «cm», «kg») pasa a la tabla UnidadMedida,
--    enlazada por id. Una sola lista para unidades de venta y de medida.
--  * Cada producto con proveedor sin artículo enlazado recibe uno en el catálogo de ese proveedor: nombre, categoría y
--    descripción del producto (si no tiene, sus características), unidad «Unidad» y como precio el costo unitario (1 si
--    es 0). Si el nombre ya está en ese catálogo, el nuevo lleva « (2)», « (3)»…
-- EN: Step 6C.1: feature units point to UnidadMedida by id; every product supplier without a linked catalog item gets
-- one created from the product (name, category, description or features, «Unidad», unit cost or 1).

-- 1. Unidades de las características. Las abreviaturas conocidas se enlazan con su unidad (kg → Kilo); las que no estén
--    se crean con su nombre usual (cm → Centímetro) o, si no se conoce, con el mismo texto.
-- EN: 1. Feature units: known abbreviations link to their unit; missing ones are created.
WITH usadas AS (
  SELECT DISTINCT btrim("CarUni") AS abr FROM "Caracteristica" WHERE coalesce(btrim("CarUni"), '') <> ''
), nombres AS (
  SELECT u.abr, COALESCE((SELECT v.n FROM (VALUES ('cm', 'Centímetro'), ('mm', 'Milímetro'), ('m', 'Metro'), ('kg', 'Kilo'), ('g', 'Gramo'),
      ('l', 'Litro'), ('ml', 'Mililitro'), ('und', 'Unidad')) AS v(a, n) WHERE v.a = lower(u.abr)), u.abr) AS nombre
  FROM usadas u
  WHERE NOT EXISTS (SELECT 1 FROM "UnidadMedida" m WHERE lower(btrim(m."UniMedAbr")) = lower(u.abr) OR lower(btrim(m."UniMedNom")) = lower(u.abr))
)
INSERT INTO "UnidadMedida" ("UniMedNom", "UniMedAbr")
SELECT CASE WHEN length(nombre) < 2 THEN nombre || '.' ELSE left(nombre, 30) END, left(abr, 8) FROM nombres n
WHERE NOT EXISTS (SELECT 1 FROM "UnidadMedida" m WHERE lower(btrim(m."UniMedNom")) = lower(n.nombre));

ALTER TABLE "Caracteristica" ADD COLUMN "CarUniMedId" integer REFERENCES "UnidadMedida"("UniMedId");
UPDATE "Caracteristica" k SET "CarUniMedId" = (SELECT m."UniMedId" FROM "UnidadMedida" m
  WHERE lower(btrim(m."UniMedAbr")) = lower(btrim(k."CarUni")) OR lower(btrim(m."UniMedNom")) = lower(btrim(k."CarUni"))
    OR lower(btrim(m."UniMedNom")) = lower((SELECT v.n FROM (VALUES ('cm', 'Centímetro'), ('mm', 'Milímetro'), ('m', 'Metro'), ('kg', 'Kilo'),
      ('g', 'Gramo'), ('l', 'Litro'), ('ml', 'Mililitro'), ('und', 'Unidad')) AS v(a, n) WHERE v.a = lower(btrim(k."CarUni"))))
  ORDER BY lower(btrim(m."UniMedAbr")) = lower(btrim(k."CarUni")) DESC, m."UniMedId" LIMIT 1)
WHERE coalesce(btrim("CarUni"), '') <> '';
ALTER TABLE "Caracteristica" DROP COLUMN "CarUni";
CREATE INDEX "Caracteristica_unidad" ON "Caracteristica" ("CarUniMedId");

-- 2. Artículos para los productos con proveedor sin artículo enlazado (solo relaciones activas).
-- EN: 2. Items for product suppliers without a linked item (active links only).
CREATE TEMP TABLE pendientes ON COMMIT DROP AS
SELECT a."AbaId" AS aba, a."AbaPrvId" AS prv, p."ProId" AS pro, p."ProCatId" AS cat, left(btrim(p."ProNom"), 114) AS base,
  CASE WHEN p."ProPreBas" > 0 THEN p."ProPreBas" ELSE 1 END AS precio, a."AbaActPor" AS por,
  left(COALESCE(NULLIF(btrim(p."ProDes"), ''), (
    SELECT string_agg(k."CarNom" || ': ' || CASE k."CarTip" WHEN 'si_no' THEN CASE pc."ProCarVal" WHEN 'si' THEN 'Sí' ELSE 'No' END
        ELSE pc."ProCarVal" || COALESCE(' ' || m."UniMedAbr", '') END, ' · ' ORDER BY k."CarOrd", k."CarNom")
    FROM "ProductoCaracteristica" pc JOIN "Caracteristica" k ON k."CarId" = pc."ProCarCarId" AND k."CarAct"
    LEFT JOIN "UnidadMedida" m ON m."UniMedId" = k."CarUniMedId"
    WHERE pc."ProCarProId" = p."ProId" AND btrim(pc."ProCarVal") <> '')), 500) AS descripcion,
  NULL::text AS nombre
FROM "Abastecimiento" a JOIN "Producto" p ON p."ProId" = a."AbaProId"
WHERE a."AbaAct" AND a."AbaPrvArtId" IS NULL AND p."ProCatId" IS NOT NULL;

-- Nombre sin repetir dentro del catálogo: el primero (por id de producto) conserva el nombre; los demás llevan (2), (3)…
-- contando también los artículos que el catálogo ya tenga con ese nombre.
-- EN: Unique name per catalog: the first keeps it, the rest get (2), (3)…, counting existing items too.
UPDATE pendientes x SET nombre = CASE WHEN n.k = 1 THEN x.base ELSE x.base || ' (' || n.k || ')' END
FROM (SELECT aba, row_number() OVER (PARTITION BY prv, lower(base) ORDER BY pro)
        + (SELECT count(*) FROM "ProveedorArticulo" e WHERE e."PrvArtPrvId" = p2.prv AND lower(btrim(e."PrvArtNom")) = lower(p2.base)) AS k
      FROM pendientes p2) n
WHERE n.aba = x.aba;

INSERT INTO "ProveedorArticulo" ("PrvArtPrvId", "PrvArtCatId", "PrvArtNom", "PrvArtDes", "PrvArtUniMedId", "PrvArtPreUni", "PrvArtCrePor", "PrvArtActPor")
SELECT prv, cat, nombre, descripcion,
  (SELECT "UniMedId" FROM "UnidadMedida" ORDER BY lower(btrim("UniMedNom")) = 'unidad' DESC, "UniMedId" LIMIT 1), precio, por, por
FROM pendientes ORDER BY pro;

-- Enlace, historial de precio (el primero) y la categoría del producto para el proveedor.
-- EN: Link, first price history row and the product category for the supplier.
UPDATE "Abastecimiento" a SET "AbaPrvArtId" = r."PrvArtId", "AbaActEn" = now()
FROM pendientes x JOIN "ProveedorArticulo" r ON r."PrvArtPrvId" = x.prv AND r."PrvArtNom" = x.nombre
WHERE a."AbaId" = x.aba;
INSERT INTO "ProveedorArticuloPrecio" ("PrvArtPrePrvArtId", "PrvArtPreAnt", "PrvArtPreNue", "PrvArtPreCueId")
SELECT r."PrvArtId", NULL, r."PrvArtPreUni", x.por
FROM pendientes x JOIN "ProveedorArticulo" r ON r."PrvArtPrvId" = x.prv AND r."PrvArtNom" = x.nombre;
INSERT INTO "ProveedorCategoria" ("PrvCatPrvId", "PrvCatCatId") SELECT DISTINCT prv, cat FROM pendientes ON CONFLICT DO NOTHING;
