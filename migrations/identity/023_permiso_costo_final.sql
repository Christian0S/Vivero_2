-- Costo final de un pedido recibido: permiso nuevo del grupo «Órdenes de compra». Lo tiene quien tenga el control
-- total de las órdenes (como el gerente) y el administrador, que tiene todos.
-- EN: Final cost of a received order: new permission in the purchase orders group (full control includes it).
INSERT INTO "Permiso" ("PrmCod", "PrmDes", "PrmPan", "PrmCla", "PrmAlc", "PrmOrd", "PrmGrp", "PrmTot") VALUES
  ('ordenes.costo', 'Confirmar el costo final de un pedido recibido (precios finales, descuento y flete): actualiza el costo de los productos y el catálogo del proveedor',
   'Órdenes de compra', 'operacion', 'interno', 43, 'ordenes', false);
