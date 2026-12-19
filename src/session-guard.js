// Sesión validada en cada acción (6J). Antes de cada petición con sesión, el negocio le pregunta a identidad si la
// sesión del token sigue viva: una sesión cerrada (por inactividad, al salir o desde Usuarios) o una cuenta desactivada
// se cortan al instante. Si identidad no responde, se pide entrar de nuevo: se prefiere la seguridad.
// Los minutos sin actividad viven en Parámetros → Seguridad; viajan a identidad en la cabecera X-Minutos-Inactividad.
// EN: Session checked on every action (6J). Before each request with a session, business asks identity whether the
// token's session is still alive. If identity does not answer, the person logs in again (security first).
const base = () => process.env.IDENTIDAD_URL || 'http://127.0.0.1:3001';
const MINUTOS = { porDefecto: 10, min: 5, max: 120 };
const DURA_MS = 30 * 1000;
let negocio = null, guardado = { valor: MINUTOS.porDefecto, leido: 0 };

const iniciar = db => { negocio = db; };
// Al guardar Parámetros se vuelve a leer en la próxima petición. | EN: Re-read on the next request after saving.
const olvidarMinutos = () => { guardado.leido = 0; };

async function minutos() {
  if (!negocio || Date.now() - guardado.leido < DURA_MS) return guardado.valor;
  try {
    const p = await negocio.get(`SELECT "ParVal" FROM "Parametro" WHERE "ParCla" = 'seguridad.minutos_inactividad'`);
    const n = Number(p?.valor);
    guardado = { valor: Number.isInteger(n) && n >= MINUTOS.min && n <= MINUTOS.max ? n : MINUTOS.porDefecto, leido: Date.now() };
  } catch { /* Se usa el último valor. | EN: Keep the last value. */ }
  return guardado.valor;
}
const cabecera = async () => ({ 'x-minutos-inactividad': String(await minutos()) });

// Comprobación para shared/auth.js. | EN: Check for shared/auth.js.
async function comprobar(req, usuario, token) {
  let r;
  try {
    r = await fetch(base() + '/interno/sesion', { headers: { Authorization: `Bearer ${token}`, ...(await cabecera()) }, signal: AbortSignal.timeout(5000) });
  } catch {
    return { ok: false, status: 401, error: 'El servicio de identidad no responde: entra de nuevo', codigo: 'IDENTIDAD_NO_DISPONIBLE' };
  }
  const datos = await r.json().catch(() => null);
  if (r.ok && datos) return { ok: true, minutos: datos.minutos, restanteSeg: datos.restanteSeg };
  return { ok: false, status: 401, error: datos?.error || 'Tu sesión se cerró. Entra de nuevo', codigo: datos?.codigo || 'SESION_CERRADA' };
}

module.exports = { iniciar, minutos, cabecera, olvidarMinutos, comprobar };
