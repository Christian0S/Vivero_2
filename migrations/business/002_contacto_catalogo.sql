-- Paso 5A.3: datos de contacto del catálogo público y retiro de los créditos de fotos.

-- Horario y ciudad del vivero: se muestran en la sección de contacto del catálogo (públicos).
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParPub") VALUES
  ('empresa.horario', '', 'texto', 'Empresa', 'Horario de atención (ej. Lunes a sábado, 7:00 a. m. a 5:00 p. m.)', true),
  ('empresa.ciudad', '', 'texto', 'Empresa', 'Ciudad o municipio del vivero', true)
ON CONFLICT ("ParCla") DO NOTHING;

-- Las fotos de prueba traían el crédito de su autor. Las fotos definitivas son propias, así que ya no se guarda.
ALTER TABLE "ProductoFoto" DROP COLUMN "ProFotCre", DROP COLUMN "ProFotCreUrl";
