-- Base del negocio: perfiles, proveedores, productos, compras, archivos y auditoría.
-- Estructura inicial con la convención de nombres: tablas en singular (PascalCase) y columnas con el prefijo de su tabla.
-- Reemplaza a las migraciones 001 a 018 anteriores. Los cambios futuros van en migraciones nuevas (002, 003...).

CREATE TABLE "Archivo" (
    "ArcId" uuid DEFAULT gen_random_uuid() NOT NULL,
    "ArcTip" text NOT NULL,
    "ArcRut" text NOT NULL,
    "ArcNomOri" text,
    "ArcMim" text NOT NULL,
    "ArcByt" integer NOT NULL,
    "ArcSha" text NOT NULL,
    "ArcSubPor" uuid NOT NULL,
    "ArcEnt" text NOT NULL,
    "ArcEntId" text NOT NULL,
    "ArcCreEn" timestamp with time zone DEFAULT now() NOT NULL,
    "ArcEliEn" timestamp with time zone,
    "ArcEliPor" uuid,
    "ArcRepCod" text NOT NULL,
    "ArcBorEn" timestamp with time zone,
    CONSTRAINT "Archivo_bytes_check" CHECK (("ArcByt" > 0)),
    CONSTRAINT "Archivo_check" CHECK ((("ArcBorEn" IS NULL) OR ("ArcEliEn" IS NOT NULL))),
    CONSTRAINT "Archivo_mime_check" CHECK (("ArcMim" = ANY (ARRAY['image/webp'::text, 'image/jpeg'::text, 'image/png'::text, 'application/pdf'::text, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'::text, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'::text]))),
    CONSTRAINT "Archivo_tipo_check" CHECK (("ArcTip" = ANY (ARRAY['foto_perfil'::text, 'foto_producto'::text, 'documento_usuario'::text])))
);

CREATE TABLE "Auditoria" (
    "AudId" bigint NOT NULL,
    "AudCueId" uuid,
    "AudAcc" text NOT NULL,
    "AudEnt" text,
    "AudEntId" integer,
    "AudDet" text,
    "AudCreEn" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "Auditoria" ALTER COLUMN "AudId" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "Auditoria_AudId_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE "CalificacionProveedor" (
    "CalPrvId" integer NOT NULL,
    "CalPrvOrdComId" integer NOT NULL,
    "CalPrvPrvId" integer NOT NULL,
    "CalPrvPun" integer NOT NULL,
    "CalPrvPnt" integer,
    "CalPrvCal" integer,
    "CalPrvCom" text,
    "CalPrvCalPor" uuid,
    "CalPrvCreEn" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CalificacionProveedor_calidad_check" CHECK ((("CalPrvCal" >= 1) AND ("CalPrvCal" <= 5))),
    CONSTRAINT "CalificacionProveedor_puntaje_check" CHECK ((("CalPrvPun" >= 1) AND ("CalPrvPun" <= 5))),
    CONSTRAINT "CalificacionProveedor_puntualidad_check" CHECK ((("CalPrvPnt" >= 1) AND ("CalPrvPnt" <= 5)))
);

ALTER TABLE "CalificacionProveedor" ALTER COLUMN "CalPrvId" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "CalificacionProveedor_CalPrvId_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE "Caracteristica" (
    "CarId" integer NOT NULL,
    "CarCatId" integer NOT NULL,
    "CarNom" text NOT NULL,
    "CarTip" text NOT NULL,
    "CarUni" text,
    "CarOpc" text[],
    "CarOrd" integer DEFAULT 0 NOT NULL,
    "CarPub" boolean DEFAULT true NOT NULL,
    "CarAct" boolean DEFAULT true NOT NULL,
    "CarCreEn" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "Caracteristica_check" CHECK ((("CarTip" = 'opciones'::text) = ("CarOpc" IS NOT NULL))),
    CONSTRAINT "Caracteristica_nombre_check" CHECK (((length("CarNom") >= 2) AND (length("CarNom") <= 60))),
    CONSTRAINT "Caracteristica_opciones_check" CHECK ((("CarOpc" IS NULL) OR ((cardinality("CarOpc") >= 2) AND (cardinality("CarOpc") <= 20)))),
    CONSTRAINT "Caracteristica_tipo_check" CHECK (("CarTip" = ANY (ARRAY['texto'::text, 'numero'::text, 'opciones'::text, 'si_no'::text]))),
    CONSTRAINT "Caracteristica_unidad_check" CHECK ((("CarUni" IS NULL) OR (length("CarUni") <= 12)))
);

ALTER TABLE "Caracteristica" ALTER COLUMN "CarId" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "Caracteristica_CarId_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE "Categoria" (
    "CatId" integer NOT NULL,
    "CatNom" text NOT NULL,
    "CatDes" text,
    "CatImaUrl" text,
    "CatAct" boolean DEFAULT true NOT NULL,
    "CatActEn" timestamp with time zone DEFAULT now() NOT NULL,
    "CatActPor" uuid,
    CONSTRAINT "Categoria_descripcion_check" CHECK ((("CatDes" IS NULL) OR (length("CatDes") <= 300)))
);

