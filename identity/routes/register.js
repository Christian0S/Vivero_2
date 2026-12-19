// Registro de empleados desde el ingreso (6H), rutas públicas (el negocio las expone en /api/auth/*):
//   POST /registro: deja la solicitud y manda el enlace para confirmar el correo. Siempre responde lo mismo: no delata
//                   si el correo ya tiene cuenta (eso se le dice solo por correo).
//   POST /registro/confirmar: con el enlace, la solicitud pasa a revisión y se avisa a quienes crean usuarios.
// EN: Employee sign-up (6H), public routes: request (same answer always) and email confirmation.
const express = require('express');
const db = require('../db');
const { hash, validarNueva } = require('../lib/password');
const S = require('../lib/sessions');
const { evento } = require('../lib/events');
const avisos = require('../lib/notices');
const G = require('../lib/registration');

const r = express.Router();
const MENSAJE = 'Te enviamos un correo para confirmar tu solicitud. Revisa también el correo no deseado.';
const ENLACE_MALO = { error: 'El enlace no es válido o ya venció. Pide la cuenta de nuevo.', codigo: 'ENLACE' };

r.post('/registro', async (req, res) => {
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const v = G.validar(b);
  if (v.error) return res.status(400).json({ error: v.error, campo: v.campo });
  const clave = String(b.clave || '');
  const problema = validarNueva(clave, v.datos.email);
  if (problema) return res.status(400).json({ error: problema, campo: 'clave' });
  // Demasiados pedidos: la misma respuesta, sin enviar nada. | EN: Too many requests: same answer, nothing sent.
  if (await G.demasiadosPedidos(db, v.datos.email, req.ip)) return res.json({ ok: true, mensaje: MENSAJE });
  await evento(db, req, { email: v.datos.email, tipo: 'registro_pedido' });
  const claveHuella = await hash(clave);
  res.json({ ok: true, mensaje: MENSAJE });
  // Después de responder: el tiempo de respuesta no delata si la cuenta existe. | EN: After responding (timing).
  try {
    const x = await G.impedimento(db, v.datos.email);
    if (x?.tipo === 'cuenta') return void await avisos.registroCuentaExistente(v.datos.email);
    if (x) return void await avisos.registroNoPosible(v.datos.email, x.hasta);
    const token = await G.crear(db, v.datos, claveHuella, req);
    await avisos.registroConfirmar(v.datos.email, token, G.HORAS, v.datos.nombre);
  } catch (ex) { console.error('Registro:', ex.message); }
});

// A quienes crean usuarios (correo). | EN: To those who create users (email).
async function avisarResponsables(s) {
  const roles = await S.rolesConPermiso(db, 'usuarios.crear');
  const para = await db.all('SELECT "CueEma" FROM "Cuenta" WHERE "CueAct" AND "CueRolNom" = ANY($1)', [roles]);
  await Promise.all(para.map(p => avisos.registroNuevo(p.email, `${s.nombre} ${s.apellidos}`, s.email).catch(() => null)));
}

r.post('/registro/confirmar', async (req, res) => {
  const s = await G.porEnlace(db, req.body?.token);
  if (!s) return res.status(400).json(ENLACE_MALO);
  // Si mientras tanto el correo ya tiene cuenta u otra solicitud en revisión, esta se anula. | EN: Superseded meanwhile.
  const x = await G.impedimento(db, s.email);
  const ok = !x && await db.tx(async t => {
    const u = await t.run(`UPDATE "SolicitudCuenta" SET "SolCueEst" = 'pendiente', "SolCueConEn" = now() WHERE "SolCueId" = $1 AND "SolCueEst" = 'sin_confirmar'`, [s.id]);
    return u.rowCount === 1;
  }).catch(e => { if (e.code === '23505') return false; throw e; });
  if (!ok) {
    await db.run(`UPDATE "SolicitudCuenta" SET "SolCueEst" = 'anulada' WHERE "SolCueId" = $1 AND "SolCueEst" = 'sin_confirmar'`, [s.id]);
    return res.status(400).json(ENLACE_MALO);
  }
  await evento(db, req, { email: s.email, tipo: 'registro_confirmado', detalle: `solicitud ${s.id}` });
  res.json({ ok: true, nombre: s.nombre });
  avisos.registroRecibido(s.email, s.nombre).catch(() => null);
  avisarResponsables(s).catch(() => null);
});

module.exports = r;
