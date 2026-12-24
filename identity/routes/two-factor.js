// Verificación en dos pasos.
//   publico (el negocio lo expone en /api/auth/*):
//     POST /dos-pasos/verificar: el segundo paso al entrar (código de la aplicación o de respaldo);
//     POST /dos-pasos/configurar/iniciar y /confirmar: quien está obligado y aún no la tiene la configura al entrar;
//   interno (lo llama la API del negocio con el token de quien pide):
//     GET /mis-dos-pasos y POST /mis-dos-pasos/iniciar, /activar, /codigos, /desactivar, /olvidar-equipos: la propia;
//     POST /cuentas/:id/reiniciar-dos-pasos (permiso usuarios.reiniciar_2fa; nunca la propia).
// Todo queda en la bitácora de seguridad y los cambios se avisan por correo.
// EN: Two-step verification: the login second step, set-up at login when required, own management (My profile)
// and resetting someone else's (usuarios.reiniciar_2fa). Everything is logged and changes are emailed.
const express = require('express');
const db = require('../db');
const { verificar } = require('../lib/password');
const S = require('../lib/sessions');
const D = require('../lib/two-factor');
const { evento } = require('../lib/events');
const avisos = require('../lib/notices');
const { marca } = require('../lib/brand');
const { exigirPermiso } = require('../../shared/auth');

const publico = express.Router(), interno = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VENCIDO = { error: 'Tu ingreso venció. Escribe de nuevo tu correo y tu contraseña', codigo: 'DESAFIO' };
const FRENADA = { error: 'Demasiados códigos equivocados. Intenta en 15 minutos' };
const MAL = { error: 'El código no es correcto', campo: 'codigo' };
const codigoDe = req => String(req.body?.codigo ?? '').slice(0, 40);
const cuentaDe = d => ({ id: d.cuenta_id, email: d.email, rol: d.rol, activo: d.activo, debe_cambiar_clave: d.debe_cambiar_clave });
// Nombre que muestra la aplicación del celular (el de la empresa). | EN: Name shown by the phone app (the company's).
const emisor = async () => (await marca()).nombre;

// Un código equivocado en el paso pendiente: bitácora y un intento menos (al quinto hay que volver a la contraseña).
// EN: A wrong code on the challenge: log it and spend an attempt (the fifth sends back to the password).
async function codigoMalo(req, res, d, u, error = MAL) {
  await evento(db, req, { cuentaId: u.id, email: u.email, tipo: 'dos_pasos_fallido' });
  if (await D.fallo(db, d)) { D.quitarDesafio(res); return res.status(401).json({ ...VENCIDO, error: 'Demasiados intentos. Escribe de nuevo tu correo y tu contraseña' }); }
  return res.status(400).json(error);
}

// ── Al entrar ── | EN: ── At login ──
publico.post('/dos-pasos/verificar', async (req, res) => {
  const d = await D.desafio(db, req, 'codigo');
  if (!d || !d.activo) { D.quitarDesafio(res); return res.status(401).json(VENCIDO); }
  const u = cuentaDe(d);
  if (await D.cuentaFrenada(db, u.id)) return res.status(429).json(FRENADA);
  const v = await D.activa(db, u.id);
  // La reiniciaron mientras escribía el código. | EN: Reset while the code was being typed.
  if (!v) { D.quitarDesafio(res); return res.status(401).json(VENCIDO); }
  const c = await D.comprobar(db, v, codigoDe(req));
  if (!c.ok) return codigoMalo(req, res, d, u);
  if (!(await D.usarDesafio(db, d))) { D.quitarDesafio(res); return res.status(401).json(VENCIDO); }
  D.quitarDesafio(res);
  const recordar = req.body?.recordar === true;
  if (recordar) await D.recordarEquipo(db, u.id, req, res);
  await S.abrirSesion(db, req, res, u, c.respaldo ? 'con código de respaldo' : 'con código de la aplicación');
  await evento(db, req, { cuentaId: u.id, email: u.email, tipo: 'dos_pasos_ok', detalle: [c.respaldo ? 'código de respaldo' : 'aplicación', recordar && `equipo recordado ${D.DIAS_EQUIPO} días`].filter(Boolean).join('; ') });
  if (c.respaldo) {
    await evento(db, req, { cuentaId: u.id, email: u.email, tipo: 'dos_pasos_respaldo_usado', detalle: `quedan ${c.restantes}` });
    avisos.respaldoUsado(u.email, c.restantes).catch(() => null);
  }
  res.json({ ok: true, debeCambiarClave: u.debe_cambiar_clave, ...(c.respaldo ? { respaldoRestantes: c.restantes } : {}) });
});