ALTER TABLE "Categoria" ALTER COLUMN "CatId" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "Categoria_CatId_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE "OrdenCompra" (
    "OrdComId" integer NOT NULL,
    "OrdComNom" text NOT NULL,
    "OrdComPrvId" integer NOT NULL,
    "OrdComCrePor" uuid NOT NULL,
    "OrdComEst" text DEFAULT 'solicitada'::text NOT NULL,
    "OrdComDirEnt" text,
    "OrdComFecEnt" date,
    "OrdComTot" integer,
    "OrdComMotRec" text,
    "OrdComCreEn" timestamp with time zone DEFAULT now() NOT NULL,
    "OrdComActEn" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "OrdenCompra_estado_check" CHECK (("OrdComEst" = ANY (ARRAY['solicitada'::text, 'cotizada'::text, 'aceptada'::text, 'rechazada'::text, 'en_entrega'::text, 'por_validar'::text, 'completada'::text, 'calificada'::text]))),
    CONSTRAINT "OrdenCompra_total_check" CHECK (("OrdComTot" >= 0))
);

CREATE TABLE "OrdenCompraDetalle" (
    "OrdComDetId" integer NOT NULL,
    "OrdComDetOrdComId" integer NOT NULL,
    "OrdComDetProId" integer,
    "OrdComDetDes" text NOT NULL,
    "OrdComDetCan" integer NOT NULL,
    "OrdComDetValUni" integer,
    CONSTRAINT "OrdenCompraDetalle_cantidad_check" CHECK (("OrdComDetCan" > 0)),
    CONSTRAINT "OrdenCompraDetalle_valor_unitario_check" CHECK (("OrdComDetValUni" >= 0))
);

ALTER TABLE "OrdenCompraDetalle" ALTER COLUMN "OrdComDetId" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "OrdenCompraDetalle_OrdComDetId_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE "OrdenCompra" ALTER COLUMN "OrdComId" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "OrdenCompra_OrdComId_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE "Parametro" (
    "ParCla" text NOT NULL,
    "ParVal" text DEFAULT ''::text NOT NULL,
    "ParTip" text NOT NULL,
    "ParGru" text NOT NULL,
    "ParDes" text NOT NULL,
    "ParMin" numeric,
    "ParMax" numeric,
    "ParPub" boolean DEFAULT false NOT NULL,
    "ParActPor" uuid,
    "ParActEn" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "Parametro_tipo_check" CHECK (("ParTip" = ANY (ARRAY['texto'::text, 'entero'::text, 'decimal'::text, 'telefono'::text, 'whatsapp'::text, 'correo'::text])))
);

CREATE TABLE "Perfil" (
    "PerCueId" uuid NOT NULL,
    "PerNom" text DEFAULT ''::text NOT NULL,
    "PerApe" text DEFAULT ''::text NOT NULL,
    "PerCreEn" timestamp with time zone DEFAULT now() NOT NULL,
    "PerTel" text,
    "PerFotId" uuid,
    "PerTipDoc" text,
    "PerNumDoc" text,
    "PerCar" text,
    "PerCiu" text,
    "PerDir" text,
    CONSTRAINT "Perfil_telefono_e164" CHECK ((("PerTel" IS NULL) OR ("PerTel" ~ '^\+[1-9][0-9]{7,14}$'::text))),
    CONSTRAINT "Perfil_tipo_doc_check" CHECK ((("PerTipDoc" IS NULL) OR ("PerTipDoc" = ANY (ARRAY['Cédula'::text, 'Cédula de extranjería'::text, 'NIT'::text, 'Pasaporte'::text, 'Otro'::text]))))
);

CREATE TABLE "Producto" (
    "ProId" integer NOT NULL,
    "ProNom" text NOT NULL,
    "ProCatId" integer,
    "ProPrvId" integer,
    "ProDes" text,
    "ProImaUrl" text,
    "ProPreBas" integer NOT NULL,
    "ProPctGan" numeric(6,2) DEFAULT 0 NOT NULL,
    "ProPctIva" numeric(5,2) DEFAULT 19 NOT NULL,
    "ProPreVen" integer NOT NULL,
    "ProSto" integer DEFAULT 0 NOT NULL,
    "ProStoMin" integer DEFAULT 0 NOT NULL,
    "ProAct" boolean DEFAULT true NOT NULL,
    "ProCrePor" uuid,
    "ProCreEn" timestamp with time zone DEFAULT now() NOT NULL,
    "ProActEn" timestamp with time zone DEFAULT now() NOT NULL,
    "ProActPor" uuid,
    "ProAli" text,
    "ProCosTra" integer DEFAULT 0 NOT NULL,
    CONSTRAINT "Producto_alias_check" CHECK ((("ProAli" IS NULL) OR ((length("ProAli") >= 2) AND (length("ProAli") <= 60)))),
    CONSTRAINT "Producto_costo_transporte_check" CHECK ((("ProCosTra" >= 0) AND ("ProCosTra" <= 100000000))),
    CONSTRAINT "Producto_ganancia_rango" CHECK ((("ProPctGan" >= (0)::numeric) AND ("ProPctGan" <= (1000)::numeric))),
    CONSTRAINT "Producto_iva_rango" CHECK ((("ProPctIva" >= (0)::numeric) AND ("ProPctIva" <= (100)::numeric))),
    CONSTRAINT "Producto_precio_base_check" CHECK (("ProPreBas" >= 0)),
    CONSTRAINT "Producto_precio_venta_check" CHECK (("ProPreVen" >= 0)),
    CONSTRAINT "Producto_stock_check" CHECK (("ProSto" >= 0)),
    CONSTRAINT "Producto_stock_minimo_check" CHECK (("ProStoMin" >= 0))
);

