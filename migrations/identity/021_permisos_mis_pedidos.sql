-- «Mis pedidos» del proveedor: ver los pedidos que le hace la empresa, y responder las cotizaciones y confirmar los
-- pedidos. Son del portal (solo roles externos). Los reciben los roles externos activos (el Proveedor, entre ellos).
-- Quien prefiera que alguien solo mire puede crear otro rol externo sin «Responder».
INSERT INTO "Permiso" ("PrmCod", "PrmDes", "PrmPan", "PrmCla", "PrmAlc", "PrmOrd", "PrmGrp", "PrmTot") VALUES
  ('pedidos.ver',       'Ver los pedidos y cotizaciones que le hace la empresa',              'Mis pedidos', 'operacion', 'portal', 110, NULL, false),
  ('pedidos.responder', 'Responder las cotizaciones y confirmar los pedidos de su empresa',   'Mis pedidos', 'operacion', 'portal', 111, NULL, false);

-- EN: Every active external role (except the «Externo» group role) gets both.
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod")
SELECT r."RolNom", p.c FROM "Rol" r CROSS JOIN (VALUES ('pedidos.ver'), ('pedidos.responder')) AS p(c)
WHERE r."RolExt" AND r."RolAct" AND r."RolNom" <> 'externo'
ON CONFLICT ("RolPrmRolNom", "RolPrmPrmCod") DO UPDATE SET "RolPrmAct" = true, "RolPrmActEn" = now() WHERE NOT "RolPermiso"."RolPrmAct";
