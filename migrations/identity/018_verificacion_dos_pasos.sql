-- Paso 6I: verificación en dos pasos. Después de la contraseña se pide un código de 6 dígitos de una aplicación del
-- celular (TOTP), o uno de los 10 códigos de respaldo. Cada rol dice si la exige (al empezar: Administrador y Gerente).
--   VerificacionDosPasos: la clave secreta (cifrada) de cada configuración; una sola activa por cuenta. Al
--     desactivarla, reiniciarla o configurarla de nuevo queda retirada, no se borra;
--   CodigoRespaldo: solo la huella de cada código; se marca usado o retirado;
--   DesafioIngreso: el paso pendiente entre la contraseña y el código (solo su huella, vence en minutos);
--   EquipoConfianza: los equipos donde no se pide el código por 30 días (solo la huella de su marca).
-- Permiso nuevo usuarios.reiniciar_2fa: reiniciar la verificación de otra persona (el Administrador lo tiene).
-- EN: Step 6I: two-step verification (TOTP or backup codes), required per role (Administrator and Manager at first).
-- EN: Secrets are encrypted; codes, challenges and trusted devices are stored as hashes. Nothing is deleted.

ALTER TABLE "Rol" ADD COLUMN "RolExiDosPas" boolean NOT NULL DEFAULT false;
UPDATE "Rol" SET "RolExiDosPas" = true WHERE "RolNom" IN ('administrador', 'gerente');

CREATE TABLE "VerificacionDosPasos" (
  "VerDosId"     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "VerDosCueId"  uuid NOT NULL REFERENCES "Cuenta"("CueId") ON DELETE CASCADE,
  -- Clave secreta cifrada con la llave de keys/ (AES-256-GCM). | EN: Secret encrypted with the key in keys/.
  "VerDosSec"    text NOT NULL,
  "VerDosCreEn"  timestamptz NOT NULL DEFAULT now(),
  -- Se activa al confirmar el primer código. | EN: Activated when the first code is confirmed.
  "VerDosActEn"  timestamptz,
  -- Último intervalo de 30 s aceptado: un código no sirve dos veces. | EN: Last accepted 30 s step: no code reuse.
  "VerDosUltPas" bigint,
  "VerDosRetEn"  timestamptz,
  -- Quién la retiró (vacío: la propia persona). | EN: Who retired it (empty: the person).
  "VerDosRetPor" uuid,
  "VerDosRetMot" text CONSTRAINT "VerificacionDosPasos_motivo_check" CHECK ("VerDosRetMot" IN ('desactivada', 'reiniciada', 'sin_confirmar'))
);
CREATE UNIQUE INDEX "VerificacionDosPasos_activa_unica" ON "VerificacionDosPasos" ("VerDosCueId") WHERE "VerDosActEn" IS NOT NULL AND "VerDosRetEn" IS NULL;
CREATE INDEX "VerificacionDosPasos_cuenta_idx" ON "VerificacionDosPasos" ("VerDosCueId");

CREATE TABLE "CodigoRespaldo" (
  "CodResId"       integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "CodResVerDosId" integer NOT NULL REFERENCES "VerificacionDosPasos"("VerDosId") ON DELETE CASCADE,
  -- Huella (SHA-256) del código: el código mismo solo se muestra una vez. | EN: Code hash: shown only once.
  "CodResHue"      text NOT NULL,
  "CodResCreEn"    timestamptz NOT NULL DEFAULT now(),
  "CodResUsaEn"    timestamptz,
  "CodResRetEn"    timestamptz
);
CREATE INDEX "CodigoRespaldo_verificacion_idx" ON "CodigoRespaldo" ("CodResVerDosId");

CREATE TABLE "DesafioIngreso" (
  "DesIngId"    integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "DesIngCueId" uuid NOT NULL REFERENCES "Cuenta"("CueId") ON DELETE CASCADE,
  "DesIngHue"   text NOT NULL UNIQUE,
  -- codigo: pide el código; configurar: la persona debe configurarla antes de entrar. | EN: code or set-up.
  "DesIngTip"   text NOT NULL CONSTRAINT "DesafioIngreso_tipo_check" CHECK ("DesIngTip" IN ('codigo', 'configurar')),
  "DesIngCreEn" timestamptz NOT NULL DEFAULT now(),
  "DesIngVenEn" timestamptz NOT NULL,
  "DesIngInt"   integer NOT NULL DEFAULT 0,
  "DesIngUsaEn" timestamptz,
  "DesIngAnuEn" timestamptz,
  "DesIngIp"    text,
  "DesIngAge"   text
);
CREATE INDEX "DesafioIngreso_cuenta_idx" ON "DesafioIngreso" ("DesIngCueId", "DesIngCreEn");

CREATE TABLE "EquipoConfianza" (
  "EquConId"    integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "EquConCueId" uuid NOT NULL REFERENCES "Cuenta"("CueId") ON DELETE CASCADE,
  "EquConHue"   text NOT NULL UNIQUE,
  "EquConCreEn" timestamptz NOT NULL DEFAULT now(),
  "EquConVenEn" timestamptz NOT NULL,
  "EquConRetEn" timestamptz,
  "EquConIp"    text,
  "EquConAge"   text
);
CREATE INDEX "EquipoConfianza_cuenta_idx" ON "EquipoConfianza" ("EquConCueId");

INSERT INTO "Permiso" ("PrmCod", "PrmDes", "PrmPan", "PrmCla", "PrmAlc", "PrmOrd", "PrmGrp", "PrmTot") VALUES
  ('usuarios.reiniciar_2fa', 'Reiniciar la verificación en dos pasos de otra persona', 'Usuarios', 'plataforma', 'interno', 67, 'usuarios', false);

-- Eventos de la verificación en dos pasos. | EN: Two-step verification events.
ALTER TABLE "BitacoraSeguridad" DROP CONSTRAINT "BitacoraSeguridad_tipo_check";
ALTER TABLE "BitacoraSeguridad" ADD CONSTRAINT "BitacoraSeguridad_tipo_check" CHECK ("BitSegTip" = ANY (ARRAY['login_ok', 'login_fallido', 'bloqueo', 'logout', 'refresh',
  'refresh_reutilizado', 'clave_cambiada', 'cuenta_creada', 'cuenta_modificada', 'clave_restablecida', 'permisos_modificados', 'desbloqueo', 'correo_prueba',
  'contacto_cambiado', 'rol_creado', 'rol_modificado', 'rol_desactivado', 'rol_activado', 'permiso_solicitado', 'permiso_aprobado', 'permiso_rechazado', 'permiso_retirado',
  'correo_configurado', 'correo_config_rechazada', 'preguntas_configuradas', 'preguntas_cambiadas', 'preguntas_reiniciadas', 'preguntas_clave_fallida',
  'recuperacion_pedida', 'recuperacion_fallida', 'recuperacion_bloqueada', 'recuperacion_completada', 'recuperacion_desbloqueada',
  'registro_pedido', 'registro_confirmado', 'registro_aprobado', 'registro_rechazado',
  'dos_pasos_activada', 'dos_pasos_desactivada', 'dos_pasos_reiniciada', 'dos_pasos_ok', 'dos_pasos_fallido', 'dos_pasos_respaldo_usado',
  'dos_pasos_codigos_nuevos', 'dos_pasos_equipos_olvidados']));
