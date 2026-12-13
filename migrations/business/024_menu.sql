-- Paso 6E: menú configurable. El administrador organiza el menú: crea, renombra, ordena y desactiva grupos, y decide
-- en qué grupo y en qué orden va cada pantalla. Las pantallas (nombre, ícono y permiso) siguen definidas en el código
-- (shared/screens.js); aquí solo se guarda dónde va cada una. Nada se borra: un grupo se desactiva.
-- EN: Step 6E: configurable menu. Admins create, rename, order and deactivate groups and place each screen. Screens
-- (name, icon, permission) stay defined in code; only their placement is stored here. Groups are deactivated, never deleted.

CREATE TABLE "MenuGrupo" (
  "MenGruId"     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Clave de los grupos iniciales: una pantalla nueva del código llega sola a su grupo. | EN: Key of the initial groups.
  "MenGruCla"    text UNIQUE CONSTRAINT "MenuGrupo_clave_check" CHECK ("MenGruCla" ~ '^[a-z][a-z0-9_]{1,19}$'),
  "MenGruNom"    text NOT NULL CONSTRAINT "MenuGrupo_nombre_check" CHECK (length(btrim("MenGruNom")) BETWEEN 2 AND 40),
  "MenGruOrd"    integer NOT NULL,
  "MenGruAct"    boolean NOT NULL DEFAULT true,
  "MenGruCreEn"  timestamptz NOT NULL DEFAULT now(),
  "MenGruCrePor" uuid,
  "MenGruActEn"  timestamptz NOT NULL DEFAULT now(),
  "MenGruActPor" uuid
);
-- El nombre no se repite (sin importar mayúsculas), tampoco entre los inactivos. | EN: Unique name, inactive included.
CREATE UNIQUE INDEX "MenuGrupo_nombre_unico" ON "MenuGrupo" (lower(btrim("MenGruNom")));

-- Dónde va cada pantalla: su grupo (vacío = arriba, sin grupo, como «Inicio») y su orden.
-- EN: Where each screen goes: its group (null = top, no group, like «Inicio») and its order.
CREATE TABLE "MenuPantalla" (
  "MenPanRut"    text PRIMARY KEY CONSTRAINT "MenuPantalla_ruta_check" CHECK ("MenPanRut" ~ '^[a-z][a-z0-9-]{1,39}$'),
  "MenPanGruId"  integer REFERENCES "MenuGrupo"("MenGruId"),
  "MenPanOrd"    integer NOT NULL,
  "MenPanActEn"  timestamptz NOT NULL DEFAULT now(),
  "MenPanActPor" uuid
);
CREATE INDEX "MenuPantalla_grupo" ON "MenuPantalla" ("MenPanGruId");

-- Nace con el menú de hoy. | EN: Starts with today's menu.
INSERT INTO "MenuGrupo" ("MenGruCla", "MenGruNom", "MenGruOrd") VALUES
  ('op', 'Operación', 1), ('personal', 'Personal', 2), ('config', 'Configuración', 3), ('control', 'Control', 4), ('empresa', 'Mi empresa', 5);
INSERT INTO "MenuPantalla" ("MenPanRut", "MenPanGruId", "MenPanOrd")
SELECT p.ruta, g."MenGruId", p.orden FROM (VALUES
  ('dashboard', NULL, 1),
  ('inventario', 'op', 1), ('proveedores', 'op', 2), ('ordenes', 'op', 3), ('recepcion', 'op', 4),
  ('usuarios', 'personal', 1),
  ('categorias', 'config', 1), ('plantillas', 'config', 2), ('empresa', 'config', 3), ('unidades', 'config', 4), ('correo', 'config', 5),
  ('parametros', 'config', 6), ('roles', 'config', 7), ('repositorios', 'config', 8), ('menu', 'config', 9),
  ('auditoria', 'control', 1),
  ('mi-empresa', 'empresa', 1), ('mis-articulos', 'empresa', 2), ('perfil', 'empresa', 3), ('pedidos', 'empresa', 4), ('cotizaciones', 'empresa', 5)
) AS p(ruta, clave, orden) LEFT JOIN "MenuGrupo" g ON g."MenGruCla" = p.clave;
