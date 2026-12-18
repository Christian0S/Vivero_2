// Recuperación de la contraseña (6G). Un enlace de un solo uso (30 minutos) lleva a responder 3 de las 5 preguntas de
// seguridad. 5 respuestas fallidas detienen la recuperación de esa cuenta hasta que alguien con usuarios.desbloquear
// (o usuarios.seguridad) la desbloquee. Todo se cuenta con la bitácora de seguridad: no se borra nada.
// EN: Password recovery (6G): single-use link, 3 of the 5 security questions, 5 failures stop it until unlocked.
const crypto = require('crypto');
const { verificar } = require('./password');
const Q = require('./questions');

const MINUTOS = 30, INTENTOS = 5, PREGUNTAS = 3;
// Pedidos de enlace cada 15 minutos: por correo y por equipo (IP). | EN: Link requests per 15 minutes.
const VENTANA = 15, POR_CORREO = 5, POR_IP = 20;

const huella = token => crypto.createHash('sha256').update(String(token)).digest('hex');
const nuevoToken = () => crypto.randomBytes(32).toString('base64url');

// Fallos desde el último desbloqueo o recuperación completada (expresión SQL con la cuenta en `cuenta`).
// EN: Failures since the last unlock or completed recovery (SQL expression).
const fallosSql = cuenta => `(SELECT count(*)::int FROM "BitacoraSeguridad" e WHERE e."BitSegTip" = 'recuperacion_fallida' AND e."BitSegCueId" = ${cuenta}
  AND e."BitSegCreEn" > COALESCE((SELECT max(x."BitSegCreEn") FROM "BitacoraSeguridad" x WHERE x."BitSegCueId" = ${cuenta}
    AND x."BitSegTip" IN ('recuperacion_desbloqueada', 'recuperacion_completada')), '-infinity'::timestamptz))`;
const bloqueadaSql = cuenta => `(${fallosSql(cuenta)} >= ${INTENTOS})`;
const fallos = async (db, cuentaId) => (await db.get(`SELECT ${fallosSql('$1')} AS n`, [cuentaId])).n;
const bloqueada = async (db, cuentaId) => (await fallos(db, cuentaId)) >= INTENTOS;

// ¿Se pueden pedir más enlaces? (cuenta los pedidos recientes, existan o no las cuentas). | EN: Request rate limit.
async function demasiadosPedidos(db, email, ip) {
  const f = await db.get(`SELECT
      count(*) FILTER (WHERE lower("BitSegEmaInt") = $1)::int AS correo, count(*) FILTER (WHERE "BitSegIp" = $2)::int AS ip
    FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'recuperacion_pedida' AND "BitSegCreEn" > now() - interval '${VENTANA} minutes'`, [email, ip]);
  return f.correo >= POR_CORREO || f.ip >= POR_IP;
}

// 3 de sus preguntas vigentes, al azar. | EN: 3 of the current questions, at random.
function elegir(preguntas) {
  const l = [...preguntas];
  for (let i = l.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [l[i], l[j]] = [l[j], l[i]]; }
  return l.slice(0, PREGUNTAS).map(p => p.id);
}

// Crea el enlace (anula los anteriores sin usar). Devuelve el token, que solo viaja en el correo.
// EN: Creates the link (voids earlier unused ones). Returns the token, which only travels by email.
async function crear(db, cuentaId, preguntaIds, req) {
  const token = nuevoToken();
  await db.tx(async t => {
    await t.run('UPDATE "RecuperacionClave" SET "RecClaAnuEn" = now() WHERE "RecClaCueId" = $1 AND "RecClaUsaEn" IS NULL AND "RecClaAnuEn" IS NULL', [cuentaId]);
    await t.run(`INSERT INTO "RecuperacionClave" ("RecClaCueId", "RecClaHue", "RecClaPre", "RecClaVenEn", "RecClaIp", "RecClaAge")
      VALUES ($1, $2, $3, now() + interval '${MINUTOS} minutes', $4, $5)`, [cuentaId, huella(token), preguntaIds, req.ip, String(req.get('user-agent') || '').slice(0, 200)]);
  });
  return token;
}

// El enlace vigente (sin usar, sin anular y sin vencer) con su cuenta, o null. | EN: The live link with its account.
const vigente = (db, token) => db.get(`SELECT r."RecClaId", r."RecClaCueId", r."RecClaPre", c."CueEma", c."CueRolNom", c."CueAct"
    FROM "RecuperacionClave" r JOIN "Cuenta" c ON c."CueId" = r."RecClaCueId"
    WHERE r."RecClaHue" = $1 AND r."RecClaUsaEn" IS NULL AND r."RecClaAnuEn" IS NULL AND r."RecClaVenEn" > now()`, [huella(token)]);

// Textos de las preguntas del enlace, en su orden. | EN: The link's question texts, in order.
async function textos(db, ids) {
  const filas = await db.all('SELECT "PreSegId", "PreSegTex" FROM "PreguntaSeguridad" WHERE "PreSegId" = ANY($1::int[])', [ids]);
  return ids.map(id => ({ id, texto: filas.find(f => f.id === id)?.texto || '' }));
}

// ¿Acertó las 3? Compara con las respuestas vigentes de la cuenta (sin mayúsculas, tildes ni espacios de más).
// EN: Did they get all 3 right? Compared with the account's current answers (normalized).
async function acierta(db, cuentaId, ids, respuestas) {
  if (!Array.isArray(respuestas) || respuestas.length !== ids.length) return false;
  const guardadas = await db.all(`SELECT "CuePrePreId", "CuePreHue" FROM "CuentaPregunta" WHERE "CuePreCueId" = $1 AND "CuePreAct" AND "CuePrePreId" = ANY($2::int[])`, [cuentaId, ids]);
  let ok = guardadas.length === ids.length;
  // Se verifican todas aunque una falle: el tiempo no delata cuál. | EN: All are checked so timing reveals nothing.
  for (const id of ids) {
    const r = respuestas.find(x => Number(x?.pregunta_id) === id), g = guardadas.find(x => x.pregunta_id === id);
    const bien = !!r && typeof r.respuesta === 'string' && r.respuesta.length <= 200 && !!g && await verificar(Q.normalizar(r.respuesta), g.respuesta_hash);
    ok = ok && bien;
  }
  return ok;
}

module.exports = { MINUTOS, INTENTOS, PREGUNTAS, huella, fallosSql, bloqueadaSql, fallos, bloqueada, demasiadosPedidos, elegir, crear, vigente, textos, acierta };
