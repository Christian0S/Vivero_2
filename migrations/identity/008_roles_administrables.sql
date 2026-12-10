-- Paso 6A.1: roles y permisos administrables. Nada se borra: un rol se desactiva y un permiso quitado queda inactivo.
-- EN: Step 6A.1: manageable roles and permissions. Nothing is deleted: roles are deactivated, removed grants stay inactive.

-- Rol: el identificador interno (RolNom) es fijo; el nombre visible (RolEti) se puede cambiar.
-- EN: Role: the internal id (RolNom) is fixed; the visible name (RolEti) can change.
ALTER TABLE "Rol"
  ADD COLUMN "RolEti" text,
  ADD COLUMN "RolPadNom" text REFERENCES "Rol"("RolNom"),
  ADD COLUMN "RolExt" boolean NOT NULL DEFAULT false,
  ADD COLUMN "RolBas" boolean NOT NULL DEFAULT false,
  ADD COLUMN "RolAct" boolean NOT NULL DEFAULT true,
  ADD COLUMN "RolCreEn" timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN "RolCrePor" uuid,
  ADD COLUMN "RolActEn" timestamptz,
  ADD COLUMN "RolActPor" uuid;

-- Externo: rol de base que agrupa a los roles externos (no se asigna a cuentas).
-- EN: Externo: base role grouping the external roles (never assigned to accounts).
INSERT INTO "Rol" ("RolNom", "RolDes") VALUES ('externo', 'Agrupa a los roles externos (portal de proveedores)');

UPDATE "Rol" SET "RolBas" = true, "RolEti" = CASE "RolNom"
  WHEN 'administrador' THEN 'Administrador' WHEN 'gerente' THEN 'Gerente' WHEN 'empleado' THEN 'Empleado'
  WHEN 'externo' THEN 'Externo' WHEN 'proveedor' THEN 'Proveedor' END;
UPDATE "Rol" SET "RolPadNom" = 'administrador' WHERE "RolNom" = 'gerente';
UPDATE "Rol" SET "RolPadNom" = 'gerente' WHERE "RolNom" = 'empleado';
UPDATE "Rol" SET "RolPadNom" = 'externo', "RolExt" = true WHERE "RolNom" = 'proveedor';
UPDATE "Rol" SET "RolExt" = true WHERE "RolNom" = 'externo';
-- Si la base tuviera otros roles, toman su identificador como nombre y quedan bajo el Gerente.
-- EN: Any other role takes its id as name and hangs under Gerente.
UPDATE "Rol" SET "RolEti" = initcap("RolNom"), "RolPadNom" = 'gerente' WHERE "RolEti" IS NULL;

ALTER TABLE "Rol" ALTER COLUMN "RolEti" SET NOT NULL;
CREATE UNIQUE INDEX "Rol_etiqueta_unica" ON "Rol" (lower("RolEti"));
ALTER TABLE "Rol" ADD CONSTRAINT "Rol_identificador_check" CHECK ("RolNom" ~ '^[a-z][a-z0-9_]{1,39}$');
ALTER TABLE "Rol" ADD CONSTRAINT "Rol_padre_check" CHECK (("RolPadNom" IS NULL) = ("RolNom" IN ('administrador', 'externo')));
ALTER TABLE "Rol" ADD CONSTRAINT "Rol_base_activo_check" CHECK ("RolAct" OR NOT "RolBas");

-- Permiso: pantalla a la que pertenece, clase (plataforma u operación; la usa la 6B) y alcance (interno, portal o ambos).
-- EN: Permission: screen it belongs to, class (platform or operation; used by 6B) and scope (internal, portal or both).
ALTER TABLE "Permiso"
  ADD COLUMN "PrmPan" text,
  ADD COLUMN "PrmCla" text NOT NULL DEFAULT 'operacion' CHECK ("PrmCla" IN ('plataforma', 'operacion')),
  ADD COLUMN "PrmAlc" text NOT NULL DEFAULT 'interno' CHECK ("PrmAlc" IN ('interno', 'portal', 'ambos')),
  ADD COLUMN "PrmOrd" integer NOT NULL DEFAULT 999;

-- Permisos de pantallas que llegan después (hoy salen como «pronto» en el menú).
-- EN: Permissions for screens that come later (shown as «soon» in the menu today).
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES
  ('proveedores.calificaciones', 'Ver las calificaciones y los mejores proveedores'),
  ('ordenes.ver', 'Ver las órdenes de compra'),
  ('recepcion.ver', 'Recibir los pedidos que llegan'),
  ('auditoria.ver', 'Ver la auditoría (quién cambió qué y cuándo)')
ON CONFLICT DO NOTHING;