CREATE TABLE "ProductoCaracteristica" (
    "ProCarProId" integer NOT NULL,
    "ProCarCarId" integer NOT NULL,
    "ProCarVal" text NOT NULL,
    CONSTRAINT "ProductoCaracteristica_valor_check" CHECK (((length("ProCarVal") >= 1) AND (length("ProCarVal") <= 120)))
);

CREATE TABLE "ProductoFoto" (
    "ProFotId" uuid DEFAULT gen_random_uuid() NOT NULL,
    "ProFotProId" integer NOT NULL,
    "ProFotGraId" uuid NOT NULL,
    "ProFotMinId" uuid NOT NULL,
    "ProFotAnc" integer NOT NULL,
    "ProFotAlt" integer NOT NULL,
    "ProFotPri" boolean DEFAULT false NOT NULL,
    "ProFotCrePor" uuid NOT NULL,
    "ProFotCreEn" timestamp with time zone DEFAULT now() NOT NULL,
    "ProFotEliEn" timestamp with time zone,
    "ProFotEliPor" uuid,
    "ProFotCre" text,
    "ProFotCreUrl" text,
    CONSTRAINT "ProductoFoto_alto_check" CHECK ((("ProFotAlt" >= 1) AND ("ProFotAlt" <= 1200))),
    CONSTRAINT "ProductoFoto_ancho_check" CHECK ((("ProFotAnc" >= 1) AND ("ProFotAnc" <= 1200))),
    CONSTRAINT "ProductoFoto_check" CHECK (("ProFotGraId" <> "ProFotMinId")),
    CONSTRAINT "ProductoFoto_check1" CHECK ((NOT ("ProFotPri" AND ("ProFotEliEn" IS NOT NULL)))),
    CONSTRAINT "ProductoFoto_credito_check" CHECK ((("ProFotCre" IS NULL) OR ((length("ProFotCre") >= 3) AND (length("ProFotCre") <= 300)))),
    CONSTRAINT "ProductoFoto_credito_url_check" CHECK ((("ProFotCreUrl" IS NULL) OR ("ProFotCreUrl" ~ '^https://[^\s<>"]+$'::text)))
);

ALTER TABLE "Producto" ALTER COLUMN "ProId" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "Producto_ProId_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE "Proveedor" (
    "PrvId" integer NOT NULL,
    "PrvCueId" uuid,
    "PrvNom" text NOT NULL,
    "PrvTipDoc" text,
    "PrvNumDoc" text,
    "PrvPai" text,
    "PrvCiu" text,
    "PrvDir" text,
    "PrvTel" text,
    "PrvCor" text,
    "PrvCatId" integer,
    "PrvImaUrl" text,
    "PrvAct" boolean DEFAULT true NOT NULL,
    "PrvCrePor" uuid,
    "PrvCreEn" timestamp with time zone DEFAULT now() NOT NULL,
    "PrvWha" text,
    "PrvActEn" timestamp with time zone DEFAULT now() NOT NULL,
    "PrvActPor" uuid,
    CONSTRAINT "Proveedor_whatsapp_e164" CHECK ((("PrvWha" IS NULL) OR ("PrvWha" ~ '^\+[1-9][0-9]{7,14}$'::text)))
);

CREATE TABLE "ProveedorCategoria" (
    "PrvCatPrvId" integer NOT NULL,
    "PrvCatCatId" integer NOT NULL
);

CREATE VIEW "ProveedorDesempeno" AS
 SELECT "CalPrvPrvId" AS "PrvDesPrvId",
    round(avg("CalPrvPun"), 2) AS "PrvDesPro",
    count(*) AS "PrvDesCan"
   FROM "CalificacionProveedor"
  GROUP BY "CalPrvPrvId";

ALTER TABLE "Proveedor" ALTER COLUMN "PrvId" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "Proveedor_PrvId_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE "Repositorio" (
    "RepSec" integer NOT NULL,
    "RepCod" text NOT NULL,
    "RepNom" text NOT NULL,
    "RepCar" text NOT NULL,
    "RepMaxByt" integer NOT NULL,
    "RepTip" text[] NOT NULL,
    "RepTipPos" text[] NOT NULL,
    "RepDes" text,
    "RepActEn" timestamp with time zone DEFAULT now() NOT NULL,
    "RepActPor" uuid,
    "RepUbi" text,
    CONSTRAINT "Repositorio_carpeta_check" CHECK (("RepCar" ~ '^[a-z0-9_-]+(/[a-z0-9_-]+)*$'::text)),
    CONSTRAINT "Repositorio_codigo_check" CHECK (("RepCod" ~ '^[A-Z][A-Z0-9_]{1,29}$'::text)),
    CONSTRAINT "Repositorio_max_bytes_check" CHECK ((("RepMaxByt" >= 10240) AND ("RepMaxByt" <= 20971520))),
    CONSTRAINT "Repositorio_nombre_check" CHECK (((length("RepNom") >= 3) AND (length("RepNom") <= 60))),
    CONSTRAINT "Repositorio_tipos_catalogo" CHECK (("RepTipPos" <@ ARRAY['pdf'::text, 'jpg'::text, 'jpeg'::text, 'png'::text, 'webp'::text, 'docx'::text, 'xlsx'::text])),
    CONSTRAINT "Repositorio_tipos_validos" CHECK (((cardinality("RepTip") >= 1) AND ("RepTip" <@ "RepTipPos"))),
    CONSTRAINT "Repositorio_ubicacion_check" CHECK ((("RepUbi" IS NULL) OR ((length("RepUbi") >= 3) AND (length("RepUbi") <= 260))))
);

