-- Paso 5B.14: el proveedor (titular y personal) maneja el catálogo de su empresa: sus artículos y, con ellos, sus categorías.
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('proveedor.catalogo', 'Que un proveedor maneje el catálogo de su empresa (sus artículos y precios)')
ON CONFLICT DO NOTHING;
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('proveedor', 'proveedor.catalogo')
ON CONFLICT DO NOTHING;
