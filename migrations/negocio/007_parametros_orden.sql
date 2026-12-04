-- Paso 5A.5B: pantalla de Parámetros ordenada y más amigable.
-- El orden y los grupos los decide la base (no el código): «ParOrd» ordena los parámetros, y los grupos aparecen
-- en el orden de su primer parámetro. «ParAyu» es la ayuda o el ejemplo que va debajo del campo (la etiqueta queda corta).
ALTER TABLE "Parametro" ADD COLUMN "ParOrd" integer NOT NULL DEFAULT 1000;
ALTER TABLE "Parametro" ADD COLUMN "ParAyu" text;
ALTER TABLE "Parametro" ADD CONSTRAINT "Parametro_ayuda_check" CHECK ("ParAyu" IS NULL OR length("ParAyu") <= 160);

UPDATE "Parametro" AS p SET "ParGru" = v.grupo, "ParOrd" = v.orden, "ParDes" = v.descripcion, "ParAyu" = v.ayuda
FROM (VALUES
  ('empresa.nombre',                     'Datos del vivero', 10,  'Nombre del vivero',              'Aparece en el catálogo y en los mensajes a los clientes.'),
  ('empresa.nit',                        'Datos del vivero', 20,  'NIT o documento',                'Uso interno: no se muestra en el catálogo.'),
  ('empresa.whatsapp',                   'Contacto',         110, 'WhatsApp',                       'Con indicativo, ej. +57 300 123 4567. Los clientes escriben aquí desde el catálogo.'),
  ('empresa.telefono',                   'Contacto',         120, 'Teléfono',                       'Ej. 607 123 4567.'),
  ('empresa.correo',                     'Contacto',         130, 'Correo',                         'Ej. contacto@vivero.com.'),
  ('empresa.direccion',                  'Contacto',         140, 'Dirección',                      'Se usa para el botón «Cómo llegar» del catálogo.'),
  ('empresa.ciudad',                     'Contacto',         150, 'Ciudad o municipio',             NULL),
  ('empresa.horario',                    'Contacto',         160, 'Horario de atención',            'Ej. Lunes a sábado, 7:00 a. m. a 12:00 m. y 1:00 p. m. a 5:00 p. m.'),
  ('empresa.presentacion',               'Catálogo',         210, 'Presentación del catálogo',      'Texto bajo el título del catálogo. Hasta 300 caracteres; si queda vacío, no se muestra.'),
  ('redes.instagram',                    'Redes sociales',   310, 'Instagram',                      'Enlace del perfil. Si queda vacío, no se muestra.'),
  ('redes.facebook',                     'Redes sociales',   320, 'Facebook',                       'Enlace de la página. Si queda vacío, no se muestra.'),
  ('redes.tiktok',                       'Redes sociales',   330, 'TikTok',                         'Enlace del perfil. Si queda vacío, no se muestra.'),
  ('inventario.iva_por_defecto',         'Inventario',       410, 'IVA por defecto (%)',            'Se propone al crear un producto.'),
  ('inventario.stock_minimo_por_defecto','Inventario',       420, 'Mínimo de unidades por defecto', 'Se propone al crear un producto; por debajo de él, avisa que hay pocas unidades.'),
  ('pedidos.prefijo',                    'Pedidos',          510, 'Prefijo del número de pedido',   'Ej. PED. Se usará para numerar los pedidos.'),
  ('alertas.dias_entrega_sin_confirmar', 'Alertas',          610, 'Días para alertar una entrega sin confirmar', NULL),
  ('alertas.meses_proveedor_inactivo',   'Alertas',          620, 'Meses sin pedidos para marcar un proveedor como inactivo', NULL)
) AS v(clave, grupo, orden, descripcion, ayuda)
WHERE p."ParCla" = v.clave;
