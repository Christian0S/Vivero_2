-- Solicitudes de categoría: el proveedor solo usa las categorías de su empresa; si quiere otra, la pide y la aprueba
-- (o rechaza con motivo) quien edita proveedores. Al aprobarla, la categoría se agrega a la empresa.
-- Solo puede haber una solicitud pendiente por empresa y categoría.
CREATE TABLE "SolicitudCategoria" (
  "SolCatId"     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "SolCatPrvId"  integer NOT NULL REFERENCES "Proveedor"("PrvId"),
  "SolCatCatId"  integer NOT NULL REFERENCES "Categoria"("CatId"),
  "SolCatNot"    text CONSTRAINT "SolicitudCategoria_nota_check" CHECK ("SolCatNot" IS NULL OR length(btrim("SolCatNot")) BETWEEN 1 AND 300),
  "SolCatEst"    text NOT NULL DEFAULT 'pendiente' CONSTRAINT "SolicitudCategoria_estado_check"
                   CHECK ("SolCatEst" IN ('pendiente', 'aprobada', 'rechazada')),
  "SolCatCrePor" uuid NOT NULL,
  "SolCatCreEn"  timestamptz NOT NULL DEFAULT now(),
  "SolCatResPor" uuid,
  "SolCatResEn"  timestamptz,
  "SolCatMot"    text CONSTRAINT "SolicitudCategoria_motivo_check" CHECK ("SolCatMot" IS NULL OR length(btrim("SolCatMot")) BETWEEN 3 AND 300)
);
CREATE UNIQUE INDEX ux_solicitud_categoria_pendiente ON "SolicitudCategoria" ("SolCatPrvId", "SolCatCatId") WHERE "SolCatEst" = 'pendiente';
CREATE INDEX ix_solicitud_categoria_estado ON "SolicitudCategoria" ("SolCatEst", "SolCatResEn");
