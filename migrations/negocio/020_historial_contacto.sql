-- Paso 5D: historial de contacto con cada proveedor (WhatsApp, llamadas, visitas, correos…).
-- Los WhatsApp abiertos desde la 5C entran solos; lo demás se anota a mano. Es interno de la empresa: el proveedor no lo ve.
-- Nada se borra: una anotación equivocada se ANULA con un motivo (la app solo puede cambiar las columnas de anulación).
CREATE TABLE "ContactoProveedor" (
  "ConPrvId" integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "ConPrvPrvId" integer NOT NULL REFERENCES "Proveedor"("PrvId"),
  "ConPrvMed" text NOT NULL CONSTRAINT "ContactoProveedor_medio_check" CHECK ("ConPrvMed" IN ('whatsapp', 'llamada', 'visita', 'correo', 'otro')),
  "ConPrvFec" timestamptz NOT NULL DEFAULT now(),                         -- cuándo fue el contacto (puede ser de antes que el registro)
  "ConPrvPrvConId" integer REFERENCES "ProveedorContacto"("PrvConId"),   -- con quién se habló (opcional)
  "ConPrvNot" text CONSTRAINT "ContactoProveedor_nota_check" CHECK ("ConPrvNot" IS NULL OR length(btrim("ConPrvNot")) BETWEEN 3 AND 1000),
  -- Solo WhatsApp: plantilla, producto y texto final (copias, por si después cambian)
  "ConPrvPlaMenId" integer REFERENCES "PlantillaMensaje"("PlaMenId"),
  "ConPrvPla" text,
  "ConPrvProId" integer REFERENCES "Producto"("ProId"),
  "ConPrvPro" text,
  "ConPrvTex" text,
  "ConPrvCreEn" timestamptz NOT NULL DEFAULT now(),
  "ConPrvCrePor" uuid,
  "ConPrvAnuEn" timestamptz,
  "ConPrvAnuPor" uuid,
  "ConPrvAnuMot" text CONSTRAINT "ContactoProveedor_motivo_check" CHECK ("ConPrvAnuMot" IS NULL OR length(btrim("ConPrvAnuMot")) BETWEEN 3 AND 300),
  -- WhatsApp lleva el texto; lo anotado a mano lleva la nota
  CONSTRAINT "ContactoProveedor_contenido_check" CHECK (CASE WHEN "ConPrvMed" = 'whatsapp' THEN "ConPrvTex" IS NOT NULL ELSE "ConPrvNot" IS NOT NULL END),
  -- La anulación va completa (cuándo, quién y por qué) o no va
  CONSTRAINT "ContactoProveedor_anulacion_check" CHECK (("ConPrvAnuEn" IS NULL) = ("ConPrvAnuMot" IS NULL))
);
CREATE INDEX "ContactoProveedor_proveedor" ON "ContactoProveedor" ("ConPrvPrvId", "ConPrvFec" DESC);

-- Los WhatsApp que ya se abrieron (5C) quedaron en la auditoría: se copian al historial
INSERT INTO "ContactoProveedor" ("ConPrvPrvId", "ConPrvMed", "ConPrvFec", "ConPrvPlaMenId", "ConPrvPla", "ConPrvProId", "ConPrvPro", "ConPrvTex", "ConPrvCreEn", "ConPrvCrePor")
SELECT a."AudEntId", 'whatsapp', a."AudCreEn", pl."PlaMenId", a."AudDet"::jsonb->>'plantilla', pr."ProId", a."AudDet"::jsonb->>'producto', a."AudDet"::jsonb->>'texto', a."AudCreEn", a."AudCueId"
FROM "Auditoria" a
JOIN "Proveedor" v ON v."PrvId" = a."AudEntId"
LEFT JOIN "PlantillaMensaje" pl ON pl."PlaMenId" = (a."AudDet"::jsonb->>'plantilla_id')::integer
LEFT JOIN "Producto" pr ON pr."ProId" = (a."AudDet"::jsonb->>'producto_id')::integer
WHERE a."AudAcc" = 'whatsapp_abierto' AND a."AudEnt" = 'proveedor' AND a."AudDet"::jsonb->>'texto' IS NOT NULL
ORDER BY a."AudId";
