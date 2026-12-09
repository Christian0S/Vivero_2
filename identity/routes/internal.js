// Rutas INTERNAS: solo las llama la API del negocio reenviando el token del administrador.
// Aquí se vuelve a verificar el token y el permiso (defensa en profundidad).
const express = require('express');
const db = require('../db');
const { hash, claveTemporal } = require('../lib/password');
const S = require('../lib/sessions');
const { evento } = require('../lib/events');
const avisos = require('../lib/notices');
const { equipo } = require('../lib/device');
const { hastaSql, bloqueadoHasta } = require('../lib/lockout');
const correo = require('../../shared/mail');
const { exigirSesion, exigirPermiso, PROHIBIDOS_PROVEEDOR } = require('../../shared/auth');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const r = express.Router();
r.use(exigirSesion({ bearer: true }));

// Último cambio de contraseña de la PROPIA cuenta (7 días), para el aviso de la campana.
// EN: Last password change of the user's OWN account (7 days), for the bell notice.
r.get('/mi-seguridad', async (req, res) => {
  const e = await db.get(`SELECT "BitSegCreEn", "BitSegAge" FROM "BitacoraSeguridad" WHERE "BitSegCueId" = $1 AND "BitSegTip" = 'clave_cambiada'
      AND "BitSegCreEn" > now() - interval '7 days' ORDER BY "BitSegCreEn" DESC LIMIT 1`, [req.usuario.id]);
  res.json({ claveCambiada: e ? { fecha: e.creado_en, equipo: equipo(e.agente) } : null });
});

r.get('/cuentas', exigirPermiso('usuarios.admin'), async (req, res) =>
  res.json(await db.all(`SELECT "CueId", "CueEma", "CueRolNom", "CueAct", "CueDebCamCla", "CueUltAcc", "CueCreEn", ${hastaSql('lower(c."CueEma")')} AS bloqueado_hasta
    FROM "Cuenta" c ORDER BY lower("CueEma")`)));

// Quita el bloqueo por intentos fallidos sin esperar los 15 minutos. No borra nada: deja un evento «desbloqueo»
// y los fallos anteriores a él dejan de contar.
r.post('/cuentas/:id/desbloquear', exigirPermiso('usuarios.admin'), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(400).json({ error: 'Identificador inválido' });
  const u = await db.get('SELECT "CueId", "CueEma" FROM "Cuenta" WHERE "CueId" = $1', [id]);
  if (!u) return res.status(404).json({ error: 'La cuenta no existe' });
  if (!(await bloqueadoHasta(db, u.email))) return res.status(409).json({ error: 'La cuenta no está bloqueada' });
  await db.run('INSERT INTO "BitacoraSeguridad"("BitSegCueId", "BitSegEmaInt", "BitSegTip", "BitSegIp", "BitSegAge", "BitSegActCueId") VALUES ($1,$2,\'desbloqueo\',$3,$4,$5)',
    // Sin .catch: si no queda registrado, no se desbloquea. | EN: No .catch: if it is not logged, it is not unlocked.
    [u.id, u.email.toLowerCase(), req.ip, String(req.get('user-agent') || '').slice(0, 200), req.usuario.id]);
  res.json({ id: u.id, email: u.email, desbloqueada: true });
});

// Correo de avisos: el administrador ve la configuración (nunca la clave) y envía una prueba.
// EN: Notice email: the admin sees the settings (never the password) and can send a test.
r.get('/correo', exigirPermiso('parametros.admin'), (req, res) => res.json(correo.resumen()));
// Una prueba cada 20 s por persona: evita envíos repetidos.
// EN: One test every 20 s per person: avoids repeated sends.
const ultimaPrueba = new Map();
r.post('/correo/prueba', exigirPermiso('parametros.admin'), async (req, res) => {
  const espera = 20000 - (Date.now() - (ultimaPrueba.get(req.usuario.id) || 0));
  if (espera > 0) return res.status(429).json({ error: `Espera ${Math.ceil(espera / 1000)} s antes de enviar otra prueba` });
  const propio = (await db.get('SELECT "CueEma" FROM "Cuenta" WHERE "CueId" = $1', [req.usuario.id]))?.email;
  const para = String(req.body?.para || propio || '').trim().toLowerCase();
  if (!EMAIL.test(para) || para.length > 120) return res.status(400).json({ error: 'El correo de destino no es válido' });
  ultimaPrueba.set(req.usuario.id, Date.now());
  const r2 = await avisos.prueba(para);
  await evento(db, req, { cuentaId: req.usuario.id, email: para, tipo: 'correo_prueba', actorId: req.usuario.id, detalle: r2.estado });
  res.json({ estado: r2.estado, para, mensaje: correo.explicar(r2) });
});

