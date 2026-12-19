// Verificación en dos pasos (6I). Después de la contraseña se pide un código de 6 dígitos que cambia cada 30 segundos
// (TOTP, RFC 6238: el mismo que calculan Google Authenticator, Microsoft Authenticator y similares) o uno de los 10
// códigos de respaldo. Aquí vive la lógica; las rutas están en routes/two-factor.js.
//   - La clave secreta se guarda cifrada (lib/secret.js); los códigos de respaldo, el paso pendiente del ingreso y la
//     marca del equipo de confianza, solo como huella.
//   - Un código ya aceptado no sirve otra vez (se guarda el último intervalo usado).
//   - Nada se borra: una configuración, un código o un equipo se retiran.
// EN: Two-step verification (6I): TOTP (RFC 6238) or one of 10 backup codes. Secrets are encrypted; codes, login
// challenges and trusted-device marks are stored only as hashes. An accepted code never works twice. Nothing is deleted.
const crypto = require('crypto');
const QR = require('qrcode');
const { cifrar, descifrar } = require('./secret');
const { huella, nuevoToken } = require('./sessions');

const PERIODO = 30, DIGITOS = 6, VENTANA = 1;             // ±1 intervalo: relojes algo desfasados | EN: ±1 step for clock drift
const CODIGOS = 10, DIAS_EQUIPO = 30;
const MINUTOS = { codigo: 5, configurar: 15 };              // vigencia del paso pendiente | EN: challenge lifetime
const INTENTOS = 5;                                         // por paso pendiente | EN: per challenge
const FALLOS_CUENTA = 10;                                   // por cuenta cada 15 minutos | EN: per account every 15 min
const seguro = () => process.env.NODE_ENV === 'production';

