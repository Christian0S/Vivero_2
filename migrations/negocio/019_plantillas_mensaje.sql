-- Paso 5C: plantillas de mensajes de WhatsApp para escribir a los proveedores.
-- Nada se borra: una plantilla se desactiva (la app no tiene DELETE aquí). Cada mensaje abierto queda en la auditoría.
-- El texto lleva datos entre llaves ({proveedor}, {contacto}…) que se llenan al escribir; la lista vive en src/routes/plantillas.js.
CREATE TABLE "PlantillaMensaje" (
  "PlaMenId" integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "PlaMenNom" text NOT NULL CONSTRAINT "PlantillaMensaje_nombre_check" CHECK (length(btrim("PlaMenNom")) BETWEEN 3 AND 60),
  "PlaMenUso" text NOT NULL CONSTRAINT "PlantillaMensaje_uso_check" CHECK ("PlaMenUso" IN ('saludo', 'disponibilidad', 'cotizacion', 'seguimiento', 'otro')),
  "PlaMenTex" text NOT NULL CONSTRAINT "PlantillaMensaje_texto_check" CHECK (length(btrim("PlaMenTex")) BETWEEN 5 AND 1500),
  "PlaMenAct" boolean NOT NULL DEFAULT true,
  "PlaMenCreEn" timestamptz NOT NULL DEFAULT now(),
  "PlaMenCrePor" uuid,
  "PlaMenActEn" timestamptz NOT NULL DEFAULT now(),
  "PlaMenActPor" uuid
);
CREATE UNIQUE INDEX "PlantillaMensaje_nombre_unico" ON "PlantillaMensaje" (lower(btrim("PlaMenNom")));

-- Plantillas iniciales (se pueden editar o desactivar). La de «Pedido» llega con la Fase 7.
INSERT INTO "PlantillaMensaje" ("PlaMenNom", "PlaMenUso", "PlaMenTex") VALUES
  ('Saludo', 'saludo', E'Hola {contacto}, te saluda {mi_nombre} de *{empresa}*. ¿Cómo estás?'),
  ('Consulta de disponibilidad', 'disponibilidad', E'Hola {contacto}, te escribe {mi_nombre} de *{empresa}*.\n¿Tienes disponible *{articulo}*? Cuéntanos qué cantidad tienes y el precio por unidad.\n¡Gracias!'),
  ('Solicitud de cotización', 'cotizacion', E'Hola {contacto}, te escribe {mi_nombre} de *{empresa}*.\nQueremos pedirte una cotización; en el siguiente mensaje te enviamos la lista.\n¿Nos indicas precios, disponibilidad y tiempo de entrega?\n¡Gracias!'),
  ('Seguimiento de entrega', 'seguimiento', E'Hola {contacto}, te escribe {mi_nombre} de *{empresa}*.\nQueremos saber cómo va la entrega de nuestro pedido. ¿Nos confirmas el día y la hora aproximada en que llega?\n¡Gracias!');