ALTER TABLE "Repositorio" ALTER COLUMN "RepSec" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "Repositorio_RepSec_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE "UsuarioDocumento" (
    "UsuDocId" uuid DEFAULT gen_random_uuid() NOT NULL,
    "UsuDocCueId" uuid NOT NULL,
    "UsuDocArcId" uuid NOT NULL,
    "UsuDocTip" text NOT NULL,
    "UsuDocTit" text NOT NULL,
    "UsuDocCrePor" uuid NOT NULL,
    "UsuDocCreEn" timestamp with time zone DEFAULT now() NOT NULL,
    "UsuDocEliEn" timestamp with time zone,
    "UsuDocEliPor" uuid,
    CONSTRAINT "UsuarioDocumento_tipo_check" CHECK (("UsuDocTip" = ANY (ARRAY['hoja_vida'::text, 'identidad'::text, 'certificado_estudio'::text, 'certificado_laboral'::text, 'contrato'::text, 'otro'::text]))),
    CONSTRAINT "UsuarioDocumento_titulo_check" CHECK (((length("UsuDocTit") >= 2) AND (length("UsuDocTit") <= 80)))
);

ALTER TABLE ONLY "Archivo"
    ADD CONSTRAINT "Archivo_pkey" PRIMARY KEY ("ArcId");

ALTER TABLE ONLY "Archivo"
    ADD CONSTRAINT "Archivo_ruta_key" UNIQUE ("ArcRut");

ALTER TABLE ONLY "Auditoria"
    ADD CONSTRAINT "Auditoria_pkey" PRIMARY KEY ("AudId");

ALTER TABLE ONLY "CalificacionProveedor"
    ADD CONSTRAINT "CalificacionProveedor_orden_id_key" UNIQUE ("CalPrvOrdComId");

ALTER TABLE ONLY "CalificacionProveedor"
    ADD CONSTRAINT "CalificacionProveedor_pkey" PRIMARY KEY ("CalPrvId");

ALTER TABLE ONLY "Caracteristica"
    ADD CONSTRAINT "Caracteristica_pkey" PRIMARY KEY ("CarId");

ALTER TABLE ONLY "Categoria"
    ADD CONSTRAINT "Categoria_nombre_key" UNIQUE ("CatNom");

ALTER TABLE ONLY "Categoria"
    ADD CONSTRAINT "Categoria_pkey" PRIMARY KEY ("CatId");

ALTER TABLE ONLY "OrdenCompraDetalle"
    ADD CONSTRAINT "OrdenCompraDetalle_pkey" PRIMARY KEY ("OrdComDetId");

ALTER TABLE ONLY "OrdenCompra"
    ADD CONSTRAINT "OrdenCompra_pkey" PRIMARY KEY ("OrdComId");

ALTER TABLE ONLY "Parametro"
    ADD CONSTRAINT "Parametro_pkey" PRIMARY KEY ("ParCla");

ALTER TABLE ONLY "Perfil"
    ADD CONSTRAINT "Perfil_pkey" PRIMARY KEY ("PerCueId");

ALTER TABLE ONLY "ProductoCaracteristica"
    ADD CONSTRAINT "ProductoCaracteristica_pkey" PRIMARY KEY ("ProCarProId", "ProCarCarId");

ALTER TABLE ONLY "ProductoFoto"
    ADD CONSTRAINT "ProductoFoto_grande_id_key" UNIQUE ("ProFotGraId");

ALTER TABLE ONLY "ProductoFoto"
    ADD CONSTRAINT "ProductoFoto_mini_id_key" UNIQUE ("ProFotMinId");

ALTER TABLE ONLY "ProductoFoto"
    ADD CONSTRAINT "ProductoFoto_pkey" PRIMARY KEY ("ProFotId");

ALTER TABLE ONLY "Producto"
    ADD CONSTRAINT "Producto_pkey" PRIMARY KEY ("ProId");

ALTER TABLE ONLY "ProveedorCategoria"
    ADD CONSTRAINT "ProveedorCategoria_pkey" PRIMARY KEY ("PrvCatPrvId", "PrvCatCatId");

ALTER TABLE ONLY "Proveedor"
    ADD CONSTRAINT "Proveedor_cuenta_id_key" UNIQUE ("PrvCueId");

ALTER TABLE ONLY "Proveedor"
    ADD CONSTRAINT "Proveedor_pkey" PRIMARY KEY ("PrvId");

ALTER TABLE "Proveedor"
    ADD CONSTRAINT "Proveedor_telefono_e164" CHECK ((("PrvTel" IS NULL) OR ("PrvTel" ~ '^\+[1-9][0-9]{7,14}$'::text))) NOT VALID;

