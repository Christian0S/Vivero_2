-- Paso 5A.4 (corrección): la ubicación de los archivos la decide SIEMPRE el repositorio (no hay almacén por defecto).
-- Las descripciones pasan a ser para el usuario: ya no muestran la estructura interna de carpetas.
-- La ubicación de cada repositorio se asigna en Administración → Repositorios (o la deja lista la instalación);
-- un repositorio sin ubicación no guarda nada y la pantalla lo marca como «Sin ubicación».
UPDATE "Repositorio" SET "RepDes" = 'Foto de cada persona en su perfil. El navegador la reduce antes de subirla.'
  WHERE "RepCod" = 'FOTO_PERFIL';
UPDATE "Repositorio" SET "RepDes" = 'Documentos del personal (hoja de vida, certificados y otros). Solo los ven las personas autorizadas.'
  WHERE "RepCod" = 'DOC_USUARIO';
UPDATE "Repositorio" SET "RepDes" = 'Fotos de los productos del catálogo. El navegador las convierte a WebP (grande y miniatura).'
  WHERE "RepCod" = 'FOTO_PRODUCTO';

ALTER TABLE "Repositorio" ADD CONSTRAINT "Repositorio_descripcion_check" CHECK ("RepDes" IS NULL OR length("RepDes") <= 200);
