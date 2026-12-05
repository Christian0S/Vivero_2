-- Paso 5B.7: repositorios con código corto y eliminación sin borrado.
-- Antes el código (ej. FOTO_PERFIL) era la llave del repositorio y cada archivo apuntaba a él: no se podía tener uno viejo y uno nuevo.
-- Ahora:
--   * Cada repositorio es un LUGAR físico (RepSec). Cada archivo sabe en cuál quedó guardado (ArcRepSec) y se lee siempre de allí.
--   * El CÓDIGO (máximo 6 letras) es la CLASE de archivo: solo puede haber un repositorio ACTIVO por código, que recibe lo nuevo.
--   * Eliminar un repositorio no borra nada: queda «eliminado» (RepEliEn), sus archivos se siguen consultando y ya no recibe nuevos.
--     Ej.: el disco se llenó -> se elimina FOTPRO de D:\ y se crea otro FOTPRO en E:\; las fotos viejas siguen en D:\.
ALTER TABLE "Archivo" DROP CONSTRAINT "Archivo_repositorio_fkey";
ALTER TABLE "Repositorio" DROP CONSTRAINT "Repositorio_codigo_check";
ALTER TABLE "Repositorio" DROP CONSTRAINT "Repositorio_pkey";
ALTER TABLE "Repositorio" ADD CONSTRAINT "Repositorio_pkey" PRIMARY KEY ("RepSec");

-- Códigos cortos
CREATE TEMP TABLE "CodigoNuevo" ("Viejo" text PRIMARY KEY, "Nuevo" text NOT NULL) ON COMMIT DROP;
INSERT INTO "CodigoNuevo" VALUES ('FOTO_PERFIL', 'FOTPER'), ('DOC_USUARIO', 'DOCUSU'), ('FOTO_PRODUCTO', 'FOTPRO'), ('LOGOS', 'LOGOS'), ('IMAGENES', 'IMAGEN');
UPDATE "Repositorio" r SET "RepCod" = n."Nuevo" FROM "CodigoNuevo" n WHERE n."Viejo" = r."RepCod";
UPDATE "Archivo" a SET "ArcRepCod" = n."Nuevo" FROM "CodigoNuevo" n WHERE n."Viejo" = a."ArcRepCod";
-- un código de más de 6 caracteres creado a mano: se recorta (y se numera si choca)
UPDATE "Repositorio" r SET "RepCod" = left(regexp_replace(r."RepCod", '[^A-Z]', '', 'g'), 6) WHERE r."RepCod" !~ '^[A-Z]{2,6}$';
UPDATE "Archivo" a SET "ArcRepCod" = r."RepCod" FROM "Repositorio" r WHERE left(regexp_replace(a."ArcRepCod", '[^A-Z]', '', 'g'), 6) = r."RepCod" AND a."ArcRepCod" !~ '^[A-Z]{2,6}$';

-- Cada archivo, a su lugar físico
ALTER TABLE "Archivo" ADD COLUMN "ArcRepSec" integer;
UPDATE "Archivo" a SET "ArcRepSec" = r."RepSec" FROM "Repositorio" r WHERE r."RepCod" = a."ArcRepCod";
ALTER TABLE "Archivo" ALTER COLUMN "ArcRepSec" SET NOT NULL;
ALTER TABLE "Archivo" ADD CONSTRAINT "Archivo_repositorio_fkey" FOREIGN KEY ("ArcRepSec") REFERENCES "Repositorio"("RepSec");
CREATE INDEX "Archivo_repositorio_idx" ON "Archivo" ("ArcRepSec");

ALTER TABLE "Repositorio" ADD COLUMN "RepEliEn" timestamptz, ADD COLUMN "RepEliPor" uuid;
ALTER TABLE "Repositorio" ADD CONSTRAINT "Repositorio_codigo_check" CHECK ("RepCod" ~ '^[A-Z]{2,6}$');
CREATE UNIQUE INDEX "Repositorio_codigo_activo" ON "Repositorio" ("RepCod") WHERE "RepEliEn" IS NULL;

-- 5B.6: las imágenes de la empresa ya no usan repositorio. Sin archivos, LOGOS e IMAGEN se borran;
-- si alguno tiene archivos (ya copiados al proyecto), queda eliminado para conservar la traza.
DELETE FROM "Repositorio" r WHERE r."RepCod" IN ('LOGOS', 'IMAGEN') AND NOT EXISTS (SELECT 1 FROM "Archivo" a WHERE a."ArcRepSec" = r."RepSec");
UPDATE "Repositorio" SET "RepEliEn" = now(), "RepDes" = 'Ya no se usa: las imágenes de la empresa están en la carpeta del proyecto (public/img).' WHERE "RepCod" IN ('LOGOS', 'IMAGEN');
