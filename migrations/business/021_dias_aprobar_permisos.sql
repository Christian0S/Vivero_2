-- Paso 6B: cuántos días debe tener alguien el permiso «Aprobar permisos» (sin cambiar de rol) para aprobar solicitudes.
-- EN: Step 6B: how many days someone must hold «Aprobar permisos» (without a role change) to approve requests.
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParMin", "ParMax", "ParOrd", "ParAyu") VALUES
  ('seguridad.dias_aprobar_permisos', '30', 'entero', 'Seguridad', 'Días para poder aprobar permisos', 1, 365, 710,
   'Antigüedad mínima con «Aprobar permisos» y en el mismo rol. Si nadie la cumple, aprueba quien lo tenga hace más tiempo.')
ON CONFLICT ("ParCla") DO NOTHING;
