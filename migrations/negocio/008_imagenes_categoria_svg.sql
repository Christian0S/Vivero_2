-- Imágenes genéricas de categoría renovadas: ilustraciones SVG propias (public/img/cat-*.svg) en lugar de las fotos .webp.
-- Solo cambia la imagen de respaldo; las fotos reales de los productos no se tocan.
UPDATE producto SET imagen_url = regexp_replace(imagen_url, '^/img/(cat-[a-z]+)\.webp$', '/img/\1.svg')
 WHERE imagen_url ~ '^/img/cat-[a-z]+\.webp$';
