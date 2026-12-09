// Sesiones: acceso corto (10 min) + renovación larga y ROTATIVA (7 días, tope de 30).
// EN: Sessions: short access token (10 min) + long ROTATING refresh token (7 days, 30 max).
const { PROHIBIDOS_PROVEEDOR } = require('../../shared/auth');
const crypto = require('crypto');
const { firmarAcceso, TTL_SEG } = require('./tokens');

const RENOVACION_DIAS = 7, FAMILIA_MAX_DIAS = 30, GRACIA_SEG = 10;
const huella = t => crypto.createHash('sha256').update(t).digest('hex');
const nuevoToken = () => crypto.randomBytes(32).toString('base64url');   // 256 bits aleatorios. | EN: 256 random bits.
const seguro = () => process.env.NODE_ENV === 'production';

function ponerCookies(res, access, refresh) {
  // access viaja a toda la aplicación; refresh, SOLO a /api/auth y con SameSite estricto.
  // EN: access goes to the whole app; refresh ONLY to /api/auth, with strict SameSite.
  res.cookie('access', access, { httpOnly: true, sameSite: 'lax', secure: seguro(), path: '/', maxAge: TTL_SEG() * 1000 });
  res.cookie('refresh', refresh, { httpOnly: true, sameSite: 'strict', secure: seguro(), path: '/api/auth', maxAge: RENOVACION_DIAS * 864e5 });
}
function quitarCookies(res) { res.clearCookie('access', { path: '/' }); res.clearCookie('refresh', { path: '/api/auth' }); }

// El administrador siempre tiene TODOS los permisos (también los que se creen después).
// EN: The administrator always has ALL permissions (including future ones).
async function permisosDe(db, rol) {
  const filas = rol === 'administrador'
    ? await db.all('SELECT "PrmCod" AS permiso FROM "Permiso" ORDER BY 1')
    : await db.all('SELECT "RolPrmPrmCod" AS permiso FROM "RolPermiso" WHERE "RolPrmRolNom" = $1 ORDER BY 1', [rol]);
  const lista = filas.map(f => f.permiso);
  // Regla fija. | EN: Fixed rule.
  return rol === 'proveedor' ? lista.filter(p => !PROHIBIDOS_PROVEEDOR.includes(p)) : lista;
}
async function emitirAcceso(db, u) {
  return firmarAcceso({ id: u.id, email: u.email, rol: u.rol, permisos: await permisosDe(db, u.rol), debeCambiarClave: u.debe_cambiar_clave });
}
async function iniciarFamilia(db, cuentaId, req) {
  const token = nuevoToken();
  await db.run(`INSERT INTO "Sesion"("SesCueId", "SesFam", "SesRefHue", "SesFamIni", "SesExpEn", "SesIp", "SesAge")
    VALUES ($1, $2, $3, now(), now() + ($4 || ' days')::interval, $5, $6)`,
    [cuentaId, crypto.randomUUID(), huella(token), RENOVACION_DIAS, req.ip, String(req.get('user-agent') || '').slice(0, 200)]);
  return token;
}
const revocarCuenta = (db, cuentaId) => db.run('UPDATE "Sesion" SET "SesRev" = true WHERE "SesCueId" = $1 AND NOT "SesRev"', [cuentaId]);

module.exports = { huella, nuevoToken, ponerCookies, quitarCookies, permisosDe, emitirAcceso, iniciarFamilia, revocarCuenta, RENOVACION_DIAS, FAMILIA_MAX_DIAS, GRACIA_SEG };
