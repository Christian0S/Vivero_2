// Preguntas de seguridad (6F): cada cuenta responde 5 del banco. La respuesta se normaliza (sin mayúsculas, tildes ni
// espacios de más) y se guarda con huella salada (argon2id, como la contraseña): nadie puede leerla.
// EN: Security questions (6F): each account answers 5 from the bank. Answers are normalized (case, accents, spaces)
// and stored as salted hashes (argon2id), so nobody can read them.
const { hash } = require('./password');

const CUANTAS = 5, MINIMO_BANCO = 8;

// «  Bogotá » -> «bogota». | EN: «  Bogotá » -> «bogota».
const normalizar = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Las preguntas vigentes de una cuenta y si están completas (5, todas de preguntas activas).
// EN: An account's current questions and whether they are complete (5, all from active questions).
async function estado(db, cuentaId) {
  const filas = await db.all(`SELECT p."PreSegId", p."PreSegTex", p."PreSegAct" FROM "CuentaPregunta" c JOIN "PreguntaSeguridad" p ON p."PreSegId" = c."CuePrePreId"
    WHERE c."CuePreCueId" = $1 AND c."CuePreAct" ORDER BY c."CuePreId"`, [cuentaId]);
  return { completas: filas.length === CUANTAS && filas.every(f => f.activa), preguntas: filas.map(f => ({ id: f.id, texto: f.texto, activa: f.activa })) };
}

// Las preguntas activas, para que cada persona elija las suyas. | EN: Active questions, for each person to choose.
const opciones = async db => (await db.all('SELECT "PreSegId", "PreSegTex" FROM "PreguntaSeguridad" WHERE "PreSegAct" ORDER BY "PreSegTex"')).map(p => ({ id: p.id, texto: p.texto }));

// Revisa las 5 respuestas. Devuelve { error, indice?, campo? } (campo: pregunta o respuesta) o { items: [{ pregunta_id, respuesta (normalizada) }] }.
// EN: Checks the 5 answers. Returns { error, indice? } or { items }.
async function validar(db, lista) {
  if (!Array.isArray(lista) || lista.length !== CUANTAS) return { error: `Responde las ${CUANTAS} preguntas` };
  const ids = new Set(), respuestas = new Set(), items = [];
  for (const [i, x] of lista.entries()) {
    const id = Number(x?.pregunta_id);
    if (!Number.isInteger(id)) return { error: 'Elige las 5 preguntas', indice: i, campo: 'pregunta' };
    if (ids.has(id)) return { error: 'Cada pregunta va una sola vez', indice: i, campo: 'pregunta' };
    ids.add(id);
    if (typeof x.respuesta !== 'string') return { error: 'Escribe la respuesta', indice: i, campo: 'respuesta' };
    const r = normalizar(x.respuesta);
    if (r.length < 2 || r.length > 60) return { error: 'Cada respuesta lleva entre 2 y 60 caracteres', indice: i, campo: 'respuesta' };
    if (respuestas.has(r)) return { error: 'No repitas la misma respuesta en dos preguntas', indice: i, campo: 'respuesta' };
    respuestas.add(r);
    items.push({ pregunta_id: id, respuesta: r });
  }
  const activas = await db.all('SELECT "PreSegId" FROM "PreguntaSeguridad" WHERE "PreSegAct" AND "PreSegId" = ANY($1::int[])', [[...ids]]);
  if (activas.length !== CUANTAS) return { error: 'Alguna pregunta ya no está disponible: elige otra' };
  return { items };
}

// Deja sin efecto las vigentes de una cuenta. | EN: Retires an account's current answers.
const retirar = (t, cuentaId, por) => t.run('UPDATE "CuentaPregunta" SET "CuePreAct" = false, "CuePreDesEn" = now(), "CuePreDesPor" = $2 WHERE "CuePreCueId" = $1 AND "CuePreAct"', [cuentaId, por]);

// Cambia las 5 de una cuenta (las anteriores quedan inactivas). Las huellas se calculan antes de abrir la transacción.
// EN: Replaces an account's 5 questions (old ones stay inactive). Hashes are computed before the transaction.
async function guardar(db, cuentaId, items) {
  const huellas = await Promise.all(items.map(x => hash(x.respuesta)));
  await db.tx(async t => {
    await retirar(t, cuentaId, cuentaId);
    for (const [i, x] of items.entries())
      await t.run('INSERT INTO "CuentaPregunta" ("CuePreCueId", "CuePrePreId", "CuePreHue") VALUES ($1, $2, $3)', [cuentaId, x.pregunta_id, huellas[i]]);
  });
}

module.exports = { CUANTAS, MINIMO_BANCO, normalizar, estado, opciones, validar, retirar, guardar };
