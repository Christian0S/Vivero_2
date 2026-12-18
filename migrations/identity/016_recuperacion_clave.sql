-- Paso 6G: «Olvidé mi contraseña». Cada enlace pedido queda en RecuperacionClave: solo su huella (SHA-256), las 3
-- preguntas que le tocaron, cuándo vence (30 minutos) y si se usó o se anuló. Nada se borra.
-- Permiso nuevo usuarios.desbloquear: desbloquear el ingreso y la recuperación sin poder restablecer contraseñas. Al
-- empezar lo tienen el Administrador (que tiene todos) y el Gerente.
-- EN: Step 6G: «Forgot my password». Each requested link is stored as a hash with its 3 questions, expiry and use.
-- New permission usuarios.desbloquear (unlock login and recovery, no password resets): Administrator and Manager.

CREATE TABLE "RecuperacionClave" (
  "RecClaId"    integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "RecClaCueId" uuid NOT NULL REFERENCES "Cuenta"("CueId") ON DELETE CASCADE,
  -- Huella del enlace: el enlace mismo no se guarda. | EN: Link hash: the link itself is never stored.
  "RecClaHue"   text NOT NULL UNIQUE,
  -- Las 3 preguntas de este enlace (fijas aunque se recargue la página). | EN: This link's 3 questions.
  "RecClaPre"   integer[] NOT NULL CONSTRAINT "RecuperacionClave_preguntas_check" CHECK (cardinality("RecClaPre") = 3),
  "RecClaCreEn" timestamptz NOT NULL DEFAULT now(),
  "RecClaVenEn" timestamptz NOT NULL,
  "RecClaUsaEn" timestamptz,
  "RecClaAnuEn" timestamptz,
  "RecClaIp"    text,
  "RecClaAge"   text
);
CREATE INDEX "RecuperacionClave_cuenta_idx" ON "RecuperacionClave" ("RecClaCueId", "RecClaCreEn");

INSERT INTO "Permiso" ("PrmCod", "PrmDes", "PrmPan", "PrmCla", "PrmAlc", "PrmOrd", "PrmGrp", "PrmTot") VALUES
  ('usuarios.desbloquear', 'Desbloquear el ingreso y la recuperación de contraseña (sin restablecerla)', 'Usuarios', 'plataforma', 'interno', 66, 'usuarios', false);
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod")
  SELECT 'gerente', 'usuarios.desbloquear' WHERE EXISTS (SELECT 1 FROM "Rol" WHERE "RolNom" = 'gerente')
ON CONFLICT ("RolPrmRolNom", "RolPrmPrmCod") DO UPDATE SET "RolPrmAct" = true, "RolPrmActEn" = now() WHERE NOT "RolPermiso"."RolPrmAct";

-- Eventos de la recuperación. | EN: Recovery events.
ALTER TABLE "BitacoraSeguridad" DROP CONSTRAINT "BitacoraSeguridad_tipo_check";
ALTER TABLE "BitacoraSeguridad" ADD CONSTRAINT "BitacoraSeguridad_tipo_check" CHECK ("BitSegTip" = ANY (ARRAY['login_ok', 'login_fallido', 'bloqueo', 'logout', 'refresh',
  'refresh_reutilizado', 'clave_cambiada', 'cuenta_creada', 'cuenta_modificada', 'clave_restablecida', 'permisos_modificados', 'desbloqueo', 'correo_prueba',
  'contacto_cambiado', 'rol_creado', 'rol_modificado', 'rol_desactivado', 'rol_activado', 'permiso_solicitado', 'permiso_aprobado', 'permiso_rechazado', 'permiso_retirado',
  'correo_configurado', 'correo_config_rechazada', 'preguntas_configuradas', 'preguntas_cambiadas', 'preguntas_reiniciadas', 'preguntas_clave_fallida',
  'recuperacion_pedida', 'recuperacion_fallida', 'recuperacion_bloqueada', 'recuperacion_completada', 'recuperacion_desbloqueada']));
