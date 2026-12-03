-- Crédito de las fotos de referencia (bancos de licencia libre: CC BY / CC BY-SA exigen mostrar autor y licencia).
-- Las fotos propias del vivero lo dejan vacío.
ALTER TABLE producto_foto
  ADD COLUMN credito     text CHECK (credito IS NULL OR length(credito) BETWEEN 3 AND 300),
  ADD COLUMN credito_url text CHECK (credito_url IS NULL OR credito_url ~ '^https://[^\s<>"]+$');
