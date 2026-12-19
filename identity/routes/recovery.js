// «Olvidé mi contraseña» (6G), rutas públicas (el negocio las expone en /api/auth/*):
//   POST /olvide: pide el enlace. Siempre responde lo mismo, exista o no la cuenta; el correo sale después de responder.
//   POST /recuperacion/abrir: con el enlace, las 3 preguntas que le tocaron.
//   POST /recuperacion/completar: las 3 respuestas y la contraseña nueva. 5 fallos detienen la recuperación.
// EN: «Forgot my password» (6G), public routes: request the link (same answer always), open it, complete it.
const express = require('express');
const db = require('../db');
const { hash, validarNueva } = require('../lib/password');
const S = require('../lib/sessions');
const { evento } = require('../lib/events');
const avisos = require('../lib/notices');
const Q = require('../lib/questions');
const R = require('../lib/recovery');
const { ROL_BASE } = require('../../shared/roles');

const r = express.Router();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MENSAJE = 'Si el correo está registrado, te enviamos un enlace para recuperar tu contraseña. Revisa también el correo no deseado.';
const NO_POSIBLE = { error: 'No fue posible completar la recuperación. Pide ayuda al administrador.', codigo: 'NO_POSIBLE' };
const ENLACE_MALO = { error: 'El enlace no es válido o ya venció. Pide uno nuevo.', codigo: 'ENLACE' };
// «admin@vivero.com» -> «ad•••@vivero.com». | EN: Masks the email.
const oculto = e => { const [u, d] = String(e).split('@'); return `${u.slice(0, 2)}•••@${d}`; };

r.post('/olvide', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 120) return res.status(400).json({ error: 'Escribe un correo válido', campo: 'email' });
  // Demasiados pedidos: la misma respuesta, sin enviar nada. | EN: Too many requests: same answer, nothing sent.
  if (await R.demasiadosPedidos(db, email, req.ip)) return res.json({ ok: true, mensaje: MENSAJE });
  const u = await db.get('SELECT "CueId", "CueEma", "CueAct" FROM "Cuenta" WHERE lower("CueEma") = $1', [email]);
  await evento(db, req, { cuentaId: u?.id ?? null, email, tipo: 'recuperacion_pedida' });
  res.json({ ok: true, mensaje: MENSAJE });
  // Después de responder: el tiempo de respuesta no delata si la cuenta existe. | EN: After responding (timing).
  if (!u || !u.activo) return;
  try {
    const e = await Q.estado(db, u.id);
    if (!e.completas || await R.bloqueada(db, u.id)) { await avisos.recuperacionConAyuda(u.email); return; }
    const token = await R.crear(db, u.id, R.elegir(e.preguntas), req);
    await avisos.enlaceRecuperacion(u.email, token, R.MINUTOS);
  } catch (ex) { console.error('Recuperación:', ex.message); }
});

// El enlace vale si está vigente, la cuenta sigue activa y sus 3 preguntas siguen siendo de la persona (si cambió
// sus preguntas después de pedirlo, se pide otro). Devuelve el enlace o la respuesta de error.
// EN: The link is valid if live, the account active and its 3 questions still current.
async function leer(token) {
  const x = typeof token === 'string' && token.length > 20 && token.length < 100 && await R.vigente(db, token);
  if (!x || !x.activo) return { malo: ENLACE_MALO };
  const actuales = (await Q.estado(db, x.cuenta_id)).preguntas.filter(p => p.activa).map(p => p.id);
  if (!x.preguntas.every(id => actuales.includes(id))) return { malo: ENLACE_MALO };
  if (await R.bloqueada(db, x.cuenta_id)) return { malo: NO_POSIBLE };
  return { x };
}

r.post('/recuperacion/abrir', async (req, res) => {
  const { x, malo } = await leer(req.body?.token);
  if (malo) return res.status(400).json(malo);
  res.json({ cuenta: oculto(x.email), preguntas: await R.textos(db, x.preguntas) });
});

// Avisa a quienes pueden desbloquear (menos la propia cuenta) que se detuvo la recuperación de un administrador.
// EN: Tells those who can unlock (except the account itself) that an administrator's recovery stopped.
async function avisarAdminBloqueado(cuentaId, email) {
  const roles = await S.rolesConPermiso(db, 'usuarios.desbloquear');
  const para = await db.all('SELECT "CueEma" FROM "Cuenta" WHERE "CueAct" AND "CueRolNom" = ANY($1) AND "CueId" <> $2', [roles, cuentaId]);
  await Promise.all(para.map(p => avisos.recuperacionAdminBloqueada(p.email, email).catch(() => null)));
}

r.post('/recuperacion/completar', async (req, res) => {
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const { x, malo } = await leer(b.token);
  if (malo) return res.status(400).json(malo);
  // La contraseña se revisa antes: corregirla no gasta intentos. | EN: Password first: fixing it costs no attempts.
  const nueva = String(b.nueva || '');
  const problema = validarNueva(nueva, x.email);
  if (problema) return res.status(400).json({ error: problema, campo: 'nueva' });
  if (!(await R.acierta(db, x.cuenta_id, x.preguntas, b.respuestas))) {
    await evento(db, req, { cuentaId: x.cuenta_id, email: x.email, tipo: 'recuperacion_fallida' });
    const n = await R.fallos(db, x.cuenta_id);
    if (n < R.INTENTOS) return res.status(400).json({ error: 'Alguna respuesta no coincide. Revísalas e intenta de nuevo.', codigo: 'RESPUESTAS' });
    if (n === R.INTENTOS) {
      await evento(db, req, { cuentaId: x.cuenta_id, email: x.email, tipo: 'recuperacion_bloqueada', detalle: `${R.INTENTOS} intentos fallidos` });
      if (x.rol === ROL_BASE.ADMIN) avisarAdminBloqueado(x.cuenta_id, x.email).catch(() => null);
    }
    return res.status(400).json(NO_POSIBLE);
  }
  const nuevaHuella = await hash(nueva);
  const usado = await db.tx(async t => {
    // Un solo uso aunque lleguen dos envíos a la vez. | EN: Single use even with two concurrent submits.
    const u = await t.run('UPDATE "RecuperacionClave" SET "RecClaUsaEn" = now() WHERE "RecClaId" = $1 AND "RecClaUsaEn" IS NULL AND "RecClaAnuEn" IS NULL', [x.id]);
    if (!u.rowCount) return false;
    await t.run('UPDATE "RecuperacionClave" SET "RecClaAnuEn" = now() WHERE "RecClaCueId" = $1 AND "RecClaUsaEn" IS NULL AND "RecClaAnuEn" IS NULL', [x.cuenta_id]);
    await t.run('UPDATE "Cuenta" SET "CuePas" = $1, "CueDebCamCla" = false WHERE "CueId" = $2', [nuevaHuella, x.cuenta_id]);
    return true;
  });
  if (!usado) return res.status(400).json(ENLACE_MALO);
  // Cierra todas sus sesiones: entra de nuevo con la contraseña nueva. Los equipos de confianza (6I) se olvidan; la
  // verificación en dos pasos sigue: recuperar la contraseña no la salta.
  // EN: Closes all sessions and forgets trusted devices (6I); two-step verification stays.
  await S.revocarCuenta(db, x.cuenta_id);
  await require('../lib/two-factor').olvidarEquipos(db, x.cuenta_id);
  await evento(db, req, { cuentaId: x.cuenta_id, email: x.email, tipo: 'recuperacion_completada' });
  res.json({ ok: true });
  avisos.claveCambiada(x.email).catch(() => null);
});

module.exports = r;
