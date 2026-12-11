-- Paso 6B: control de permisos propios. Quien se da permisos a su propio rol (o da «Aprobar permisos» a cualquier rol)
-- no los recibe de inmediato: queda una solicitud que aprueba otra persona con «Aprobar permisos».
-- EN: Step 6B: self-granted permissions (or granting «Aprobar permisos» to any role) become a request that someone
-- else with «Aprobar permisos» approves.

-- Desde cuándo cada cuenta tiene su rol actual (quién puede aprobar depende de eso).
-- EN: Since when each account holds its current role (approver eligibility depends on it).
ALTER TABLE "Cuenta" ADD COLUMN "CueRolDes" timestamptz;
UPDATE "Cuenta" c SET "CueRolDes" = COALESCE((
    SELECT max(b."BitSegCreEn") FROM "BitacoraSeguridad" b
    WHERE b."BitSegCueId" = c."CueId" AND b."BitSegTip" = 'cuenta_modificada'
      AND substring(b."BitSegDet" from '^rol ([^→]+)→') IS DISTINCT FROM substring(b."BitSegDet" from '^rol [^→]+→([^;]+);')),
  c."CueCreEn");
ALTER TABLE "Cuenta" ALTER COLUMN "CueRolDes" SET NOT NULL, ALTER COLUMN "CueRolDes" SET DEFAULT now();

-- El permiso nuevo: suelto (no entra en el control total de Roles, que no debe darlo sin aprobación).
-- EN: The new permission: standalone (not part of the Roles full control, which must not grant it unapproved).
INSERT INTO "Permiso" ("PrmCod", "PrmDes", "PrmPan", "PrmCla", "PrmAlc", "PrmOrd", "PrmGrp") VALUES
  ('permisos.aprobar', 'Aprobar los permisos que alguien pide para su propio rol', 'Roles y permisos', 'plataforma', 'interno', 76, NULL);
-- Al empezar lo tiene el Gerente (el Administrador los tiene todos).
-- EN: Initially the Gerente holds it (the Administrador has them all).
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod")
SELECT 'gerente', 'permisos.aprobar' WHERE EXISTS (SELECT 1 FROM "Rol" WHERE "RolNom" = 'gerente')
ON CONFLICT ("RolPrmRolNom", "RolPrmPrmCod") DO UPDATE SET "RolPrmAct" = true, "RolPrmActEn" = now() WHERE NOT "RolPermiso"."RolPrmAct";

-- Solicitudes: nada se borra; se responden (aprobada o rechazada) o las retira quien las pidió.
-- EN: Requests: never deleted; answered (approved or rejected) or withdrawn by the requester.
CREATE TABLE "SolicitudPermiso" (
  "SolPrmId"     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "SolPrmRolNom" text NOT NULL REFERENCES "Rol"("RolNom"),
  "SolPrmPrmCod" text NOT NULL REFERENCES "Permiso"("PrmCod"),
  "SolPrmCrePor" uuid NOT NULL REFERENCES "Cuenta"("CueId"),
  "SolPrmCreEn"  timestamptz NOT NULL DEFAULT now(),
  "SolPrmEst"    text NOT NULL DEFAULT 'pendiente' CHECK ("SolPrmEst" IN ('pendiente', 'aprobada', 'rechazada', 'retirada')),
  "SolPrmResPor" uuid REFERENCES "Cuenta"("CueId"),
  "SolPrmResEn"  timestamptz,
  "SolPrmMot"    text NOT NULL DEFAULT '' CHECK (length("SolPrmMot") <= 300),
  CONSTRAINT "SolicitudPermiso_respuesta_check" CHECK (("SolPrmEst" = 'pendiente') = ("SolPrmResEn" IS NULL))
);
-- Una sola solicitud pendiente por rol y permiso. | EN: One pending request per role and permission.
CREATE UNIQUE INDEX "SolicitudPermiso_pendiente_unica" ON "SolicitudPermiso" ("SolPrmRolNom", "SolPrmPrmCod") WHERE "SolPrmEst" = 'pendiente';
CREATE INDEX "ix_solicitud_estado" ON "SolicitudPermiso" ("SolPrmEst", "SolPrmCreEn" DESC);

-- Eventos nuevos de la bitácora. | EN: New security log events.
ALTER TABLE "BitacoraSeguridad" DROP CONSTRAINT "BitacoraSeguridad_tipo_check";
ALTER TABLE "BitacoraSeguridad" ADD CONSTRAINT "BitacoraSeguridad_tipo_check" CHECK ("BitSegTip" = ANY (ARRAY['login_ok', 'login_fallido', 'bloqueo', 'logout', 'refresh',
  'refresh_reutilizado', 'clave_cambiada', 'cuenta_creada', 'cuenta_modificada', 'clave_restablecida', 'permisos_modificados', 'desbloqueo', 'correo_prueba',
  'contacto_cambiado', 'rol_creado', 'rol_modificado', 'rol_desactivado', 'rol_activado', 'permiso_solicitado', 'permiso_aprobado', 'permiso_rechazado', 'permiso_retirado']));
