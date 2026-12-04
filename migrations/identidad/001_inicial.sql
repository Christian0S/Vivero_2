-- Base de identidad: cuentas, roles, permisos, sesiones y bitácora de seguridad.
-- Estructura inicial con la convención de nombres: tablas en singular (PascalCase) y columnas con el prefijo de su tabla.
-- Reemplaza a las migraciones 001 a 018 anteriores. Los cambios futuros van en migraciones nuevas (002, 003...).

CREATE TABLE "BitacoraSeguridad" (
    "BitSegId" bigint NOT NULL,
    "BitSegCueId" uuid,
    "BitSegEmaInt" text,
    "BitSegTip" text NOT NULL,
    "BitSegIp" text,
    "BitSegAge" text,
    "BitSegCreEn" timestamp with time zone DEFAULT now() NOT NULL,
    "BitSegActCueId" uuid,
    "BitSegDet" text,
    CONSTRAINT "BitacoraSeguridad_tipo_check" CHECK (("BitSegTip" = ANY (ARRAY['login_ok'::text, 'login_fallido'::text, 'bloqueo'::text, 'logout'::text, 'refresh'::text, 'refresh_reutilizado'::text, 'clave_cambiada'::text, 'cuenta_creada'::text, 'cuenta_modificada'::text, 'clave_restablecida'::text, 'permisos_modificados'::text])))
);

ALTER TABLE "BitacoraSeguridad" ALTER COLUMN "BitSegId" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "BitacoraSeguridad_BitSegId_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE "Cuenta" (
    "CueId" uuid DEFAULT gen_random_uuid() NOT NULL,
    "CueEma" text NOT NULL,
    "CuePas" text NOT NULL,
    "CueRolNom" text NOT NULL,
    "CueAct" boolean DEFAULT true NOT NULL,
    "CueCreEn" timestamp with time zone DEFAULT now() NOT NULL,
    "CueUltAcc" timestamp with time zone,
    "CueDebCamCla" boolean DEFAULT false NOT NULL
);

CREATE TABLE "Permiso" (
    "PrmCod" text NOT NULL,
    "PrmDes" text NOT NULL
);

CREATE TABLE "Rol" (
    "RolNom" text NOT NULL,
    "RolDes" text NOT NULL
);

CREATE TABLE "RolPermiso" (
    "RolPrmRolNom" text NOT NULL,
    "RolPrmPrmCod" text NOT NULL
);