UPDATE "Permiso" p SET "PrmPan" = v.pan, "PrmCla" = v.cla, "PrmAlc" = v.alc, "PrmOrd" = v.ord, "PrmDes" = COALESCE(v.des, p."PrmDes")
FROM (VALUES
  ('dashboard.ver',              'Inicio',               'operacion',  'ambos',   10, 'Ver la pantalla de inicio'),
  ('inventario.ver',             'Inventario',           'operacion',  'interno', 20, 'Ver el inventario de productos'),
  ('inventario.editar',          'Inventario',           'operacion',  'interno', 21, 'Crear y editar productos, y ajustar su stock'),
  ('proveedores.ver',            'Proveedores',          'operacion',  'interno', 30, 'Ver la lista de proveedores'),
  ('proveedores.editar',         'Proveedores',          'operacion',  'interno', 31, 'Crear y editar proveedores'),
  ('proveedores.calificaciones', 'Proveedores',          'operacion',  'interno', 32, NULL),
  ('contactos.anular',           'Proveedores',          'operacion',  'interno', 33, NULL),
  ('ordenes.ver',                'Órdenes de compra',    'operacion',  'interno', 40, NULL),
  ('recepcion.ver',              'Recepción de pedidos', 'operacion',  'interno', 45, NULL),
  ('categorias.admin',           'Categorías',           'operacion',  'interno', 50, NULL),
  ('plantillas.admin',           'Mensajes de WhatsApp', 'operacion',  'interno', 55, NULL),
  ('usuarios.admin',             'Usuarios',             'plataforma', 'interno', 60, NULL),
  ('permisos.admin',             'Roles y permisos',     'plataforma', 'interno', 65, 'Administrar roles y permisos (crear, editar y desactivar roles, y asignar permisos)'),
  ('parametros.admin',           'Parámetros',           'plataforma', 'interno', 70, NULL),
  ('repositorios.admin',         'Repositorios',         'plataforma', 'interno', 75, NULL),
  ('auditoria.ver',              'Auditoría',            'plataforma', 'interno', 80, NULL),
  ('proveedor.editar_propio',    'Mi empresa',           'operacion',  'portal',  90, 'Actualizar los datos de contacto de su propia empresa'),
  ('proveedor.cambiar_contacto', 'Mi empresa',           'operacion',  'portal',  91, 'Que el titular de la empresa cambie a su personal'),
  ('proveedor.catalogo',         'Mis artículos',        'operacion',  'portal',  95, 'Manejar el catálogo de su empresa (sus artículos y precios)')
) AS v(cod, pan, cla, alc, ord, des)
WHERE p."PrmCod" = v.cod;
UPDATE "Permiso" SET "PrmPan" = 'Otros' WHERE "PrmPan" IS NULL;
ALTER TABLE "Permiso" ALTER COLUMN "PrmPan" SET NOT NULL;

-- RolPermiso: quitar un permiso lo deja inactivo (con quién y cuándo); volver a darlo lo reactiva.
-- EN: RolPermiso: removing a grant makes it inactive (who and when); granting it again reactivates it.
ALTER TABLE "RolPermiso"
  ADD COLUMN "RolPrmAct" boolean NOT NULL DEFAULT true,
  ADD COLUMN "RolPrmCreEn" timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN "RolPrmCrePor" uuid,
  ADD COLUMN "RolPrmActEn" timestamptz,
  ADD COLUMN "RolPrmActPor" uuid;

-- Los permisos de las pantallas nuevas, con los mismos roles que hoy las ven en el menú.
-- EN: Permissions for the new screens, with the same roles that see them in the menu today.
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES
  ('gerente', 'proveedores.calificaciones'), ('gerente', 'ordenes.ver'), ('gerente', 'auditoria.ver'), ('empleado', 'recepcion.ver')
ON CONFLICT DO NOTHING;

-- Un rol externo solo tiene permisos del portal, y uno interno solo del apartado principal: lo que no cumpla queda inactivo.
-- EN: External roles only hold portal permissions, internal ones only main-app ones: anything else becomes inactive.
UPDATE "RolPermiso" rp SET "RolPrmAct" = false, "RolPrmActEn" = now()
FROM "Rol" r, "Permiso" p
WHERE r."RolNom" = rp."RolPrmRolNom" AND p."PrmCod" = rp."RolPrmPrmCod" AND rp."RolPrmAct" AND r."RolNom" <> 'administrador'
  AND ((r."RolExt" AND p."PrmAlc" = 'interno') OR (NOT r."RolExt" AND p."PrmAlc" = 'portal'));

-- Bitácora: eventos de roles.
-- EN: Security log: role events.
ALTER TABLE "BitacoraSeguridad" DROP CONSTRAINT "BitacoraSeguridad_tipo_check";
ALTER TABLE "BitacoraSeguridad" ADD CONSTRAINT "BitacoraSeguridad_tipo_check" CHECK ("BitSegTip" = ANY (ARRAY[
  'login_ok', 'login_fallido', 'bloqueo', 'logout', 'refresh', 'refresh_reutilizado', 'clave_cambiada', 'cuenta_creada',
  'cuenta_modificada', 'clave_restablecida', 'permisos_modificados', 'desbloqueo', 'correo_prueba', 'contacto_cambiado',
  'rol_creado', 'rol_modificado', 'rol_desactivado', 'rol_activado']::text[]));
