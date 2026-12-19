-- Paso 6H: registro de empleados desde el ingreso. Cada solicitud queda en SolicitudCuenta con los datos de la persona,
-- la huella de su contraseña (ya elegida) y la del enlace para confirmar el correo (24 horas). La cuenta real se crea
-- solo al aprobarla. Estados: sin_confirmar (falta el correo; pasado el plazo se muestra «Vencida»), pendiente,
-- aprobada, rechazada y anulada (otra solicitud del mismo correo la reemplazó). Nada se borra.
-- EN: Step 6H: employee sign-up from the login page. Each request is stored with the person's data, their password hash
-- and the email-confirmation link hash (24 hours). The real account is created only on approval. Nothing is deleted.

CREATE TABLE "SolicitudCuenta" (
  "SolCueId"     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "SolCueEma"    text NOT NULL CONSTRAINT "SolicitudCuenta_correo_check" CHECK ("SolCueEma" = lower("SolCueEma") AND length("SolCueEma") BETWEEN 5 AND 120),
  "SolCueNom"    text NOT NULL CONSTRAINT "SolicitudCuenta_nombre_check" CHECK (length(btrim("SolCueNom")) BETWEEN 1 AND 80),
  "SolCueApe"    text NOT NULL CONSTRAINT "SolicitudCuenta_apellidos_check" CHECK (length(btrim("SolCueApe")) BETWEEN 1 AND 80),
  "SolCueTipDoc" text NOT NULL,
  "SolCueNumDoc" text NOT NULL CONSTRAINT "SolicitudCuenta_documento_check" CHECK ("SolCueNumDoc" ~ '^[A-Za-z0-9.\-]{3,30}$'),
  "SolCueTel"    text NOT NULL,
  -- Huella de la contraseña que eligió (argon2id): al aprobar pasa a la cuenta. | EN: Chosen password hash.
  "SolCuePas"    text NOT NULL,
  -- Huella del enlace para confirmar el correo: el enlace mismo no se guarda. | EN: Confirmation link hash.
  "SolCueHue"    text NOT NULL UNIQUE,
  "SolCueVenEn"  timestamptz NOT NULL,
  "SolCueConEn"  timestamptz,
  "SolCueEst"    text NOT NULL DEFAULT 'sin_confirmar' CONSTRAINT "SolicitudCuenta_estado_check"
                   CHECK ("SolCueEst" IN ('sin_confirmar', 'pendiente', 'aprobada', 'rechazada', 'anulada')),
  -- Sin clave foránea a Cuenta (como en la 6F): la limpieza de pruebas puede quitar cuentas. | EN: No FK to Cuenta (as in 6F).
  "SolCueResPor" uuid,
  "SolCueResEn"  timestamptz,
  -- Al aprobar: el rol asignado y la cuenta creada. Al rechazar: el motivo. | EN: Role and account, or the reason.
  "SolCueRolNom" text REFERENCES "Rol"("RolNom"),
  "SolCueCueId"  uuid,
  "SolCueMot"    text CONSTRAINT "SolicitudCuenta_motivo_check" CHECK ("SolCueMot" IS NULL OR length(btrim("SolCueMot")) BETWEEN 3 AND 300),
  "SolCueIp"     text,
  "SolCueAge"    text,
  "SolCueCreEn"  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "SolicitudCuenta_correo_idx" ON "SolicitudCuenta" ("SolCueEma", "SolCueCreEn");
-- Una sola solicitud en revisión por correo. | EN: One request under review per email.
CREATE UNIQUE INDEX "SolicitudCuenta_pendiente_unica" ON "SolicitudCuenta" ("SolCueEma") WHERE "SolCueEst" = 'pendiente';

-- Eventos del registro. | EN: Sign-up events.
ALTER TABLE "BitacoraSeguridad" DROP CONSTRAINT "BitacoraSeguridad_tipo_check";
ALTER TABLE "BitacoraSeguridad" ADD CONSTRAINT "BitacoraSeguridad_tipo_check" CHECK ("BitSegTip" = ANY (ARRAY['login_ok', 'login_fallido', 'bloqueo', 'logout', 'refresh',
  'refresh_reutilizado', 'clave_cambiada', 'cuenta_creada', 'cuenta_modificada', 'clave_restablecida', 'permisos_modificados', 'desbloqueo', 'correo_prueba',
  'contacto_cambiado', 'rol_creado', 'rol_modificado', 'rol_desactivado', 'rol_activado', 'permiso_solicitado', 'permiso_aprobado', 'permiso_rechazado', 'permiso_retirado',
  'correo_configurado', 'correo_config_rechazada', 'preguntas_configuradas', 'preguntas_cambiadas', 'preguntas_reiniciadas', 'preguntas_clave_fallida',
  'recuperacion_pedida', 'recuperacion_fallida', 'recuperacion_bloqueada', 'recuperacion_completada', 'recuperacion_desbloqueada',
  'registro_pedido', 'registro_confirmado', 'registro_aprobado', 'registro_rechazado']));
