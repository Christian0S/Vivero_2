-- Paso 5A.3 (ajuste): redes sociales del vivero en el pie del catálogo. Son opcionales: una red vacía no se muestra.
-- Tipo nuevo «url»: solo enlaces https (el servidor además exige el dominio de cada red).
ALTER TABLE "Parametro" DROP CONSTRAINT "Parametro_tipo_check";
ALTER TABLE "Parametro" ADD CONSTRAINT "Parametro_tipo_check"
  CHECK ("ParTip" = ANY (ARRAY['texto', 'entero', 'decimal', 'telefono', 'whatsapp', 'correo', 'url']));

INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParPub") VALUES
  ('redes.instagram', '', 'url', 'Redes sociales', 'Instagram (enlace del perfil)', true),
  ('redes.facebook', '', 'url', 'Redes sociales', 'Facebook (enlace de la página)', true),
  ('redes.tiktok', '', 'url', 'Redes sociales', 'TikTok (enlace del perfil)', true)
ON CONFLICT ("ParCla") DO NOTHING;
