-- Paso 5B.4: el titular de una empresa proveedora cambia a su persona de contacto.
-- El permiso lo tiene el rol Proveedor; además, el negocio confirma que quien lo pide es el TITULAR de esa empresa.
-- «contacto_cambiado» registra en la bitácora el cambio de persona (clave nueva y, si cambió, el correo).
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('proveedor.cambiar_contacto', 'Que el titular de una empresa proveedora cambie a su persona de contacto');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('proveedor', 'proveedor.cambiar_contacto');

ALTER TABLE "BitacoraSeguridad" DROP CONSTRAINT "BitacoraSeguridad_tipo_check";
ALTER TABLE "BitacoraSeguridad" ADD CONSTRAINT "BitacoraSeguridad_tipo_check" CHECK ("BitSegTip" = ANY (ARRAY[
  'login_ok', 'login_fallido', 'bloqueo', 'logout', 'refresh', 'refresh_reutilizado', 'clave_cambiada', 'cuenta_creada',
  'cuenta_modificada', 'clave_restablecida', 'permisos_modificados', 'desbloqueo', 'correo_prueba', 'contacto_cambiado']::text[]));
