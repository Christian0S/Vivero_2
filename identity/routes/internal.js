// Rutas INTERNAS: solo las llama la API del negocio reenviando el token del administrador.
// Aquí se vuelve a verificar el token y el permiso (defensa en profundidad).
const express = require('express');
const db = require('../db');
const { hash, claveTemporal, verificar: verificarClave } = require('../lib/password');
const ajustesCorreo = require('../lib/mail-settings');
const S = require('../lib/sessions');
const { evento } = require('../lib/events');
const avisos = require('../lib/notices');
const { equipo } = require('../lib/device');
const { hastaSql, bloqueadoHasta } = require('../lib/lockout');
const correo = require('../../shared/mail');
const { exigirSesion, exigirPermiso, tiene } = require('../../shared/auth');
const { ROL_BASE } = require('../../shared/roles');
const Roles = require('./roles');
const A = require('../lib/approvals');
const R = require('../lib/recovery');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const r = express.Router();
r.use(exigirSesion({ bearer: true }));
r.use(Roles.router);
// Auditoría: bitácora de seguridad y cuentas. | EN: Audit: security log and accounts.
r.use(require('./audit'));
// Preguntas de seguridad. | EN: Security questions.
r.use(require('./questions'));
// Solicitudes de cuenta desde el ingreso. | EN: Sign-up requests from the login page.
r.use(require('./account-requests'));
// Reiniciar la verificación en dos pasos de otra persona. | EN: Reset someone's two-step verification.
r.use(require('./two-factor').interno);

// Sesión por inactividad: cuánto le queda (ya comprobada por exigirSesion) y registrar actividad.
// EN: Inactivity: time left (already checked by exigirSesion) and recording activity.
const I = require('../lib/inactivity');
r.get('/sesion', (req, res) => res.json({ minutos: req.sesion.minutos, restanteSeg: req.sesion.restanteSeg }));
r.post('/sesion/actividad', async (req, res) => res.json(await I.registrarActividad(db, req, req.usuario)));
// Menú: los roles activos con sus permisos efectivos, para la vista previa. Externo no se asigna (solo agrupa).
// EN: Menu: active roles with their effective permissions, for the preview. Externo only groups roles.
r.get('/menu/roles', exigirPermiso('menu.organizar'), async (req, res) => {
  const roles = await db.all('SELECT "RolNom", "RolEti", "RolExt" FROM "Rol" WHERE "RolAct" AND "RolNom" <> $1 ORDER BY "RolExt", "RolNom" <> $2, lower("RolEti")',
    [ROL_BASE.EXTERNO, ROL_BASE.ADMIN]);
  res.json(await Promise.all(roles.map(async x => ({ nombre: x.nombre, etiqueta: x.etiqueta, externo: x.externo, permisos: await S.permisosDe(db, x.nombre) }))));
});
// Un rol que no se puede asignar: devuelve el mensaje de error, o null si sirve.
// EN: A role that cannot be assigned: returns the error message, or null if it is fine.
async function rolNoAsignable(nombre) {
  const x = await Roles.uno(nombre);
  if (!x) return 'El rol no existe';
  if (nombre === ROL_BASE.EXTERNO) return 'El rol Externo solo agrupa a los roles externos: elige uno de ellos (por ejemplo, Proveedor)';
  return Roles.asignable(x) ? null : `El rol «${x.etiqueta}» está desactivado`;
}

// Último cambio de contraseña de la PROPIA cuenta (7 días), para el aviso de la campana.
// EN: Last password change of the user's OWN account (7 days), for the bell notice.
r.get('/mi-seguridad', async (req, res) => {
  const e = await db.get(`SELECT "BitSegCreEn", "BitSegAge" FROM "BitacoraSeguridad" WHERE "BitSegCueId" = $1 AND "BitSegTip" IN ('clave_cambiada', 'recuperacion_completada')
      AND "BitSegCreEn" > now() - interval '7 days' ORDER BY "BitSegCreEn" DESC LIMIT 1`, [req.usuario.id]);
  res.json({ claveCambiada: e ? { fecha: e.creado_en, equipo: equipo(e.agente) } : null });
});

