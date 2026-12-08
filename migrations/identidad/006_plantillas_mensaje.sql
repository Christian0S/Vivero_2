-- Paso 5C: plantillas de mensajes de WhatsApp. Las crean y editan quienes tengan este permiso:
-- al empezar, el gerente (el administrador tiene todos los permisos). La 6A lo pasa a la pantalla de roles.
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('plantillas.admin', 'Crear, editar y desactivar las plantillas de mensajes de WhatsApp para proveedores')
ON CONFLICT DO NOTHING;
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('gerente', 'plantillas.admin')
ON CONFLICT DO NOTHING;