r.post('/cuentas', exigirPermiso('usuarios.admin'), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase(), rol = String(req.body?.rol || '');
  if (!EMAIL.test(email) || email.length > 120) return res.status(400).json({ error: 'El correo no es válido' });
  if (!(await db.get('SELECT 1 FROM "Rol" WHERE "RolNom" = $1', [rol]))) return res.status(400).json({ error: 'El rol no existe' });
  const clave = claveTemporal();
  try {
    const c = await db.get('INSERT INTO "Cuenta"("CueEma", "CuePas", "CueRolNom", "CueDebCamCla") VALUES ($1,$2,$3,true) RETURNING "CueId"', [email, await hash(clave), rol]);
    await evento(db, req, { cuentaId: c.id, email, tipo: 'cuenta_creada', actorId: req.usuario.id, detalle: `rol ${rol}` });
    // La clave le llega a la persona; el administrador también la ve.
    // EN: The password reaches the person; the admin sees it too.
    const correo = await avisos.claveTemporal(email, clave, true);
    res.status(201).json({ id: c.id, email, rol, claveTemporal: clave, correo: correo.estado });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Ya existe una cuenta con ese correo' });
    throw e;
  }
});

r.patch('/cuentas/:id', exigirPermiso('usuarios.admin'), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(400).json({ error: 'Identificador inválido' });
  const actual = await db.get('SELECT "CueId", "CueEma", "CueRolNom", "CueAct" FROM "Cuenta" WHERE "CueId" = $1', [id]);
  if (!actual) return res.status(404).json({ error: 'La cuenta no existe' });
  const rol = req.body?.rol ?? actual.rol, activo = req.body?.activo ?? actual.activo;
  const email = req.body?.email === undefined ? actual.email : String(req.body.email).trim().toLowerCase();
  if (email !== actual.email && (!EMAIL.test(email) || email.length > 120)) return res.status(400).json({ error: 'El correo no es válido' });
  if (typeof activo !== 'boolean') return res.status(400).json({ error: 'Estado inválido' });
  if (id === req.usuario.id && (rol !== actual.rol || activo === false || email !== actual.email)) return res.status(400).json({ error: 'No puedes cambiar tu propio rol, tu correo ni desactivar tu cuenta' });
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
  // Cambiar rol, estado o correo cierra sus sesiones: lo nuevo rige desde el próximo ingreso.
  // EN: Changing role, status or email closes their sessions: changes apply from next login.
  if (rol !== actual.rol || activo !== actual.activo || email !== actual.email) await S.revocarCuenta(db, id);
  await evento(db, req, { cuentaId: id, tipo: 'cuenta_modificada', actorId: req.usuario.id, detalle: `rol ${actual.rol}→${rol}; activo ${actual.activo}→${activo}${email !== actual.email ? `; correo ${actual.email}→${email}` : ''}` });
  res.json({ id, rol, activo, email });
});

r.post('/cuentas/:id/reset-clave', exigirPermiso('usuarios.admin'), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(400).json({ error: 'Identificador inválido' });
  const clave = claveTemporal();
  const u = await db.get('UPDATE "Cuenta" SET "CuePas" = $1, "CueDebCamCla" = true WHERE "CueId" = $2 RETURNING "CueId", "CueEma"', [await hash(clave), id]);
  if (!u) return res.status(404).json({ error: 'La cuenta no existe' });
  await S.revocarCuenta(db, id);
  await evento(db, req, { cuentaId: id, tipo: 'clave_restablecida', actorId: req.usuario.id });
  const correo = await avisos.claveTemporal(u.email, clave, false);
  res.json({ claveTemporal: clave, email: u.email, correo: correo.estado });
});

