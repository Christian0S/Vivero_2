-- Paso 6J: minutos sin actividad para cerrar la sesión (los aplica el servicio de identidad).
-- EN: Step 6J: minutes without activity before the session closes (enforced by the identity service).
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParMin", "ParMax", "ParOrd", "ParAyu") VALUES
  ('seguridad.minutos_inactividad', '10', 'entero', 'Seguridad', 'Minutos sin actividad para cerrar la sesión', 5, 120, 720,
   'Si nadie usa la pantalla en ese tiempo, la sesión se cierra y hay que volver a entrar. Un minuto antes sale un aviso.')
ON CONFLICT ("ParCla") DO NOTHING;
