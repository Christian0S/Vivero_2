-- Paso 5B.1: el sistema no lleva el nombre ni el logo de ninguna empresa escrito en el código.
--  * El nombre y el logo de la empresa salen de Parámetros → «Datos de la empresa» (encabezado, ingreso, catálogo y correos).
--  * Cada proveedor puede tener el logo de su empresa (lo sube él desde «Mi empresa» o el administrador desde Proveedores).
--  * Textos neutros: «empresa» en lugar de «vivero».

-- Tipo de parámetro nuevo «imagen»: su valor es el id del archivo (o vacío). Se cambia con su propio botón, no escribiéndolo.
ALTER TABLE "Parametro" DROP CONSTRAINT "Parametro_tipo_check";
ALTER TABLE "Parametro" ADD CONSTRAINT "Parametro_tipo_check"
  CHECK ("ParTip" = ANY (ARRAY['texto', 'parrafo', 'entero', 'decimal', 'telefono', 'whatsapp', 'correo', 'url', 'imagen']));

INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParPub", "ParOrd", "ParAyu") VALUES
  ('empresa.logo', '', 'imagen', 'Datos de la empresa', 'Logo', true, 5,
   'Se ve en el encabezado, el ingreso, el catálogo y los correos. PNG con fondo transparente o JPG; mejor cuadrado.');

UPDATE "Parametro" SET "ParGru" = 'Datos de la empresa' WHERE "ParGru" = 'Datos del vivero';
UPDATE "Parametro" SET "ParDes" = 'Nombre de la empresa',
  "ParAyu" = 'Aparece en el encabezado, el catálogo, los correos y los mensajes.' WHERE "ParCla" = 'empresa.nombre';
UPDATE "Parametro" SET "ParAyu" = 'Ej. contacto@tuempresa.com.' WHERE "ParCla" = 'empresa.correo';

-- Archivos de logos: el de la empresa y el de cada proveedor
ALTER TABLE "Archivo" DROP CONSTRAINT "Archivo_tipo_check";
ALTER TABLE "Archivo" ADD CONSTRAINT "Archivo_tipo_check"
  CHECK ("ArcTip" = ANY (ARRAY['foto_perfil', 'foto_producto', 'documento_usuario', 'logo_empresa', 'logo_proveedor']));

-- Repositorio nuevo; queda en la misma ubicación de las fotos de perfil (el administrador puede moverlo en Repositorios)
INSERT INTO "Repositorio" ("RepCod", "RepNom", "RepCar", "RepMaxByt", "RepTip", "RepTipPos", "RepDes", "RepUbi")
SELECT 'LOGOS', 'Logos', 'logos', 512000, '{webp,png,jpg,jpeg}', '{webp,png,jpg,jpeg}',
  'Logo de la empresa y de cada proveedor. El navegador lo reduce antes de subirlo.', "RepUbi"
FROM "Repositorio" WHERE "RepCod" = 'FOTO_PERFIL';

ALTER TABLE "Proveedor" ADD COLUMN "PrvLogId" uuid;
ALTER TABLE "Proveedor" ADD CONSTRAINT "Proveedor_logo_id_fkey" FOREIGN KEY ("PrvLogId") REFERENCES "Archivo"("ArcId");
