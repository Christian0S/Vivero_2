-- Paso 6F: preguntas de seguridad. Cada cuenta responde 5 preguntas de un banco, para que «Olvidé mi contraseña» (6G)
-- no dependa solo del correo. Las respuestas se guardan con huella salada (argon2id, como la contraseña), después de
-- quitar mayúsculas, tildes y espacios de más: nadie puede leerlas. Nada se borra: una pregunta del banco se desactiva
-- y las respuestas anteriores de una cuenta quedan inactivas con su fecha.
-- EN: Step 6F: security questions. Each account answers 5 questions from a bank. Answers are stored as salted hashes
-- (argon2id) after normalizing case, accents and spaces. Nothing is deleted: questions and old answers are deactivated.

CREATE TABLE "PreguntaSeguridad" (
  "PreSegId"     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "PreSegTex"    text NOT NULL CONSTRAINT "PreguntaSeguridad_texto_check" CHECK (length(btrim("PreSegTex")) BETWEEN 10 AND 120),
  "PreSegAct"    boolean NOT NULL DEFAULT true,
  "PreSegCreEn"  timestamptz NOT NULL DEFAULT now(),
  -- Sin llave a Cuenta, como en Rol: el banco es un catálogo y no depende de las cuentas. | EN: No FK, like Rol.
  "PreSegCrePor" uuid,
  "PreSegActEn"  timestamptz NOT NULL DEFAULT now(),
  "PreSegActPor" uuid
);
-- El texto no se repite (sin importar mayúsculas ni espacios). | EN: Unique text (case and spaces ignored).
CREATE UNIQUE INDEX "PreguntaSeguridad_texto_unico" ON "PreguntaSeguridad" (lower(regexp_replace(btrim("PreSegTex"), '\s+', ' ', 'g')));

CREATE TABLE "CuentaPregunta" (
  "CuePreId"     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "CuePreCueId"  uuid NOT NULL REFERENCES "Cuenta"("CueId") ON DELETE CASCADE,
  "CuePrePreId"  integer NOT NULL REFERENCES "PreguntaSeguridad"("PreSegId"),
  "CuePreHue"    text NOT NULL,
  "CuePreAct"    boolean NOT NULL DEFAULT true,
  "CuePreCreEn"  timestamptz NOT NULL DEFAULT now(),
  -- Cuándo y quién la dejó sin efecto (la persona al cambiarlas, o quien las reinició). | EN: When and who retired it.
  "CuePreDesEn"  timestamptz,
  "CuePreDesPor" uuid REFERENCES "Cuenta"("CueId")
);
-- Una pregunta vigente una sola vez por cuenta. | EN: A current question only once per account.
CREATE UNIQUE INDEX "CuentaPregunta_vigente_unica" ON "CuentaPregunta" ("CuePreCueId", "CuePrePreId") WHERE "CuePreAct";
CREATE INDEX "CuentaPregunta_cuenta" ON "CuentaPregunta" ("CuePreCueId") WHERE "CuePreAct";

-- Las 20 preguntas iniciales (aprobadas el 2026-12-12). | EN: The 20 initial questions (approved 2026-12-12).
INSERT INTO "PreguntaSeguridad" ("PreSegTex") VALUES
  ('¿Cómo se llamaba tu primera mascota?'),
  ('¿En qué ciudad nació tu mamá?'),
  ('¿Cuál es el apellido de tu profesor o profesora favorita del colegio?'),
  ('¿Cómo se llamaba tu mejor amigo o amiga de la infancia?'),
  ('¿Cuál fue tu primer trabajo?'),
  ('¿En qué barrio vivías a los 10 años?'),
  ('¿Cómo se llamaba tu colegio de primaria?'),
  ('¿Cuál es el segundo nombre de tu abuelo materno?'),
  ('¿De qué marca fue tu primer celular?'),
  ('¿Cuál fue el primer concierto al que fuiste?'),
  ('¿Cómo se llamaba la calle donde creciste?'),
  ('¿Cuál era tu comida favorita de niño o niña?'),
  ('¿A qué lugar fue tu primer paseo en familia?'),
  ('¿Qué apodo te decían en tu familia?'),
  ('¿Cómo se llamaba tu primer jefe o jefa?'),
  ('¿Cuál fue el primer carro o moto de tu familia?'),
  ('¿Cuál es la película que más veces has visto?'),
  ('¿Cuál era tu materia favorita en el colegio?'),
  ('¿Cómo se llama el pueblo o la vereda de tus abuelos?'),
  ('¿Cuál fue el primer libro que te gustó?');

-- Permisos del banco de preguntas. Al empezar solo el Administrador (que tiene todos). | EN: Question bank permissions.
INSERT INTO "Permiso" ("PrmCod", "PrmDes", "PrmPan", "PrmCla", "PrmAlc", "PrmOrd", "PrmGrp", "PrmTot") VALUES
  ('preguntas.total',      'Control total de las preguntas de seguridad (todas sus acciones)',          'Preguntas de seguridad', 'plataforma', 'interno', 91, 'preguntas', true),
  ('preguntas.ver',        'Ver el banco de preguntas de seguridad (nunca las respuestas)',             'Preguntas de seguridad', 'plataforma', 'interno', 92, 'preguntas', false),
  ('preguntas.crear',      'Crear preguntas de seguridad',                                              'Preguntas de seguridad', 'plataforma', 'interno', 93, 'preguntas', false),
  ('preguntas.editar',     'Corregir el texto de una pregunta de seguridad',                            'Preguntas de seguridad', 'plataforma', 'interno', 93, 'preguntas', false),
  ('preguntas.desactivar', 'Desactivar o activar preguntas de seguridad (quien la tenía elige otra)',   'Preguntas de seguridad', 'plataforma', 'interno', 93, 'preguntas', false);

-- Eventos nuevos de la bitácora. | EN: New security log events.
ALTER TABLE "BitacoraSeguridad" DROP CONSTRAINT "BitacoraSeguridad_tipo_check";
ALTER TABLE "BitacoraSeguridad" ADD CONSTRAINT "BitacoraSeguridad_tipo_check" CHECK ("BitSegTip" = ANY (ARRAY['login_ok', 'login_fallido', 'bloqueo', 'logout', 'refresh',
  'refresh_reutilizado', 'clave_cambiada', 'cuenta_creada', 'cuenta_modificada', 'clave_restablecida', 'permisos_modificados', 'desbloqueo', 'correo_prueba',
  'contacto_cambiado', 'rol_creado', 'rol_modificado', 'rol_desactivado', 'rol_activado', 'permiso_solicitado', 'permiso_aprobado', 'permiso_rechazado', 'permiso_retirado',
  'correo_configurado', 'correo_config_rechazada', 'preguntas_configuradas', 'preguntas_cambiadas', 'preguntas_reiniciadas', 'preguntas_clave_fallida']));
