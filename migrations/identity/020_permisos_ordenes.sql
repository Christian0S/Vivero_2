-- Órdenes de compra: «Órdenes de compra» pasa a ser un grupo con su control total. Ver ya existía; se agregan crear
-- (también editar los borradores y enviarlos, sin aprobación de otra persona) y anular con motivo.
INSERT INTO "Permiso" ("PrmCod", "PrmDes", "PrmPan", "PrmCla", "PrmAlc", "PrmOrd", "PrmGrp", "PrmTot") VALUES
  ('ordenes.total',  'Control total de las órdenes de compra (todas sus acciones)',          'Órdenes de compra', 'operacion', 'interno', 39, 'ordenes', true),
  ('ordenes.crear',  'Crear órdenes de compra, editar sus borradores y enviarlas',            'Órdenes de compra', 'operacion', 'interno', 41, 'ordenes', false),
  ('ordenes.anular', 'Anular órdenes de compra con un motivo',                                'Órdenes de compra', 'operacion', 'interno', 42, 'ordenes', false);
UPDATE "Permiso" SET "PrmGrp" = 'ordenes', "PrmDes" = 'Ver las órdenes de compra y su detalle' WHERE "PrmCod" = 'ordenes.ver';

-- El Gerente (que ya las veía) recibe el control total; el Administrador tiene todos.
-- EN: The manager (who could already view them) gets full control; the administrator has all of them.
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod")
SELECT rp."RolPrmRolNom", 'ordenes.total' FROM "RolPermiso" rp
WHERE rp."RolPrmPrmCod" = 'ordenes.ver' AND rp."RolPrmAct" AND rp."RolPrmRolNom" = 'gerente'
ON CONFLICT ("RolPrmRolNom", "RolPrmPrmCod") DO UPDATE SET "RolPrmAct" = true, "RolPrmActEn" = now() WHERE NOT "RolPermiso"."RolPrmAct";
