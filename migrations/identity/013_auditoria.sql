-- Paso 6D: pantalla de auditoría. «Auditoría» pasa a ser un grupo con su control total: ver los cambios del negocio
-- (ya existía), ver la bitácora de seguridad y exportar (Excel o PDF, con huella SHA-256).
-- EN: Step 6D: audit screen. «Auditoría» becomes a group with full control: view business changes (existed), view the
-- security log and export (Excel or PDF, with a SHA-256 fingerprint).

INSERT INTO "Permiso" ("PrmCod", "PrmDes", "PrmPan", "PrmCla", "PrmAlc", "PrmOrd", "PrmGrp", "PrmTot") VALUES
  ('auditoria.total',     'Control total de la auditoría (todas sus acciones)',                                'Auditoría', 'plataforma', 'interno', 94, 'auditoria', true),
  ('auditoria.seguridad', 'Ver la bitácora de seguridad (ingresos, intentos fallidos, bloqueos, claves y permisos)', 'Auditoría', 'plataforma', 'interno', 96, 'auditoria', false),
  ('auditoria.exportar',  'Exportar la auditoría a Excel o PDF (cada exportación queda registrada con su huella)', 'Auditoría', 'plataforma', 'interno', 97, 'auditoria', false);
UPDATE "Permiso" SET "PrmGrp" = 'auditoria', "PrmDes" = 'Ver la auditoría de cambios (quién cambió qué y cuándo)' WHERE "PrmCod" = 'auditoria.ver';

-- Quien hoy ve la auditoría (el Gerente) recibe el control total: ver, seguridad y exportar.
-- EN: Whoever views the audit today (the manager) gets full control: view, security and export.
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod")
SELECT rp."RolPrmRolNom", 'auditoria.total' FROM "RolPermiso" rp
WHERE rp."RolPrmPrmCod" = 'auditoria.ver' AND rp."RolPrmAct"
ON CONFLICT ("RolPrmRolNom", "RolPrmPrmCod") DO UPDATE SET "RolPrmAct" = true, "RolPrmActEn" = now() WHERE NOT "RolPermiso"."RolPrmAct";
