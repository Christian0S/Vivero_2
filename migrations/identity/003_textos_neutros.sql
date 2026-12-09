-- Paso 5B.1: textos sin el nombre de ninguna empresa (el sistema puede servir a cualquier empresa)
UPDATE "Permiso" SET "PrmDes" = 'Editar los parámetros del sistema (datos de la empresa, alertas)' WHERE "PrmCod" = 'parametros.admin';
