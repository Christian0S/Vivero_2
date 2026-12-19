// Rutas públicas de autenticación (el proxy del negocio las expone en /api/auth/*).
// EN: Public auth routes (the business proxy exposes them at /api/auth/*).
const express = require('express');
const db = require('../db');
const { hash, verificar, validarNueva } = require('../lib/password');
const S = require('../lib/sessions');
const { evento } = require('../lib/events');
const avisos = require('../lib/notices');
const { bloqueadoHasta } = require('../lib/lockout');
const { exigirSesion } = require('../../shared/auth');
const D = require('../lib/two-factor');
const I = require('../lib/inactivity');

// Se verifica aunque el correo no exista: mismo tiempo de respuesta.
// EN: Verified even if the email does not exist: same response time.
const RELLENO = hash('relleno-contra-ataques-de-tiempo');
const r = express.Router();

// Límite de intentos en la BASE: sobrevive a reinicios. 5 fallos por correo / 50 por IP cada 15 min.
// EN: Attempt limit stored in the DB: survives restarts. 5 per email / 50 per IP every 15 min.
async function bloqueado(email, ip) {
  if (await bloqueadoHasta(db, email)) return true;
  return (await db.get(`SELECT COUNT(*)::int n FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'login_fallido' AND "BitSegIp" = $1 AND "BitSegCreEn" > now() - interval '15 minutes'`, [ip])).n >= 50;
}

r.post('/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const clave = String(req.body?.password || '');
  if (!email || !clave || clave.length > 200) return res.status(400).json({ error: 'Correo y contraseña son obligatorios' });

  if (await bloqueado(email, req.ip)) {
    await evento(db, req, { email, tipo: 'bloqueo' });
    return res.status(429).json({ error: 'Demasiados intentos. Intenta en 15 minutos' });
  }
  const u = await db.get('SELECT "CueId", "CueEma", "CuePas", "CueRolNom", "CueAct", "CueDebCamCla" FROM "Cuenta" WHERE lower("CueEma") = $1', [email]);
  const ok = await verificar(clave, u ? u.password_hash : await RELLENO);
  if (!u || !ok || !u.activo) {
    await evento(db, req, { cuentaId: u?.id ?? null, email, tipo: 'login_fallido' });
    return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
  }
  // 6I: con la verificación en dos pasos activa (o exigida por su rol) falta el segundo paso, salvo en un equipo de
  // confianza. La sesión no se abre todavía: queda un paso pendiente (cookie «desafio»).
  // EN: 6I: with two-step verification active (or required by the role) a second step is needed, except on a trusted
  // device. No session yet: a pending challenge is set instead.
  const v = await D.activa(db, u.id);
  let detalle = null;
  if (v && await D.equipoDeConfianza(db, u.id, req)) detalle = 'equipo de confianza';
  else if (v || await D.exigida(db, u.rol)) {
    await D.nuevoDesafio(db, u.id, v ? 'codigo' : 'configurar', req, res);
    return res.json({ ok: true, dosPasos: v ? 'codigo' : 'configurar' });
  }
  await S.abrirSesion(db, req, res, u, detalle);
  res.json({ ok: true, debeCambiarClave: u.debe_cambiar_clave });
});