// Quien está obligado y no la tiene: QR (y la clave para escribirla a mano) y luego el primer código.
// EN: Someone required who has none: QR (and the key to type by hand), then the first code.
publico.post('/dos-pasos/configurar/iniciar', async (req, res) => {
  const d = await D.desafio(db, req, 'configurar');
  if (!d || !d.activo) { D.quitarDesafio(res); return res.status(401).json(VENCIDO); }
  const { secreto, qr, enlace } = await D.iniciar(db, cuentaDe(d), await emisor());
  res.json({ secreto, qr, enlace, email: d.email });
});
publico.post('/dos-pasos/configurar/confirmar', async (req, res) => {
  const d = await D.desafio(db, req, 'configurar');
  if (!d || !d.activo) { D.quitarDesafio(res); return res.status(401).json(VENCIDO); }
  const u = cuentaDe(d);
  if (await D.cuentaFrenada(db, u.id)) return res.status(429).json(FRENADA);
  const r = await D.confirmar(db, u.id, codigoDe(req));
  if (r.error) return r.campo ? codigoMalo(req, res, d, u, { error: r.error, campo: r.campo }) : res.status(409).json(r);
  if (!(await D.usarDesafio(db, d))) { D.quitarDesafio(res); return res.status(401).json(VENCIDO); }
  D.quitarDesafio(res);
  await evento(db, req, { cuentaId: u.id, email: u.email, tipo: 'dos_pasos_activada', detalle: 'al entrar (la exige su rol)' });
  await S.abrirSesion(db, req, res, u, 'configuró la verificación en dos pasos');
  avisos.dosPasos(u.email, 'activada').catch(() => null);
  res.json({ ok: true, codigos: r.codigos, debeCambiarClave: u.debe_cambiar_clave });
});

// ── La propia (Mi perfil) ── | EN: ── Own (My profile) ──
// La cuenta al día (el rol del token puede tener hasta 10 minutos).
// EN: Fresh account (the token's role may be stale).
const yo = req => db.get('SELECT "CueId", "CueEma", "CuePas", "CueRolNom", "CueAct" FROM "Cuenta" WHERE "CueId" = $1', [req.usuario.id]);
const conCuenta = fn => async (req, res) => {
  const u = await yo(req);
  if (!u || !u.activo) return res.status(401).json({ error: 'Sesión inválida' });
  return fn(req, res, u);
};

interno.get('/mis-dos-pasos', conCuenta(async (req, res, u) => res.json(await D.estado(db, u))));

interno.post('/mis-dos-pasos/iniciar', conCuenta(async (req, res, u) => {
  if (await D.activa(db, u.id)) return res.status(409).json({ error: 'Ya tienes la verificación en dos pasos activa' });
  res.json(await D.iniciar(db, u, await emisor()));
}));

interno.post('/mis-dos-pasos/activar', conCuenta(async (req, res, u) => {
  if (await D.cuentaFrenada(db, u.id)) return res.status(429).json(FRENADA);
  const r = await D.confirmar(db, u.id, codigoDe(req));
  if (r.error) {
    if (r.campo) await evento(db, req, { cuentaId: u.id, email: u.email, tipo: 'dos_pasos_fallido' });
    return res.status(r.campo ? 400 : 409).json(r);
  }
  await evento(db, req, { cuentaId: u.id, email: u.email, tipo: 'dos_pasos_activada', detalle: 'desde Mi perfil' });
  avisos.dosPasos(u.email, 'activada').catch(() => null);
  res.json({ codigos: r.codigos, ...(await D.estado(db, u)) });
}));

