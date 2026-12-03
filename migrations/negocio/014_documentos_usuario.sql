-- Fase 4D: documentos de cada usuario (hoja de vida, documento de identidad, certificados, contrato…).
-- Son PRIVADOS: los ve su dueño y quien administra usuarios. Como todo archivo, no se borran: se marcan como quitados.
ALTER TABLE archivo DROP CONSTRAINT archivo_tipo_check;
ALTER TABLE archivo ADD CONSTRAINT archivo_tipo_check CHECK (tipo IN ('foto_perfil', 'foto_producto', 'documento_usuario'));

CREATE TABLE usuario_documento (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cuenta_id     uuid NOT NULL REFERENCES perfil(cuenta_id),                 -- de quién es el documento
  archivo_id    uuid NOT NULL UNIQUE REFERENCES archivo(id),
  tipo          text NOT NULL CHECK (tipo IN ('hoja_vida', 'identidad', 'certificado_estudio', 'certificado_laboral', 'contrato', 'otro')),
  titulo        text NOT NULL CHECK (length(titulo) BETWEEN 2 AND 80),
  creado_por    uuid NOT NULL REFERENCES perfil(cuenta_id),                 -- puede ser el dueño o el administrador
  creado_en     timestamptz NOT NULL DEFAULT now(),
  eliminado_en  timestamptz,
  eliminado_por uuid REFERENCES perfil(cuenta_id)
);
CREATE INDEX ix_usuario_documento ON usuario_documento (cuenta_id) WHERE eliminado_en IS NULL;
