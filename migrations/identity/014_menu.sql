-- Paso 6E: menú configurable. Un permiso para organizar el menú (grupos, orden y en qué grupo va cada pantalla). Al
-- empezar solo lo tiene el Administrador, que siempre tiene todos los permisos.
-- EN: Step 6E: configurable menu. One permission to organize the menu (groups, order and each screen's group). At
-- first only the Administrator has it (they always hold every permission).

INSERT INTO "Permiso" ("PrmCod", "PrmDes", "PrmPan", "PrmCla", "PrmAlc", "PrmOrd", "PrmGrp", "PrmTot") VALUES
  ('menu.organizar', 'Organizar el menú: grupos, su orden y en qué grupo va cada pantalla', 'Menú', 'plataforma', 'interno', 90, NULL, false);
