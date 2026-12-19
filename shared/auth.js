// Middleware de autenticación y permisos, compartido por los dos servicios.
// EN: Authentication and permission middleware shared by both services.
const { verificar } = require('./jwt');

// 6J: cada servicio dice cómo comprobar que la sesión del token sigue viva (identidad, en su base; el negocio,
// preguntándole a identidad). Devuelve { ok: true, ... } o { ok: false, status, error, codigo }.
// EN: 6J: each service says how to check that the token's session is still alive. Returns { ok, ... }.
let comprobar = null;
const alComprobarSesion = fn => { comprobar = fn; };

// opciones.bearer: acepta también «Authorization: Bearer» (llamadas entre servicios).
// EN: opciones.bearer: also accepts «Authorization: Bearer» (service-to-service calls).
const exigirSesion = (opciones = {}) => async (req, res, next) => {
  // Ya comprobada en esta misma petición (un router y su ruta la piden los dos). | EN: Already checked in this request.
  if (req.usuario && req.sesion) return next();
  let token = req.cookies?.access;
  if (!token && opciones.bearer) { const m = /^Bearer (.+)$/.exec(req.get('authorization') || ''); token = m && m[1]; }
  if (!token) return res.status(401).json({ error: 'No autenticado', codigo: 'SIN_TOKEN' });
  try { req.usuario = await verificar(token); }
  catch (e) { return res.status(401).json({ error: 'Sesión inválida o vencida', codigo: e.code === 'ERR_JWT_EXPIRED' ? 'TOKEN_EXPIRADO' : 'TOKEN_INVALIDO' }); }
  if (!comprobar) return next();
  // Una sesión cerrada (por inactividad, al salir o desde Usuarios) o una cuenta desactivada se cortan al instante.
  // EN: A closed session or a deactivated account is cut off at once.
  let s;
  try { s = await comprobar(req, req.usuario, token); }
  catch { s = { ok: false, status: 401, error: 'No se pudo comprobar tu sesión. Entra de nuevo', codigo: 'SESION_SIN_COMPROBAR' }; }
  if (!s.ok) return res.status(s.status || 401).json({ error: s.error, codigo: s.codigo });
  req.sesion = s; next();
};

// Un rol externo (proveedor) nunca recibe permisos del apartado principal (darían acceso a lo de todos): lo suyo lo
// maneja con rutas propias de su empresa. Regla fija: cada permiso dice su alcance (interno, portal o ambos) en la base;
// Roles no deja otorgarlos y el token, firmado por identidad, no los lleva.
// EN: External roles never get main-app permissions; each permission's scope lives in the DB, Roles refuses to grant
// them and the token (signed by identity) never carries them.
const tiene = (usuario, p) => !!usuario?.permisos.includes(p);

// Uso: requirePermiso('inventario.ver'); basta con tener uno de los listados.
// EN: Usage: requirePermiso('inventario.ver'); any one of the listed permissions is enough.
const exigirPermiso = (...permisos) => (req, res, next) =>
  permisos.some(p => tiene(req.usuario, p)) ? next() : res.status(403).json({ error: 'No tienes permiso para esto' });

// Rutas que cambian datos y estado en un mismo envío: «activo» pide el permiso de desactivar; lo demás, el de editar.
// EN: Routes changing data and status in one body: «activo» needs the deactivate permission; anything else, edit.
const exigirEditarODesactivar = (editar, desactivar) => (req, res, next) => {
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const estado = 'activo' in b, datos = Object.keys(b).some(k => k !== 'activo');
  if (estado && !tiene(req.usuario, desactivar)) return res.status(403).json({ error: 'No tienes permiso para desactivar o activar' });
  if ((datos || !estado) && !tiene(req.usuario, editar)) return res.status(403).json({ error: 'No tienes permiso para editar' });
  next();
};

// Defensa contra CSRF: si la petición modifica datos y trae Origin, debe venir de un origen propio.
// EN: CSRF defense: data-changing requests that carry Origin must come from our own origin.
const verificarOrigen = permitidos => (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origen = req.get('origin');
  if (!origen) return next();   // Entre servidores no llega Origin. | EN: Server-to-server calls carry no Origin.
  try {
    const ok = permitidos ? permitidos.includes(origen) : new URL(origen).host === req.get('host');
    if (ok) return next();
  } catch {   /* Origen mal formado. | EN: Malformed origin. */ }
  res.status(403).json({ error: 'Origen no permitido' });
};
// Rutas solo para el personal interno (un rol externo recibe 403).
// EN: Internal-staff-only routes (external roles get 403).
const soloInterno = mensaje => (req, res, next) => (req.usuario?.externo ? res.status(403).json({ error: mensaje }) : next());
module.exports = { alComprobarSesion, exigirSesion, exigirPermiso, exigirEditarODesactivar, verificarOrigen, soloInterno, tiene };
