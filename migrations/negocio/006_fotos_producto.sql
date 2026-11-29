-- Fase 4B: fotos de producto. Cada foto son DOS archivos (grande y miniatura) que reduce el navegador.
-- Como todo archivo, nunca se borran: se marcan como eliminados. La base asegura una sola foto principal por producto.

ALTER TABLE archivo DROP CONSTRAINT archivo_tipo_check;
ALTER TABLE archivo ADD CONSTRAINT archivo_tipo_check CHECK (tipo IN ('foto_perfil', 'foto_producto'));

CREATE TABLE producto_foto (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  producto_id   integer NOT NULL REFERENCES producto(id),
  grande_id     uuid NOT NULL UNIQUE REFERENCES archivo(id),
  mini_id       uuid NOT NULL UNIQUE REFERENCES archivo(id),
  ancho         integer NOT NULL CHECK (ancho BETWEEN 1 AND 1200),     -- de la versión grande
  alto          integer NOT NULL CHECK (alto BETWEEN 1 AND 1200),
  principal     boolean NOT NULL DEFAULT false,
  creado_por    uuid NOT NULL REFERENCES perfil(cuenta_id),
  creado_en     timestamptz NOT NULL DEFAULT now(),
  eliminado_en  timestamptz,
  eliminado_por uuid REFERENCES perfil(cuenta_id),
  CHECK (grande_id <> mini_id),
  CHECK (NOT (principal AND eliminado_en IS NOT NULL))                 -- una foto quitada no puede ser la principal
);
CREATE INDEX ix_producto_foto_producto ON producto_foto (producto_id) WHERE eliminado_en IS NULL;
CREATE UNIQUE INDEX ux_producto_foto_principal ON producto_foto (producto_id) WHERE principal;
