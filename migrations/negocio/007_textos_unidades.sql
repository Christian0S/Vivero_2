-- Textos en español claro: "unidades" en lugar de "stock" en lo que ve el usuario (las columnas internas no cambian).
UPDATE parametro SET descripcion = 'Mínimo de unidades por defecto para productos nuevos'
 WHERE clave = 'inventario.stock_minimo_por_defecto';
