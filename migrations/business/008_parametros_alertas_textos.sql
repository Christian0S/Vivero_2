-- Paso 5A.5B (ajuste): etiquetas cortas en «Alertas»; la explicación pasa a la ayuda debajo del campo,
-- así las etiquetas ocupan una línea y los campos quedan alineados.
UPDATE "Parametro" AS p SET "ParDes" = v.descripcion, "ParAyu" = v.ayuda
FROM (VALUES
  ('alertas.dias_entrega_sin_confirmar', 'Días para alertar una entrega', 'Si una entrega pasa estos días sin confirmarse, se genera una alerta.'),
  ('alertas.meses_proveedor_inactivo',   'Meses para proveedor inactivo', 'Un proveedor sin pedidos durante estos meses se marca como inactivo.')
) AS v(clave, descripcion, ayuda)
WHERE p."ParCla" = v.clave;
