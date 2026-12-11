-- Paso 6A.3: permisos por acción, un permiso general («control total») por pantalla y jerarquía opcional de roles.
-- Nada se borra: los permisos viejos quedan retirados (PrmAct = false) y sus asignaciones inactivas, con su historia.
-- EN: Step 6A.3: per-action permissions, one general («full control») permission per screen and optional role hierarchy.
-- EN: Nothing is deleted: old permissions become retired (PrmAct = false) and their grants inactive, history kept.

-- Jerarquía opcional: cualquier rol puede quedar sin padre; solo el Administrador nunca tiene uno.
-- EN: Optional hierarchy: any role may have no parent; only Administrador never has one.
ALTER TABLE "Rol" DROP CONSTRAINT "Rol_padre_check";
ALTER TABLE "Rol" ADD CONSTRAINT "Rol_admin_sin_padre_check" CHECK ("RolNom" <> 'administrador' OR "RolPadNom" IS NULL);

-- Permiso: grupo (pantalla con varias acciones), si es el general del grupo y si sigue vigente.
-- EN: Permission: group (screen with several actions), whether it is the group's general one and whether it is current.
ALTER TABLE "Permiso"
  ADD COLUMN "PrmGrp" text,
  ADD COLUMN "PrmTot" boolean NOT NULL DEFAULT false,
  ADD COLUMN "PrmAct" boolean NOT NULL DEFAULT true;
ALTER TABLE "Permiso" ADD CONSTRAINT "Permiso_total_check" CHECK (NOT "PrmTot" OR "PrmGrp" IS NOT NULL);

INSERT INTO "Permiso" ("PrmCod", "PrmDes", "PrmPan") SELECT c, '-', '-' FROM (VALUES
  ('inventario.total'), ('inventario.crear'), ('inventario.desactivar'), ('inventario.eliminar'),
  ('proveedores.total'), ('proveedores.crear'), ('proveedores.desactivar'),
  ('categorias.total'), ('categorias.ver'), ('categorias.crear'), ('categorias.editar'), ('categorias.desactivar'),
  ('plantillas.total'), ('plantillas.ver'), ('plantillas.crear'), ('plantillas.editar'), ('plantillas.desactivar'),
  ('usuarios.total'), ('usuarios.ver'), ('usuarios.crear'), ('usuarios.editar'), ('usuarios.desactivar'),
  ('usuarios.seguridad'), ('usuarios.eliminar'),
  ('roles.total'), ('roles.ver'), ('roles.crear'), ('roles.editar'), ('roles.desactivar'), ('roles.permisos'),
  ('repositorios.total'), ('repositorios.ver'), ('repositorios.crear'), ('repositorios.editar'), ('repositorios.eliminar')) AS v(c)
ON CONFLICT DO NOTHING;

