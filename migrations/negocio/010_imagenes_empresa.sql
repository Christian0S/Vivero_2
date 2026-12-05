-- Paso 5B.2: ninguna imagen de la empresa queda fija en el código.
--  * Parámetros → «Imagen de la empresa»: Logo, Fondo del ingreso y Banner (catálogo e Inicio).
--  * Cada categoría puede subir su imagen desde Categorías.
--  * public/img queda en tres carpetas: identidad/ (las de esta instalación), categorias/ (las de cada categoría)
--    y genericas/ (neutras). Cada imagen se busca así: la subida en la app → la de instalación → la genérica.

-- Grupo nuevo en Parámetros (entre «Datos de la empresa» y «Contacto»). El logo pasa a este grupo.
UPDATE "Parametro" SET "ParGru" = 'Imagen de la empresa', "ParOrd" = 50,
  "ParAyu" = 'Se ve en el encabezado, el ingreso, el catálogo y los correos. PNG con fondo transparente o JPG; mejor cuadrado.'
  WHERE "ParCla" = 'empresa.logo';
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParPub", "ParOrd", "ParAyu") VALUES
  ('imagen.login', '', 'imagen', 'Imagen de la empresa', 'Fondo del ingreso', false, 60,
   'Imagen de la pantalla de ingreso. Se recorta para llenar el espacio: deja lo importante en el centro.'),
  ('imagen.banner', '', 'imagen', 'Imagen de la empresa', 'Banner', true, 70,
   'Portada del catálogo y del Inicio. Mejor horizontal y ancha (unos 1920 × 720).');

-- Archivos nuevos: imágenes de la empresa y de cada categoría
ALTER TABLE "Archivo" DROP CONSTRAINT "Archivo_tipo_check";
ALTER TABLE "Archivo" ADD CONSTRAINT "Archivo_tipo_check"
  CHECK ("ArcTip" = ANY (ARRAY['foto_perfil', 'foto_producto', 'documento_usuario', 'logo_empresa', 'logo_proveedor', 'imagen_empresa', 'imagen_categoria']));

-- Repositorio nuevo; queda en la misma ubicación de las fotos de perfil (el administrador puede moverlo en Repositorios)
INSERT INTO "Repositorio" ("RepCod", "RepNom", "RepCar", "RepMaxByt", "RepTip", "RepTipPos", "RepDes", "RepUbi")
SELECT 'IMAGENES', 'Imágenes de la empresa', 'imagenes-empresa', 2097152, '{webp,png,jpg,jpeg}', '{webp,png,jpg,jpeg}',
  'Fondo del ingreso, banner e imagen de cada categoría. El navegador la reduce antes de subirla.', "RepUbi"
FROM "Repositorio" WHERE "RepCod" = 'FOTO_PERFIL';

-- Imagen subida de cada categoría. "CatImaUrl" queda como la imagen de instalación (public/img/categorias).
ALTER TABLE "Categoria" ADD COLUMN "CatImaId" uuid;
ALTER TABLE "Categoria" ADD CONSTRAINT "Categoria_imagen_id_fkey" FOREIGN KEY ("CatImaId") REFERENCES "Archivo"("ArcId");
UPDATE "Categoria" SET "CatImaUrl" = replace("CatImaUrl", '/img/cat-', '/img/categorias/') WHERE "CatImaUrl" LIKE '/img/cat-%';

-- La imagen de respaldo de un producto (sin foto propia) es la de su categoría, por una dirección fija:
-- así, al cambiar la imagen de la categoría, cambia en todos sus productos.
UPDATE "Producto" SET "ProImaUrl" = '/api/catalogo/categorias/' || "ProCatId" || '/imagen'
  WHERE "ProImaUrl" IS NULL OR "ProImaUrl" LIKE '/img/%';
