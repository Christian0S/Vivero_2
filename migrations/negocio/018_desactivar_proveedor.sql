-- Paso 5B.12: desactivar un proveedor (a mano, con motivo). Lo ÚNICO que cambia es que ya no se le pueden hacer pedidos (Fase 8):
-- sus cuentas, su catálogo, sus productos del inventario y su historial siguen igual. Nada se borra.
-- Se guardan cuándo, quién y por qué (la auditoría guarda además cada activación y desactivación).
ALTER TABLE "Proveedor"
  ADD COLUMN "PrvInaEn" timestamptz,
  ADD COLUMN "PrvInaPor" uuid,
  ADD COLUMN "PrvInaMot" text CONSTRAINT "Proveedor_motivo_inactivo_check" CHECK ("PrvInaMot" IS NULL OR length(btrim("PrvInaMot")) BETWEEN 3 AND 200);

-- Parámetros de tipo sí/no
ALTER TABLE "Parametro" DROP CONSTRAINT "Parametro_tipo_check";
ALTER TABLE "Parametro" ADD CONSTRAINT "Parametro_tipo_check"
  CHECK ("ParTip" = ANY (ARRAY['texto', 'parrafo', 'entero', 'decimal', 'telefono', 'whatsapp', 'correo', 'url', 'imagen', 'si_no']));

-- Desactivación automática: cada empresa decide si la quiere. Apagada; empezará a funcionar con los pedidos (Fase 8).
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParPub", "ParOrd", "ParAyu") VALUES
  ('alertas.desactivar_proveedor_automatico', 'no', 'si_no', 'Alertas', 'Desactivar proveedores automáticamente', false, 615,
   'Con «Sí», un proveedor sin pedidos durante los «Meses para proveedor inactivo» se desactivará solo. Funcionará cuando estén los pedidos.')
ON CONFLICT ("ParCla") DO NOTHING;
UPDATE "Parametro" SET "ParAyu" = 'Solo se usa si «Desactivar proveedores automáticamente» está en «Sí».'
WHERE "ParCla" = 'alertas.meses_proveedor_inactivo';