UPDATE "Permiso" p SET "PrmDes" = v.des, "PrmPan" = v.pan, "PrmCla" = v.cla, "PrmAlc" = v.alc, "PrmOrd" = v.ord, "PrmGrp" = v.grp, "PrmTot" = v.tot
FROM (VALUES
  ('dashboard.ver',              'Ver la pantalla de inicio',                                         'Inicio',               'operacion',  'ambos',   10, NULL,           false),
  ('inventario.total',           'Control total del inventario (todas sus acciones)',                 'Inventario',           'operacion',  'interno', 20, 'inventario',   true),
  ('inventario.ver',             'Ver el inventario de productos',                                    'Inventario',           'operacion',  'interno', 21, 'inventario',   false),
  ('inventario.crear',           'Crear productos',                                                   'Inventario',           'operacion',  'interno', 22, 'inventario',   false),
  ('inventario.editar',          'Editar productos, ajustar su stock y manejar sus fotos',            'Inventario',           'operacion',  'interno', 23, 'inventario',   false),
  ('inventario.desactivar',      'Desactivar y activar productos',                                    'Inventario',           'operacion',  'interno', 24, 'inventario',   false),
  ('inventario.eliminar',        'Eliminar fotos de productos',                                       'Inventario',           'operacion',  'interno', 25, 'inventario',   false),
  ('proveedores.total',          'Control total de proveedores (todas sus acciones)',                 'Proveedores',          'operacion',  'interno', 30, 'proveedores',  true),
  ('proveedores.ver',            'Ver los proveedores, su ficha y su catálogo',                       'Proveedores',          'operacion',  'interno', 31, 'proveedores',  false),
  ('proveedores.crear',          'Crear proveedores',                                                 'Proveedores',          'operacion',  'interno', 32, 'proveedores',  false),
  ('proveedores.editar',         'Editar proveedores, su logo y los artículos de su catálogo',        'Proveedores',          'operacion',  'interno', 33, 'proveedores',  false),
  ('proveedores.desactivar',     'Desactivar y activar proveedores',                                  'Proveedores',          'operacion',  'interno', 34, 'proveedores',  false),
  ('proveedores.calificaciones', 'Ver las calificaciones y los mejores proveedores',                  'Proveedores',          'operacion',  'interno', 35, 'proveedores',  false),
  ('contactos.anular',           'Anular cualquier registro del historial de contacto',               'Proveedores',          'operacion',  'interno', 36, 'proveedores',  false),
  ('ordenes.ver',                'Ver las órdenes de compra',                                         'Órdenes de compra',    'operacion',  'interno', 40, NULL,           false),
  ('recepcion.ver',              'Recibir los pedidos que llegan',                                    'Recepción de pedidos', 'operacion',  'interno', 45, NULL,           false),
  ('categorias.total',           'Control total de categorías (todas sus acciones)',                  'Categorías',           'operacion',  'interno', 50, 'categorias',   true),
  ('categorias.ver',             'Ver la pantalla de categorías (también las desactivadas)',          'Categorías',           'operacion',  'interno', 51, 'categorias',   false),
  ('categorias.crear',           'Crear categorías',                                                  'Categorías',           'operacion',  'interno', 52, 'categorias',   false),
  ('categorias.editar',          'Editar categorías, su imagen y sus características',                'Categorías',           'operacion',  'interno', 53, 'categorias',   false),
  ('categorias.desactivar',      'Desactivar y activar categorías',                                   'Categorías',           'operacion',  'interno', 54, 'categorias',   false),
  ('plantillas.total',           'Control total de los mensajes de WhatsApp (todas sus acciones)',    'Mensajes de WhatsApp', 'operacion',  'interno', 55, 'plantillas',   true),
  ('plantillas.ver',             'Ver la pantalla de mensajes de WhatsApp (también los desactivados)', 'Mensajes de WhatsApp', 'operacion', 'interno', 56, 'plantillas',   false),
  ('plantillas.crear',           'Crear mensajes de WhatsApp',                                        'Mensajes de WhatsApp', 'operacion',  'interno', 57, 'plantillas',   false),
  ('plantillas.editar',          'Editar mensajes de WhatsApp',                                       'Mensajes de WhatsApp', 'operacion',  'interno', 58, 'plantillas',   false),
  ('plantillas.desactivar',      'Desactivar y activar mensajes de WhatsApp',                         'Mensajes de WhatsApp', 'operacion',  'interno', 59, 'plantillas',   false),
  ('usuarios.total',             'Control total de usuarios (todas sus acciones)',                    'Usuarios',             'plataforma', 'interno', 60, 'usuarios',     true),
  ('usuarios.ver',               'Ver los usuarios, su foto y sus documentos',                        'Usuarios',             'plataforma', 'interno', 61, 'usuarios',     false),
  ('usuarios.crear',             'Crear usuarios',                                                    'Usuarios',             'plataforma', 'interno', 62, 'usuarios',     false),
  ('usuarios.editar',            'Editar usuarios (datos, rol, empresa y personal) y subirles documentos', 'Usuarios',        'plataforma', 'interno', 63, 'usuarios',     false),
  ('usuarios.desactivar',        'Desactivar y activar usuarios',                                     'Usuarios',             'plataforma', 'interno', 64, 'usuarios',     false),
  ('usuarios.seguridad',         'Restablecer la contraseña y desbloquear cuentas',                   'Usuarios',             'plataforma', 'interno', 65, 'usuarios',     false),
  ('usuarios.eliminar',          'Eliminar documentos de otros usuarios',                             'Usuarios',             'plataforma', 'interno', 66, 'usuarios',     false),
  ('roles.total',                'Control total de roles y permisos (todas sus acciones)',            'Roles y permisos',     'plataforma', 'interno', 70, 'roles',        true),
  ('roles.ver',                  'Ver los roles y sus permisos',                                      'Roles y permisos',     'plataforma', 'interno', 71, 'roles',        false),
  ('roles.crear',                'Crear roles',                                                       'Roles y permisos',     'plataforma', 'interno', 72, 'roles',        false),
  ('roles.editar',               'Editar roles (nombre, descripción, tipo y rol padre)',              'Roles y permisos',     'plataforma', 'interno', 73, 'roles',        false),
  ('roles.desactivar',           'Desactivar y activar roles',                                        'Roles y permisos',     'plataforma', 'interno', 74, 'roles',        false),
  ('roles.permisos',             'Agregar y quitar permisos a los roles',                             'Roles y permisos',     'plataforma', 'interno', 75, 'roles',        false),
  ('parametros.admin',           'Administrar los parámetros del sistema',                            'Parámetros',           'plataforma', 'interno', 80, NULL,           false),
  ('repositorios.total',         'Control total de repositorios (todas sus acciones)',                'Repositorios',         'plataforma', 'interno', 85, 'repositorios', true),
  ('repositorios.ver',           'Ver los repositorios de archivos',                                  'Repositorios',         'plataforma', 'interno', 86, 'repositorios', false),
  ('repositorios.crear',         'Crear repositorios',                                                'Repositorios',         'plataforma', 'interno', 87, 'repositorios', false),
  ('repositorios.editar',        'Editar y probar repositorios',                                      'Repositorios',         'plataforma', 'interno', 88, 'repositorios', false),
  ('repositorios.eliminar',      'Eliminar y restaurar repositorios',                                 'Repositorios',         'plataforma', 'interno', 89, 'repositorios', false),
  ('auditoria.ver',              'Ver la auditoría (quién cambió qué y cuándo)',                      'Auditoría',            'plataforma', 'interno', 95, NULL,           false),
  ('proveedor.editar_propio',    'Actualizar los datos de contacto de su propia empresa',             'Mi empresa',           'operacion',  'portal', 100, NULL,           false),
  ('proveedor.cambiar_contacto', 'Que el titular de la empresa cambie a su personal',                 'Mi empresa',           'operacion',  'portal', 101, NULL,           false),
  ('proveedor.catalogo',         'Manejar el catálogo de su empresa (sus artículos y precios)',       'Mis artículos',        'operacion',  'portal', 105, NULL,           false)
) AS v(cod, des, pan, cla, alc, ord, grp, tot)
WHERE p."PrmCod" = v.cod;

