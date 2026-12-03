-- Nueva categoría: Canastas (en general metálicas, con estopa de plástico o de coco).
-- Sus artículos se crean desde Inventario: canasta completa, canasta sola con cadena, cadena sola, estopa sola…
-- Para crearlos hace falta al menos un proveedor de esta categoría (Proveedores → Nuevo proveedor).
INSERT INTO categoria (nombre) SELECT 'Canastas' WHERE NOT EXISTS (SELECT 1 FROM categoria WHERE nombre = 'Canastas');