ALTER TABLE ONLY "Repositorio"
    ADD CONSTRAINT "Repositorio_pkey" PRIMARY KEY ("RepCod");

ALTER TABLE ONLY "Repositorio"
    ADD CONSTRAINT "Repositorio_secuencia_key" UNIQUE ("RepSec");

ALTER TABLE ONLY "UsuarioDocumento"
    ADD CONSTRAINT "UsuarioDocumento_archivo_id_key" UNIQUE ("UsuDocArcId");

ALTER TABLE ONLY "UsuarioDocumento"
    ADD CONSTRAINT "UsuarioDocumento_pkey" PRIMARY KEY ("UsuDocId");

CREATE INDEX ix_archivo_entidad ON "Archivo" USING btree ("ArcEnt", "ArcEntId");

CREATE INDEX ix_auditoria_fecha ON "Auditoria" USING btree ("AudCreEn" DESC);

CREATE INDEX ix_calif_proveedor ON "CalificacionProveedor" USING btree ("CalPrvPrvId");

CREATE INDEX ix_item_orden ON "OrdenCompraDetalle" USING btree ("OrdComDetOrdComId");

CREATE INDEX ix_orden_estado ON "OrdenCompra" USING btree ("OrdComEst");

CREATE INDEX ix_orden_proveedor ON "OrdenCompra" USING btree ("OrdComPrvId");

CREATE INDEX ix_producto_categoria ON "Producto" USING btree ("ProCatId");

CREATE INDEX ix_producto_foto_producto ON "ProductoFoto" USING btree ("ProFotProId") WHERE ("ProFotEliEn" IS NULL);

CREATE INDEX ix_producto_proveedor ON "Producto" USING btree ("ProPrvId");

CREATE INDEX ix_proveedor_categoria ON "Proveedor" USING btree ("PrvCatId");

CREATE INDEX ix_proveedor_categoria_cat ON "ProveedorCategoria" USING btree ("PrvCatCatId");

CREATE INDEX ix_usuario_documento ON "UsuarioDocumento" USING btree ("UsuDocCueId") WHERE ("UsuDocEliEn" IS NULL);

CREATE UNIQUE INDEX ux_caracteristica_nombre ON "Caracteristica" USING btree ("CarCatId", lower("CarNom"));

CREATE UNIQUE INDEX ux_categoria_nombre ON "Categoria" USING btree (lower("CatNom"));

CREATE UNIQUE INDEX ux_producto_foto_principal ON "ProductoFoto" USING btree ("ProFotProId") WHERE "ProFotPri";

ALTER TABLE ONLY "Archivo"
    ADD CONSTRAINT "Archivo_eliminado_por_fkey" FOREIGN KEY ("ArcEliPor") REFERENCES "Perfil"("PerCueId");

ALTER TABLE ONLY "Archivo"
    ADD CONSTRAINT "Archivo_repositorio_fkey" FOREIGN KEY ("ArcRepCod") REFERENCES "Repositorio"("RepCod");

ALTER TABLE ONLY "Archivo"
    ADD CONSTRAINT "Archivo_subido_por_fkey" FOREIGN KEY ("ArcSubPor") REFERENCES "Perfil"("PerCueId");

ALTER TABLE ONLY "Auditoria"
    ADD CONSTRAINT "Auditoria_usuario_id_fkey" FOREIGN KEY ("AudCueId") REFERENCES "Perfil"("PerCueId");

ALTER TABLE ONLY "CalificacionProveedor"
    ADD CONSTRAINT "CalificacionProveedor_calificado_por_fkey" FOREIGN KEY ("CalPrvCalPor") REFERENCES "Perfil"("PerCueId");

ALTER TABLE ONLY "CalificacionProveedor"
    ADD CONSTRAINT "CalificacionProveedor_orden_id_fkey" FOREIGN KEY ("CalPrvOrdComId") REFERENCES "OrdenCompra"("OrdComId");

ALTER TABLE ONLY "CalificacionProveedor"
    ADD CONSTRAINT "CalificacionProveedor_proveedor_id_fkey" FOREIGN KEY ("CalPrvPrvId") REFERENCES "Proveedor"("PrvId");

ALTER TABLE ONLY "Caracteristica"
    ADD CONSTRAINT "Caracteristica_categoria_id_fkey" FOREIGN KEY ("CarCatId") REFERENCES "Categoria"("CatId");

ALTER TABLE ONLY "OrdenCompraDetalle"
    ADD CONSTRAINT "OrdenCompraDetalle_orden_id_fkey" FOREIGN KEY ("OrdComDetOrdComId") REFERENCES "OrdenCompra"("OrdComId") ON DELETE CASCADE;

ALTER TABLE ONLY "OrdenCompraDetalle"
    ADD CONSTRAINT "OrdenCompraDetalle_producto_id_fkey" FOREIGN KEY ("OrdComDetProId") REFERENCES "Producto"("ProId");

ALTER TABLE ONLY "OrdenCompra"
    ADD CONSTRAINT "OrdenCompra_creada_por_fkey" FOREIGN KEY ("OrdComCrePor") REFERENCES "Perfil"("PerCueId");

ALTER TABLE ONLY "OrdenCompra"
    ADD CONSTRAINT "OrdenCompra_proveedor_id_fkey" FOREIGN KEY ("OrdComPrvId") REFERENCES "Proveedor"("PrvId");

