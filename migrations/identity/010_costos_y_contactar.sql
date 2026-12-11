-- Ajuste de la 6A.3: dos acciones que iban escondidas dentro de otras pasan a tener su propio permiso.
--   inventario.costos: ver costos, ganancia y el precio que cada proveedor publica (antes venía con «editar productos»);
--   proveedores.contactar: escribir a los proveedores por WhatsApp y anotar contactos (antes venía con «ver proveedores»).
-- EN: 6A.3 adjustment: two actions hidden inside others get their own permission.

INSERT INTO "Permiso" ("PrmCod", "PrmDes", "PrmPan", "PrmCla", "PrmAlc", "PrmOrd", "PrmGrp") VALUES
  ('inventario.costos', 'Ver costos, ganancia y el precio de cada proveedor (crear productos lo necesita)', 'Inventario', 'operacion', 'interno', 26, 'inventario'),
  ('proveedores.contactar', 'Escribir a los proveedores por WhatsApp y anotar contactos en su historial', 'Proveedores', 'operacion', 'interno', 37, 'proveedores');

-- Quien veía los proveedores ya podía escribirles: lo conserva. Los costos NO se dan a quien solo edita productos.
-- Los controles totales de Inventario y Proveedores ya incluyen las dos (también al Administrador).
-- EN: Supplier viewers could already write to them: they keep it. Costs are NOT given to product editors.
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod")
SELECT rp."RolPrmRolNom", 'proveedores.contactar' FROM "RolPermiso" rp
WHERE rp."RolPrmPrmCod" = 'proveedores.ver' AND rp."RolPrmAct"
ON CONFLICT ("RolPrmRolNom", "RolPrmPrmCod") DO UPDATE SET "RolPrmAct" = true, "RolPrmActEn" = now() WHERE NOT "RolPermiso"."RolPrmAct";
