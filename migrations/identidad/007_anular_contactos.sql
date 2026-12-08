-- Paso 5D: historial de contacto con proveedores. Quien anota un contacto puede anularlo el mismo día;
-- con este permiso se anula cualquiera, siempre: al empezar, el gerente (el administrador tiene todos). La 6A lo pasa a la pantalla de roles.
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('contactos.anular', 'Anular cualquier anotación del historial de contacto con proveedores')
ON CONFLICT DO NOTHING;
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('gerente', 'contactos.anular')
ON CONFLICT DO NOTHING;
