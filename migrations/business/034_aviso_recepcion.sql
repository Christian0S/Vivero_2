-- Aviso al proveedor al recibir su pedido: el mensaje principal sale por WhatsApp o por correo (el aviso del sistema
-- va además). Plantillas: uso nuevo «recibido» y una plantilla inicial. {recibido} es lo que llegó en la entrega y
-- {faltan} lo que aún falta (si no falta nada, la línea donde va se quita). Se puede editar o desactivar en Plantillas.
-- EN: Notice to the supplier on receipt: WhatsApp or email message; «recibido» template use and a starting template.
ALTER TABLE "PlantillaMensaje" DROP CONSTRAINT "PlantillaMensaje_uso_check";
ALTER TABLE "PlantillaMensaje" ADD CONSTRAINT "PlantillaMensaje_uso_check"
  CHECK ("PlaMenUso" IN ('saludo', 'disponibilidad', 'cotizacion', 'pedido', 'urgente', 'recibido', 'seguimiento', 'otro'));
INSERT INTO "PlantillaMensaje" ("PlaMenNom", "PlaMenUso", "PlaMenTex")
SELECT 'Pedido recibido', 'recibido', E'Hola {contacto}, te escribe {mi_nombre} de *{empresa}*.\nHoy, {fecha}, recibimos tu entrega:\n{recibido}\n\nAún falta: {faltan}\n\n¡Gracias!'
WHERE NOT EXISTS (SELECT 1 FROM "PlantillaMensaje" p WHERE lower(btrim(p."PlaMenNom")) = 'pedido recibido');
