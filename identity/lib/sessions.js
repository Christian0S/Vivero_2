// Sesiones: acceso corto (10 min) + renovación larga y ROTATIVA (7 días, tope de 30).
// EN: Sessions: short access token (10 min) + long ROTATING refresh token (7 days, 30 max).
const { ROL_BASE } = require('../../shared/roles');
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

// El administrador siempre tiene TODOS los permisos (también los que se creen después). Regla fija: un rol externo solo
// recibe permisos del portal y uno interno solo del apartado principal, aunque la base dijera otra cosa. Un rol
// desactivado no da permisos.
// EN: The administrator always has ALL permissions (including future ones). Fixed rule: external roles only get portal
// permissions and internal ones only main-app ones, whatever the DB says. A deactivated role grants nothing.
async function permisosDe(db, rol) {
  const filas = await db.all(`SELECT p."PrmCod" AS permiso FROM "Permiso" p JOIN "Rol" r ON r."RolNom" = $1 AND r."RolAct"
    WHERE r."RolNom" = $2 OR (EXISTS (SELECT 1 FROM "RolPermiso" rp WHERE rp."RolPrmRolNom" = r."RolNom" AND rp."RolPrmPrmCod" = p."PrmCod" AND rp."RolPrmAct")
      AND p."PrmAlc" IN ('ambos', CASE WHEN r."RolExt" THEN 'portal' ELSE 'interno' END))
    ORDER BY 1`, [rol, ROL_BASE.ADMIN]);
  return filas.map(f => f.permiso);
}
// El token lleva el nombre visible del rol y si es externo.
// EN: The token carries the role's visible name and whether it is external.
async function emitirAcceso(db, u) {
  const r = await db.get('SELECT "RolEti", "RolExt" FROM "Rol" WHERE "RolNom" = $1', [u.rol]);
  return firmarAcceso({ id: u.id, email: u.email, rol: u.rol, rolNombre: r?.etiqueta || u.rol, externo: !!r?.externo,
    permisos: await permisosDe(db, u.rol), debeCambiarClave: u.debe_cambiar_clave });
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