-- Permisos que se reemplazan por los de cada acción: quedan retirados, no se borran.
-- EN: Permissions replaced by per-action ones: retired, never deleted.
UPDATE "Permiso" SET "PrmAct" = false
WHERE "PrmCod" IN ('categorias.admin', 'plantillas.admin', 'usuarios.admin', 'permisos.admin', 'repositorios.admin');

-- Paso de las asignaciones: quien tenía un permiso viejo recibe cada acción que ese permiso cubría (nadie gana ni pierde).
-- EN: Grant migration: whoever held an old permission gets each action it covered (nobody gains or loses access).
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod")
SELECT DISTINCT rp."RolPrmRolNom", m.nuevo
FROM "RolPermiso" rp JOIN (VALUES
  ('inventario.editar', 'inventario.crear'), ('inventario.editar', 'inventario.desactivar'), ('inventario.editar', 'inventario.eliminar'),
  ('proveedores.editar', 'proveedores.crear'), ('proveedores.editar', 'proveedores.desactivar'),
  ('categorias.admin', 'categorias.ver'), ('categorias.admin', 'categorias.crear'), ('categorias.admin', 'categorias.editar'), ('categorias.admin', 'categorias.desactivar'),
  ('plantillas.admin', 'plantillas.ver'), ('plantillas.admin', 'plantillas.crear'), ('plantillas.admin', 'plantillas.editar'), ('plantillas.admin', 'plantillas.desactivar'),
  ('usuarios.admin', 'usuarios.ver'), ('usuarios.admin', 'usuarios.crear'), ('usuarios.admin', 'usuarios.editar'), ('usuarios.admin', 'usuarios.desactivar'),
  ('usuarios.admin', 'usuarios.seguridad'), ('usuarios.admin', 'usuarios.eliminar'), ('usuarios.admin', 'roles.ver'),
  ('permisos.admin', 'roles.ver'), ('permisos.admin', 'roles.crear'), ('permisos.admin', 'roles.editar'), ('permisos.admin', 'roles.desactivar'), ('permisos.admin', 'roles.permisos'),
  ('repositorios.admin', 'repositorios.ver'), ('repositorios.admin', 'repositorios.crear'), ('repositorios.admin', 'repositorios.editar'), ('repositorios.admin', 'repositorios.eliminar')
) AS m(viejo, nuevo) ON m.viejo = rp."RolPrmPrmCod"
WHERE rp."RolPrmAct"
ON CONFLICT ("RolPrmRolNom", "RolPrmPrmCod") DO UPDATE SET "RolPrmAct" = true, "RolPrmActEn" = now() WHERE NOT "RolPermiso"."RolPrmAct";

