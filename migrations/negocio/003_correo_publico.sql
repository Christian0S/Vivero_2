-- Paso 5A.3 (ajuste): el correo de contacto también se muestra en el catálogo público.
UPDATE "Parametro" SET "ParPub" = true WHERE "ParCla" = 'empresa.correo';
