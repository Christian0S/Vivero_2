// Rutas INTERNAS: solo las llama la API del negocio reenviando el token del administrador.
// Aquí se vuelve a verificar el token y el permiso (defensa en profundidad).
const express = require('express');
const db = require('../db');
const { hash, claveTemporal } = require('../lib/password');
const S = require('../lib/sesiones');
const { evento } = require('../lib/eventos');
const avisos = require('../lib/avisos');
const { hastaSql, bloqueadoHasta } = require('../lib/bloqueo');
const correo = require('../../compartido/correo');
const { requireAuth, requirePermiso } = require('../../compartido/auth');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const r = express.Router();
r.use(requireAuth({ bearer: true }));

r.get('/cuentas', requirePermiso('usuarios.admin'), async (req, res) =>
  res.json(await db.all(`SELECT "CueId", "CueEma", "CueRolNom", "CueAct", "CueDebCamCla", "CueUltAcc", "CueCreEn", ${hastaSql('lower(c."CueEma")')} AS bloqueado_hasta
    FROM "Cuenta" c ORDER BY lower("CueEma")`)));

// Quita el bloqueo por intentos fallidos sin esperar los 15 minutos. No borra nada: deja un evento «desbloqueo»
// y los fallos anteriores a él dejan de contar.
r.post('/cuentas/:id/desbloquear', requirePermiso('usuarios.admin'), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(400).json({ error: 'Identificador inválido' });
  const u = await db.get('SELECT "CueId", "CueEma" FROM "Cuenta" WHERE "CueId" = $1', [id]);
  if (!u) return res.status(404).json({ error: 'La cuenta no existe' });
  if (!(await bloqueadoHasta(db, u.email))) return res.status(409).json({ error: 'La cuenta no está bloqueada' });
  await db.run('INSERT INTO "BitacoraSeguridad"("BitSegCueId", "BitSegEmaInt", "BitSegTip", "BitSegIp", "BitSegAge", "BitSegActCueId") VALUES ($1,$2,\'desbloqueo\',$3,$4,$5)',
    [u.id, u.email.toLowerCase(), req.ip, String(req.get('user-agent') || '').slice(0, 200), req.user.id]);   // sin .catch: si no queda registrado, no se desbloquea
  res.json({ id: u.id, email: u.email, desbloqueada: true });
});

// Correo de avisos: el administrador ve cómo está configurado (nunca la clave) y puede enviar una prueba
r.get('/correo', requirePermiso('parametros.admin'), (req, res) => res.json(correo.resumen()));
const ultimaPrueba = new Map();   // una prueba cada 20 s por persona: evita envíos repetidos
r.post('/correo/prueba', requirePermiso('parametros.admin'), async (req, res) => {
  const espera = 20000 - (Date.now() - (ultimaPrueba.get(req.user.id) || 0));
  if (espera > 0) return res.status(429).json({ error: `Espera ${Math.ceil(espera / 1000)} s antes de enviar otra prueba` });
  const propio = (await db.get('SELECT "CueEma" FROM "Cuenta" WHERE "CueId" = $1', [req.user.id]))?.email;
  const para = String(req.body?.para || propio || '').trim().toLowerCase();
  if (!EMAIL.test(para) || para.length > 120) return res.status(400).json({ error: 'El correo de destino no es válido' });
  ultimaPrueba.set(req.user.id, Date.now());
  const r2 = await avisos.prueba(para);
  await evento(db, req, { cuentaId: req.user.id, email: para, tipo: 'correo_prueba', actorId: req.user.id, detalle: r2.estado });
  res.json({ estado: r2.estado, para, mensaje: correo.explicar(r2) });
});

r.post('/cuentas', requirePermiso('usuarios.admin'), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase(), rol = String(req.body?.rol || '');
  if (!EMAIL.test(email) || email.length > 120) return res.status(400).json({ error: 'El correo no es válido' });
  if (!(await db.get('SELECT 1 FROM "Rol" WHERE "RolNom" = $1', [rol]))) return res.status(400).json({ error: 'El rol no existe' });
  const clave = claveTemporal();
  try {
    const c = await db.get('INSERT INTO "Cuenta"("CueEma", "CuePas", "CueRolNom", "CueDebCamCla") VALUES ($1,$2,$3,true) RETURNING "CueId"', [email, await hash(clave), rol]);
    await evento(db, req, { cuentaId: c.id, email, tipo: 'cuenta_creada', actorId: req.user.id, detalle: `rol ${rol}` });
    const correo = await avisos.claveTemporal(email, clave, true);   // la clave le llega a la persona; el administrador también la ve
    res.status(201).json({ id: c.id, email, rol, claveTemporal: clave, correo: correo.estado });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Ya existe una cuenta con ese correo' });
    throw e;
  }
});