// Renovación rotativa: cada refresh vale UNA vez; reusar uno viejo revoca toda la cadena.
// EN: Rotating refresh: each one works ONCE; reusing an old one revokes the whole chain.
r.post('/refresh', async (req, res) => {
  const token = req.cookies?.refresh;
  if (!token) return res.status(401).json({ error: 'Sin sesión', codigo: 'SIN_REFRESH' });
  const nuevo = S.nuevoToken();
  const salida = await db.tx(async t => {
    const s = await t.get('SELECT * FROM "Sesion" WHERE "SesRefHue" = $1 FOR UPDATE', [S.huella(token)]);
    if (!s || s.revocada) return { e: 'invalida' };
    if (s.rotada_en) {
      // Dos pestañas pueden renovar a la vez: dentro de una gracia corta es una carrera, no un ataque.
      // EN: Two tabs may refresh at once: within a short grace period it is a race, not an attack.
      if (Date.now() - new Date(s.rotada_en).getTime() < S.GRACIA_SEG * 1000) return { e: 'gracia' };
      await t.run('UPDATE "Sesion" SET "SesRev" = true WHERE "SesFam" = $1', [s.familia]);
      return { e: 'reutilizado', cuentaId: s.cuenta_id };
    }
    // 6J: sin actividad en los minutos de Parámetros la sesión se cierra; renovar no la revive.
    // EN: 6J: without activity for the configured minutes the session closes; refreshing never revives it.
    const minutos = I.minutosDe(req);
    if (Date.now() - new Date(s.ultima_actividad).getTime() > minutos * 60000) {
      const c = await t.run('UPDATE "Sesion" SET "SesRev" = true WHERE "SesFam" = $1 AND NOT "SesRev"', [s.familia]);
      return { e: 'inactiva', cuentaId: s.cuenta_id, minutos, registrar: c.rowCount > 0 };
    }
    const vencida = new Date(s.expira_en) < new Date() || Date.now() - new Date(s.familia_inicio).getTime() > S.FAMILIA_MAX_DIAS * 864e5;
    const u = await t.get('SELECT "CueId", "CueEma", "CueRolNom", "CueAct", "CueDebCamCla" FROM "Cuenta" WHERE "CueId" = $1', [s.cuenta_id]);
    if (vencida || !u || !u.activo) { await t.run('UPDATE "Sesion" SET "SesRev" = true WHERE "SesFam" = $1', [s.familia]); return { e: 'invalida' }; }
    await t.run('UPDATE "Sesion" SET "SesRotEn" = now() WHERE "SesId" = $1', [s.id]);
    // La renovación conserva la última actividad de la sesión. | EN: The refresh keeps the session's last activity.
    await t.run(`INSERT INTO "Sesion"("SesCueId", "SesFam", "SesRefHue", "SesFamIni", "SesExpEn", "SesIp", "SesAge", "SesUltAct")
      VALUES ($1, $2, $3, $4, now() + ($5 || ' days')::interval, $6, $7, $8)`,
      [u.id, s.familia, S.huella(nuevo), s.familia_inicio, S.RENOVACION_DIAS, req.ip, String(req.get('user-agent') || '').slice(0, 200), s.ultima_actividad]);
    return { e: 'ok', u, familia: s.familia };
  });
  if (salida.e === 'gracia') return res.status(409).json({ error: 'Renovación en curso, reintenta', codigo: 'REFRESH_EN_CURSO' });
  if (salida.e === 'reutilizado') await evento(db, req, { cuentaId: salida.cuentaId, tipo: 'refresh_reutilizado', detalle: 'Se reutilizó una renovación ya usada; se cerraron las sesiones de esa cadena' });
  if (salida.e === 'inactiva') {
    if (salida.registrar) await evento(db, req, { cuentaId: salida.cuentaId, tipo: 'sesion_inactiva', detalle: `${salida.minutos} minutos sin actividad` });
    S.quitarCookies(res);
    return res.status(401).json({ error: I.INACTIVA.error, codigo: I.INACTIVA.codigo });
  }
  if (salida.e !== 'ok') { S.quitarCookies(res); return res.status(401).json({ error: 'Sesión vencida', codigo: 'REFRESH_INVALIDO' }); }
  S.ponerCookies(res, await S.emitirAcceso(db, salida.u, salida.familia), nuevo);
  res.json({ ok: true });
});

r.post('/logout', async (req, res) => {
  const token = req.cookies?.refresh;
  if (token) {
    const s = await db.get('SELECT "SesCueId", "SesFam" FROM "Sesion" WHERE "SesRefHue" = $1', [S.huella(token)]);
    if (s) { await db.run('UPDATE "Sesion" SET "SesRev" = true WHERE "SesFam" = $1', [s.familia]); await evento(db, req, { cuentaId: s.cuenta_id, tipo: 'logout' }); }
  }
  S.quitarCookies(res);
  res.json({ ok: true });
});

r.post('/cambiar-clave', exigirSesion(), async (req, res) => {
  const actual = String(req.body?.actual || ''), nueva = String(req.body?.nueva || '');
  const u = await db.get('SELECT "CueId", "CueEma", "CuePas", "CueRolNom", "CueAct" FROM "Cuenta" WHERE "CueId" = $1', [req.usuario.id]);
  if (!u || !u.activo || !(await verificar(actual, u.password_hash))) return res.status(400).json({ error: 'La contraseña actual no es correcta' });
  const problema = validarNueva(nueva, u.email);
  if (problema) return res.status(400).json({ error: problema });
  if (nueva === actual) return res.status(400).json({ error: 'La nueva contraseña debe ser distinta de la actual' });
  await db.run('UPDATE "Cuenta" SET "CuePas" = $1, "CueDebCamCla" = false WHERE "CueId" = $2', [await hash(nueva), u.id]);
  // Cierra todas las sesiones abiertas (otros dispositivos) y olvida los equipos de confianza (6I).
  // EN: Closes every open session (other devices) and forgets trusted devices (6I).
  await S.revocarCuenta(db, u.id);
  await D.olvidarEquipos(db, u.id);
  // Y abre una nueva para quien acaba de cambiarla. | EN: And opens a new one for whoever just changed it.
  const { token: refresh, familia } = await S.iniciarFamilia(db, u.id, req);
  S.ponerCookies(res, await S.emitirAcceso(db, { ...u, debe_cambiar_clave: false }, familia), refresh);
  await evento(db, req, { cuentaId: u.id, email: u.email, tipo: 'clave_cambiada' });
  // Aviso de seguridad: si no fue la persona, se entera. | EN: Security notice: if it was not them, they find out.
  const correo = await avisos.claveCambiada(u.email);
  res.json({ ok: true, correo: correo.estado });
});

// «Olvidé mi contraseña» (6G). | EN: «Forgot my password» (6G).
r.use(require('./recovery'));
// Registro de empleados desde el ingreso (6H). | EN: Employee sign-up from the login page (6H).
r.use(require('./register'));
// Verificación en dos pasos (6I): el segundo paso al entrar y la propia en Mi perfil. | EN: Two-step verification (6I).
r.use(require('./two-factor').publico);

module.exports = r;
