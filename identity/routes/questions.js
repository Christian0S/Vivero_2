// Preguntas de seguridad (6F), rutas internas (las llama la API del negocio con el token de quien pide):
//   /mis-preguntas: las propias (estado, las que se pueden elegir y guardar con la contraseña actual);
//   /preguntas: el banco (ver, crear, corregir y desactivar; siempre quedan al menos 8 activas);
//   /cuentas/:id/reiniciar-preguntas: quien administra la seguridad de usuarios las deja sin efecto.
// Las respuestas nunca salen de aquí: solo su huella se guarda. Todo queda en la bitácora de seguridad.
// EN: Security questions (6F), internal routes: own questions, the question bank and resetting someone's questions.
// Answers never leave this service: only their hash is stored. Everything is logged.
const express = require('express');
const db = require('../db');
const { verificar } = require('../lib/password');
const { evento } = require('../lib/events');
const Q = require('../lib/questions');
const { exigirPermiso } = require('../../shared/auth');

const r = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ── Las propias ── | EN: ── Own questions ──
r.get('/mis-preguntas', async (req, res) => res.json({ ...(await Q.estado(db, req.usuario.id)), cuantas: Q.CUANTAS }));

// Cada persona elige sus 5 de las activas. | EN: Each person picks their 5 from the active ones.
r.get('/mis-preguntas/opciones', async (req, res) => res.json(await Q.opciones(db)));

// Guardar pide la contraseña actual: con una sesión ajena abierta nadie se adueña de la cuenta. Cinco intentos
// fallidos en 15 minutos bloquean el cambio un rato.
// EN: Saving requires the current password; five failures in 15 minutes block it for a while.
r.put('/mis-preguntas', async (req, res) => {
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const u = await db.get('SELECT "CueId", "CueEma", "CuePas", "CueAct" FROM "Cuenta" WHERE "CueId" = $1', [req.usuario.id]);
  if (!u || !u.activo) return res.status(401).json({ error: 'Sesión inválida' });
  const fallos = (await db.get(`SELECT count(*)::int n FROM "BitacoraSeguridad" WHERE "BitSegCueId" = $1 AND "BitSegTip" = 'preguntas_clave_fallida'
    AND "BitSegCreEn" > now() - interval '15 minutes'`, [u.id])).n;
  if (fallos >= 5) return res.status(429).json({ error: 'Demasiados intentos con la contraseña equivocada. Intenta en 15 minutos' });
  if (typeof b.clave !== 'string' || b.clave.length > 200 || !(await verificar(b.clave, u.password_hash))) {
    await evento(db, req, { cuentaId: u.id, email: u.email, tipo: 'preguntas_clave_fallida' });
    return res.status(400).json({ error: 'La contraseña no es correcta', campo: 'clave' });
  }
  const v = await Q.validar(db, b.respuestas);
  if (v.error) return res.status(400).json({ error: v.error, ...(v.indice !== undefined ? { indice: v.indice, campo: `${v.campo}${v.indice}` } : {}) });
  const antes = await Q.estado(db, u.id);
  await Q.guardar(db, u.id, v.items);
  // Primera vez (o tras un reinicio) o un cambio. | EN: First time (or after a reset) or a change.
  await evento(db, req, { cuentaId: u.id, email: u.email, tipo: antes.completas ? 'preguntas_cambiadas' : 'preguntas_configuradas' });
  res.json({ ...(await Q.estado(db, u.id)), cuantas: Q.CUANTAS });
});

// ── Reiniciar las de otra cuenta ── | EN: ── Reset another account's questions ──
r.post('/cuentas/:id/reiniciar-preguntas', exigirPermiso('usuarios.seguridad'), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(400).json({ error: 'Identificador inválido' });
  const u = await db.get('SELECT "CueId", "CueEma" FROM "Cuenta" WHERE "CueId" = $1', [id]);
  if (!u) return res.status(404).json({ error: 'La cuenta no existe' });
  const n = (await db.tx(t => Q.retirar(t, id, req.usuario.id))).rowCount;
  if (!n) return res.status(409).json({ error: 'La cuenta no tiene preguntas que reiniciar' });
  await evento(db, req, { cuentaId: id, email: u.email, tipo: 'preguntas_reiniciadas', actorId: req.usuario.id });
  res.json({ id, email: u.email, reiniciadas: true });
});

// ── El banco ── | EN: ── The bank ──
const LISTA = `SELECT p."PreSegId", p."PreSegTex", p."PreSegAct", p."PreSegActEn",
    (SELECT count(*)::int FROM "CuentaPregunta" c WHERE c."CuePrePreId" = p."PreSegId" AND c."CuePreAct") AS cuentas FROM "PreguntaSeguridad" p`;
