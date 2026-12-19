-- Paso 6J: la sesión se cierra por inactividad. Cada sesión guarda cuándo hubo actividad por última vez (usar la
-- pantalla); si pasan los minutos de Parámetros → Seguridad sin actividad, se cierra y queda en la bitácora.
-- EN: Step 6J: sessions close after inactivity. Each session keeps its last activity; past the configured minutes
-- without it, the session is closed and logged.
ALTER TABLE "Sesion" ADD COLUMN "SesUltAct" timestamptz NOT NULL DEFAULT now();

ALTER TABLE "BitacoraSeguridad" DROP CONSTRAINT "BitacoraSeguridad_tipo_check";
ALTER TABLE "BitacoraSeguridad" ADD CONSTRAINT "BitacoraSeguridad_tipo_check" CHECK ("BitSegTip" = ANY (ARRAY['login_ok', 'login_fallido', 'bloqueo', 'logout', 'refresh',
  'refresh_reutilizado', 'clave_cambiada', 'cuenta_creada', 'cuenta_modificada', 'clave_restablecida', 'permisos_modificados', 'desbloqueo', 'correo_prueba',
  'contacto_cambiado', 'rol_creado', 'rol_modificado', 'rol_desactivado', 'rol_activado', 'permiso_solicitado', 'permiso_aprobado', 'permiso_rechazado', 'permiso_retirado',
  'correo_configurado', 'correo_config_rechazada', 'preguntas_configuradas', 'preguntas_cambiadas', 'preguntas_reiniciadas', 'preguntas_clave_fallida',
  'recuperacion_pedida', 'recuperacion_fallida', 'recuperacion_bloqueada', 'recuperacion_completada', 'recuperacion_desbloqueada',
  'registro_pedido', 'registro_confirmado', 'registro_aprobado', 'registro_rechazado',
  'dos_pasos_activada', 'dos_pasos_desactivada', 'dos_pasos_reiniciada', 'dos_pasos_ok', 'dos_pasos_fallido', 'dos_pasos_respaldo_usado',
  'dos_pasos_codigos_nuevos', 'dos_pasos_equipos_olvidados', 'sesion_inactiva']));