// Avisos de permisos para la campana: solicitudes que esta cuenta puede responder, respuestas a las suyas
// (30 días) y, para quien aprueba permisos, los accesos nuevos que otros dieron a un rol (30 días).
// EN: Permission notices for the bell: requests this account may answer, answers to its own (30 days) and, for
// approvers, new access others gave to a role (30 days).
r.get('/mis-avisos-permisos', async (req, res) => {
  const dias = await A.diasParaAprobar(req);
  const solicitudes = await A.listar(db, { dias, para: req.usuario.id });
  const porResponder = solicitudes.filter(x => x.puedoAprobar);
  const respondidas = solicitudes.filter(x => x.mia && ['aprobada', 'rechazada'].includes(x.estado));
  let accesos = [];
  if (tiene(req.usuario, A.APROBAR)) {
    const ev = await db.all(`SELECT "BitSegId", "BitSegTip", "BitSegDet", "BitSegCreEn", "BitSegActCueId" FROM "BitacoraSeguridad"
      WHERE "BitSegTip" IN ('permisos_modificados', 'permiso_aprobado') AND "BitSegDet" LIKE 'otorgó %' AND "BitSegCreEn" > now() - interval '30 days'
        AND "BitSegActCueId" IS DISTINCT FROM $1 ORDER BY "BitSegId" DESC LIMIT 20`, [req.usuario.id]);
    const [roles, permisos] = await Promise.all([db.all('SELECT "RolNom", "RolEti" FROM "Rol"'), db.all('SELECT "PrmCod", "PrmDes" FROM "Permiso"')]);
    const eti = new Map(roles.map(x => [x.nombre, x.etiqueta])), des = new Map(permisos.map(x => [x.codigo, x.descripcion]));
    for (const e of ev) {
      // «otorgó a, b[; quitó c] a rol[ (solicitud n)]» | EN: detail format written by roles.js.
      const m = /^otorgó (.+?)(?:; quitó .+?)? a ([a-z0-9_]+)(?: \(solicitud \d+\))?$/.exec(e.detalle || '');
      if (!m) continue;
      accesos.push({ id: e.id, rol: m[2], rolNombre: eti.get(m[2]) || m[2], permisos: m[1].split(', ').map(c => des.get(c) || c),
        fecha: e.creado_en, actorId: e.actor_id, porSolicitud: e.tipo === 'permiso_aprobado' });
    }
  }
  res.json({ porResponder, respondidas, accesos });
});

// Quien solo desbloquea también ve la lista (para encontrar la cuenta). | EN: Unlockers also see the list.
r.get('/cuentas', exigirPermiso('usuarios.ver', 'usuarios.desbloquear'), async (req, res) =>
  res.json(await db.all(`SELECT "CueId", "CueEma", "CueRolNom", "CueAct", "CueDebCamCla", "CueUltAcc", "CueCreEn", ${hastaSql('lower(c."CueEma")')} AS bloqueado_hasta,
      r."RolEti" AS "rolNombre", r."RolExt" AS "rolExterno",
      -- 6F: tiene sus 5 preguntas vigentes, todas de preguntas activas. | EN: Has its 5 current questions.
      (SELECT count(*) FROM "CuentaPregunta" q JOIN "PreguntaSeguridad" p ON p."PreSegId" = q."CuePrePreId" AND p."PreSegAct"
        WHERE q."CuePreCueId" = c."CueId" AND q."CuePreAct") = 5 AS "preguntasCompletas",
      -- 6G: su recuperación de contraseña quedó detenida tras 5 fallos. | EN: Recovery stopped after 5 failures.
      ${R.bloqueadaSql('c."CueId"')} AS "recuperacionBloqueada",
      -- 6I: activa, pendiente (su rol la exige y aún no la configura) o no. | EN: active, pending (required) or none.
      CASE WHEN EXISTS (SELECT 1 FROM "VerificacionDosPasos" v WHERE v."VerDosCueId" = c."CueId" AND v."VerDosActEn" IS NOT NULL AND v."VerDosRetEn" IS NULL) THEN 'activa'
        WHEN r."RolExiDosPas" THEN 'pendiente' ELSE 'no' END AS "dosPasos"
    FROM "Cuenta" c JOIN "Rol" r ON r."RolNom" = c."CueRolNom" ORDER BY lower("CueEma")`)));

