-- Paso 5B.3: redes sociales sin lista fija. Dejan de ser tres parámetros (Instagram, Facebook, TikTok) y pasan a su propia tabla:
-- el administrador agrega las que use (de las que el sistema conoce: src/redes.js), las ordena y marca cuáles ve el catálogo (máximo 3).
-- Sin enlace propio, el ícono lleva a la página principal de la red.
CREATE TABLE "RedSocial" (
  "RedId" integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "RedTip" text NOT NULL,
  "RedUrl" text,
  "RedVis" boolean NOT NULL DEFAULT true,
  "RedOrd" integer NOT NULL,
  "RedActEn" timestamptz NOT NULL DEFAULT now(),
  "RedActPor" uuid,
  CONSTRAINT "RedSocial_tipo_unico" UNIQUE ("RedTip"),
  CONSTRAINT "RedSocial_tipo_check" CHECK ("RedTip" = ANY (ARRAY['instagram', 'facebook', 'tiktok', 'youtube', 'x', 'linkedin', 'pinterest', 'threads'])),
  CONSTRAINT "RedSocial_url_check" CHECK ("RedUrl" IS NULL OR ("RedUrl" ~ '^https://[^\s<>"]+$' AND length("RedUrl") <= 120))
);

-- Las tres de antes pasan a la tabla, con su enlace si lo tenían, y visibles en el catálogo
INSERT INTO "RedSocial" ("RedTip", "RedUrl", "RedOrd")
  SELECT substr("ParCla", 7), NULLIF("ParVal", ''), row_number() OVER (ORDER BY "ParOrd")
  FROM "Parametro" WHERE "ParCla" IN ('redes.instagram', 'redes.facebook', 'redes.tiktok');
DELETE FROM "Parametro" WHERE "ParCla" LIKE 'redes.%';
