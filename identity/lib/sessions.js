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

// El administrador siempre tiene TODOS los permisos vigentes (también los que se creen después). Un permiso general
// («control total» de una pantalla) da todas las acciones vigentes de su grupo. Regla fija: un rol externo solo recibe
// permisos del portal y uno interno solo del apartado principal, aunque la base dijera otra cosa. Un rol desactivado
// no da permisos y un permiso retirado no se da a nadie.
// EN: The administrator always has ALL current permissions (including future ones). A general permission («full
// control» of a screen) grants every current action of its group. Fixed rule: external roles only get portal
// permissions and internal ones only main-app ones. A deactivated role grants nothing; retired permissions go to nobody.
async function permisosDe(db, rol) {
  const filas = await db.all(`SELECT p."PrmCod" AS permiso FROM "Permiso" p JOIN "Rol" r ON r."RolNom" = $1 AND r."RolAct"
    WHERE p."PrmAct" AND (r."RolNom" = $2 OR (EXISTS (SELECT 1 FROM "RolPermiso" rp JOIN "Permiso" q ON q."PrmCod" = rp."RolPrmPrmCod" AND q."PrmAct"
        WHERE rp."RolPrmRolNom" = r."RolNom" AND rp."RolPrmAct" AND (q."PrmCod" = p."PrmCod" OR (q."PrmTot" AND q."PrmGrp" = p."PrmGrp")))
      AND p."PrmAlc" IN ('ambos', CASE WHEN r."RolExt" THEN 'portal' ELSE 'interno' END)))
    ORDER BY 1`, [rol, ROL_BASE.ADMIN]);
  return filas.map(f => f.permiso);
}
// Roles activos que tienen un permiso (directo o por el general de su pantalla); el Administrador siempre.
// EN: Active roles holding a permission (directly or through their screen's general one); Administrador always.
async function rolesConPermiso(db, permiso) {
  const roles = await db.all('SELECT "RolNom" FROM "Rol" WHERE "RolAct"');
  const con = [];
  for (const r of roles) if ((await permisosDe(db, r.nombre)).includes(permiso)) con.push(r.nombre);
  return con;
}
// El token lleva el nombre visible del rol, si es externo y su sesión (familia, 6J).
// EN: The token carries the role's visible name, whether it is external and its session (family, 6J).
async function emitirAcceso(db, u, familia) {
  const r = await db.get('SELECT "RolEti", "RolExt" FROM "Rol" WHERE "RolNom" = $1', [u.rol]);
  return firmarAcceso({ id: u.id, email: u.email, rol: u.rol, rolNombre: r?.etiqueta || u.rol, externo: !!r?.externo,
    permisos: await permisosDe(db, u.rol), debeCambiarClave: u.debe_cambiar_clave, sesion: familia });
}
// Devuelve el token de renovación y la familia (la sesión). | EN: Returns the refresh token and the family (the session).
async function iniciarFamilia(db, cuentaId, req) {
  const token = nuevoToken(), familia = crypto.randomUUID();
  await db.run(`INSERT INTO "Sesion"("SesCueId", "SesFam", "SesRefHue", "SesFamIni", "SesExpEn", "SesIp", "SesAge")
    VALUES ($1, $2, $3, now(), now() + ($4 || ' days')::interval, $5, $6)`,
    [cuentaId, familia, huella(token), RENOVACION_DIAS, req.ip, String(req.get('user-agent') || '').slice(0, 200)]);
  return { token, familia };
}
const revocarCuenta = (db, cuentaId) => db.run('UPDATE "Sesion" SET "SesRev" = true WHERE "SesCueId" = $1 AND NOT "SesRev"', [cuentaId]);
// Abre la sesión de quien terminó de entrar (con la contraseña y, si aplica, el segundo paso): cookies, último acceso
// y «login_ok» en la bitácora. u: { id, email, rol, debe_cambiar_clave }.
// EN: Opens the session of someone who finished logging in: cookies, last access and «login_ok» in the log.
async function abrirSesion(db, req, res, u, detalle = null) {
  const { token, familia } = await iniciarFamilia(db, u.id, req);
  ponerCookies(res, await emitirAcceso(db, u, familia), token);
  await db.run('UPDATE "Cuenta" SET "CueUltAcc" = now() WHERE "CueId" = $1', [u.id]);
  await require('./events').evento(db, req, { cuentaId: u.id, email: u.email, tipo: 'login_ok', detalle });
}

module.exports = { huella, nuevoToken, ponerCookies, quitarCookies, permisosDe, rolesConPermiso, emitirAcceso, iniciarFamilia, revocarCuenta, abrirSesion, RENOVACION_DIAS, FAMILIA_MAX_DIAS, GRACIA_SEG };
