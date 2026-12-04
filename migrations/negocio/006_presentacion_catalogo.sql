-- Paso 5A.5: ninguna categoría escrita en el código. El texto de presentación del catálogo (que nombraba categorías)
-- pasa a ser un parámetro editable. Tipo nuevo «parrafo»: texto de hasta 300 caracteres que se edita en varias líneas.
ALTER TABLE "Parametro" DROP CONSTRAINT "Parametro_tipo_check";
ALTER TABLE "Parametro" ADD CONSTRAINT "Parametro_tipo_check"
  CHECK ("ParTip" = ANY (ARRAY['texto', 'parrafo', 'entero', 'decimal', 'telefono', 'whatsapp', 'correo', 'url']));

INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParPub") VALUES
  ('empresa.presentacion',
   'Empresa familiar de plantas ornamentales, frutales y nativas, materas, artesanías, abonos y sustratos. Consulta lo que tenemos disponible hoy.',
   'parrafo', 'Empresa', 'Presentación del catálogo (texto bajo el título)', true)
ON CONFLICT ("ParCla") DO NOTHING;
