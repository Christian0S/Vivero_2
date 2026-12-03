-- Fase 4C: categorías administrables y características por categoría.
-- Una categoría no se borra: se desactiva (sus productos la referencian). Su imagen genérica vive ahora en la categoría.
ALTER TABLE categoria
  ADD COLUMN descripcion    text CHECK (descripcion IS NULL OR length(descripcion) <= 300),
  ADD COLUMN imagen_url     text,
  ADD COLUMN activo         boolean NOT NULL DEFAULT true,
  ADD COLUMN actualizado_en timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN actualizado_por uuid;   -- sin FK a propósito (como parametro): los perfiles se pueden reiniciar sin tocar las categorías
-- Las categorías base existen siempre (en una instalación nueva también)
INSERT INTO categoria (nombre) SELECT n FROM unnest(ARRAY['Plantas', 'Materas', 'Abonos-Tierra', 'Artesanías', 'Canastas']) AS n
 WHERE NOT EXISTS (SELECT 1 FROM categoria WHERE nombre = n);
UPDATE categoria SET imagen_url = '/img/cat-' || CASE nombre WHEN 'Plantas' THEN 'plantas' WHEN 'Materas' THEN 'materas'
  WHEN 'Abonos-Tierra' THEN 'abonos' WHEN 'Artesanías' THEN 'artesanias' WHEN 'Canastas' THEN 'canastas' END || '.webp'
 WHERE nombre IN ('Plantas', 'Materas', 'Abonos-Tierra', 'Artesanías', 'Canastas');
UPDATE categoria SET descripcion = CASE nombre
  WHEN 'Plantas' THEN 'Plantas ornamentales, de interior y exterior, aromáticas y bonsáis.'
  WHEN 'Materas' THEN 'Materas de barro, cerámica y arcilla para interior y exterior.'
  WHEN 'Abonos-Tierra' THEN 'Abonos, fertilizantes, compost, sustratos y tierras.'
  WHEN 'Artesanías' THEN 'Piezas artesanales de barro y cerámica para decorar.'
  WHEN 'Canastas' THEN 'Canastas colgantes metálicas con estopa de plástico o de coco, cadenas y repuestos.' END
 WHERE descripcion IS NULL;
CREATE UNIQUE INDEX ux_categoria_nombre ON categoria (lower(nombre));

-- Características que el administrador define para cada categoría (altura, luz, material…)
CREATE TABLE caracteristica (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  categoria_id integer NOT NULL REFERENCES categoria(id),
  nombre       text NOT NULL CHECK (length(nombre) BETWEEN 2 AND 60),
  tipo         text NOT NULL CHECK (tipo IN ('texto', 'numero', 'opciones', 'si_no')),
  unidad       text CHECK (unidad IS NULL OR length(unidad) <= 12),                 -- cm, kg, L…
  opciones     text[] CHECK (opciones IS NULL OR cardinality(opciones) BETWEEN 2 AND 20),
  orden        integer NOT NULL DEFAULT 0,
  publico      boolean NOT NULL DEFAULT true,                                       -- se muestra en el catálogo
  activo       boolean NOT NULL DEFAULT true,
  creado_en    timestamptz NOT NULL DEFAULT now(),
  CHECK ((tipo = 'opciones') = (opciones IS NOT NULL))
);
CREATE UNIQUE INDEX ux_caracteristica_nombre ON caracteristica (categoria_id, lower(nombre));

-- Valor de cada característica en cada producto (siempre texto validado según el tipo)
CREATE TABLE producto_caracteristica (
  producto_id       integer NOT NULL REFERENCES producto(id),
  caracteristica_id integer NOT NULL REFERENCES caracteristica(id),
  valor             text NOT NULL CHECK (length(valor) BETWEEN 1 AND 120),
  PRIMARY KEY (producto_id, caracteristica_id)
);

-- Características iniciales sugeridas (se pueden editar, desactivar o ampliar desde Categorías)
INSERT INTO caracteristica (categoria_id, nombre, tipo, unidad, opciones, orden)
SELECT c.id, x.nombre, x.tipo, x.unidad, x.opciones, x.orden
  FROM categoria c JOIN (VALUES
    ('Plantas', 'Luz', 'opciones', NULL, ARRAY['Sol directo', 'Semisombra', 'Sombra', 'Luz indirecta'], 1),
    ('Plantas', 'Riego', 'opciones', NULL, ARRAY['Frecuente', 'Moderado', 'Escaso'], 2),
    ('Plantas', 'Ubicación', 'opciones', NULL, ARRAY['Interior', 'Exterior', 'Interior y exterior'], 3),
    ('Plantas', 'Altura aproximada', 'numero', 'cm', NULL::text[], 4),
    ('Materas', 'Material', 'opciones', NULL, ARRAY['Barro', 'Cerámica', 'Arcilla', 'Otro'], 1),
    ('Materas', 'Diámetro', 'numero', 'cm', NULL, 2),
    ('Materas', 'Altura', 'numero', 'cm', NULL, 3),
    ('Materas', 'Tiene drenaje', 'si_no', NULL, NULL, 4),
    ('Abonos-Tierra', 'Presentación', 'numero', 'kg', NULL, 1),
    ('Abonos-Tierra', 'Origen', 'opciones', NULL, ARRAY['Orgánico', 'Mineral', 'Mixto'], 2),
    ('Abonos-Tierra', 'Uso recomendado', 'texto', NULL, NULL, 3),
    ('Artesanías', 'Material', 'opciones', NULL, ARRAY['Barro', 'Cerámica', 'Arcilla', 'Otro'], 1),
    ('Artesanías', 'Medidas', 'texto', NULL, NULL, 2),
    ('Canastas', 'Tipo de artículo', 'opciones', NULL, ARRAY['Canasta completa', 'Canasta sola con cadena', 'Cadena sola', 'Estopa sola'], 1),
    ('Canastas', 'Estopa', 'opciones', NULL, ARRAY['Plástico', 'Coco', 'Sin estopa'], 2),
    ('Canastas', 'Diámetro', 'numero', 'cm', NULL, 3)
  ) AS x(categoria, nombre, tipo, unidad, opciones, orden) ON x.categoria = c.nombre;