// ── Base32 (RFC 4648), el formato de la clave en las aplicaciones ── | EN: ── Base32, the apps' key format ──
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function aBase32(buf) {
  let bits = 0, valor = 0, s = '';
  for (const b of buf) { valor = (valor << 8) | b; bits += 8; while (bits >= 5) { s += B32[(valor >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) s += B32[(valor << (5 - bits)) & 31];
  return s;
}
function deBase32(s) {
  let bits = 0, valor = 0; const salida = [];
  for (const c of String(s).toUpperCase().replace(/[^A-Z2-7]/g, '')) {
    valor = (valor << 5) | B32.indexOf(c); bits += 5;
    if (bits >= 8) { salida.push((valor >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(salida);
}

// ── TOTP ──
const pasoActual = (ms = Date.now()) => Math.floor(ms / 1000 / PERIODO);
function codigoEn(secreto, paso) {
  const contador = Buffer.alloc(8); contador.writeBigUInt64BE(BigInt(paso));
  const h = crypto.createHmac('sha1', deBase32(secreto)).update(contador).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 10 ** DIGITOS).padStart(DIGITOS, '0');
}
// Devuelve el intervalo del código si es válido y posterior al último usado; si no, null.
// EN: Returns the code's step if valid and newer than the last one used; otherwise null.
function pasoDelCodigo(secreto, codigo, ultimo = null) {
  const c = String(codigo ?? '').replace(/\s/g, '');
  if (!new RegExp(`^\\d{${DIGITOS}}$`).test(c)) return null;
  const ahora = pasoActual();
  for (let d = -VENTANA; d <= VENTANA; d++) {
    const paso = ahora + d;
    if (ultimo !== null && paso <= Number(ultimo)) continue;
    if (crypto.timingSafeEqual(Buffer.from(codigoEn(secreto, paso)), Buffer.from(c))) return paso;
  }
  return null;
}
const nuevoSecreto = () => aBase32(crypto.randomBytes(20));                   // 160 bits | EN: 160 bits
// «JBSW Y3DP …» para escribirla a mano. | EN: Grouped for manual entry.
const agrupada = s => s.match(/.{1,4}/g).join(' ');
const uri = (secreto, email, emisor) => {
  const e = encodeURIComponent(emisor);
  return `otpauth://totp/${e}:${encodeURIComponent(email)}?secret=${secreto}&issuer=${e}&algorithm=SHA1&digits=${DIGITOS}&period=${PERIODO}`;
};
const qrSvg = texto => QR.toString(texto, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });

// ── Códigos de respaldo: «7k3m-q9tz» (sin letras que se confundan) ── | EN: ── Backup codes ──
const ALFABETO = 'abcdefghjkmnpqrstuvwxyz23456789';
function codigoRespaldo() {
  const b = crypto.randomBytes(8);
  const s = [...b].map(x => ALFABETO[x % ALFABETO.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}
const normalizarRespaldo = c => String(c ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const huellaRespaldo = c => huella(`respaldo:${normalizarRespaldo(c)}`);
const pareceRespaldo = c => normalizarRespaldo(c).length === 8 && !/^\d+$/.test(normalizarRespaldo(c));

// ── En la base ── | EN: ── Database ──
const activa = (db, cuentaId) => db.get(`SELECT * FROM "VerificacionDosPasos" WHERE "VerDosCueId" = $1 AND "VerDosActEn" IS NOT NULL AND "VerDosRetEn" IS NULL`, [cuentaId]);
const pendiente = (db, cuentaId) => db.get(`SELECT * FROM "VerificacionDosPasos" WHERE "VerDosCueId" = $1 AND "VerDosActEn" IS NULL AND "VerDosRetEn" IS NULL
  ORDER BY "VerDosId" DESC LIMIT 1`, [cuentaId]);
const exigida = async (db, rol) => !!(await db.get('SELECT "RolExiDosPas" FROM "Rol" WHERE "RolNom" = $1', [rol]))?.exige_dos_pasos;

// Empieza una configuración: retira las que quedaron sin confirmar y guarda una clave nueva (cifrada).
// EN: Starts a set-up: retires unconfirmed ones and stores a new (encrypted) secret.
async function iniciar(db, cuenta, emisor) {
  const secreto = nuevoSecreto();
  await db.tx(async t => {
    await t.run(`UPDATE "VerificacionDosPasos" SET "VerDosRetEn" = now(), "VerDosRetMot" = 'sin_confirmar' WHERE "VerDosCueId" = $1 AND "VerDosActEn" IS NULL AND "VerDosRetEn" IS NULL`, [cuenta.id]);
    await t.run('INSERT INTO "VerificacionDosPasos"("VerDosCueId", "VerDosSec") VALUES ($1, $2)', [cuenta.id, cifrar(secreto)]);
  });
  const enlace = uri(secreto, cuenta.email, emisor);
  return { secreto: agrupada(secreto), qr: await qrSvg(enlace), enlace };
}

// Genera 10 códigos nuevos para una configuración (retira los anteriores) y los devuelve una sola vez.
// EN: Generates 10 new codes (retiring the previous ones) and returns them once.
async function nuevosCodigos(t, verificacionId) {
  const codigos = Array.from({ length: CODIGOS }, codigoRespaldo);
  await t.run('UPDATE "CodigoRespaldo" SET "CodResRetEn" = now() WHERE "CodResVerDosId" = $1 AND "CodResUsaEn" IS NULL AND "CodResRetEn" IS NULL', [verificacionId]);
  for (const c of codigos) await t.run('INSERT INTO "CodigoRespaldo"("CodResVerDosId", "CodResHue") VALUES ($1, $2)', [verificacionId, huellaRespaldo(c)]);
  return codigos;
}

// Confirma la configuración pendiente con su primer código: queda activa y entrega los códigos de respaldo.
// Devuelve { codigos } o { error }. | EN: Confirms the pending set-up with its first code; returns backup codes.
async function confirmar(db, cuentaId, codigo) {
  const p = await pendiente(db, cuentaId);
  if (!p) return { error: 'Empieza de nuevo: escanea el código QR otra vez', codigo: 'SIN_CONFIGURACION' };
  const secreto = descifrar(p.secreto);
  const paso = secreto && pasoDelCodigo(secreto, codigo);
  if (paso === null || !secreto) return { error: 'El código no es correcto. Revisa que sea el de esta cuenta y que la hora del celular esté bien', campo: 'codigo' };
  try {
    return await db.tx(async t => {
      const r = await t.run('UPDATE "VerificacionDosPasos" SET "VerDosActEn" = now(), "VerDosUltPas" = $2 WHERE "VerDosId" = $1 AND "VerDosActEn" IS NULL AND "VerDosRetEn" IS NULL', [p.id, paso]);
      if (!r.rowCount) return { error: 'Empieza de nuevo: escanea el código QR otra vez', codigo: 'SIN_CONFIGURACION' };
      return { codigos: await nuevosCodigos(t, p.id) };
    });
  } catch (e) { if (e.code === '23505') return { error: 'Ya tienes la verificación en dos pasos activa', codigo: 'YA_ACTIVA' }; throw e; }
}

// Revisa un código (de la aplicación o de respaldo) contra la configuración activa. Devuelve { ok, respaldo,
// restantes } o { ok: false }. Un código de la aplicación no se acepta dos veces; uno de respaldo se gasta.
// EN: Checks an app or backup code against the active set-up; app codes never work twice, backup codes are spent.
async function comprobar(db, v, codigo, { respaldo = true } = {}) {
  const secreto = descifrar(v.secreto);
  const paso = secreto ? pasoDelCodigo(secreto, codigo, v.ultimo_paso) : null;
  if (paso !== null) {
    const r = await db.run('UPDATE "VerificacionDosPasos" SET "VerDosUltPas" = $2 WHERE "VerDosId" = $1 AND ("VerDosUltPas" IS NULL OR "VerDosUltPas" < $2)', [v.id, paso]);
    return { ok: r.rowCount === 1, respaldo: false };
  }
  if (!respaldo || !pareceRespaldo(codigo)) return { ok: false };
  const r = await db.run(`UPDATE "CodigoRespaldo" SET "CodResUsaEn" = now() WHERE "CodResVerDosId" = $1 AND "CodResHue" = $2 AND "CodResUsaEn" IS NULL AND "CodResRetEn" IS NULL`,
    [v.id, huellaRespaldo(codigo)]);
  if (!r.rowCount) return { ok: false };
  return { ok: true, respaldo: true, restantes: await restantes(db, v.id) };
}
const restantes = async (db, verificacionId) => (await db.get(`SELECT count(*)::int AS n FROM "CodigoRespaldo" WHERE "CodResVerDosId" = $1 AND "CodResUsaEn" IS NULL AND "CodResRetEn" IS NULL`,
  [verificacionId])).n;

// Retira la configuración (activa y pendientes), sus códigos y los equipos de confianza. motivo: desactivada o reiniciada.
// EN: Retires the set-up (active and pending), its codes and the trusted devices.
async function retirar(t, cuentaId, motivo, porId = null) {
  const r = await t.run(`UPDATE "VerificacionDosPasos" SET "VerDosRetEn" = now(), "VerDosRetMot" = CASE WHEN "VerDosActEn" IS NULL THEN 'sin_confirmar' ELSE $2 END, "VerDosRetPor" = $3
    WHERE "VerDosCueId" = $1 AND "VerDosRetEn" IS NULL RETURNING "VerDosId", "VerDosActEn"`, [cuentaId, motivo, porId]);
  const ids = r.rows.map(x => x.id);
  if (ids.length) await t.run('UPDATE "CodigoRespaldo" SET "CodResRetEn" = now() WHERE "CodResVerDosId" = ANY($1::int[]) AND "CodResUsaEn" IS NULL AND "CodResRetEn" IS NULL', [ids]);
  await olvidarEquipos(t, cuentaId);
  // Si había una activa (no solo pendientes). | EN: Whether an active one existed (not only pending ones).
  return r.rows.some(x => x.activada_en !== null);
}

// ── El paso pendiente entre la contraseña y el código (cookie «desafio», solo para /api/auth) ──
// EN: ── The pending step between password and code (cookie «desafio», only sent to /api/auth) ──
async function nuevoDesafio(db, cuentaId, tipo, req, res) {
  const token = nuevoToken();
  // Un paso pendiente a la vez por cuenta. | EN: One pending challenge per account.
  await db.run('UPDATE "DesafioIngreso" SET "DesIngAnuEn" = now() WHERE "DesIngCueId" = $1 AND "DesIngUsaEn" IS NULL AND "DesIngAnuEn" IS NULL', [cuentaId]);
  await db.run(`INSERT INTO "DesafioIngreso"("DesIngCueId", "DesIngHue", "DesIngTip", "DesIngVenEn", "DesIngIp", "DesIngAge")
    VALUES ($1, $2, $3, now() + ($4 || ' minutes')::interval, $5, $6)`, [cuentaId, huella(token), tipo, MINUTOS[tipo], req.ip, String(req.get('user-agent') || '').slice(0, 200)]);
  res.cookie('desafio', token, { httpOnly: true, sameSite: 'strict', secure: seguro(), path: '/api/auth', maxAge: MINUTOS[tipo] * 60000 });
}
// El paso pendiente vigente de esta petición, con su cuenta (cuenta_id, email, rol, activo, debe_cambiar_clave).
// EN: This request's live challenge, with its account.
const desafio = (db, req, tipo) => !req.cookies?.desafio ? null : db.get(`SELECT d.*, c."CueEma", c."CueRolNom", c."CueAct", c."CueDebCamCla"
  FROM "DesafioIngreso" d JOIN "Cuenta" c ON c."CueId" = d."DesIngCueId"
  WHERE d."DesIngHue" = $1 AND d."DesIngTip" = $2 AND d."DesIngUsaEn" IS NULL AND d."DesIngAnuEn" IS NULL AND d."DesIngVenEn" > now()`, [huella(String(req.cookies.desafio)), tipo]);
// Un intento fallido más; al quinto el paso se anula y hay que volver a escribir la contraseña. Devuelve si se anuló.
// EN: One more failed attempt; the fifth voids the challenge (password again). Returns whether it was voided.
async function fallo(db, d) {
  const r = await db.get(`UPDATE "DesafioIngreso" SET "DesIngInt" = "DesIngInt" + 1, "DesIngAnuEn" = CASE WHEN "DesIngInt" + 1 >= $2 THEN now() END
    WHERE "DesIngId" = $1 RETURNING "DesIngAnuEn"`, [d.id, INTENTOS]);
  return !!r?.anulado_en;
}
const usarDesafio = async (db, d) => (await db.run('UPDATE "DesafioIngreso" SET "DesIngUsaEn" = now() WHERE "DesIngId" = $1 AND "DesIngUsaEn" IS NULL AND "DesIngAnuEn" IS NULL', [d.id])).rowCount === 1;
const quitarDesafio = res => res.clearCookie('desafio', { path: '/api/auth' });
// Demasiados códigos equivocados en la cuenta (15 minutos). | EN: Too many wrong codes on the account (15 minutes).
const cuentaFrenada = async (db, cuentaId) => (await db.get(`SELECT count(*)::int AS n FROM "BitacoraSeguridad" WHERE "BitSegCueId" = $1 AND "BitSegTip" = 'dos_pasos_fallido'
  AND "BitSegCreEn" > now() - interval '15 minutes'`, [cuentaId])).n >= FALLOS_CUENTA;

// ── Equipo de confianza (cookie «equipo», 30 días, solo para /api/auth) ── | EN: ── Trusted device ──
async function recordarEquipo(db, cuentaId, req, res) {
  const token = nuevoToken();
  await db.run(`INSERT INTO "EquipoConfianza"("EquConCueId", "EquConHue", "EquConVenEn", "EquConIp", "EquConAge") VALUES ($1, $2, now() + ($3 || ' days')::interval, $4, $5)`,
    [cuentaId, huella(token), DIAS_EQUIPO, req.ip, String(req.get('user-agent') || '').slice(0, 200)]);
  res.cookie('equipo', token, { httpOnly: true, sameSite: 'strict', secure: seguro(), path: '/api/auth', maxAge: DIAS_EQUIPO * 864e5 });
}
const equipoDeConfianza = async (db, cuentaId, req) => !!req.cookies?.equipo && !!(await db.get(`SELECT 1 FROM "EquipoConfianza" WHERE "EquConHue" = $1 AND "EquConCueId" = $2
  AND "EquConRetEn" IS NULL AND "EquConVenEn" > now()`, [huella(String(req.cookies.equipo)), cuentaId]));
const olvidarEquipos = (db, cuentaId) => db.run('UPDATE "EquipoConfianza" SET "EquConRetEn" = now() WHERE "EquConCueId" = $1 AND "EquConRetEn" IS NULL', [cuentaId]);
const equiposVigentes = async (db, cuentaId) => (await db.get(`SELECT count(*)::int AS n FROM "EquipoConfianza" WHERE "EquConCueId" = $1 AND "EquConRetEn" IS NULL AND "EquConVenEn" > now()`,
  [cuentaId])).n;

// Estado para Mi perfil y la lista de usuarios. | EN: State for My profile and the users list.
async function estado(db, cuenta) {
  const v = await activa(db, cuenta.id);
  return { activa: !!v, exigida: await exigida(db, cuenta.rol), activadaEn: v?.activada_en ?? null,
    codigosRestantes: v ? await restantes(db, v.id) : 0, equipos: await equiposVigentes(db, cuenta.id), diasEquipo: DIAS_EQUIPO };
}

module.exports = { PERIODO, CODIGOS, DIAS_EQUIPO, INTENTOS, FALLOS_CUENTA, aBase32, deBase32, codigoEn, pasoActual, pasoDelCodigo, uri, codigoRespaldo,
  activa, pendiente, exigida, iniciar, confirmar, comprobar, nuevosCodigos, restantes, retirar, nuevoDesafio, desafio, fallo, usarDesafio, quitarDesafio, cuentaFrenada,
  recordarEquipo, equipoDeConfianza, olvidarEquipos, estado };