// Nueva persona de contacto de una empresa proveedora. La cuenta (de la empresa) sigue: se cambia el correo si se
// indica, se da una clave temporal y se cierran las sesiones de quien atendía antes. La clave le llega a la persona
// nueva y se avisa a quienes administran proveedores y al Titular. Lo pide el administrador o el Titular de la empresa:
// en ese caso el negocio confirma el vínculo (vive allá) con el mismo token de quien lo pide.
const preguntarNegocio = async (req, ruta) => {
  try {
    const r = await fetch(`http://127.0.0.1:${process.env.APP_PORT || 3000}/api/interno/${ruta}`,
      { headers: { Authorization: req.get('authorization') }, signal: AbortSignal.timeout(5000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
};
const texto = (v, max) => String(v ?? '').trim().slice(0, max);
// Avisos: quienes administran proveedores (cuentas activas con el permiso) y el Titular.
// EN: Notices: supplier admins (active accounts with the permission) and the Titular.
async function avisarResponsables(titularId, datos) {
  const responsables = await db.all(`SELECT DISTINCT c."CueEma" FROM "Cuenta" c LEFT JOIN "RolPermiso" rp ON rp."RolPrmRolNom" = c."CueRolNom" AND rp."RolPrmPrmCod" = 'proveedores.editar'
    WHERE c."CueAct" AND (c."CueRolNom" = 'administrador' OR rp."RolPrmPrmCod" IS NOT NULL OR c."CueId" = $1)`, [titularId]);
  const enviados = await Promise.all(responsables.map(x => avisos.contactoCambiado(x.email, datos).catch(() => ({ estado: 'error' }))));
  return enviados.filter(x => x.estado === 'enviado').length;
}
r.post('/cuentas/:id/nuevo-contacto', exigirPermiso('usuarios.admin', 'proveedor.cambiar_contacto'), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(400).json({ error: 'Identificador inválido' });
  const b = req.body || {};
  const esAdmin = req.usuario.permisos.includes('usuarios.admin');
  let proveedor = texto(b.empresa, 120), titularId = UUID.test(b.titularId || '') ? b.titularId : null;
  if (!esAdmin) {
    const t = await preguntarNegocio(req, `titular-de/${id}`);
    if (!t) return res.status(403).json({ error: 'Solo el titular de la empresa cambia a su personal' });
    proveedor = t.empresa; titularId = t.titularId;
  }
  const despues = texto(b.despues, 170);
  if (!proveedor || !despues) return res.status(400).json({ error: 'Faltan la empresa o el nombre de la persona nueva' });
  const actual = await db.get('SELECT "CueId", "CueEma", "CueRolNom" FROM "Cuenta" WHERE "CueId" = $1', [id]);
  if (!actual) return res.status(404).json({ error: 'La cuenta no existe' });
  if (actual.rol !== 'proveedor') return res.status(400).json({ error: 'Solo se usa en la cuenta de una empresa proveedora' });
  const email = b.email === undefined || b.email === '' ? actual.email : String(b.email).trim().toLowerCase();
  if (email !== actual.email && (!EMAIL.test(email) || email.length > 120)) return res.status(400).json({ error: 'El correo no es válido' });
  const clave = claveTemporal();
  try { await db.run('UPDATE "Cuenta" SET "CuePas" = $1, "CueDebCamCla" = true, "CueEma" = $2 WHERE "CueId" = $3', [await hash(clave), email, id]); }
  catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'Ya existe una cuenta con ese correo' }); throw e; }
  await S.revocarCuenta(db, id);
  const por = esAdmin ? 'administrador' : 'titular';
  await evento(db, req, { cuentaId: id, email, tipo: 'contacto_cambiado', actorId: req.usuario.id,
    detalle: `${proveedor}; por el ${por}${email !== actual.email ? `; correo ${actual.email}→${email}` : ''}` });
  const correo = await avisos.contactoNuevo(email, clave, { proveedor, nombre: despues });
  const avisados = await avisarResponsables(titularId, { proveedor, antes: texto(b.antes, 170), despues, cuenta: email, por });
  res.json({ email, emailAnterior: actual.email, claveTemporal: clave, correo: correo.estado, por, avisados });
});