// Códigos de respaldo nuevos: pide un código de la aplicación (prueba que el celular sigue en sus manos).
// EN: New backup codes: requires an app code (proves the phone is still theirs).
interno.post('/mis-dos-pasos/codigos', conCuenta(async (req, res, u) => {
  const v = await D.activa(db, u.id);
  if (!v) return res.status(409).json({ error: 'No tienes la verificación en dos pasos activa' });
  if (await D.cuentaFrenada(db, u.id)) return res.status(429).json(FRENADA);
  if (!(await D.comprobar(db, v, codigoDe(req), { respaldo: false })).ok) {
    await evento(db, req, { cuentaId: u.id, email: u.email, tipo: 'dos_pasos_fallido' });
    return res.status(400).json({ ...MAL, error: 'El código no es correcto (usa el de la aplicación, no uno de respaldo)' });
  }
  const codigos = await db.tx(t => D.nuevosCodigos(t, v.id));
  await evento(db, req, { cuentaId: u.id, email: u.email, tipo: 'dos_pasos_codigos_nuevos' });
  res.json({ codigos, ...(await D.estado(db, u)) });
}));

// Desactivarla pide la contraseña, y no se puede si el rol la exige.
// EN: Turning it off needs the password, and is not allowed when the role requires it.
interno.post('/mis-dos-pasos/desactivar', conCuenta(async (req, res, u) => {
  if (await D.exigida(db, u.rol)) return res.status(409).json({ error: 'Tu rol exige la verificación en dos pasos: no se puede desactivar' });
  if (!(await D.activa(db, u.id))) return res.status(409).json({ error: 'No tienes la verificación en dos pasos activa' });
  if (await D.cuentaFrenada(db, u.id)) return res.status(429).json(FRENADA);
  const clave = req.body?.clave;
  if (typeof clave !== 'string' || clave.length > 200 || !(await verificar(clave, u.password_hash))) {
    await evento(db, req, { cuentaId: u.id, email: u.email, tipo: 'dos_pasos_fallido', detalle: 'contraseña equivocada al desactivarla' });
    return res.status(400).json({ error: 'La contraseña no es correcta', campo: 'clave' });
  }
  await db.tx(t => D.retirar(t, u.id, 'desactivada'));
  await evento(db, req, { cuentaId: u.id, email: u.email, tipo: 'dos_pasos_desactivada' });
  avisos.dosPasos(u.email, 'desactivada').catch(() => null);
  res.json(await D.estado(db, u));
}));

interno.post('/mis-dos-pasos/olvidar-equipos', conCuenta(async (req, res, u) => {
  const n = (await D.olvidarEquipos(db, u.id)).rowCount;
  if (n) await evento(db, req, { cuentaId: u.id, email: u.email, tipo: 'dos_pasos_equipos_olvidados', detalle: `${n} ${n === 1 ? 'equipo' : 'equipos'}` });
  res.json({ olvidados: n, ...(await D.estado(db, u)) });
}));

// ── Reiniciar la de otra persona ── | EN: ── Reset someone else's ──
// Perdió el celular y los códigos: la configuración y sus códigos quedan retirados, sus equipos olvidados y sus
// sesiones cerradas. Si su rol la exige, la configura de nuevo al entrar.
// EN: Lost phone and codes: set-up and codes retired, trusted devices forgotten, sessions closed.
interno.post('/cuentas/:id/reiniciar-dos-pasos', exigirPermiso('usuarios.reiniciar_2fa'), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(400).json({ error: 'Identificador inválido' });
  if (id === req.usuario.id) return res.status(403).json({ error: 'No puedes reiniciar tu propia verificación en dos pasos: pídeselo a otra persona con este permiso' });
  const u = await db.get('SELECT "CueId", "CueEma" FROM "Cuenta" WHERE "CueId" = $1', [id]);
  if (!u) return res.status(404).json({ error: 'La cuenta no existe' });
  if (!(await D.activa(db, id))) return res.status(409).json({ error: 'La cuenta no tiene la verificación en dos pasos activa' });
  await db.tx(t => D.retirar(t, id, 'reiniciada', req.usuario.id));
  await S.revocarCuenta(db, id);
  await evento(db, req, { cuentaId: id, email: u.email, tipo: 'dos_pasos_reiniciada', actorId: req.usuario.id });
  avisos.dosPasos(u.email, 'reiniciada').catch(() => null);
  res.json({ id, email: u.email, reiniciada: true });
});

module.exports = { publico, interno };