// Quita el bloqueo por intentos fallidos sin esperar los 15 minutos y también reabre la recuperación de
// contraseña detenida. No borra nada: deja un evento «desbloqueo» (o «recuperacion_desbloqueada») y los fallos
// anteriores dejan de contar. Lo hace quien tiene usuarios.seguridad o usuarios.desbloquear.
// EN: Unlocks login and a stopped password recovery. Nothing is deleted: it logs an event.
r.post('/cuentas/:id/desbloquear', exigirPermiso('usuarios.seguridad', 'usuarios.desbloquear'), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(400).json({ error: 'Identificador inválido' });
  const u = await db.get('SELECT "CueId", "CueEma" FROM "Cuenta" WHERE "CueId" = $1', [id]);
  if (!u) return res.status(404).json({ error: 'La cuenta no existe' });
  const ingreso = !!(await bloqueadoHasta(db, u.email)), recuperacion = await R.bloqueada(db, u.id);
  if (!ingreso && !recuperacion) return res.status(409).json({ error: 'La cuenta no está bloqueada' });
  if (recuperacion) await db.run(`INSERT INTO "BitacoraSeguridad"("BitSegCueId", "BitSegEmaInt", "BitSegTip", "BitSegIp", "BitSegAge", "BitSegActCueId") VALUES ($1,$2,'recuperacion_desbloqueada',$3,$4,$5)`,
    [u.id, u.email.toLowerCase(), req.ip, String(req.get('user-agent') || '').slice(0, 200), req.usuario.id]);
  if (ingreso) await db.run('INSERT INTO "BitacoraSeguridad"("BitSegCueId", "BitSegEmaInt", "BitSegTip", "BitSegIp", "BitSegAge", "BitSegActCueId") VALUES ($1,$2,\'desbloqueo\',$3,$4,$5)',
    // Sin .catch: si no queda registrado, no se desbloquea. | EN: No .catch: if it is not logged, it is not unlocked.
    [u.id, u.email.toLowerCase(), req.ip, String(req.get('user-agent') || '').slice(0, 200), req.usuario.id]);
  res.json({ id: u.id, email: u.email, desbloqueada: true, ingreso, recuperacion });
});

// Cuentas con la recuperación detenida, para la campana de quien puede desbloquear.
// EN: Accounts with stopped recovery, for the bell of whoever can unlock.
r.get('/recuperaciones-bloqueadas', exigirPermiso('usuarios.seguridad', 'usuarios.desbloquear'), async (req, res) =>
  res.json(await db.all(`SELECT c."CueId", c."CueEma", c."CueRolNom", r."RolEti" AS "rolNombre",
      (SELECT max("BitSegCreEn") FROM "BitacoraSeguridad" b WHERE b."BitSegCueId" = c."CueId" AND b."BitSegTip" = 'recuperacion_bloqueada') AS desde
    FROM "Cuenta" c JOIN "Rol" r ON r."RolNom" = c."CueRolNom" WHERE c."CueAct" AND ${R.bloqueadaSql('c."CueId"')} ORDER BY lower(c."CueEma")`)));

