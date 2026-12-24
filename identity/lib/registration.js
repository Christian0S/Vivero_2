// Registro de empleados desde el ingreso. La persona deja sus datos y su contraseña; confirma el correo con un
// enlace de un solo uso (24 horas) y la solicitud queda «pendiente» hasta que alguien con usuarios.crear la aprueba (se
// crea la cuenta) o la rechaza (con motivo). Con una rechazada, el mismo correo espera 7 días para pedir otra.
// EN: Employee sign-up: data and password, email confirmed by a 24-hour link, then approved or rejected.
const crypto = require('crypto');
const V = require('../../shared/validation');

const HORAS = 24, ESPERA_DIAS = 7;
// Pedidos cada 15 minutos: por correo y por equipo (IP). | EN: Requests per 15 minutes.
const VENTANA = 15, POR_CORREO = 5, POR_IP = 20;
// Documentos de una persona (el NIT es de empresas). | EN: Personal documents (NIT is for companies).
const TIPOS_DOC = V.TIPOS_DOC.filter(t => t !== 'NIT');

const huella = token => crypto.createHash('sha256').update(String(token)).digest('hex');

// Estado para mostrar: una sin confirmar cuyo enlace venció es «vencida». | EN: Display state.
const estadoSql = `CASE WHEN s."SolCueEst" = 'sin_confirmar' AND s."SolCueVenEn" <= now() THEN 'vencida' ELSE s."SolCueEst" END`;

// ¿Demasiados pedidos? (existan o no las cuentas). | EN: Request rate limit.
async function demasiadosPedidos(db, email, ip) {
  const f = await db.get(`SELECT
      count(*) FILTER (WHERE lower("BitSegEmaInt") = $1)::int AS correo, count(*) FILTER (WHERE "BitSegIp" = $2)::int AS ip
    FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'registro_pedido' AND "BitSegCreEn" > now() - interval '${VENTANA} minutes'`, [email, ip]);
  return f.correo >= POR_CORREO || f.ip >= POR_IP;
}

// Valida el formulario. Devuelve { error, campo } o { datos }. La contraseña se valida aparte (validarNueva).
// EN: Validates the form. Returns { error, campo } or { datos }. The password is checked separately.
// Nombres de persona: el registro es público y el nombre viaja en el correo a quienes crean usuarios; así no lleva
// enlaces, correos ni números (sin puntos ni @ ni dígitos).
// EN: Person names: sign-up is public and the name goes in the email to user admins, so no links, emails or digits.
const NOMBRE = /^\p{L}[\p{L}\p{M} '-]*$/u;
function validar(b) {
  const falla = (error, campo) => ({ error, campo });
  const email = String(b.email || '').trim().toLowerCase();
  if (!V.EMAIL.test(email) || email.length > 120) return falla('Escribe un correo válido', 'email');
  const nombre = V.nombrePersona(b.nombre, 1, 80); if (!nombre) return falla('Escribe tu nombre (máximo 80 caracteres)', 'nombre');
  if (!NOMBRE.test(nombre)) return falla('El nombre solo admite letras, espacios, apóstrofo y guion', 'nombre');
  const apellidos = V.nombrePersona(b.apellidos, 1, 80); if (!apellidos) return falla('Escribe tus apellidos (máximo 80 caracteres)', 'apellidos');
  if (!NOMBRE.test(apellidos)) return falla('Los apellidos solo admiten letras, espacios, apóstrofo y guion', 'apellidos');
  if (!TIPOS_DOC.includes(b.tipo_doc)) return falla('Elige el tipo de documento', 'tipo_doc');
  const numero = V.numeroDoc(b.numero_doc, b.tipo_doc);
  if (!numero || numero.error) return falla(numero?.error || 'Escribe el número de documento', 'numero_doc');
  const tel = V.telefono(b.telefono);
  if (!tel || tel.error) return falla(tel?.error || 'Escribe tu teléfono', 'telefono');
  return { datos: { email, nombre, apellidos, tipo_doc: b.tipo_doc, numero_doc: numero, telefono: tel } };
}

// Qué impide una solicitud nueva para ese correo: una cuenta, una en revisión o una rechazada hace menos de 7 días.
// EN: What blocks a new request for that email: an account, one under review, or one rejected less than 7 days ago.
async function impedimento(db, email) {
  if (await db.get('SELECT 1 AS x FROM "Cuenta" WHERE lower("CueEma") = $1', [email])) return { tipo: 'cuenta' };
  if (await db.get(`SELECT 1 AS x FROM "SolicitudCuenta" WHERE "SolCueEma" = $1 AND "SolCueEst" = 'pendiente'`, [email])) return { tipo: 'pendiente' };
  const r = await db.get(`SELECT "SolCueResEn" + interval '${ESPERA_DIAS} days' AS hasta FROM "SolicitudCuenta"
    WHERE "SolCueEma" = $1 AND "SolCueEst" = 'rechazada' AND "SolCueResEn" > now() - interval '${ESPERA_DIAS} days' ORDER BY "SolCueResEn" DESC LIMIT 1`, [email]);
  return r ? { tipo: 'rechazada', hasta: r.hasta } : null;
}

// Crea la solicitud (anula las anteriores sin confirmar del mismo correo). Devuelve el token, que solo viaja en el
// correo.
// EN: Creates the request (voids earlier unconfirmed ones). Returns the token, which only travels by email.
async function crear(db, datos, claveHuella, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  await db.tx(async t => {
    await t.run(`UPDATE "SolicitudCuenta" SET "SolCueEst" = 'anulada' WHERE "SolCueEma" = $1 AND "SolCueEst" = 'sin_confirmar'`, [datos.email]);
    await t.run(`INSERT INTO "SolicitudCuenta" ("SolCueEma", "SolCueNom", "SolCueApe", "SolCueTipDoc", "SolCueNumDoc", "SolCueTel", "SolCuePas", "SolCueHue", "SolCueVenEn", "SolCueIp", "SolCueAge")
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + interval '${HORAS} hours', $9, $10)`,
    [datos.email, datos.nombre, datos.apellidos, datos.tipo_doc, datos.numero_doc, datos.telefono, claveHuella, huella(token), req.ip, String(req.get('user-agent') || '').slice(0, 200)]);
  });
  return token;
}

// La solicitud de un enlace aún sin confirmar y vigente. | EN: The live, unconfirmed request of a link.
const porEnlace = (db, token) => typeof token === 'string' && token.length > 20 && token.length < 100
  && db.get(`SELECT * FROM "SolicitudCuenta" WHERE "SolCueHue" = $1 AND "SolCueEst" = 'sin_confirmar' AND "SolCueVenEn" > now()`, [huella(token)]);

module.exports = { HORAS, ESPERA_DIAS, TIPOS_DOC, huella, estadoSql, demasiadosPedidos, validar, impedimento, crear, porEnlace };