ALTER TABLE ONLY "Perfil"
    ADD CONSTRAINT "Perfil_foto_id_fkey" FOREIGN KEY ("PerFotId") REFERENCES "Archivo"("ArcId");

ALTER TABLE ONLY "ProductoCaracteristica"
    ADD CONSTRAINT "ProductoCaracteristica_caracteristica_id_fkey" FOREIGN KEY ("ProCarCarId") REFERENCES "Caracteristica"("CarId");

ALTER TABLE ONLY "ProductoCaracteristica"
    ADD CONSTRAINT "ProductoCaracteristica_producto_id_fkey" FOREIGN KEY ("ProCarProId") REFERENCES "Producto"("ProId");

ALTER TABLE ONLY "ProductoFoto"
    ADD CONSTRAINT "ProductoFoto_creado_por_fkey" FOREIGN KEY ("ProFotCrePor") REFERENCES "Perfil"("PerCueId");

ALTER TABLE ONLY "ProductoFoto"
    ADD CONSTRAINT "ProductoFoto_eliminado_por_fkey" FOREIGN KEY ("ProFotEliPor") REFERENCES "Perfil"("PerCueId");

ALTER TABLE ONLY "ProductoFoto"
    ADD CONSTRAINT "ProductoFoto_grande_id_fkey" FOREIGN KEY ("ProFotGraId") REFERENCES "Archivo"("ArcId");

ALTER TABLE ONLY "ProductoFoto"
    ADD CONSTRAINT "ProductoFoto_mini_id_fkey" FOREIGN KEY ("ProFotMinId") REFERENCES "Archivo"("ArcId");

ALTER TABLE ONLY "ProductoFoto"
    ADD CONSTRAINT "ProductoFoto_producto_id_fkey" FOREIGN KEY ("ProFotProId") REFERENCES "Producto"("ProId");

ALTER TABLE ONLY "Producto"
    ADD CONSTRAINT "Producto_actualizado_por_fkey" FOREIGN KEY ("ProActPor") REFERENCES "Perfil"("PerCueId");

ALTER TABLE ONLY "Producto"
    ADD CONSTRAINT "Producto_categoria_id_fkey" FOREIGN KEY ("ProCatId") REFERENCES "Categoria"("CatId");

ALTER TABLE ONLY "Producto"
    ADD CONSTRAINT "Producto_creado_por_fkey" FOREIGN KEY ("ProCrePor") REFERENCES "Perfil"("PerCueId");

ALTER TABLE ONLY "Producto"
    ADD CONSTRAINT "Producto_proveedor_id_fkey" FOREIGN KEY ("ProPrvId") REFERENCES "Proveedor"("PrvId");

ALTER TABLE ONLY "ProveedorCategoria"
    ADD CONSTRAINT "ProveedorCategoria_categoria_id_fkey" FOREIGN KEY ("PrvCatCatId") REFERENCES "Categoria"("CatId");

ALTER TABLE ONLY "ProveedorCategoria"
    ADD CONSTRAINT "ProveedorCategoria_proveedor_id_fkey" FOREIGN KEY ("PrvCatPrvId") REFERENCES "Proveedor"("PrvId");

ALTER TABLE ONLY "Proveedor"
    ADD CONSTRAINT "Proveedor_actualizado_por_fkey" FOREIGN KEY ("PrvActPor") REFERENCES "Perfil"("PerCueId");

ALTER TABLE ONLY "Proveedor"
    ADD CONSTRAINT "Proveedor_categoria_id_fkey" FOREIGN KEY ("PrvCatId") REFERENCES "Categoria"("CatId");

ALTER TABLE ONLY "Proveedor"
    ADD CONSTRAINT "Proveedor_creado_por_fkey" FOREIGN KEY ("PrvCrePor") REFERENCES "Perfil"("PerCueId");

ALTER TABLE ONLY "Proveedor"
    ADD CONSTRAINT "Proveedor_cuenta_id_fkey" FOREIGN KEY ("PrvCueId") REFERENCES "Perfil"("PerCueId");

ALTER TABLE ONLY "UsuarioDocumento"
    ADD CONSTRAINT "UsuarioDocumento_archivo_id_fkey" FOREIGN KEY ("UsuDocArcId") REFERENCES "Archivo"("ArcId");

ALTER TABLE ONLY "UsuarioDocumento"
    ADD CONSTRAINT "UsuarioDocumento_creado_por_fkey" FOREIGN KEY ("UsuDocCrePor") REFERENCES "Perfil"("PerCueId");

ALTER TABLE ONLY "UsuarioDocumento"
    ADD CONSTRAINT "UsuarioDocumento_cuenta_id_fkey" FOREIGN KEY ("UsuDocCueId") REFERENCES "Perfil"("PerCueId");

ALTER TABLE ONLY "UsuarioDocumento"
    ADD CONSTRAINT "UsuarioDocumento_eliminado_por_fkey" FOREIGN KEY ("UsuDocEliPor") REFERENCES "Perfil"("PerCueId");