// Correo de avisos: se ve (nunca la clave), se cambia desde la pantalla Correo y se prueba.
// EN: Notice email: viewed (never the password), changed from the Mail screen and tested.
const resumenCorreo = async () => {
  const cfg = await ajustesCorreo.leer();
  return { ...correo.resumen(cfg), claveIlegible: !!cfg.claveIlegible, actualizado_en: cfg.actualizado_en || null, actualizado_por: cfg.actualizado_por || null };
};
r.get('/correo', exigirPermiso('correo.ver'), async (req, res) => res.json(await resumenCorreo()));
// Guardar pide la contraseña de quien lo hace y prueba la conexión con los datos nuevos: si falla, no se guarda.
// Tras una contraseña equivocada o una prueba de conexión, hay que esperar 5 s (evita adivinar y abrir conexiones
// seguidas); los datos mal escritos se corrigen sin esperar.
// EN: Saving asks for the user's own password and tests the new settings first: if the test fails, nothing is saved.
// After a wrong password or a connection test there is a 5 s wait; typing errors are fixed without waiting.
const ultimoCambioCorreo = new Map();
r.put('/correo', exigirPermiso('correo.editar'), async (req, res) => {
  const espera = 5000 - (Date.now() - (ultimoCambioCorreo.get(req.usuario.id) || 0));
  if (espera > 0) return res.status(429).json({ error: `Espera ${Math.ceil(espera / 1000)} s antes de intentarlo otra vez` });
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const rechazar = (status, error, campo, detalle) => evento(db, req, { cuentaId: req.usuario.id, tipo: 'correo_config_rechazada', actorId: req.usuario.id, detalle })
    .then(() => res.status(status).json({ error, campo }));
  const actual = await ajustesCorreo.leer();
  const v = ajustesCorreo.validar(b, actual);
  if (v.error) return res.status(400).json({ error: v.error, campo: v.campo });
  const u = await db.get('SELECT "CuePas", "CueAct" FROM "Cuenta" WHERE "CueId" = $1', [req.usuario.id]);
  if (!u?.activo || typeof b.contrasena !== 'string' || !(await verificarClave(b.contrasena, u.password_hash))) {
    ultimoCambioCorreo.set(req.usuario.id, Date.now());
    return rechazar(400, 'Tu contraseña no es correcta', 'contrasena', 'contraseña incorrecta');
  }
  ultimoCambioCorreo.set(req.usuario.id, Date.now());
  const prueba = await correo.probarConexion(v.datos);
  if (prueba.estado !== 'conectado') return rechazar(400, `No se guardó: ${correo.explicar(prueba)}`, 'prueba', `la prueba de conexión falló (${prueba.detalle || prueba.estado})`.slice(0, 300));
  await ajustesCorreo.guardar(v.datos, req.usuario.id);
  await evento(db, req, { cuentaId: req.usuario.id, tipo: 'correo_configurado', actorId: req.usuario.id, detalle: ajustesCorreo.cambios(actual, v.datos, v.claveNueva) });
  res.json(await resumenCorreo());
});
// Una prueba cada 20 s por persona: evita envíos repetidos.
// EN: One test every 20 s per person: avoids repeated sends.
const ultimaPrueba = new Map();
r.post('/correo/prueba', exigirPermiso('correo.probar'), async (req, res) => {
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

// Mensaje de un pedido a un proveedor: al enviarlo (Órdenes de compra, con el PDF adjunto; ordenes.crear) o al
// recibirlo («recibido», sin PDF; recepcion.ver). El negocio ya comprobó el pedido y que el correo sea el del
// proveedor. Uno cada 10 s por persona. Las respuestas van al correo de la empresa o al de quien lo envía. Copia
// oculta para quien lo envía y para los gerentes activos (el proveedor no las ve).
// EN: Order email (with PDF when sent, without when received); one every 10 s; blind copies to sender and managers.
const ultimoPedido = new Map();
const MAX_PDF = 2 * 1024 * 1024;
r.post('/correo/pedido', async (req, res) => {
  const b = req.body || {};
  if (!tiene(req.usuario, b.tipo === 'recibido' ? 'recepcion.ver' : 'ordenes.crear')) return res.status(403).json({ error: 'No tienes permiso para esto' });
  const para = String(b.para || '').trim().toLowerCase(), codigo = String(b.codigo || ''), texto = typeof b.texto === 'string' ? b.texto.replace(/\r\n?/g, '\n').trim() : '';
  if (!EMAIL.test(para) || para.length > 120) return res.status(400).json({ error: 'El correo del proveedor no es válido' });
  if (!['cotizacion', 'urgente', 'pedido', 'recibido'].includes(b.tipo)) return res.status(400).json({ error: 'El tipo de envío no es válido' });
  if (!/^[A-Za-z0-9_-]{10,72}$/.test(codigo)) return res.status(400).json({ error: 'El código del pedido no es válido' });
  if (!texto || texto.length > 2000) return res.status(400).json({ error: 'El mensaje debe tener entre 1 y 2000 caracteres' });
  const pdf = typeof b.pdf === 'string' && /^[A-Za-z0-9+/=]+$/.test(b.pdf) ? Buffer.from(b.pdf, 'base64') : null;
  if (b.tipo === 'recibido' ? b.pdf != null : (!pdf || pdf.length > MAX_PDF || pdf.subarray(0, 5).toString('latin1') !== '%PDF-')) return res.status(400).json({ error: 'El PDF del pedido no es válido' });
  const espera = 10000 - (Date.now() - (ultimoPedido.get(req.usuario.id) || 0));
  if (espera > 0) return res.status(429).json({ error: `Espera ${Math.ceil(espera / 1000)} s antes de enviar otro pedido por correo` });
  ultimoPedido.set(req.usuario.id, Date.now());
  const propio = (await db.get('SELECT "CueEma" FROM "Cuenta" WHERE "CueId" = $1', [req.usuario.id]))?.email;
  const responder = [String(b.responder || '').trim().toLowerCase(), propio].find(x => x && EMAIL.test(x) && x.length <= 120) || null;
  const gerentes = (await db.all('SELECT "CueEma" FROM "Cuenta" WHERE "CueAct" AND "CueRolNom" = $1', [ROL_BASE.GERENTE])).map(c => c.email);
  const copias = [...new Set([propio, ...gerentes].filter(Boolean).map(c => c.toLowerCase()))].filter(c => EMAIL.test(c) && c !== para);
  const r2 = await avisos.pedido({ para, responder, tipo: b.tipo, texto, pdf, nombrePdf: `${codigo}.pdf`, copias });
  if (r2.estado !== 'enviado') ultimoPedido.delete(req.usuario.id);
  res.json({ estado: r2.estado, para, responder, copias: copias.length, mensaje: correo.explicar(r2) });
});

// Avisos del sistema sobre un pedido (ver notices.js). Al proveedor: lo pide quien maneja órdenes, con los correos
// del proveedor que el negocio ya comprobó. A la empresa: lo pide el proveedor; los destinatarios los pone identidad
// (quien envió el pedido, si es una cuenta interna activa, y los gerentes activos), nunca quien llama.
// EN: Order system notices. To the supplier: from order staff, to the supplier emails the business checked. To the
// EN: company: from the supplier; identity picks the recipients (the sender and the active managers).
r.post('/correo/aviso-pedido', async (req, res) => {
  const b = req.body || {}, a = avisos.AVISOS_PEDIDO[b.evento];
  if (!a) return res.status(400).json({ error: 'El aviso no es válido' });
  const puede = a.a === 'proveedor' ? tiene(req.usuario, b.evento === 'anulado' ? 'ordenes.anular' : b.evento === 'recibido' ? 'recepcion.ver' : 'ordenes.crear') : tiene(req.usuario, 'pedidos.responder');
  if (!puede) return res.status(403).json({ error: 'No tienes permiso para este aviso' });
  const texto = (v, max) => (typeof v === 'string' ? v.replace(/[\r\n\t]+/g, ' ').trim().slice(0, max) : '');
  const d = { pedido_id: Number(b.pedido_id), codigo: texto(b.codigo, 72), proveedor: texto(b.proveedor, 120), nota: texto(b.nota, 500) || null,
    filas: (Array.isArray(b.filas) ? b.filas : []).slice(0, 8).map(f => [texto(f?.[0], 40), texto(f?.[1], 300)]).filter(([k, v]) => k && v) };
  if (!Number.isInteger(d.pedido_id) || d.pedido_id < 1 || !/^[A-Za-z0-9_-]{10,72}$/.test(d.codigo)) return res.status(400).json({ error: 'El pedido no es válido' });
  let para;
  if (a.a === 'proveedor') {
    para = [...new Set((Array.isArray(b.para) ? b.para : []).map(c => String(c || '').trim().toLowerCase()))].filter(c => EMAIL.test(c) && c.length <= 120).slice(0, 5);
  } else {
    const envio = UUID.test(String(b.enviado_por || '')) ? b.enviado_por : null;
    const cuentas = await db.all(`SELECT c."CueEma" FROM "Cuenta" c JOIN "Rol" r ON r."RolNom" = c."CueRolNom"
      WHERE c."CueAct" AND NOT r."RolExt" AND (c."CueRolNom" = $1 OR c."CueId" = $2)`, [ROL_BASE.GERENTE, envio]);
    para = [...new Set(cuentas.map(c => c.email.toLowerCase()))].filter(c => EMAIL.test(c));
  }
  if (!para.length) return res.json({ estado: 'sin_destinatarios' });
  const pdf = a.a === 'proveedor' && typeof b.pdf === 'string' && /^[A-Za-z0-9+/=]+$/.test(b.pdf) ? Buffer.from(b.pdf, 'base64') : null;
  if (pdf && (pdf.length > MAX_PDF || pdf.subarray(0, 5).toString('latin1') !== '%PDF-')) return res.status(400).json({ error: 'El PDF del pedido no es válido' });
  const r2 = await avisos.avisoPedido({ para, evento: b.evento, d, pdf });
  res.json({ estado: r2.estado, destinatarios: para.length });
});

r.post('/cuentas', exigirPermiso('usuarios.crear'), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase(), rol = String(req.body?.rol || '');
  if (!EMAIL.test(email) || email.length > 120) return res.status(400).json({ error: 'El correo no es válido' });
  const malRol = await rolNoAsignable(rol);
  if (malRol) return res.status(400).json({ error: malRol });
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

r.patch('/cuentas/:id', exigirPermiso('usuarios.editar', 'usuarios.desactivar'), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(400).json({ error: 'Identificador inválido' });
  const actual = await db.get('SELECT "CueId", "CueEma", "CueRolNom", "CueAct" FROM "Cuenta" WHERE "CueId" = $1', [id]);
  if (!actual) return res.status(404).json({ error: 'La cuenta no existe' });
  const rol = req.body?.rol ?? actual.rol, activo = req.body?.activo ?? actual.activo;
  const email = req.body?.email === undefined ? actual.email : String(req.body.email).trim().toLowerCase();
  if (email !== actual.email && (!EMAIL.test(email) || email.length > 120)) return res.status(400).json({ error: 'El correo no es válido' });
  if (typeof activo !== 'boolean') return res.status(400).json({ error: 'Estado inválido' });
  // Cambiar rol o correo es «editar»; activar o desactivar es «desactivar».
  // EN: Role/email is «edit»; status is «deactivate».
  if ((rol !== actual.rol || email !== actual.email) && !tiene(req.usuario, 'usuarios.editar')) return res.status(403).json({ error: 'No tienes permiso para editar usuarios' });
  if (activo !== actual.activo && !tiene(req.usuario, 'usuarios.desactivar')) return res.status(403).json({ error: 'No tienes permiso para desactivar o activar usuarios' });
  if (id === req.usuario.id && (rol !== actual.rol || activo === false || email !== actual.email)) return res.status(400).json({ error: 'No puedes cambiar tu propio rol, tu correo ni desactivar tu cuenta' });
  // Rol nuevo, o reactivar una cuenta: el rol debe poder asignarse.
  // EN: New role, or reactivating: role must be assignable.
  if (rol !== actual.rol || (activo && !actual.activo)) {
    const malRol = await rolNoAsignable(rol);
    if (malRol) return res.status(400).json({ error: malRol });
  }
  if (actual.rol === ROL_BASE.ADMIN && actual.activo && (rol !== ROL_BASE.ADMIN || !activo)) {
    const otros = await db.get(`SELECT COUNT(*)::int n FROM "Cuenta" WHERE "CueRolNom" = $2 AND "CueAct" AND "CueId" <> $1`, [id, ROL_BASE.ADMIN]);
    if (otros.n === 0) return res.status(400).json({ error: 'Debe quedar al menos un administrador activo' });
  }
  // «CueRolDes»: desde cuándo tiene su rol (cuenta para poder aprobar permisos).
  // EN: Role-since date (counts for approving permissions).
  try { await db.run('UPDATE "Cuenta" SET "CueRolNom" = $1, "CueAct" = $2, "CueEma" = $3, "CueRolDes" = CASE WHEN "CueRolNom" = $1 THEN "CueRolDes" ELSE now() END WHERE "CueId" = $4', [rol, activo, email, id]); }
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

// El Titular de una empresa proveedora también restablece la de su Personal (el negocio confirma el vínculo).
// EN: A supplier's Titular may also reset their Personal's password (the business confirms the link).
r.post('/cuentas/:id/reset-clave', exigirPermiso('usuarios.seguridad', 'proveedor.cambiar_contacto'), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(400).json({ error: 'Identificador inválido' });
  const titular = !tiene(req.usuario, 'usuarios.seguridad');
  if (titular && !(await preguntarNegocio(req, `titular-de/${id}`))) return res.status(403).json({ error: 'Solo el titular de la empresa restablece la contraseña de su personal' });
  const clave = claveTemporal();
  const u = await db.get('UPDATE "Cuenta" SET "CuePas" = $1, "CueDebCamCla" = true WHERE "CueId" = $2 RETURNING "CueId", "CueEma"', [await hash(clave), id]);
  if (!u) return res.status(404).json({ error: 'La cuenta no existe' });
  await S.revocarCuenta(db, id);
  await evento(db, req, { cuentaId: id, tipo: 'clave_restablecida', actorId: req.usuario.id, ...(titular ? { detalle: 'por el titular de la empresa' } : {}) });
  const correo = await avisos.claveTemporal(u.email, clave, false, titular);
  res.json({ claveTemporal: clave, email: u.email, correo: correo.estado, por: titular ? 'titular' : 'administrador' });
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
  const roles = await S.rolesConPermiso(db, 'proveedores.editar');
  const responsables = await db.all('SELECT DISTINCT "CueEma" FROM "Cuenta" WHERE "CueAct" AND ("CueRolNom" = ANY($2) OR "CueId" = $1)', [titularId, roles]);
  const enviados = await Promise.all(responsables.map(x => avisos.contactoCambiado(x.email, datos).catch(() => ({ estado: 'error' }))));
  return enviados.filter(x => x.estado === 'enviado').length;
}
r.post('/cuentas/:id/nuevo-contacto', exigirPermiso('usuarios.editar', 'proveedor.cambiar_contacto'), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(400).json({ error: 'Identificador inválido' });
  const b = req.body || {};
  const esAdmin = tiene(req.usuario, 'usuarios.editar');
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
  if (!(await Roles.uno(actual.rol))?.externo) return res.status(400).json({ error: 'Solo se usa en la cuenta de una empresa proveedora' });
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
r.post('/cuentas/contacto-empresa', exigirPermiso('usuarios.editar', 'proveedor.cambiar_contacto'), async (req, res) => {
  const b = req.body || {};
  const esAdmin = tiene(req.usuario, 'usuarios.editar');
  const t = esAdmin ? { empresa: texto(b.empresa, 120), titularId: UUID.test(b.titularId || '') ? b.titularId : null } : await preguntarNegocio(req, 'empresa-sin-contacto');
  if (!t) return res.status(403).json({ error: 'Solo el titular de una empresa sin personal lo agrega' });
  if (!t.empresa) return res.status(400).json({ error: 'Falta la empresa' });
  const email = String(b.email || '').trim().toLowerCase(), despues = texto(b.despues, 170);
  if (!EMAIL.test(email) || email.length > 120) return res.status(400).json({ error: 'Escribe un correo válido para la cuenta de contacto' });
  if (!despues) return res.status(400).json({ error: 'Falta el nombre de la persona' });
  const clave = claveTemporal();
  let c;
  try { c = await db.get(`INSERT INTO "Cuenta"("CueEma", "CuePas", "CueRolNom", "CueDebCamCla") VALUES ($1,$2,$3,true) RETURNING "CueId"`, [email, await hash(clave), ROL_BASE.PROVEEDOR]); }
  catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'Ya existe una cuenta con ese correo' }); throw e; }
  await evento(db, req, { cuentaId: c.id, email, tipo: 'cuenta_creada', actorId: req.usuario.id, detalle: `rol proveedor; personal de ${t.empresa}, por el ${esAdmin ? 'administrador' : 'titular'}` });
  const correo = await avisos.contactoNuevo(email, clave, { proveedor: t.empresa, nombre: despues });
  const por = esAdmin ? 'administrador' : 'titular';
  const avisados = await avisarResponsables(t.titularId, { proveedor: t.empresa, antes: '', despues, cuenta: email, por });
  res.status(201).json({ id: c.id, email, claveTemporal: clave, correo: correo.estado, por, avisados });
});

module.exports = r;
