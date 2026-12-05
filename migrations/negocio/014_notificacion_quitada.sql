-- Paso 5B.8: cuando una persona quita un aviso de la campana (p. ej. «Tu contraseña se cambió»), se guarda aquí:
-- no vuelve a salirle en ningún equipo y queda la traza de quién lo quitó y cuándo. El hecho que avisó (BitacoraSeguridad) no se toca.
-- Solo inserción: la app no puede borrar ni cambiar estos registros (ver scripts/migrate.js).
CREATE TABLE "NotificacionQuitada" (
  "NotQuiCueId" uuid NOT NULL,
  "NotQuiAvi" text NOT NULL,
  "NotQuiEn" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "NotificacionQuitada_pkey" PRIMARY KEY ("NotQuiCueId", "NotQuiAvi"),
  CONSTRAINT "NotificacionQuitada_aviso_check" CHECK ("NotQuiAvi" ~ '^[a-z_]+:[0-9A-Za-z:.\-]{1,60}$')
);