CREATE TABLE "Sesion" (
    "SesId" uuid DEFAULT gen_random_uuid() NOT NULL,
    "SesCueId" uuid NOT NULL,
    "SesFam" uuid NOT NULL,
    "SesRefHue" text NOT NULL,
    "SesFamIni" timestamp with time zone NOT NULL,
    "SesExpEn" timestamp with time zone NOT NULL,
    "SesRotEn" timestamp with time zone,
    "SesRev" boolean DEFAULT false NOT NULL,
    "SesIp" text,
    "SesAge" text,
    "SesCreEn" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY "BitacoraSeguridad"
    ADD CONSTRAINT "BitacoraSeguridad_pkey" PRIMARY KEY ("BitSegId");

ALTER TABLE ONLY "Cuenta"
    ADD CONSTRAINT "Cuenta_pkey" PRIMARY KEY ("CueId");

ALTER TABLE ONLY "Permiso"
    ADD CONSTRAINT "Permiso_pkey" PRIMARY KEY ("PrmCod");

ALTER TABLE ONLY "RolPermiso"
    ADD CONSTRAINT "RolPermiso_pkey" PRIMARY KEY ("RolPrmRolNom", "RolPrmPrmCod");

ALTER TABLE ONLY "Rol"
    ADD CONSTRAINT "Rol_pkey" PRIMARY KEY ("RolNom");

ALTER TABLE ONLY "Sesion"
    ADD CONSTRAINT "Sesion_pkey" PRIMARY KEY ("SesId");

ALTER TABLE ONLY "Sesion"
    ADD CONSTRAINT "Sesion_refresh_huella_key" UNIQUE ("SesRefHue");

CREATE UNIQUE INDEX cuenta_email_unico ON "Cuenta" USING btree (lower("CueEma"));

CREATE INDEX ix_evento_correo ON "BitacoraSeguridad" USING btree (lower("BitSegEmaInt"), "BitSegTip", "BitSegCreEn" DESC);

CREATE INDEX ix_evento_cuenta ON "BitacoraSeguridad" USING btree ("BitSegCueId", "BitSegCreEn" DESC);

CREATE INDEX ix_evento_ip ON "BitacoraSeguridad" USING btree ("BitSegIp", "BitSegTip", "BitSegCreEn" DESC);

CREATE INDEX ix_sesion_cuenta ON "Sesion" USING btree ("SesCueId");

CREATE INDEX ix_sesion_familia ON "Sesion" USING btree ("SesFam");

ALTER TABLE ONLY "BitacoraSeguridad"
    ADD CONSTRAINT "BitacoraSeguridad_cuenta_id_fkey" FOREIGN KEY ("BitSegCueId") REFERENCES "Cuenta"("CueId") ON DELETE SET NULL;

ALTER TABLE ONLY "Cuenta"
    ADD CONSTRAINT "Cuenta_rol_fk" FOREIGN KEY ("CueRolNom") REFERENCES "Rol"("RolNom");

ALTER TABLE ONLY "RolPermiso"
    ADD CONSTRAINT "RolPermiso_permiso_fkey" FOREIGN KEY ("RolPrmPrmCod") REFERENCES "Permiso"("PrmCod") ON DELETE CASCADE;

ALTER TABLE ONLY "RolPermiso"
    ADD CONSTRAINT "RolPermiso_rol_fkey" FOREIGN KEY ("RolPrmRolNom") REFERENCES "Rol"("RolNom") ON DELETE CASCADE;

ALTER TABLE ONLY "Sesion"
    ADD CONSTRAINT "Sesion_cuenta_id_fkey" FOREIGN KEY ("SesCueId") REFERENCES "Cuenta"("CueId") ON DELETE CASCADE;

-- Datos de referencia
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('dashboard.ver', 'Ver el panel de inicio');
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('inventario.ver', 'Ver el inventario de productos');
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('proveedores.ver', 'Ver la lista de proveedores');
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('usuarios.admin', 'Crear y administrar cuentas de usuario');
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('permisos.admin', 'Cambiar qué puede hacer cada rol');
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('parametros.admin', 'Editar los parámetros del sistema (datos del vivero, alertas)');
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('inventario.editar', 'Crear y editar productos, y ajustar su stock');
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('proveedores.editar', 'Editar los datos de cualquier proveedor');
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('proveedor.editar_propio', 'Que un proveedor actualice los datos de contacto de su propia empresa');
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('categorias.admin', 'Crear y editar categorías y sus características');
INSERT INTO "Permiso" ("PrmCod", "PrmDes") VALUES ('repositorios.admin', 'Administrar los repositorios de archivos (ubicación, carpeta, tamaño y tipos)');

INSERT INTO "Rol" ("RolNom", "RolDes") VALUES ('administrador', 'Configura el sistema, los usuarios y los permisos');
INSERT INTO "Rol" ("RolNom", "RolDes") VALUES ('gerente', 'Representante legal; gestiona el negocio');
INSERT INTO "Rol" ("RolNom", "RolDes") VALUES ('empleado', 'Opera inventario y recepción de pedidos');
INSERT INTO "Rol" ("RolNom", "RolDes") VALUES ('proveedor', 'Usuario externo con acceso limitado');

INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('administrador', 'dashboard.ver');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('administrador', 'inventario.ver');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('administrador', 'proveedores.ver');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('administrador', 'usuarios.admin');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('administrador', 'permisos.admin');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('gerente', 'dashboard.ver');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('gerente', 'inventario.ver');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('gerente', 'proveedores.ver');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('empleado', 'dashboard.ver');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('empleado', 'inventario.ver');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('empleado', 'proveedores.ver');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('proveedor', 'dashboard.ver');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('administrador', 'parametros.admin');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('administrador', 'inventario.editar');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('gerente', 'inventario.editar');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('administrador', 'proveedores.editar');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('gerente', 'proveedores.editar');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('administrador', 'proveedor.editar_propio');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('proveedor', 'proveedor.editar_propio');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('administrador', 'categorias.admin');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('gerente', 'categorias.admin');
INSERT INTO "RolPermiso" ("RolPrmRolNom", "RolPrmPrmCod") VALUES ('administrador', 'repositorios.admin');