UPDATE "RolPermiso" rp SET "RolPrmAct" = false, "RolPrmActEn" = now()
FROM "Permiso" p WHERE p."PrmCod" = rp."RolPrmPrmCod" AND NOT p."PrmAct" AND rp."RolPrmAct";

-- Quien quedó con todas las acciones de una pantalla pasa al permiso general; las acciones sueltas quedan inactivas.
-- EN: Whoever ended up with every action of a screen moves to the general permission; the single actions become inactive.
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod")
SELECT rp."RolPrmRolNom", t."PrmCod"
FROM "RolPermiso" rp JOIN "Permiso" p ON p."PrmCod" = rp."RolPrmPrmCod" AND p."PrmAct" AND NOT p."PrmTot" AND p."PrmGrp" IS NOT NULL
JOIN "Permiso" t ON t."PrmGrp" = p."PrmGrp" AND t."PrmTot"
WHERE rp."RolPrmAct"
GROUP BY rp."RolPrmRolNom", t."PrmCod", p."PrmGrp"
HAVING COUNT(*) = (SELECT COUNT(*) FROM "Permiso" x WHERE x."PrmGrp" = p."PrmGrp" AND x."PrmAct" AND NOT x."PrmTot")
ON CONFLICT ("RolPrmRolNom", "RolPrmPrmCod") DO UPDATE SET "RolPrmAct" = true, "RolPrmActEn" = now() WHERE NOT "RolPermiso"."RolPrmAct";

UPDATE "RolPermiso" rp SET "RolPrmAct" = false, "RolPrmActEn" = now()
FROM "Permiso" p
WHERE p."PrmCod" = rp."RolPrmPrmCod" AND rp."RolPrmAct" AND NOT p."PrmTot" AND p."PrmGrp" IS NOT NULL
  AND EXISTS (SELECT 1 FROM "RolPermiso" r2 JOIN "Permiso" t ON t."PrmCod" = r2."RolPrmPrmCod"
    WHERE r2."RolPrmRolNom" = rp."RolPrmRolNom" AND r2."RolPrmAct" AND t."PrmTot" AND t."PrmGrp" = p."PrmGrp");