// Cuenta del Personal (la del día a día; en la base, «contacto») de una empresa que aún no la tiene. La crea el Titular
// (el negocio confirma que es Titular de una empresa sin Personal) o el administrador (el negocio ya lo validó). La
// cuenta nace con rol Proveedor (quien la pide no lo elige); la clave temporal le llega a la persona y se avisa a
// quienes administran proveedores y al Titular. El negocio guarda sus datos y la vincula a la empresa.
r.post('/cuentas/contacto-empresa', exigirPermiso('usuarios.admin', 'proveedor.cambiar_contacto'), async (req, res) => {
  const b = req.body || {};
  const esAdmin = req.usuario.permisos.includes('usuarios.admin');
  const t = esAdmin ? { empresa: texto(b.empresa, 120), titularId: UUID.test(b.titularId || '') ? b.titularId : null } : await preguntarNegocio(req, 'empresa-sin-contacto');
  if (!t) return res.status(403).json({ error: 'Solo el titular de una empresa sin personal lo agrega' });
  if (!t.empresa) return res.status(400).json({ error: 'Falta la empresa' });
  const email = String(b.email || '').trim().toLowerCase(), despues = texto(b.despues, 170);
  if (!EMAIL.test(email) || email.length > 120) return res.status(400).json({ error: 'Escribe un correo válido para la cuenta de contacto' });
  if (!despues) return res.status(400).json({ error: 'Falta el nombre de la persona' });
  const clave = claveTemporal();
  let c;
  try { c = await db.get(`INSERT INTO "Cuenta"("CueEma", "CuePas", "CueRolNom", "CueDebCamCla") VALUES ($1,$2,'proveedor',true) RETURNING "CueId"`, [email, await hash(clave)]); }
  catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'Ya existe una cuenta con ese correo' }); throw e; }
  await evento(db, req, { cuentaId: c.id, email, tipo: 'cuenta_creada', actorId: req.usuario.id, detalle: `rol proveedor; personal de ${t.empresa}, por el ${esAdmin ? 'administrador' : 'titular'}` });
  const correo = await avisos.contactoNuevo(email, clave, { proveedor: t.empresa, nombre: despues });
  const por = esAdmin ? 'administrador' : 'titular';
  const avisados = await avisarResponsables(t.titularId, { proveedor: t.empresa, antes: '', despues, cuenta: email, por });
  res.status(201).json({ id: c.id, email, claveTemporal: clave, correo: correo.estado, por, avisados });
});

// Matriz de permisos: ven usuarios.admin o permisos.admin; cambia solo permisos.admin.
// EN: Permission matrix: usuarios.admin or permisos.admin can view; only permisos.admin can change.
r.get('/permisos', exigirPermiso('usuarios.admin', 'permisos.admin'), async (req, res) => {
  const [roles, permisos, asignados] = await Promise.all([
    db.all('SELECT "RolNom", "RolDes" FROM "Rol" ORDER BY "RolNom"'),
    db.all('SELECT "PrmCod", "PrmDes" FROM "Permiso" ORDER BY "PrmCod"'),
    db.all('SELECT "RolPrmRolNom", "RolPrmPrmCod" FROM "RolPermiso"'),
  ]);
  res.json({ roles, permisos, asignados, prohibidosProveedor: PROHIBIDOS_PROVEEDOR });
});

r.put('/permisos', exigirPermiso('permisos.admin'), async (req, res) => {
  const { rol, permiso, otorgado } = req.body || {};
  if (typeof otorgado !== 'boolean') return res.status(400).json({ error: 'Falta indicar si se otorga o se quita' });
  if (rol === 'administrador') return res.status(400).json({ error: 'El administrador siempre tiene todos los permisos' });
  if (!(await db.get('SELECT 1 FROM "Rol" WHERE "RolNom" = $1', [rol])) || !(await db.get('SELECT 1 FROM "Permiso" WHERE "PrmCod" = $1', [permiso])))
    return res.status(400).json({ error: 'Rol o permiso inexistente' });
  if (otorgado && rol === 'proveedor' && PROHIBIDOS_PROVEEDOR.includes(permiso))
    return res.status(400).json({ error: 'Ese permiso daría acceso a los productos, las categorías y los datos de todos los proveedores: no se otorga al rol Proveedor' });
  if (otorgado) await db.run('INSERT INTO "RolPermiso"("RolPrmRolNom", "RolPrmPrmCod") VALUES ($1,$2) ON CONFLICT DO NOTHING', [rol, permiso]);
  else await db.run('DELETE FROM "RolPermiso" WHERE "RolPrmRolNom" = $1 AND "RolPrmPrmCod" = $2', [rol, permiso]);
  await evento(db, req, { tipo: 'permisos_modificados', actorId: req.usuario.id, detalle: `${otorgado ? 'otorgó' : 'quitó'} ${permiso} a ${rol}` });
  // Rige para quien entre o renueve desde ahora (máx. 10 min).
  // EN: Applies to anyone who logs in or refreshes from now on (10 min max).
  res.json({ rol, permiso, otorgado });
});

module.exports = r;