-- Datos de referencia
INSERT INTO "Categoria" ("CatId", "CatNom", "CatDes", "CatImaUrl", "CatAct", "CatActEn", "CatActPor") OVERRIDING SYSTEM VALUE VALUES (1, 'Canastas', 'Canastas colgantes metálicas con estopa de plástico o de coco, cadenas y repuestos.', '/img/cat-canastas.webp', true, '2026-12-03 03:40:39.695015+00', NULL);
INSERT INTO "Categoria" ("CatId", "CatNom", "CatDes", "CatImaUrl", "CatAct", "CatActEn", "CatActPor") OVERRIDING SYSTEM VALUE VALUES (2, 'Abonos-Tierra', 'Abonos, fertilizantes, compost, sustratos y tierras.', '/img/cat-abonos.webp', true, '2026-12-03 03:40:39.695015+00', NULL);
INSERT INTO "Categoria" ("CatId", "CatNom", "CatDes", "CatImaUrl", "CatAct", "CatActEn", "CatActPor") OVERRIDING SYSTEM VALUE VALUES (3, 'Materas', 'Materas de barro, cerámica y arcilla para interior y exterior.', '/img/cat-materas.webp', true, '2026-12-03 03:40:39.695015+00', NULL);
INSERT INTO "Categoria" ("CatId", "CatNom", "CatDes", "CatImaUrl", "CatAct", "CatActEn", "CatActPor") OVERRIDING SYSTEM VALUE VALUES (4, 'Artesanías', 'Piezas artesanales de barro y cerámica para decorar.', '/img/cat-artesanias.webp', true, '2026-12-03 03:40:39.695015+00', NULL);
INSERT INTO "Categoria" ("CatId", "CatNom", "CatDes", "CatImaUrl", "CatAct", "CatActEn", "CatActPor") OVERRIDING SYSTEM VALUE VALUES (5, 'Plantas', 'Plantas ornamentales, de interior y exterior, aromáticas y bonsáis.', '/img/cat-plantas.webp', true, '2026-12-03 03:40:39.695015+00', NULL);
INSERT INTO "Categoria" ("CatId", "CatNom", "CatDes", "CatImaUrl", "CatAct", "CatActEn", "CatActPor") OVERRIDING SYSTEM VALUE VALUES (6, 'Soportes', 'Platos y bases para materas, de barro o de plástico, en formas redondas, cuadradas, rectangulares y más.', '/img/cat-soportes.webp', true, '2026-12-03 03:40:39.763916+00', NULL);

INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (1, 5, 'Luz', 'opciones', NULL, '{"Sol directo",Semisombra,Sombra,"Luz indirecta"}', 1, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (2, 5, 'Riego', 'opciones', NULL, '{Frecuente,Moderado,Escaso}', 2, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (3, 5, 'Ubicación', 'opciones', NULL, '{Interior,Exterior,"Interior y exterior"}', 3, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (4, 5, 'Altura aproximada', 'numero', 'cm', NULL, 4, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (5, 3, 'Material', 'opciones', NULL, '{Barro,Cerámica,Arcilla,Otro}', 1, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (6, 3, 'Diámetro', 'numero', 'cm', NULL, 2, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (7, 3, 'Altura', 'numero', 'cm', NULL, 3, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (8, 3, 'Tiene drenaje', 'si_no', NULL, NULL, 4, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (9, 2, 'Presentación', 'numero', 'kg', NULL, 1, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (10, 2, 'Origen', 'opciones', NULL, '{Orgánico,Mineral,Mixto}', 2, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (11, 2, 'Uso recomendado', 'texto', NULL, NULL, 3, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (12, 4, 'Material', 'opciones', NULL, '{Barro,Cerámica,Arcilla,Otro}', 1, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (13, 4, 'Medidas', 'texto', NULL, NULL, 2, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (15, 1, 'Estopa', 'opciones', NULL, '{Plástico,Coco,"Sin estopa"}', 2, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (16, 1, 'Diámetro', 'numero', 'cm', NULL, 3, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (17, 6, 'Color', 'texto', NULL, NULL, 4, true, true, '2026-12-03 03:40:39.763916+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (18, 6, 'Material', 'opciones', NULL, '{Barro,Plástico}', 1, true, true, '2026-12-03 03:40:39.763916+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (19, 6, 'Forma', 'opciones', NULL, '{Redonda,Cuadrada,Rectangular,Ovalada,Otra}', 2, true, true, '2026-12-03 03:40:39.763916+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (20, 6, 'Medida (diámetro o lado)', 'numero', 'cm', NULL, 3, true, true, '2026-12-03 03:40:39.763916+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (14, 1, 'Tipo de artículo', 'opciones', NULL, '{"Canasta completa","Canasta sola con cadena","Canasta sola","Cadena sola","Estopa sola"}', 1, true, true, '2026-12-03 03:40:39.695015+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (21, 1, 'Largo de la cadena', 'numero', 'cm', NULL, 6, true, true, '2026-12-03 03:40:39.763916+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (22, 1, 'Color', 'texto', NULL, NULL, 5, true, true, '2026-12-03 03:40:39.763916+00');
INSERT INTO "Caracteristica" ("CarId", "CarCatId", "CarNom", "CarTip", "CarUni", "CarOpc", "CarOrd", "CarPub", "CarAct", "CarCreEn") OVERRIDING SYSTEM VALUE VALUES (23, 1, 'Profundidad', 'numero', 'cm', NULL, 4, true, true, '2026-12-03 03:40:39.763916+00');

INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParMin", "ParMax", "ParPub", "ParActPor", "ParActEn") VALUES ('empresa.nombre', 'Vivero Las Magnolias', 'texto', 'Empresa', 'Nombre del vivero', NULL, NULL, true, NULL, '2026-12-03 03:40:39.621481+00');
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParMin", "ParMax", "ParPub", "ParActPor", "ParActEn") VALUES ('empresa.telefono', '', 'telefono', 'Empresa', 'Teléfono de contacto', NULL, NULL, true, NULL, '2026-12-03 03:40:39.621481+00');
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParMin", "ParMax", "ParPub", "ParActPor", "ParActEn") VALUES ('empresa.whatsapp', '', 'whatsapp', 'Empresa', 'WhatsApp de atención, con indicativo (ej. +57 300 123 4567)', NULL, NULL, true, NULL, '2026-12-03 03:40:39.621481+00');
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParMin", "ParMax", "ParPub", "ParActPor", "ParActEn") VALUES ('empresa.direccion', '', 'texto', 'Empresa', 'Dirección del vivero', NULL, NULL, true, NULL, '2026-12-03 03:40:39.621481+00');
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParMin", "ParMax", "ParPub", "ParActPor", "ParActEn") VALUES ('empresa.correo', '', 'correo', 'Empresa', 'Correo de contacto', NULL, NULL, false, NULL, '2026-12-03 03:40:39.621481+00');
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParMin", "ParMax", "ParPub", "ParActPor", "ParActEn") VALUES ('empresa.nit', '', 'texto', 'Empresa', 'NIT o documento de la empresa', NULL, NULL, false, NULL, '2026-12-03 03:40:39.621481+00');
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParMin", "ParMax", "ParPub", "ParActPor", "ParActEn") VALUES ('inventario.iva_por_defecto', '19', 'decimal', 'Inventario', 'IVA por defecto para productos nuevos (%)', 0, 100, false, NULL, '2026-12-03 03:40:39.621481+00');
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParMin", "ParMax", "ParPub", "ParActPor", "ParActEn") VALUES ('alertas.dias_entrega_sin_confirmar', '3', 'entero', 'Alertas', 'Días tras los cuales una entrega sin confirmar genera alerta', 1, 90, false, NULL, '2026-12-03 03:40:39.621481+00');
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParMin", "ParMax", "ParPub", "ParActPor", "ParActEn") VALUES ('alertas.meses_proveedor_inactivo', '3', 'entero', 'Alertas', 'Meses sin pedidos para considerar inactivo a un proveedor', 1, 60, false, NULL, '2026-12-03 03:40:39.621481+00');
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParMin", "ParMax", "ParPub", "ParActPor", "ParActEn") VALUES ('pedidos.prefijo', 'PED', 'texto', 'Pedidos', 'Prefijo del consecutivo de pedidos', NULL, NULL, false, NULL, '2026-12-03 03:40:39.621481+00');
INSERT INTO "Parametro" ("ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParMin", "ParMax", "ParPub", "ParActPor", "ParActEn") VALUES ('inventario.stock_minimo_por_defecto', '5', 'entero', 'Inventario', 'Mínimo de unidades por defecto para productos nuevos', 0, 9999, false, NULL, '2026-12-03 03:40:39.621481+00');

INSERT INTO "Repositorio" ("RepSec", "RepCod", "RepNom", "RepCar", "RepMaxByt", "RepTip", "RepTipPos", "RepDes", "RepActEn", "RepActPor", "RepUbi") OVERRIDING SYSTEM VALUE VALUES (3, 'FOTO_PRODUCTO', 'Fotos de producto', 'imagenes', 409600, '{webp}', '{webp}', 'imagenes/{categoría}/{producto}/ · el navegador las convierte a WebP (grande y miniatura)', '2026-12-03 03:40:39.734469+00', NULL, NULL);
INSERT INTO "Repositorio" ("RepSec", "RepCod", "RepNom", "RepCar", "RepMaxByt", "RepTip", "RepTipPos", "RepDes", "RepActEn", "RepActPor", "RepUbi") OVERRIDING SYSTEM VALUE VALUES (1, 'FOTO_PERFIL', 'Fotos de perfil', 'usuarios', 614400, '{webp,jpg,png,jpeg}', '{webp,jpg,jpeg,png}', 'usuarios/{persona}/ · el navegador la reduce a 256 px antes de subirla', '2026-12-03 03:40:39.734469+00', NULL, NULL);
INSERT INTO "Repositorio" ("RepSec", "RepCod", "RepNom", "RepCar", "RepMaxByt", "RepTip", "RepTipPos", "RepDes", "RepActEn", "RepActPor", "RepUbi") OVERRIDING SYSTEM VALUE VALUES (2, 'DOC_USUARIO', 'Documentos de usuarios', 'usuarios', 5242880, '{pdf,jpg,png,webp,jpeg}', '{pdf,jpg,jpeg,png,webp,docx,xlsx}', 'usuarios/{persona}/documentos/ · privados', '2026-12-03 03:40:39.734469+00', NULL, NULL);

SELECT pg_catalog.setval('"Caracteristica_CarId_seq"', 23, true);

SELECT pg_catalog.setval('"Categoria_CatId_seq"', 6, true);

SELECT pg_catalog.setval('"Repositorio_RepSec_seq"', 3, true);
