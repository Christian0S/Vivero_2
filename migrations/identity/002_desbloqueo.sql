-- Paso 5A.6: el administrador puede desbloquear una cuenta bloqueada por intentos fallidos.
-- El desbloqueo es un evento más en la bitácora (no se borra nada): los fallos anteriores a él dejan de contar.
-- «correo_prueba» registra quién envió un correo de prueba desde Parámetros.
ALTER TABLE "BitacoraSeguridad" DROP CONSTRAINT "BitacoraSeguridad_tipo_check";
ALTER TABLE "BitacoraSeguridad" ADD CONSTRAINT "BitacoraSeguridad_tipo_check" CHECK ("BitSegTip" = ANY (ARRAY[
  'login_ok', 'login_fallido', 'bloqueo', 'logout', 'refresh', 'refresh_reutilizado', 'clave_cambiada', 'cuenta_creada',
  'cuenta_modificada', 'clave_restablecida', 'permisos_modificados', 'desbloqueo', 'correo_prueba']::text[]));