r.patch('/cuentas/:id', requirePermiso('usuarios.admin'), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(400).json({ error: 'Identificador inválido' });
  const actual = await db.get('SELECT "CueId", "CueEma", "CueRolNom", "CueAct" FROM "Cuenta" WHERE "CueId" = $1', [id]);
  if (!actual) return res.status(404).json({ error: 'La cuenta no existe' });
  const rol = req.body?.rol ?? actual.rol, activo = req.body?.activo ?? actual.activo;
  const email = req.body?.email === undefined ? actual.email : String(req.body.email).trim().toLowerCase();
  if (email !== actual.email && (!EMAIL.test(email) || email.length > 120)) return res.status(400).json({ error: 'El correo no es válido' });
  if (typeof activo !== 'boolean') return res.status(400).json({ error: 'Estado inválido' });
  if (id === req.user.id && (rol !== actual.rol || activo === false || email !== actual.email)) return res.status(400).json({ error: 'No puedes cambiar tu propio rol, tu correo ni desactivar tu cuenta' });
  if (actual.rol === 'administrador' && actual.activo && (rol !== 'administrador' || !activo)) {
    const otros = await db.get(`SELECT COUNT(*)::int n FROM "Cuenta" WHERE "CueRolNom" = 'administrador' AND "CueAct" AND "CueId" <> $1`, [id]);
    if (otros.n === 0) return res.status(400).json({ error: 'Debe quedar al menos un administrador activo' });
  }
  try { await db.run('UPDATE "Cuenta" SET "CueRolNom" = $1, "CueAct" = $2, "CueEma" = $3 WHERE "CueId" = $4', [rol, activo, email, id]); }
  catch (e) {
    if (e.code === '23503') return res.status(400).json({ error: 'El rol no existe' });
    if (e.code === '23505') return res.status(409).json({ error: 'Ya existe una cuenta con ese correo' });
    throw e;
  }
  // Cambiar rol, estado o correo cierra sus sesiones: los permisos y el correo nuevos rigen desde el próximo login
  if (rol !== actual.rol || activo !== actual.activo || email !== actual.email) await S.revocarCuenta(db, id);
  await evento(db, req, { cuentaId: id, tipo: 'cuenta_modificada', actorId: req.user.id, detalle: `rol ${actual.rol}→${rol}; activo ${actual.activo}→${activo}${email !== actual.email ? `; correo ${actual.email}→${email}` : ''}` });
  res.json({ id, rol, activo, email });
});

r.post('/cuentas/:id/reset-clave', requirePermiso('usuarios.admin'), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(400).json({ error: 'Identificador inválido' });
  const clave = claveTemporal();
  const u = await db.get('UPDATE "Cuenta" SET "CuePas" = $1, "CueDebCamCla" = true WHERE "CueId" = $2 RETURNING "CueId", "CueEma"', [await hash(clave), id]);
  if (!u) return res.status(404).json({ error: 'La cuenta no existe' });
  await S.revocarCuenta(db, id);
  await evento(db, req, { cuentaId: id, tipo: 'clave_restablecida', actorId: req.user.id });
  const correo = await avisos.claveTemporal(u.email, clave, false);
  res.json({ claveTemporal: clave, email: u.email, correo: correo.estado });
});

// Matriz de permisos: quién puede ver (usuarios.admin o permisos.admin) y quién puede cambiar (permisos.admin)
r.get('/permisos', requirePermiso('usuarios.admin', 'permisos.admin'), async (req, res) => {
  const [roles, permisos, asignados] = await Promise.all([
    db.all('SELECT "RolNom", "RolDes" FROM "Rol" ORDER BY "RolNom"'),
    db.all('SELECT "PrmCod", "PrmDes" FROM "Permiso" ORDER BY "PrmCod"'),
    db.all('SELECT "RolPrmRolNom", "RolPrmPrmCod" FROM "RolPermiso"'),
  ]);
  res.json({ roles, permisos, asignados });
});

r.put('/permisos', requirePermiso('permisos.admin'), async (req, res) => {
  const { rol, permiso, otorgado } = req.body || {};
  if (typeof otorgado !== 'boolean') return res.status(400).json({ error: 'Falta indicar si se otorga o se quita' });
  if (rol === 'administrador') return res.status(400).json({ error: 'El administrador siempre tiene todos los permisos' });
  if (!(await db.get('SELECT 1 FROM "Rol" WHERE "RolNom" = $1', [rol])) || !(await db.get('SELECT 1 FROM "Permiso" WHERE "PrmCod" = $1', [permiso])))
    return res.status(400).json({ error: 'Rol o permiso inexistente' });
  if (otorgado) await db.run('INSERT INTO "RolPermiso"("RolPrmRolNom", "RolPrmPrmCod") VALUES ($1,$2) ON CONFLICT DO NOTHING', [rol, permiso]);
  else await db.run('DELETE FROM "RolPermiso" WHERE "RolPrmRolNom" = $1 AND "RolPrmPrmCod" = $2', [rol, permiso]);
  await evento(db, req, { tipo: 'permisos_modificados', actorId: req.user.id, detalle: `${otorgado ? 'otorgó' : 'quitó'} ${permiso} a ${rol}` });
  res.json({ rol, permiso, otorgado });   // rige para quienes inicien sesión o renueven desde ahora (máx. 10 min)
});

module.exports = r;
