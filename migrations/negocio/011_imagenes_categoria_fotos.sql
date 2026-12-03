-- Imágenes de categoría: fotos reales de licencia libre (public/img/cat-*.webp) en lugar de las ilustraciones SVG.
-- Los créditos se muestran en el pie del catálogo público. Solo cambia la imagen de respaldo, no las fotos de los productos.
UPDATE producto SET imagen_url = regexp_replace(imagen_url, '^/img/(cat-[a-z]+)\.svg$', '/img/\1.webp')
 WHERE imagen_url ~ '^/img/cat-[a-z]+\.svg$';
