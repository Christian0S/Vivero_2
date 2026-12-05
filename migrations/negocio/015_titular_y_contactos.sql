-- Paso 5B.4: cuenta titular de la empresa proveedora e historial de sus personas de contacto.
-- Cada empresa tiene hasta dos cuentas: la de CONTACTO (PrvCueId, la del día a día) y la del TITULAR (PrvTitCueId,
-- dueño o representante), que puede cambiar a la persona de contacto sin pasar por el administrador.
-- Nada se borra: cada persona que fue contacto o titular queda en ProveedorContacto con su fecha de salida.
ALTER TABLE "Proveedor" ADD COLUMN "PrvTitCueId" uuid;
ALTER TABLE "Proveedor" ADD CONSTRAINT "Proveedor_titular_key" UNIQUE ("PrvTitCueId");
ALTER TABLE "Proveedor" ADD CONSTRAINT "Proveedor_titular_fkey" FOREIGN KEY ("PrvTitCueId") REFERENCES "Perfil"("PerCueId");
ALTER TABLE "Proveedor" ADD CONSTRAINT "Proveedor_titular_distinto_check" CHECK ("PrvTitCueId" IS NULL OR "PrvCueId" IS NULL OR "PrvTitCueId" <> "PrvCueId");

CREATE TABLE "ProveedorContacto" (
  "PrvConId" integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "PrvConPrvId" integer NOT NULL REFERENCES "Proveedor"("PrvId"),
  "PrvConTip" text NOT NULL CONSTRAINT "ProveedorContacto_tipo_check" CHECK ("PrvConTip" IN ('contacto', 'titular')),
  "PrvConCueId" uuid NOT NULL,          -- la cuenta que usó esta persona
  "PrvConNom" text NOT NULL,
  "PrvConApe" text NOT NULL,
  "PrvConTel" text,
  "PrvConEma" text,                     -- correo de la cuenta mientras la usó (vive en identidad; aquí queda la copia histórica)
  "PrvConTipDoc" text,
  "PrvConNumDoc" text,
  "PrvConCar" text,
  "PrvConCiu" text,
  "PrvConDir" text,
  "PrvConDes" timestamptz NOT NULL DEFAULT now(),
  "PrvConHas" timestamptz,              -- vacío = es la persona vigente
  "PrvConRegPor" uuid,                  -- quién la registró
  "PrvConFinPor" uuid,                  -- quién la reemplazó
  CONSTRAINT "ProveedorContacto_fechas_check" CHECK ("PrvConHas" IS NULL OR "PrvConHas" >= "PrvConDes")
);
-- Una sola persona vigente por empresa y tipo
CREATE UNIQUE INDEX "ProveedorContacto_vigente" ON "ProveedorContacto" ("PrvConPrvId", "PrvConTip") WHERE "PrvConHas" IS NULL;
CREATE INDEX "ProveedorContacto_proveedor" ON "ProveedorContacto" ("PrvConPrvId", "PrvConDes" DESC);

-- Las cuentas de contacto que ya existen abren su historial con la persona actual (fecha real de inicio desconocida: hoy)
INSERT INTO "ProveedorContacto" ("PrvConPrvId", "PrvConTip", "PrvConCueId", "PrvConNom", "PrvConApe", "PrvConTel", "PrvConTipDoc", "PrvConNumDoc", "PrvConCar", "PrvConCiu", "PrvConDir")
SELECT p."PrvId", 'contacto', p."PrvCueId", f."PerNom", f."PerApe", f."PerTel", f."PerTipDoc", f."PerNumDoc", f."PerCar", f."PerCiu", f."PerDir"
FROM "Proveedor" p JOIN "Perfil" f ON f."PerCueId" = p."PrvCueId";
