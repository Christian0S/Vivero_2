-- Recepción de pedidos: «Recibir los pedidos que llegan» ya existía (lo tiene el empleado). Se agrega «Cerrar un pedido
-- con faltantes», para cuando lo que falta ya no va a llegar. Los dos los reciben los roles que pueden anular órdenes
-- de compra (con «Anular» o con el control total, como el gerente), para que también puedan recibir y cerrar.
-- EN: Receiving: adds «close an order with shortages»; roles that can cancel orders get both receiving permissions.
INSERT INTO "Permiso" ("PrmCod", "PrmDes", "PrmPan", "PrmCla", "PrmAlc", "PrmOrd", "PrmGrp", "PrmTot") VALUES
  ('recepcion.cerrar', 'Cerrar un pedido recibido en parte, con faltantes (lo que falta ya no llegará)', 'Recepción de pedidos', 'operacion', 'interno', 46, NULL, false);

INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod")
SELECT DISTINCT rp."RolPrmRolNom", p.c FROM "RolPermiso" rp CROSS JOIN (VALUES ('recepcion.ver'), ('recepcion.cerrar')) AS p(c)
WHERE rp."RolPrmPrmCod" IN ('ordenes.anular', 'ordenes.total') AND rp."RolPrmAct"
ON CONFLICT ("RolPrmRolNom", "RolPrmPrmCod") DO UPDATE SET "RolPrmAct" = true, "RolPrmActEn" = now() WHERE NOT "RolPermiso"."RolPrmAct";
