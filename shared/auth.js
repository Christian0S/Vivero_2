// Middleware de autenticación y permisos, compartido por los dos servicios.
// EN: Authentication and permission middleware shared by both services.
const { verificar } = require('./jwt');

// opciones.bearer: acepta también «Authorization: Bearer» (llamadas entre servicios).
// EN: opciones.bearer: also accepts «Authorization: Bearer» (service-to-service calls).
const exigirSesion = (opciones = {}) => async (req, res, next) => {
  let token = req.cookies?.access;
  if (!token && opciones.bearer) { const m = /^Bearer (.+)$/.exec(req.get('authorization') || ''); token = m && m[1]; }
  if (!token) return res.status(401).json({ error: 'No autenticado', codigo: 'SIN_TOKEN' });
  try { req.usuario = await verificar(token); next(); }
  catch (e) { res.status(401).json({ error: 'Sesión inválida o vencida', codigo: e.code === 'ERR_JWT_EXPIRED' ? 'TOKEN_EXPIRADO' : 'TOKEN_INVALIDO' }); }
};

// Una cuenta de proveedor nunca recibe los permisos GENERALES de productos, categorías y proveedores (darían acceso a
// lo de todos). Lo suyo lo maneja con rutas propias de su empresa. Regla fija, no configurable: Permisos no deja
// otorgarlos al rol Proveedor, el token no los lleva y aquí se ignoran aunque llegaran.
const PROHIBIDOS_PROVEEDOR = ['inventario.editar', 'categorias.admin', 'proveedores.editar'];
const tiene = (usuario, p) => !!usuario?.permisos.includes(p) && !(usuario.rol === 'proveedor' && PROHIBIDOS_PROVEEDOR.includes(p));

// Uso: requirePermiso('inventario.ver'); basta con tener uno de los listados.
// EN: Usage: requirePermiso('inventario.ver'); any one of the listed permissions is enough.
const exigirPermiso = (...permisos) => (req, res, next) =>
  permisos.some(p => tiene(req.usuario, p)) ? next() : res.status(403).json({ error: 'No tienes permiso para esto' });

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
module.exports = { exigirSesion, exigirPermiso, verificarOrigen, PROHIBIDOS_PROVEEDOR, tiene };