const una = id => db.get(`${LISTA} WHERE p."PreSegId" = $1`, [id]);
// «cuál fue tu primer trabajo» -> «¿Cuál fue tu primer trabajo?». | EN: Adds the Spanish question marks.
function texto(v) {
  let t = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (t && !t.startsWith('¿')) t = `¿${t}`;
  if (t && !t.endsWith('?')) t = `${t}?`;
  if (t.length > 1) t = t[0] + t[1].toUpperCase() + t.slice(2);
  if (t.length < 10 || t.length > 120) return { error: 'La pregunta lleva entre 10 y 120 caracteres' };
  if (/[<>]/.test(t)) return { error: 'No uses los signos < ni >' };
  return { texto: t };
}
const REPETIDA = { error: 'Ya existe esa pregunta (activa o desactivada)' };
const repetida = e => (e.code === '23505' ? REPETIDA : null);
// Otra pregunta con el mismo texto sin importar mayúsculas, tildes ni signos (el índice de la base no ve las tildes).
// EN: Another question with the same text ignoring case, accents and marks (the DB index does not see accents).
const firma = t => Q.normalizar(t).replace(/[¿?¡!.,]/g, '').trim();
const yaExiste = async (t, salvo = null) => (await db.all('SELECT "PreSegId", "PreSegTex" FROM "PreguntaSeguridad"'))
  .some(p => p.id !== salvo && firma(p.texto) === firma(t));

r.get('/preguntas', exigirPermiso('preguntas.ver'), async (req, res) =>
  res.json({ preguntas: await db.all(`${LISTA} ORDER BY p."PreSegAct" DESC, p."PreSegId"`), minimo: Q.MINIMO_BANCO, cuantas: Q.CUANTAS }));

r.post('/preguntas', exigirPermiso('preguntas.crear'), async (req, res) => {
  const v = texto(req.body?.texto);
  if (v.error) return res.status(400).json({ error: v.error, campo: 'texto' });
  if (await yaExiste(v.texto)) return res.status(409).json({ ...REPETIDA, campo: 'texto' });
  try {
    const n = await db.get('INSERT INTO "PreguntaSeguridad" ("PreSegTex", "PreSegCrePor", "PreSegActPor") VALUES ($1, $2, $2) RETURNING "PreSegId"', [v.texto, req.usuario.id]);
    res.status(201).json(await una(n.id));
  } catch (e) { const x = repetida(e); if (x) return res.status(409).json({ ...x, campo: 'texto' }); throw e; }
});

// Corregir el texto (una tilde, una palabra). Si cambia el sentido, mejor desactivarla y crear otra: quienes la
// respondieron siguen con su respuesta.
// EN: Fix the wording. If the meaning changes, deactivate it and create another: existing answers stay.
r.put('/preguntas/:id', exigirPermiso('preguntas.editar'), async (req, res) => {
  const id = Number(req.params.id), antes = Number.isInteger(id) && await una(id);
  if (!antes) return res.status(404).json({ error: 'La pregunta no existe' });
  const v = texto(req.body?.texto);
  if (v.error) return res.status(400).json({ error: v.error, campo: 'texto' });
  if (v.texto === antes.texto) return res.json({ ...antes, antes: antes.texto });
  if (await yaExiste(v.texto, id)) return res.status(409).json({ ...REPETIDA, campo: 'texto' });
  try {
    await db.run('UPDATE "PreguntaSeguridad" SET "PreSegTex" = $2, "PreSegActEn" = now(), "PreSegActPor" = $3 WHERE "PreSegId" = $1', [id, v.texto, req.usuario.id]);
    res.json({ ...(await una(id)), antes: antes.texto });
  } catch (e) { const x = repetida(e); if (x) return res.status(409).json({ ...x, campo: 'texto' }); throw e; }
});

// Desactivar: quienes la tenían eligen otra en su próximo ingreso. Siempre quedan al menos 8 activas.
// EN: Deactivate: whoever had it picks another on next login. At least 8 stay active.
r.patch('/preguntas/:id', exigirPermiso('preguntas.desactivar'), async (req, res) => {
  const id = Number(req.params.id), activa = req.body?.activa;
  if (typeof activa !== 'boolean') return res.status(400).json({ error: 'Activa es sí o no' });
  const salida = await db.tx(async t => {
    // Bloquea las activas (y esta): dos desactivaciones a la vez no bajan del mínimo. | EN: Locks active rows.
    await t.run('SELECT "PreSegId" FROM "PreguntaSeguridad" WHERE "PreSegAct" OR "PreSegId" = $1 ORDER BY "PreSegId" FOR UPDATE', [Number.isInteger(id) ? id : 0]);
    const p = Number.isInteger(id) && await t.get('SELECT "PreSegId", "PreSegAct" FROM "PreguntaSeguridad" WHERE "PreSegId" = $1', [id]);
    if (!p) return { status: 404, error: 'La pregunta no existe' };
    if (p.activa === activa) return { ok: true };
    if (!activa) {
      const n = (await t.get('SELECT count(*)::int n FROM "PreguntaSeguridad" WHERE "PreSegAct"')).n;
      if (n - 1 < Q.MINIMO_BANCO) return { status: 409, error: `Deben quedar al menos ${Q.MINIMO_BANCO} preguntas activas, para que cada persona tenga de dónde elegir` };
    }
    await t.run('UPDATE "PreguntaSeguridad" SET "PreSegAct" = $2, "PreSegActEn" = now(), "PreSegActPor" = $3 WHERE "PreSegId" = $1', [id, activa, req.usuario.id]);
    return { ok: true, cambio: true };
  });
  if (salida.error) return res.status(salida.status).json({ error: salida.error });
  res.json({ ...(await una(id)), cambio: !!salida.cambio });
});

module.exports = r;
