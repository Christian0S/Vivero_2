// Sesión que se cierra por inactividad. Cada sesión (familia de renovaciones) guarda su última actividad: usar la
// pantalla, que el navegador avisa como máximo una vez por minuto. Si pasan los minutos de Parámetros → Seguridad sin
// actividad, la sesión se cierra (solo eso: la cuenta no se bloquea) y queda en la bitácora. Cada acción comprueba aquí
// que la sesión siga viva, así una sesión cerrada o una cuenta desactivada se cortan al instante.
// EN: Sessions closed after inactivity. Each session keeps its last activity; past the configured minutes without
// it, the session is closed (nothing else) and logged. Every action checks here that the session is still alive.
const { evento } = require('./events');

const MINUTOS = { porDefecto: 10, min: 5, max: 120 };
const CERRADA = { ok: false, status: 401, error: 'Tu sesión se cerró. Entra de nuevo', codigo: 'SESION_CERRADA' };
const INACTIVA = { ok: false, status: 401, error: 'Tu sesión se cerró por inactividad. Entra de nuevo', codigo: 'SESION_INACTIVA' };

// El valor vive en Parámetros (negocio), que lo envía en cada llamada; identidad solo escucha en 127.0.0.1.
// EN: The value lives in Parámetros (business), which sends it on every call; identity only listens on 127.0.0.1.
function minutosDe(req) {
  const n = Number(req.get('x-minutos-inactividad'));
  return Number.isInteger(n) && n >= MINUTOS.min && n <= MINUTOS.max ? n : MINUTOS.porDefecto;
}

const revocarFamilia = (db, familia) => db.run('UPDATE "Sesion" SET "SesRev" = true WHERE "SesFam" = $1 AND NOT "SesRev"', [familia]);

// Cierra la sesión por inactividad; la bitácora lo registra una sola vez aunque dos pestañas lleguen juntas.
// EN: Closes the session for inactivity; logged once even if two tabs arrive together.
async function cerrarPorInactividad(db, req, familia, cuentaId, minutos) {
  const r = await revocarFamilia(db, familia);
  if (r.rowCount) await evento(db, req, { cuentaId, tipo: 'sesion_inactiva', detalle: `${minutos} minutos sin actividad` });
}

// ¿Sigue viva la sesión del token? Devuelve { ok, minutos, restanteSeg } o el motivo para pedir entrar de nuevo.
// EN: Is the token's session still alive? Returns { ok, minutos, restanteSeg } or the reason to log in again.
async function comprobar(db, req, u) {
  if (!u.sesion) return CERRADA;   // Token sin sesión (versión anterior). | EN: Token without a session (older version).
  const s = await db.get(`SELECT s."SesRev", c."CueAct", EXTRACT(EPOCH FROM (now() - s."SesUltAct"))::int AS "quietaSeg"
    FROM "Sesion" s JOIN "Cuenta" c ON c."CueId" = s."SesCueId"
    WHERE s."SesFam" = $1 AND s."SesCueId" = $2 ORDER BY s."SesId" DESC LIMIT 1`, [u.sesion, u.id]);
  if (!s || s.revocada) return CERRADA;
  if (!s.activo) { await revocarFamilia(db, u.sesion); return CERRADA; }
  const minutos = minutosDe(req), restanteSeg = minutos * 60 - s.quietaSeg;
  if (restanteSeg <= 0) { await cerrarPorInactividad(db, req, u.sesion, u.id, minutos); return INACTIVA; }
  return { ok: true, minutos, restanteSeg };
}

// Hubo actividad: el plazo vuelve a empezar. Solo se llama tras comprobar la sesión (una cerrada no revive).
// EN: There was activity: the countdown restarts. Only called after checking the session (a closed one never revives).
async function registrarActividad(db, req, u) {
  await db.run('UPDATE "Sesion" SET "SesUltAct" = now() WHERE "SesFam" = $1 AND "SesCueId" = $2 AND NOT "SesRev"', [u.sesion, u.id]);
  const minutos = minutosDe(req);
  return { minutos, restanteSeg: minutos * 60 };
}

module.exports = { MINUTOS, INACTIVA, minutosDe, comprobar, registrarActividad };
