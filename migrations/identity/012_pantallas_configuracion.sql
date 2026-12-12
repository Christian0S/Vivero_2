-- Paso 6C: desmonte de Parámetros. Empresa, Correo y Unidades de medida pasan a pantallas propias, cada una con sus
-- permisos (uno por acción y un control total). Además, el servidor de correo deja el .env y se guarda aquí: se edita
-- desde la pantalla Correo y su clave queda cifrada (la llave vive en keys/, fuera de la base).
-- EN: Step 6C: Settings split. Company, Mail and Units of measure get their own screens and permissions. The mail
-- server leaves .env and is stored here, editable from the Mail screen; its password is encrypted (key in keys/).

INSERT INTO "Permiso" ("PrmCod", "PrmDes", "PrmPan", "PrmCla", "PrmAlc", "PrmOrd", "PrmGrp", "PrmTot") VALUES
  ('unidades.total',  'Control total de las unidades de medida (todas sus acciones)',          'Unidades de medida', 'plataforma', 'interno', 46, 'unidades', true),
  ('unidades.ver',    'Ver las unidades de medida',                                            'Unidades de medida', 'plataforma', 'interno', 47, 'unidades', false),
  ('unidades.crear',  'Crear unidades de medida',                                              'Unidades de medida', 'plataforma', 'interno', 48, 'unidades', false),
  ('unidades.editar', 'Editar unidades de medida (nombre y abreviatura)',                      'Unidades de medida', 'plataforma', 'interno', 49, 'unidades', false),
  ('empresa.total',   'Control total de los datos de la empresa (todas sus acciones)',         'Empresa',            'plataforma', 'interno', 77, 'empresa',  true),
  ('empresa.ver',     'Ver los datos, la imagen y las redes de la empresa',                    'Empresa',            'plataforma', 'interno', 78, 'empresa',  false),
  ('empresa.editar',  'Editar los datos, la imagen y las redes de la empresa',                 'Empresa',            'plataforma', 'interno', 79, 'empresa',  false),
  ('correo.total',    'Control total del correo del sistema (todas sus acciones)',             'Correo',             'plataforma', 'interno', 81, 'correo',   true),
  ('correo.ver',      'Ver el estado del servidor de correo (nunca su clave)',                 'Correo',             'plataforma', 'interno', 82, 'correo',   false),
  ('correo.editar',   'Cambiar el servidor de correo y su clave (pide la contraseña propia)',  'Correo',             'plataforma', 'interno', 83, 'correo',   false),
  ('correo.probar',   'Enviar correos de prueba',                                              'Correo',             'plataforma', 'interno', 84, 'correo',   false);

UPDATE "Permiso" SET "PrmDes" = 'Administrar los parámetros del sistema (inventario, pedidos, alertas y seguridad)' WHERE "PrmCod" = 'parametros.admin';

-- Quien hoy administra Parámetros recibe el control total de las tres pantallas: nadie gana ni pierde acceso.
-- EN: Whoever manages Settings today gets full control of the three screens: nobody gains or loses access.
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod")
SELECT rp."RolPrmRolNom", t.cod FROM "RolPermiso" rp
CROSS JOIN (VALUES ('empresa.total'), ('correo.total'), ('unidades.total')) AS t(cod)
WHERE rp."RolPrmPrmCod" = 'parametros.admin' AND rp."RolPrmAct"
ON CONFLICT ("RolPrmRolNom", "RolPrmPrmCod") DO UPDATE SET "RolPrmAct" = true, "RolPrmActEn" = now() WHERE NOT "RolPermiso"."RolPrmAct";

-- Servidor de correo: una sola fila. La clave va cifrada (AES-256-GCM); la base sola no basta para leerla.
-- EN: Mail server: a single row. The password is encrypted (AES-256-GCM); the database alone cannot read it.
CREATE TABLE "ServidorCorreo" (
  "SerCorId"     smallint PRIMARY KEY DEFAULT 1 CONSTRAINT "ServidorCorreo_unico_check" CHECK ("SerCorId" = 1),
  "SerCorHos"    text NOT NULL CONSTRAINT "ServidorCorreo_servidor_check" CHECK ("SerCorHos" ~ '^[A-Za-z0-9.-]{3,120}$'),
  "SerCorPue"    integer NOT NULL CONSTRAINT "ServidorCorreo_puerto_check" CHECK ("SerCorPue" BETWEEN 1 AND 65535),
  "SerCorUsu"    text NOT NULL CONSTRAINT "ServidorCorreo_usuario_check" CHECK (length(btrim("SerCorUsu")) BETWEEN 1 AND 120),
  "SerCorCla"    text NOT NULL,
  "SerCorRem"    text NOT NULL DEFAULT '' CONSTRAINT "ServidorCorreo_remitente_check" CHECK (length("SerCorRem") <= 160),
  "SerCorActEn"  timestamptz NOT NULL DEFAULT now(),
  "SerCorActPor" uuid REFERENCES "Cuenta"("CueId")
);

-- Evento nuevo de la bitácora: cambio del servidor de correo (nunca con la clave).
-- EN: New log event: mail server changed (never with the password).
ALTER TABLE "BitacoraSeguridad" DROP CONSTRAINT "BitacoraSeguridad_tipo_check";
ALTER TABLE "BitacoraSeguridad" ADD CONSTRAINT "BitacoraSeguridad_tipo_check" CHECK ("BitSegTip" = ANY (ARRAY['login_ok', 'login_fallido', 'bloqueo', 'logout', 'refresh',
  'refresh_reutilizado', 'clave_cambiada', 'cuenta_creada', 'cuenta_modificada', 'clave_restablecida', 'permisos_modificados', 'desbloqueo', 'correo_prueba',
  'contacto_cambiado', 'rol_creado', 'rol_modificado', 'rol_desactivado', 'rol_activado', 'permiso_solicitado', 'permiso_aprobado', 'permiso_rechazado', 'permiso_retirado',
  'correo_configurado', 'correo_config_rechazada']));
