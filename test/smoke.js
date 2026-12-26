// Pruebas de humo de TODO el sistema: API, tokens, permisos, administración y separación de bases.
// Uso: npm test (prepara las bases de prueba desde cero).
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs'), path = require('path');
const { Client } = require('pg');
const { envPara, RAIZ } = require('../scripts/lib-env');
const cfg = require('../src/config');
const { primerApellido } = require('../src/names');
const { normalizar, puedeWhatsapp } = require('../shared/phones');
const { pathToFileURL } = require('url');

// Seguro: las pruebas cambian datos; solo corren sobre las bases de prueba (las prepara npm test).
// EN: Safety: tests change data; they only run on the test databases (prepared by npm test).
if (![cfg.identidad.database, cfg.negocio.database].every(d => d?.endsWith('_test'))) {
  console.error('Las pruebas solo corren en las bases de prueba (_test). Usa: npm test');
  process.exit(1);
}
// Ubicación de los repositorios de prueba (la define npm test y la asigna el seed).
// EN: Test repositories location (set by npm test, assigned by the seed).
const ALMACEN = process.env.ARCHIVOS_PRUEBAS_DIR;
// Imágenes de empresa, categorías y proveedores en pruebas (fuera del proyecto).
// EN: Company, category and supplier images during tests (outside the project).
const IMGP = process.env.IMAGENES_SUBIDAS_DIR;
const ID_PORT = 3098, NG_PORT = 3099, NG = `http://localhost:${NG_PORT}`, CLAVE = 'Vivero2026!';
const envId = envPara('identidad', { PORT: ID_PORT, APP_PORT: NG_PORT });
const envNg = envPara('negocio', { PORT: NG_PORT, IDENTIDAD_URL: `http://127.0.0.1:${ID_PORT}` });
// Servidor de correo falso (solo pruebas, 6C): habla SMTP con STARTTLS y el certificado de test/fixtures, acepta una
// sola clave y guarda lo que recibe. El servicio de identidad confía en ese certificado (NODE_EXTRA_CA_CERTS).
// EN: Fake mail server (tests only, 6C): speaks SMTP with STARTTLS and the test/fixtures certificate.
const CERT_SMTP = path.join(RAIZ, 'test', 'fixtures', 'smtp-test-cert.pem');
envId.NODE_EXTRA_CA_CERTS = CERT_SMTP;
const servidorSmtpFalso = ({ clave }) => new Promise(listo => {
  const net = require('net'), tls = require('tls');
  const cred = { key: fs.readFileSync(path.join(RAIZ, 'test', 'fixtures', 'smtp-test-key.pem')), cert: fs.readFileSync(CERT_SMTP) };
  const recibidos = [];
  const atender = (s, seguro) => {
    let buf = '', datos = null, paso = null, msg = {};
    const di = t => s.write(`${t}\r\n`);
    const alLeer = d => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const l = buf.slice(0, i); buf = buf.slice(i + 2);
        if (datos !== null) { if (l === '.') { recibidos.push({ ...msg, datos }); datos = null; di('250 recibido'); } else datos += `${l}\n`; continue; }
        if (paso === 'usuario') { msg.usuario = Buffer.from(l, 'base64').toString(); paso = 'clave'; di('334 UGFzc3dvcmQ6'); continue; }
        if (paso === 'clave') { paso = null; di(Buffer.from(l, 'base64').toString() === clave ? '235 bienvenido' : '535 5.7.8 Username and Password not accepted'); continue; }
        const cmd = l.split(' ')[0].toUpperCase();
        if (cmd === 'EHLO') di(seguro ? '250-falso\r\n250 AUTH LOGIN' : '250-falso\r\n250 STARTTLS');
        else if (cmd === 'STARTTLS' && !seguro) {
          // Desde aquí la conversación sigue cifrada. | EN: From here on the conversation is encrypted.
          di('220 listo'); s.off('data', alLeer);
          atender(new tls.TLSSocket(s, { isServer: true, ...cred }), true); return;
        } else if (cmd === 'AUTH' && seguro) { paso = 'usuario'; di('334 VXNlcm5hbWU6'); }
        else if (cmd === 'MAIL') { msg = { usuario: msg.usuario, de: l }; di('250 ok'); }
        else if (cmd === 'RCPT') { msg.para = msg.para || l; msg.destinos = [...(msg.destinos || []), l]; di('250 ok'); }
        else if (cmd === 'DATA') { datos = ''; di('354 sigue'); }
        else if (cmd === 'QUIT') { di('221 adios'); s.end(); }
        else di('530 primero STARTTLS');
      }
    };
    s.on('data', alLeer); s.on('error', () => {});
  };
  const srv = net.createServer(s => { s.write('220 falso\r\n'); atender(s, false); });
  srv.listen(0, 'localhost', () => listo({ puerto: srv.address().port, recibidos, cerrar: () => new Promise(r => srv.close(() => r())) }));
});
const hijos = [
  spawn(process.execPath, [path.join(RAIZ, 'identity', 'server.js')], { cwd: RAIZ, env: envId, stdio: 'inherit' }),
  spawn(process.execPath, [path.join(RAIZ, 'src', 'server.js')], { cwd: RAIZ, env: envNg, stdio: 'inherit' }),
];
const pausa = ms => new Promise(r => setTimeout(r, ms));
let fallos = 0;
const afirmar = (nombre, cond, extra = '') => { console.log(cond ? 'OK  ' : 'FAIL', nombre, extra); if (!cond) fallos++; };
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const deb64 = s => JSON.parse(Buffer.from(s, 'base64url').toString());

// Frasco de cookies mínimo (como un navegador). | EN: Minimal cookie jar (like a browser).
class Frasco {
  constructor() { this.c = new Map(); }
  guardar(res) {
    for (const sc of res.headers.getSetCookie()) {
      const [par] = sc.split(';'), i = par.indexOf('='), k = par.slice(0, i), v = par.slice(i + 1);
      if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(sc)) this.c.delete(k); else this.c.set(k, v);
    }
  }
  get header() { return [...this.c].map(([k, v]) => `${k}=${v}`).join('; '); }
}
async function pedir(frasco, ruta, { method = 'GET', body, raw, tipo, cookie, headers = {} } = {}) {
  const c = cookie ?? frasco?.header;
  const res = await fetch(NG + ruta, {
    method, redirect: 'manual',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(raw ? { 'Content-Type': tipo } : {}), ...(c ? { Cookie: c } : {}), ...headers },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  frasco?.guardar(res);
  return { status: res.status, json: await res.json().catch(() => null), res };
}
const entrar = async (email, password = CLAVE) => { const frasco = new Frasco(); const r = await pedir(frasco, '/api/auth/login', { method: 'POST', body: { email, password } }); return { frasco, ...r }; };
// Entra con la clave temporal y la cambia, como obliga la aplicación (sin cambiarla, el servidor no deja trabajar).
// EN: Logs in with the temporary password and changes it, as the app requires.
const entrarConTemporal = async (email, temporal) => {
  const s = await entrar(email, temporal);
  if (s.status !== 200) return s;
  const clave = 'Clave-Nueva-' + temporal;
  const c = await pedir(s.frasco, '/api/auth/cambiar-clave', { method: 'POST', body: { actual: temporal, nueva: clave } });
  return { ...s, status: c.status, clave };
};

// Las filas vuelven con los nombres de la API (como en src/db.js): «ProPreBas» -> precio_base.
// EN: Rows come back with API names (as in src/db.js): «ProPreBas» -> precio_base.
const { traductor } = require('../shared/columns');
const baseDe = db => (db === cfg.identidad.database ? 'identidad' : 'negocio');
const conNombresApi = (c, db) => { const q = c.query.bind(c), api = traductor(baseDe(db)); c.query = async (...a) => { const r = await q(...a); if (r.rows) r.rows = r.rows.map(api); return r; }; return c; };
const admin = async db => { const c = new Client({ ...cfg.pg, user: cfg.admin.user, password: cfg.admin.password, database: db }); await c.connect(); return conNombresApi(c, db); };
async function comoApp(c, db, sql) {
  const cl = new Client({ ...cfg.pg, user: c.user, password: c.password, database: db });
  try { await cl.connect(); return { ok: true, rows: (await conNombresApi(cl, db).query(sql)).rows }; }
  catch (e) {
    // Una prueba que espera un rechazo no debe «pasar» porque falte la tabla o la columna.
    // EN: A test expecting a rejection must not «pass» because a table or column is missing.
    if (e.code === '42P01' || e.code === '42703') throw new Error(`La prueba usa un nombre que no existe: ${e.message}\n${sql}`);
    return { ok: false, msg: e.message };
  }
  finally { await cl.end().catch(() => {}); }
}

(async () => {
  const inicio = new Date(Date.now() - 2000);
  const sufijo = Date.now();
  const emailPrueba = `test-${sufijo}@vivero.test`, emailBloqueo = `test-bloq-${sufijo}@vivero.test`;
  let idDb, ngDb, UNI = {};
  try {
    for (let t = 0; ; t++) {   // Esperar a que ambos servicios respondan. | EN: Wait until both services respond.
      if (hijos.some(h => h.exitCode !== null)) throw new Error('Un servicio se cerró al arrancar (revisa el mensaje de arriba)');
      try { await fetch(`${NG}/api/catalogo`); await fetch(`http://127.0.0.1:${ID_PORT}/api/auth/refresh`, { method: 'POST' }); break; }
      catch { if (t > 100) throw new Error('Los servicios no respondieron en 30 segundos'); await pausa(300); }
    }
    idDb = await admin(cfg.identidad.database); ngDb = await admin(cfg.negocio.database);
    // Unidades de medida por nombre. | EN: Units of measure by name.
    UNI = Object.fromEntries((await ngDb.query('SELECT "UniMedId" AS id, "UniMedNom" AS n FROM "UnidadMedida"')).rows.map(x => [x.n, x.id]));
    const jose = await import('jose');

    console.log('\n── Autenticación y cookies ──');
    afirmar('sin sesión /api/me da 401', (await pedir(null, '/api/me')).status === 401);
    afirmar('clave incorrecta da 401', (await entrar('gerente@vivero.com', 'x')).status === 401);
    const noExiste = await entrar('nadie@x.com');
    afirmar('correo inexistente da el mismo mensaje (no revela cuentas)', noExiste.status === 401 && noExiste.json?.error === 'Correo o contraseña incorrectos');
    const G = await entrar('gerente@vivero.com');
    const sc = G.res.headers.getSetCookie(), acc = sc.find(x => x.startsWith('access=')), ref = sc.find(x => x.startsWith('refresh='));
    afirmar('login gerente 200', G.status === 200);
    afirmar('access y refresh son HttpOnly', /HttpOnly/i.test(acc) && /HttpOnly/i.test(ref));
    afirmar('refresh solo viaja a /api/auth y es SameSite=Strict', /Path=\/api\/auth/i.test(ref) && /SameSite=Strict/i.test(ref));
    afirmar('el token de acceso está firmado con EdDSA', deb64(G.frasco.c.get('access').split('.')[0]).alg === 'EdDSA');
    const yo = await pedir(G.frasco, '/api/me');
    afirmar('/api/me trae rol, permisos y nombre corto', yo.json?.rol === 'gerente' && yo.json.permisos.includes('inventario.ver') && yo.json.nombreCorto === 'Miguel Ray', yo.json?.nombreCorto);
    afirmar('las respuestas no incluyen contraseñas', !/password|hash/i.test(JSON.stringify(yo.json)));

    console.log('\n── Ataques contra el token ──');
    const [h, p, s] = G.frasco.c.get('access').split('.'), carga = deb64(p);
    const tok = c => pedir(null, '/api/me', { cookie: `access=${c}` });
    afirmar('payload alterado (rol=administrador) sin re-firmar -> rechazado', (await tok([h, b64({ ...carga, rol: 'administrador', perm: ['usuarios.admin'] }), s].join('.'))).json?.codigo === 'TOKEN_INVALIDO');
    const { privateKey: otra } = crypto.generateKeyPairSync('ed25519');
    const conOtraLlave = await new jose.SignJWT({ ...carga }).setProtectedHeader({ alg: 'EdDSA' }).sign(await jose.importPKCS8(otra.export({ type: 'pkcs8', format: 'pem' }), 'EdDSA'));
    afirmar('token firmado con OTRA llave -> rechazado', (await tok(conOtraLlave)).status === 401);
    afirmar('token con alg "none" -> rechazado', (await tok(`${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...carga, rol: 'administrador' })}.`)).status === 401);
    const pubPem = fs.readFileSync(path.join(RAIZ, 'keys/jwt-public.pem'));
    const confusion = await new jose.SignJWT({ ...carga, rol: 'administrador' }).setProtectedHeader({ alg: 'HS256' }).sign(pubPem);
    afirmar('ataque de confusión HS256 (firmar con la llave pública) -> rechazado', (await tok(confusion)).status === 401);
    const privReal = await jose.importPKCS8(fs.readFileSync(path.join(RAIZ, 'keys/jwt-private.pem'), 'utf8'), 'EdDSA');
    const base = () => new jose.SignJWT({ ...carga }).setProtectedHeader({ alg: 'EdDSA' }).setSubject(carga.sub).setIssuer('srm-identidad');
    afirmar('token vencido -> 401 TOKEN_EXPIRADO', (await tok(await base().setAudience('srm-vivero').setExpirationTime(Math.floor(Date.now() / 1000) - 60).sign(privReal))).json?.codigo === 'TOKEN_EXPIRADO');
    afirmar('token válido pero para otra aplicación -> rechazado', (await tok(await base().setAudience('otra-app').setExpirationTime('5m').sign(privReal))).status === 401);
    afirmar('token basura -> 401', (await tok('abc.def.ghi')).status === 401);

    console.log('\n── Renovación rotativa de sesión ──');
    const refViejo = G.frasco.c.get('refresh'), accViejo = G.frasco.c.get('access');
    const R1 = await pedir(G.frasco, '/api/auth/refresh', { method: 'POST' });
    afirmar('refresh da 200 y entrega cookies nuevas', R1.status === 200 && G.frasco.c.get('refresh') !== refViejo && G.frasco.c.get('access') !== accViejo);
    afirmar('con el token nuevo /api/me sigue funcionando', (await pedir(G.frasco, '/api/me')).status === 200);
    const gracia = await pedir(null, '/api/auth/refresh', { method: 'POST', cookie: `refresh=${refViejo}` });
    afirmar('repetir el refresh de inmediato (dos pestañas) -> 409, no es un ataque', gracia.status === 409 && gracia.json?.codigo === 'REFRESH_EN_CURSO');
    const huella = crypto.createHash('sha256').update(refViejo).digest('hex');
    // Simula que pasó la gracia. | EN: Simulates the grace period passing.
    await idDb.query(`UPDATE "Sesion" SET "SesRotEn" = now() - interval '1 minute' WHERE "SesRefHue" = $1`, [huella]);
    const robo = await pedir(null, '/api/auth/refresh', { method: 'POST', cookie: `refresh=${refViejo}` });
    afirmar('reutilizar un refresh ya usado (robo) -> 401', robo.status === 401);
    afirmar('...y se revoca TODA la cadena: el refresh legítimo también cae', (await pedir(G.frasco, '/api/auth/refresh', { method: 'POST' })).status === 401);
    afirmar('...y queda registrado como evento de seguridad', (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'refresh_reutilizado' AND "BitSegCreEn" >= $1`, [inicio])).rowCount >= 1);
    const L = await entrar('gerente@vivero.com'), refL = L.frasco.c.get('refresh');
    await pedir(L.frasco, '/api/auth/logout', { method: 'POST' });
    afirmar('después de cerrar sesión el refresh ya no sirve', (await pedir(null, '/api/auth/refresh', { method: 'POST', cookie: `refresh=${refL}` })).status === 401);

    console.log('\n── Permisos por rol ──');
    const G2 = await entrar('gerente@vivero.com'), E = await entrar('empleado@vivero.com'), P = await entrar('proveedor@vivero.com'), A = await entrar('admin@vivero.com');
    afirmar('gerente ve inventario y proveedores', (await pedir(G2.frasco, '/api/productos')).status === 200 && (await pedir(G2.frasco, '/api/proveedores')).status === 200);
    // El gerente ve la lista (para desbloquear), pero no crea usuarios. | EN: The manager sees the list, cannot create.
    afirmar('gerente NO administra usuarios: ve la lista para desbloquear (6G), pero no crea (403)', (await pedir(G2.frasco, '/api/admin/usuarios')).status === 200
      && (await pedir(G2.frasco, '/api/admin/usuarios', { method: 'POST', body: { email: 'x@vivero.test', rol: 'empleado', nombre: 'A', apellidos: 'B' } })).status === 403);
    afirmar('empleado ve inventario', (await pedir(E.frasco, '/api/productos')).status === 200);
    afirmar('proveedor NO ve inventario ni proveedores (403)', (await pedir(P.frasco, '/api/productos')).status === 403 && (await pedir(P.frasco, '/api/proveedores')).status === 403);
    const dp = await pedir(P.frasco, '/api/dashboard');
    afirmar('dashboard del proveedor: solo lo suyo', dp.status === 200 && dp.json.rol === 'proveedor' && !!dp.json.proveedor, dp.json?.proveedor);
    afirmar('el proveedor NO recibe calificaciones ni promedios', !/promedio|calificacion|puntaje/i.test(JSON.stringify(dp.json)));
    const dg = await pedir(G2.frasco, '/api/dashboard');
    afirmar('dashboard del gerente trae KPIs', dg.json?.kpis?.productos === 100 && dg.json.kpis.bajoStock === 23, JSON.stringify(dg.json?.kpis));

    console.log('\n── Administración de usuarios ──');
    const lista = await pedir(A.frasco, '/api/admin/usuarios');
    afirmar('administrador lista las cuentas con su nombre', lista.status === 200 && lista.json.length >= 4 && lista.json.some(u => u.nombreCorto === 'Juan Vargas'));
    const miId = (await pedir(A.frasco, '/api/me')).json.id;
    afirmar('crear usuario sin nombre/apellido -> 400', (await pedir(A.frasco, '/api/admin/usuarios', { method: 'POST', body: { email: emailPrueba, rol: 'proveedor' } })).status === 400);
    afirmar('crear usuario con correo inválido -> 400', (await pedir(A.frasco, '/api/admin/usuarios', { method: 'POST', body: { email: 'no-es-correo', rol: 'proveedor', nombre: 'A', apellidos: 'B' } })).status === 400);
    afirmar('crear usuario con rol inexistente -> 400', (await pedir(A.frasco, '/api/admin/usuarios', { method: 'POST', body: { email: emailPrueba, rol: 'superheroe', nombre: 'A', apellidos: 'B' } })).status === 400);
    const nuevo = await pedir(A.frasco, '/api/admin/usuarios', { method: 'POST', body: { email: emailPrueba, rol: 'proveedor', nombre: 'Prueba', apellidos: 'De la Cruz Test' } });
    afirmar('crear usuario -> 201 con clave temporal', nuevo.status === 201 && nuevo.json.claveTemporal?.length === 14);
    afirmar('correo repetido -> 409', (await pedir(A.frasco, '/api/admin/usuarios', { method: 'POST', body: { email: emailPrueba.toUpperCase(), rol: 'proveedor', nombre: 'A', apellidos: 'B' } })).status === 409);
    afirmar('gerente NO puede crear usuarios (403)', (await pedir(G2.frasco, '/api/admin/usuarios', { method: 'POST', body: { email: 'x@y.co', rol: 'gerente', nombre: 'A', apellidos: 'B' } })).status === 403);
    const U = await entrar(emailPrueba, nuevo.json.claveTemporal), uMe = await pedir(U.frasco, '/api/me');
    afirmar('el usuario nuevo entra con la clave temporal y debe cambiarla', U.status === 200 && uMe.json?.debeCambiarClave === true && uMe.json.nombreCorto === 'Prueba De la Cruz', uMe.json?.nombreCorto);
    // Con la clave temporal sin cambiar, el servidor solo deja lo que necesita la ventana del cambio.
    // EN: With a pending temporary password the server only allows what the change dialog needs.
    const conTemporal = await Promise.all(['/api/me', '/api/menu', '/api/notificaciones', '/api/sesion'].map(r => pedir(U.frasco, r)));
    afirmar('clave temporal: perfil, menú, notificaciones y sesión sí responden', conTemporal.every(x => x.status === 200), conTemporal.map(x => x.status).join(','));
    const bloqueadas = [await pedir(U.frasco, '/api/mi-proveedor'), await pedir(U.frasco, '/api/mis-dos-pasos'),
      await pedir(U.frasco, '/api/me', { method: 'PATCH', body: { ciudad: 'Cali' } }), await pedir(U.frasco, '/api/dashboard')];
    afirmar('clave temporal: lo demás -> 403 DEBE_CAMBIAR_CLAVE, también por la API directa', bloqueadas.every(x => x.status === 403 && x.json?.codigo === 'DEBE_CAMBIAR_CLAVE'),
      bloqueadas.map(x => `${x.status} ${x.json?.codigo}`).join(', '));
    const nueva = 'Mi-Clave-Segura-2026';
    afirmar('cambiar clave: la actual incorrecta -> 400', (await pedir(U.frasco, '/api/auth/cambiar-clave', { method: 'POST', body: { actual: 'mala', nueva } })).status === 400);
    afirmar('cambiar clave: contraseña débil (corta) -> 400', (await pedir(U.frasco, '/api/auth/cambiar-clave', { method: 'POST', body: { actual: nuevo.json.claveTemporal, nueva: 'corta1' } })).status === 400);
    afirmar('cambiar clave: contiene el correo -> 400', (await pedir(U.frasco, '/api/auth/cambiar-clave', { method: 'POST', body: { actual: nuevo.json.claveTemporal, nueva: `${emailPrueba.split('@')[0]}123456` } })).status === 400);
    const cc = await pedir(U.frasco, '/api/auth/cambiar-clave', { method: 'POST', body: { actual: nuevo.json.claveTemporal, nueva } });
    afirmar('cambiar clave: la respuesta informa el aviso por correo (sin configurar en pruebas)', cc.json?.correo === 'no_configurado');
    afirmar('cambiar clave válida -> 200 y ya no debe cambiarla', cc.status === 200 && (await pedir(U.frasco, '/api/me')).json?.debeCambiarClave === false);
    const yaCambiada = await pedir(U.frasco, '/api/dashboard');
    afirmar('con la clave ya cambiada, el resto vuelve a responder', yaCambiada.status === 200, `${yaCambiada.status} ${yaCambiada.json?.codigo}`);
    afirmar('la clave temporal ya no sirve; la nueva sí', (await entrar(emailPrueba, nuevo.json.claveTemporal)).status === 401 && (await entrar(emailPrueba, nueva)).status === 200);
    // Aviso de seguridad en la campana. | EN: Security notice in the bell.
    const avisoClave = (await pedir(U.frasco, '/api/notificaciones')).json?.items?.find(i => i.tipo === 'clave_cambiada');
    afirmar('5B.5: tras cambiar la contraseña, la campana trae «Tu contraseña se cambió» (primero, descartable, con fecha y equipo)',
      !!avisoClave && avisoClave.descartable === true && avisoClave.titulo === 'Tu contraseña se cambió' && avisoClave.enlace === '#/perfil'
      && /^El \d+ de \S+.* desde .+\. Si no fuiste tú, avísale de inmediato al administrador\.$/.test(avisoClave.detalle) && /^clave_cambiada:\d{4}-/.test(avisoClave.id), avisoClave?.detalle);
    afirmar('...otra cuenta no recibe ese aviso', !(await pedir(G2.frasco, '/api/notificaciones')).json.items.some(i => i.tipo === 'clave_cambiada'));
    // Quitarlo se guarda en la base (vale en cualquier equipo); el cambio sigue en la bitácora.
    // EN: Dismissing is stored in the DB (any device); the change stays in the log.
    afirmar('5B.8: solo se pueden quitar los avisos descartables (otro -> 400)', (await pedir(U.frasco, '/api/notificaciones/quitar', { method: 'POST', body: { id: 'stock_bajo' } })).status === 400
      && (await pedir(U.frasco, '/api/notificaciones/quitar', { method: 'POST', body: { id: "clave_cambiada:x'; DROP TABLE x" } })).status === 400);
    const quita = await pedir(U.frasco, '/api/notificaciones/quitar', { method: 'POST', body: { id: avisoClave?.id } });
    afirmar('5B.8: la persona quita el aviso y ya no le sale (aunque entre desde otro equipo)', quita.status === 200
      && !(await pedir(U.frasco, '/api/notificaciones')).json.items.some(i => i.tipo === 'clave_cambiada'));
    afirmar('5B.8: quitarlo dos veces no falla', (await pedir(U.frasco, '/api/notificaciones/quitar', { method: 'POST', body: { id: avisoClave?.id } })).status === 200);
    afirmar('5B.8: queda la traza de quién lo quitó y el cambio sigue en la bitácora de seguridad',
      (await ngDb.query('SELECT 1 FROM "NotificacionQuitada" WHERE "NotQuiAvi" = $1 AND "NotQuiEn" IS NOT NULL', [avisoClave?.id])).rowCount === 1
      && (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'clave_cambiada' AND "BitSegCueId" = $1`, [nuevo.json.id])).rowCount >= 1);
    afirmar('5B.8: la traza no se puede borrar ni cambiar desde la app', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "NotificacionQuitada"')).ok
      && !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "NotificacionQuitada" SET "NotQuiAvi" = 'x'`)).ok);
    {
      const { equipo } = require('../identity/lib/device');
      afirmar('...el equipo se nombra en palabras sencillas', equipo('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36') === 'Chrome en Windows'
        && equipo('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0') === 'Edge en Windows'
        && equipo('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36') === 'Chrome en Android'
        && equipo('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1') === 'Safari en iPhone o iPad'
        && equipo('') === 'un equipo desconocido');
    }

    afirmar('el administrador no puede cambiar su propio rol (anti-bloqueo)', (await pedir(A.frasco, `/api/admin/usuarios/${miId}`, { method: 'PATCH', body: { rol: 'gerente' } })).status === 400);
    afirmar('el administrador no puede desactivarse a sí mismo', (await pedir(A.frasco, `/api/admin/usuarios/${miId}`, { method: 'PATCH', body: { activo: false } })).status === 400);
    const U2 = await entrar(emailPrueba, nueva);
    const cambioRol = await pedir(A.frasco, `/api/admin/usuarios/${nuevo.json.id}`, { method: 'PATCH', body: { rol: 'empleado' } });
    afirmar('cambiar el rol cierra sus sesiones abiertas', cambioRol.status === 200 && (await pedir(U2.frasco, '/api/auth/refresh', { method: 'POST' })).status === 401);
    const U3 = await entrar(emailPrueba, nueva);
    afirmar('con el rol nuevo obtiene los permisos nuevos (empleado ve inventario)', (await pedir(U3.frasco, '/api/productos')).status === 200);
    const restablecida = await pedir(A.frasco, `/api/admin/usuarios/${nuevo.json.id}/reset-clave`, { method: 'POST' });
    afirmar('restablecer: el administrador ve la clave y el estado del aviso por correo (sin configurar en pruebas)', restablecida.status === 200 && restablecida.json.claveTemporal?.length === 14 && restablecida.json.correo === 'no_configurado' && restablecida.json.email === emailPrueba, JSON.stringify({ ...restablecida.json, claveTemporal: '…' }));
    const U4 = await entrar(emailPrueba, restablecida.json?.claveTemporal || 'x');
    afirmar('restablecer clave: entra con la temporal y debe cambiarla', restablecida.status === 200 && U4.status === 200 && (await pedir(U4.frasco, '/api/me')).json?.debeCambiarClave === true);
    afirmar('...y las sesiones anteriores quedaron cerradas', (await pedir(U3.frasco, '/api/auth/refresh', { method: 'POST' })).status === 401);
    await pedir(A.frasco, `/api/admin/usuarios/${nuevo.json.id}`, { method: 'PATCH', body: { activo: false } });
    afirmar('usuario desactivado no puede entrar', (await entrar(emailPrueba, restablecida.json.claveTemporal)).status === 401);
    const desact = (await pedir(A.frasco, '/api/admin/usuarios')).json.find(u => u.id === nuevo.json.id);
    afirmar('5B.7: desactivar no borra la cuenta: sigue en la lista, marcada como inactiva y con sus datos', desact?.activo === false && desact.email === emailPrueba && desact.nombreCorto === 'Prueba De la Cruz');
    afirmar('5B.7: al activarla de nuevo entra con su clave', (await pedir(A.frasco, `/api/admin/usuarios/${nuevo.json.id}`, { method: 'PATCH', body: { activo: true } })).status === 200
      && (await entrar(emailPrueba, restablecida.json.claveTemporal)).status === 200);
    await pedir(A.frasco, `/api/admin/usuarios/${nuevo.json.id}`, { method: 'PATCH', body: { activo: false } });

    console.log('\n── Matriz de permisos ──');
    const mat = await pedir(A.frasco, '/api/admin/permisos');
    afirmar('el administrador ve roles, permisos (con pantalla, clase y alcance) y asignaciones', mat.status === 200 && mat.json.roles.length === 5
      && mat.json.permisos.length >= 5 && mat.json.permisos.every(p => p.pantalla && ['plataforma', 'operacion'].includes(p.clase) && ['interno', 'portal', 'ambos'].includes(p.alcance)));
    const permisosDe = async frasco => (await pedir(frasco, '/api/me')).json?.permisos || [];
    afirmar('gerente NO cambia permisos (403)', (await pedir(G2.frasco, '/api/admin/permisos', { method: 'PUT', body: { rol: 'empleado', permiso: 'categorias.total', otorgado: true } })).status === 403);
    afirmar('al administrador no se le pueden quitar permisos', (await pedir(A.frasco, '/api/admin/permisos', { method: 'PUT', body: { rol: 'administrador', permiso: 'usuarios.total', otorgado: false } })).status === 400);
    afirmar('otorgar un permiso -> 200', (await pedir(A.frasco, '/api/admin/permisos', { method: 'PUT', body: { rol: 'empleado', permiso: 'categorias.total', otorgado: true } })).status === 200);
    const permE = await permisosDe((await entrar('empleado@vivero.com')).frasco);
    afirmar('...y rige para el siguiente login: el control total de categorías da cada acción (ver, crear, editar, desactivar)', ['categorias.total', 'categorias.ver', 'categorias.crear', 'categorias.editar', 'categorias.desactivar'].every(p => permE.includes(p)), JSON.stringify(permE));
    await pedir(A.frasco, '/api/admin/permisos', { method: 'PUT', body: { rol: 'empleado', permiso: 'categorias.total', otorgado: false } });
    afirmar('...y al quitarlo ya no tiene ninguna', !(await permisosDe((await entrar('empleado@vivero.com')).frasco)).some(p => p.startsWith('categorias.')));
    const filaQuitada = (await idDb.query(`SELECT "RolPrmAct", "RolPrmActPor" FROM "RolPermiso" WHERE "RolPrmRolNom" = 'empleado' AND "RolPrmPrmCod" = 'categorias.total'`)).rows[0];
    afirmar('6A.1: quitar un permiso no borra la fila: queda inactiva, con quién lo quitó', filaQuitada && filaQuitada.activo === false && !!filaQuitada.actualizado_por);
    afirmar('6A.1: volver a darlo la reactiva (sin duplicar)', (await pedir(A.frasco, '/api/admin/permisos', { method: 'PUT', body: { rol: 'empleado', permiso: 'categorias.total', otorgado: true } })).json?.cambiados?.length === 1
      && (await idDb.query(`SELECT COUNT(*)::int n FROM "RolPermiso" WHERE "RolPrmRolNom" = 'empleado' AND "RolPrmPrmCod" = 'categorias.total' AND "RolPrmAct"`)).rows[0].n === 1);
    await pedir(A.frasco, '/api/admin/permisos', { method: 'PUT', body: { rol: 'empleado', permiso: 'categorias.total', otorgado: false } });
    // Regla fija: un rol externo solo recibe permisos del portal (nada del apartado principal).
    // EN: Fixed rule: external roles only get portal permissions (nothing from the main app).
    for (const permiso of ['inventario.ver', 'inventario.editar', 'categorias.total', 'proveedores.editar']) {
      const r = await pedir(A.frasco, '/api/admin/permisos', { method: 'PUT', body: { rol: 'proveedor', permiso, otorgado: true } });
      afirmar(`6A.1: no se otorga ${permiso} al rol Proveedor, que es externo (400, con la razón)`, r.status === 400 && /todos los proveedores/.test(r.json?.error), r.json?.error);
    }
    afirmar('6A.1: un rol interno no recibe permisos del portal (400)', (await pedir(A.frasco, '/api/admin/permisos', { method: 'PUT', body: { rol: 'empleado', permiso: 'proveedor.catalogo', otorgado: true } })).status === 400);
    // Aunque la base los tuviera, el proveedor no los recibe ni le sirven.
    // EN: Even if the DB had them, the supplier neither gets nor can use them.
    await idDb.query(`INSERT INTO "RolPermiso"("RolPrmRolNom", "RolPrmPrmCod") VALUES ('proveedor', 'inventario.ver'), ('proveedor', 'inventario.editar'), ('proveedor', 'categorias.total'), ('proveedor', 'proveedores.editar') ON CONFLICT DO NOTHING`);
    const P3 = await entrar('proveedor@vivero.com');
    const permP3 = await permisosDe(P3.frasco);
    afirmar('6A.1: aunque estén en la base, la sesión de un rol externo solo lleva permisos del portal', permP3.length > 0 && permP3.every(p => ['dashboard.ver', 'pedidos.ver', 'pedidos.responder', 'proveedor.cambiar_contacto', 'proveedor.catalogo', 'proveedor.editar_propio'].includes(p)), JSON.stringify(permP3));
    afirmar('6A.1: el proveedor tampoco ve el inventario (403)', (await pedir(P3.frasco, '/api/productos')).status === 403);
    const yoP3 = (await pedir(P3.frasco, '/api/me')).json;
    afirmar('6A.1: /api/me dice el nombre visible del rol y que es externo', yoP3?.externo === true && yoP3?.rolNombre === 'Proveedor');
    const permAdmin = await permisosDe(A.frasco);
    afirmar('6A.1: el administrador conserva todos los permisos, también los nuevos', ['usuarios.total', 'usuarios.seguridad', 'roles.permisos', 'ordenes.ver', 'recepcion.ver', 'auditoria.ver', 'proveedores.calificaciones'].every(p => permAdmin.includes(p)));
    afirmar('6A.3: ...pero no los retirados (usuarios.admin, permisos.admin y los demás «.admin» de pantalla)', !['usuarios.admin', 'permisos.admin', 'categorias.admin', 'plantillas.admin', 'repositorios.admin'].some(p => permAdmin.includes(p)));
    afirmar('6A.1: las calificaciones de proveedores del inicio solo llegan con su permiso (gerente sí, empleado no)',
      Array.isArray((await pedir(G2.frasco, '/api/dashboard')).json?.topProveedores) && (await pedir(E.frasco, '/api/dashboard')).json?.topProveedores === null);

    console.log('\n── Roles administrables (6A.1) ──');
    const RL = (metodo, ruta, body, frasco = A.frasco) => pedir(frasco, `/api/admin/roles${ruta}`, { method: metodo, body });
    const jefe = await RL('POST', '', { etiqueta: 'Jefe de Bodega', descripcion: 'Responde por la bodega', padre: 'gerente' });
    afirmar('6A.1: crear un rol interno bajo el Gerente -> 201, con identificador fijo y nivel 3', jefe.status === 201 && jefe.json.nombre === 'jefe_de_bodega' && jefe.json.nivel === 3 && jefe.json.externo === false, JSON.stringify(jefe.json));
    afirmar('6A.1: el gerente NO crea roles (403)', (await RL('POST', '', { etiqueta: 'Otro', padre: 'gerente' }, G2.frasco)).status === 403);
    afirmar('6A.1: no se repite el nombre de un rol, sin importar mayúsculas (409)', (await RL('POST', '', { etiqueta: 'jefe de bodega', padre: 'empleado' })).status === 409);
    const subg = await RL('POST', '', { etiqueta: 'Subgerente', padre: 'administrador' });
    afirmar('6A.3: un rol interno puede ir directo bajo el Administrador (201, nivel 2)', subg.status === 201 && subg.json.padre === 'administrador' && subg.json.nivel === 2, JSON.stringify(subg.json));
    afirmar('6A.1: el padre debe existir (400)', (await RL('POST', '', { etiqueta: 'Huérfano', padre: 'no_existe' })).status === 400);
    afirmar('6A.3: el tipo lo dice el rol, no el padre: uno interno no va bajo Proveedor (400)', (await RL('POST', '', { etiqueta: 'Proveedor consulta', padre: 'proveedor' })).status === 400);
    const consulta = await RL('POST', '', { etiqueta: 'Proveedor consulta', padre: 'proveedor', externo: true });
    afirmar('6A.3: un rol externo bajo Proveedor (externo: true) -> 201', consulta.status === 201 && consulta.json.externo === true && consulta.json.nivel === 3);
    const aux = await RL('POST', '', { etiqueta: 'Auxiliar de bodega', padre: 'jefe_de_bodega' });
    afirmar('6A.1: los roles internos van a cualquier profundidad (nivel 4)', aux.status === 201 && aux.json.nivel === 4);
    afirmar('6A.1: un rol no queda debajo de su propio hijo (400)', (await RL('PATCH', '/jefe_de_bodega', { padre: 'auxiliar_de_bodega' })).status === 400);
    afirmar('6A.1: un rol interno no se mueve bajo uno externo (400)', (await RL('PATCH', '/auxiliar_de_bodega', { padre: 'proveedor' })).status === 400);
    afirmar('6A.3: los roles de base no se desactivan ni cambian de tipo (400)', (await RL('PATCH', '/gerente', { activo: false })).status === 400 && (await RL('PATCH', '/empleado', { externo: true })).status === 400);
    afirmar('6A.3: el Administrador nunca tiene rol padre (400)', (await RL('PATCH', '/administrador', { padre: 'gerente' })).status === 400);
    // Jerarquía opcional; un rol nuevo nace sin padre y sin permisos.
    // EN: Optional hierarchy; a new role starts with no parent and no permissions.
    const conta = await RL('POST', '', { etiqueta: 'Contador', descripcion: 'Lleva las cuentas' });
    afirmar('6A.3: un rol sin padre -> 201: interno, nivel 1, sin permisos', conta.status === 201 && conta.json.padre === null && conta.json.nivel === 1 && conta.json.externo === false
      && !(await pedir(A.frasco, '/api/admin/permisos')).json.asignados.some(x => x.rol === 'contador'), JSON.stringify(conta.json));
    afirmar('6A.3: se vuelve hijo de otro rol cuando se decide (200, nivel 3)', (await RL('PATCH', '/contador', { padre: 'gerente' })).json?.nivel === 3);
    afirmar('6A.3: con padre de otro tipo no cambia de tipo (400)', (await RL('PATCH', '/contador', { externo: true })).status === 400);
    const sinPadre = await RL('PATCH', '/contador', { padre: null });
    afirmar('6A.3: y se le quita el padre (200, vuelve al nivel 1)', sinPadre.status === 200 && sinPadre.json.padre === null && sinPadre.json.nivel === 1);
    afirmar('6A.3: sin cuentas, sin hijos y sin permisos del otro tipo cambia a externo y vuelve (200)', (await RL('PATCH', '/contador', { externo: true })).json?.externo === true && (await RL('PATCH', '/contador', { externo: false })).json?.externo === false);
    await pedir(A.frasco, '/api/admin/permisos', { method: 'PUT', body: { rol: 'contador', otorgar: ['inventario.ver'] } });
    const cambioTipo = await RL('PATCH', '/contador', { externo: true });
    afirmar('6A.3: con permisos del apartado principal no pasa a externo (409, dice cuáles)', cambioTipo.status === 409 && /inventario/.test(cambioTipo.json?.error), cambioTipo.json?.error);
    const prvSuelto = await RL('PATCH', '/proveedor', { padre: null });
    afirmar('6A.3: la jerarquía de base también se puede quitar (Proveedor sin padre) y volver a poner', prvSuelto.json?.padre === null && (await RL('PATCH', '/proveedor', { padre: 'externo' })).json?.padre === 'externo');
    const catalogo = (await pedir(A.frasco, '/api/admin/permisos')).json.permisos;
    const grupos = [...new Set(catalogo.filter(p => p.grupo).map(p => p.grupo))];
    afirmar('6A.3: cada pantalla con varias acciones tiene un solo permiso general (control total)', grupos.length >= 7 && grupos.every(g => catalogo.filter(p => p.grupo === g && p.total).length === 1), JSON.stringify(grupos));
    afirmar('6A.3: el catálogo no muestra los permisos retirados', !catalogo.some(p => p.codigo.endsWith('.admin') && p.codigo !== 'parametros.admin'));
    afirmar('6A.3: un permiso retirado no se otorga (400)', (await pedir(A.frasco, '/api/admin/permisos', { method: 'PUT', body: { rol: 'contador', otorgar: ['usuarios.admin'] } })).status === 400);
    const asigG = (await pedir(A.frasco, '/api/admin/permisos')).json.asignados.filter(x => x.rol === 'gerente').map(x => x.permiso);
    afirmar('6A.3: la migración dejó al Gerente con el control total de sus pantallas (sin las acciones sueltas)', ['inventario.total', 'proveedores.total', 'categorias.total', 'plantillas.total'].every(p => asigG.includes(p))
      && !asigG.some(p => /^(inventario|proveedores|categorias|plantillas)\.(ver|editar)$/.test(p)), JSON.stringify(asigG));
    const permG = await permisosDe(G2.frasco);
    afirmar('6A.3: ...y el Gerente sigue con cada acción que tenía (crear, editar, desactivar, calificaciones, anular contactos)', ['inventario.crear', 'inventario.editar', 'inventario.desactivar', 'inventario.eliminar', 'proveedores.crear', 'proveedores.desactivar', 'proveedores.calificaciones', 'contactos.anular', 'categorias.editar', 'plantillas.desactivar'].every(p => permG.includes(p))
      && !permG.some(p => (p.startsWith('usuarios.') && p !== 'usuarios.desbloquear') || p.startsWith('roles.')), JSON.stringify(permG));
    afirmar('6A.3: las asignaciones traen desde cuándo rigen', (await pedir(A.frasco, '/api/admin/permisos')).json.asignados.every(x => x.desde));
    const ctrl = await pedir(A.frasco, '/api/admin/permisos', { method: 'PUT', body: { rol: 'jefe_de_bodega', permisos: ['inventario.ver', 'inventario.editar', 'dashboard.ver'], otorgado: true } });
    afirmar('6A.1: «Control total»: varios permisos de una vez', ctrl.status === 200 && ctrl.json.cambiados.length === 3);
    afirmar('6A.1: todo o nada: si uno no aplica, no se da ninguno (400)', (await pedir(A.frasco, '/api/admin/permisos', { method: 'PUT', body: { rol: 'proveedor_consulta', permisos: ['dashboard.ver', 'inventario.ver'], otorgado: true } })).status === 400
      && !(await pedir(A.frasco, '/api/admin/permisos')).json.asignados.some(x => x.rol === 'proveedor_consulta'));
    const emailJefe = `test-jefe-${sufijo}@vivero.test`;
    const cuentaJefe = await pedir(A.frasco, '/api/admin/usuarios', { method: 'POST', body: { email: emailJefe, rol: 'jefe_de_bodega', nombre: 'Julio', apellidos: 'Bodega' } });
    await idDb.query('UPDATE "Cuenta" SET "CuePas" = (SELECT "CuePas" FROM "Cuenta" WHERE "CueEma" = $1), "CueDebCamCla" = false WHERE "CueEma" = $2', ['empleado@vivero.com', emailJefe]);
    const J = await entrar(emailJefe);
    afirmar('6A.1: una cuenta con un rol nuevo entra y usa sus permisos (ve y edita el inventario)', cuentaJefe.status === 201 && J.status === 200 && (await pedir(J.frasco, '/api/productos')).status === 200 && (await permisosDe(J.frasco)).includes('inventario.editar'));
    afirmar('6A.1: ...y no hereda nada del padre (no ve proveedores)', (await pedir(J.frasco, '/api/proveedores')).status === 403);
    // El «Guardar» de la pantalla da y quita en la misma operación, todo o nada.
    // EN: The screen's «Guardar» grants and removes in one operation, all or nothing.
    const PERM = body => pedir(A.frasco, '/api/admin/permisos', { method: 'PUT', body });
    const mixto = await PERM({ rol: 'jefe_de_bodega', otorgar: ['proveedores.ver'], quitar: ['inventario.editar'] });
    afirmar('6A.2: dar y quitar en un solo «Guardar» -> 200 (dice qué se dio y qué se quitó)', mixto.status === 200 && mixto.json.otorgados.join() === 'proveedores.ver' && mixto.json.quitados.join() === 'inventario.editar', JSON.stringify(mixto.json));
    const audPerm = (await pedir(A.frasco, '/api/auditoria/cambios?modulo=rol&accion=permisos_modificados&limite=1')).json?.filas?.[0];
    afirmar('M3.5: la auditoría de permisos va en «Roles y permisos» y dice «Agregó / Quitó» con el nombre del permiso, no el código',
      audPerm?.modulo === 'Roles y permisos' && /^Agregó: Ver los proveedores/.test(audPerm.detalle.find(l => l.startsWith('Agregó')) || '')
      && /^Quitó: /.test(audPerm.detalle.find(l => l.startsWith('Quitó')) || '') && !audPerm.detalle.join().includes('inventario.editar'), JSON.stringify(audPerm));
    const permJ = await permisosDe((await entrar(emailJefe)).frasco);
    afirmar('6A.2: ...y rige en el siguiente ingreso', permJ.includes('proveedores.ver') && !permJ.includes('inventario.editar'));
    afirmar('6A.2: un mismo permiso no se da y se quita a la vez (400)', (await PERM({ rol: 'jefe_de_bodega', otorgar: ['inventario.editar'], quitar: ['inventario.editar'] })).status === 400);
    const asignadosJ = async () => (await pedir(A.frasco, '/api/admin/permisos')).json.asignados.filter(x => x.rol === 'jefe_de_bodega').map(x => x.permiso).sort().join();
    const antesJ = await asignadosJ();
    afirmar('6A.2: todo o nada: si lo que se da no aplica, tampoco se quita nada (400)', (await PERM({ rol: 'jefe_de_bodega', otorgar: ['proveedor.catalogo'], quitar: ['proveedores.ver'] })).status === 400 && (await asignadosJ()) === antesJ);
    afirmar('6A.2: el rol Externo (solo agrupa) no recibe permisos (400)', (await PERM({ rol: 'externo', otorgar: ['dashboard.ver'] })).status === 400);
    await PERM({ rol: 'jefe_de_bodega', otorgar: ['usuarios.ver'] });
    const JU = await entrar(emailJefe);
    afirmar('6A.2: con usuarios.ver (sin permisos de roles) se ven los roles y permisos, pero no se cambian (403)',
      (await pedir(JU.frasco, '/api/admin/roles')).status === 200 && (await pedir(JU.frasco, '/api/admin/permisos')).status === 200
      && (await pedir(JU.frasco, '/api/admin/roles', { method: 'POST', body: { etiqueta: 'Intruso' } })).status === 403
      && (await pedir(JU.frasco, '/api/admin/permisos', { method: 'PUT', body: { rol: 'jefe_de_bodega', otorgar: ['roles.total'] } })).status === 403);
    afirmar('6A.3: usuarios.ver ve los usuarios pero no los crea, edita, desactiva ni les restablece la clave (403)',
      (await pedir(JU.frasco, '/api/admin/usuarios')).status === 200
      && (await pedir(JU.frasco, '/api/admin/usuarios', { method: 'POST', body: { email: `x-${sufijo}@vivero.test`, rol: 'empleado', nombre: 'A', apellidos: 'B' } })).status === 403
      && (await pedir(JU.frasco, `/api/admin/usuarios/${cuentaJefe.json.id}`, { method: 'PATCH', body: { nombre: 'Otro' } })).status === 403
      && (await pedir(JU.frasco, `/api/admin/usuarios/${cuentaJefe.json.id}`, { method: 'PATCH', body: { activo: false } })).status === 403
      && (await pedir(JU.frasco, `/api/admin/usuarios/${cuentaJefe.json.id}/reset-clave`, { method: 'POST' })).status === 403);
    // Editar un rol no es desactivarlo, ni darle permisos. | EN: Editing a role is not deactivating it, nor granting.
    await PERM({ rol: 'jefe_de_bodega', otorgar: ['roles.ver', 'roles.editar', 'inventario.editar'], quitar: ['usuarios.ver'] });
    const JR = await entrar(emailJefe);
    afirmar('6A.3: con roles.editar cambia el nombre de un rol (200)', (await pedir(JR.frasco, '/api/admin/roles/contador', { method: 'PATCH', body: { descripcion: 'Lleva la contabilidad' } })).status === 200);
    afirmar('6A.3: ...pero sin roles.desactivar no lo desactiva, sin roles.crear no crea y sin roles.permisos no da permisos (403)',
      (await pedir(JR.frasco, '/api/admin/roles/contador', { method: 'PATCH', body: { activo: false } })).status === 403
      && (await pedir(JR.frasco, '/api/admin/roles', { method: 'POST', body: { etiqueta: 'Intruso' } })).status === 403
      && (await pedir(JR.frasco, '/api/admin/permisos', { method: 'PUT', body: { rol: 'contador', otorgar: ['dashboard.ver'] } })).status === 403);
    // Inventario por acción: el jefe tiene ver y editar; no crea, no desactiva y no elimina fotos.
    // EN: Inventory per action: the chief can view and edit; cannot create, deactivate or delete photos.
    const unProd = (await pedir(A.frasco, '/api/productos')).json[0];
    const inv = [(await pedir(JR.frasco, `/api/productos/${unProd.id}`, { method: 'PUT', body: { nombre: unProd.nombre } })).status,
      (await pedir(JR.frasco, '/api/productos', { method: 'POST', body: { nombre: 'X' } })).status,
      (await pedir(JR.frasco, `/api/productos/${unProd.id}/activo`, { method: 'PATCH', body: { activo: false } })).status,
      (await pedir(JR.frasco, `/api/productos/${unProd.id}/fotos/00000000-0000-0000-0000-000000000000`, { method: 'DELETE' })).status];
    afirmar('6A.3: con inventario.editar (sin crear, desactivar ni eliminar) puede editar (el permiso lo deja pasar) pero no crea, no desactiva ni elimina fotos (403)',
      inv[0] !== 403 && inv.slice(1).every(x => x === 403), JSON.stringify(inv));
    // Costos aparte: editar productos NO muestra costos, ganancia ni el precio de cada proveedor.
    // EN: Costs apart: editing products does NOT show costs, margin or each supplier's price.
    const listaJ = (await pedir(JR.frasco, '/api/productos')).json;
    afirmar('6A.3: sin inventario.costos, quien edita no recibe costo, ganancia, IVA ni los proveedores con su precio',
      listaJ.length > 0 && listaJ.every(p => !('precio_base' in p) && !('pct_ganancia' in p) && !('pct_iva' in p) && !('costo_transporte' in p) && !('proveedores' in p)) && listaJ.every(p => 'categoria_id' in p));
    const opJ = (await pedir(JR.frasco, '/api/productos/opciones')).json;
    afirmar('6A.3: ...ni los artículos y precios del catálogo de los proveedores en el formulario', Array.isArray(opJ?.articulos) && opJ.articulos.length === 0 && opJ.proveedores.length === 0 && opJ.categorias.length > 0);
    const antesP = (await pedir(A.frasco, '/api/productos')).json.find(x => x.id === unProd.id);
    const sinCostos = { nombre: antesP.nombre, alias: antesP.alias, descripcion: antesP.descripcion, categoria_id: antesP.categoria_id, stock: antesP.stock, stock_minimo: antesP.stock_minimo + 1 };
    afirmar('6A.3: ...no puede enviar costos ni proveedores (403)', (await pedir(JR.frasco, `/api/productos/${unProd.id}`, { method: 'PUT', body: { ...sinCostos, precio_base: 1 } })).status === 403
      && (await pedir(JR.frasco, `/api/productos/${unProd.id}`, { method: 'PUT', body: { ...sinCostos, proveedores: [] } })).status === 403);
    const editadoJ = await pedir(JR.frasco, `/api/productos/${unProd.id}`, { method: 'PUT', body: sinCostos });
    const despuesP = (await pedir(A.frasco, '/api/productos')).json.find(x => x.id === unProd.id);
    afirmar('6A.3: ...pero edita lo demás (200) y los costos, el precio y los proveedores quedan como estaban',
      editadoJ.status === 200 && !('precio_base' in editadoJ.json) && despuesP.stock_minimo === antesP.stock_minimo + 1
      && ['precio_base', 'costo_transporte', 'pct_ganancia', 'pct_iva', 'precio_venta'].every(k => String(despuesP[k]) === String(antesP[k]))
      && JSON.stringify(despuesP.proveedores) === JSON.stringify(antesP.proveedores), JSON.stringify(editadoJ.json));
    await pedir(A.frasco, `/api/productos/${unProd.id}`, { method: 'PUT', body: { ...sinCostos, stock_minimo: antesP.stock_minimo } });
    afirmar('6A.3: crear un producto pide también ver costos (403 con inventario.crear solo)', await (async () => {
      await PERM({ rol: 'jefe_de_bodega', otorgar: ['inventario.crear'] });
      const st = (await pedir((await entrar(emailJefe)).frasco, '/api/productos', { method: 'POST', body: { nombre: 'X' } })).status;
      await PERM({ rol: 'jefe_de_bodega', quitar: ['inventario.crear'] });
      return st === 403;
    })());
    afirmar('6A.3: escribir a los proveedores es aparte: sin proveedores.contactar no usa las plantillas ni registra envíos ni anota contactos (403)',
      (await pedir(JR.frasco, '/api/plantillas')).status === 403 && (await pedir(JR.frasco, '/api/plantillas/envio', { method: 'POST', body: {} })).status === 403);
    afirmar('6A.3: la migración dio proveedores.contactar a quien veía proveedores, y los costos solo por el control total', (await permisosDe(G2.frasco)).includes('inventario.costos') && (await permisosDe(G2.frasco)).includes('proveedores.contactar')
      && !(await permisosDe(JR.frasco)).includes('inventario.costos'));
    // Categorías: editar sin desactivar. | EN: Categories: edit without deactivate.
    await PERM({ rol: 'jefe_de_bodega', otorgar: ['categorias.ver', 'categorias.editar'], quitar: ['roles.ver', 'roles.editar'] });
    const JC = await entrar(emailJefe);
    const unaCat = (await pedir(A.frasco, '/api/categorias')).json[0];
    afirmar('6A.3: con categorias.editar edita una categoría pero no la desactiva ni crea otras (403)',
      (await pedir(JC.frasco, `/api/categorias/${unaCat.id}`, { method: 'PUT', body: { descripcion: unaCat.descripcion ?? '' } })).status === 200
      && (await pedir(JC.frasco, `/api/categorias/${unaCat.id}`, { method: 'PUT', body: { activo: false } })).status === 403
      && (await pedir(JC.frasco, '/api/categorias', { method: 'POST', body: { nombre: 'Intrusa' } })).status === 403);
    await PERM({ rol: 'jefe_de_bodega', quitar: ['categorias.ver', 'categorias.editar'] });
    await PERM({ rol: 'jefe_de_bodega', otorgar: ['inventario.editar'], quitar: ['proveedores.ver'] });
    // Control de permisos propios. Lo que alguien se da a su propio rol, o «Aprobar permisos» a cualquier rol, queda
    // como solicitud que aprueba otra persona; a otros roles rige de inmediato; el Administrador queda fuera de la
    // regla.
    // EN: Self-granted permissions (or «Aprobar permisos» to any role) become requests; other roles apply at once.
    await PERM({ rol: 'jefe_de_bodega', otorgar: ['roles.ver', 'roles.permisos'] });
    const JB = await entrar(emailJefe);
    const PERMJ = body => pedir(JB.frasco, '/api/admin/permisos', { method: 'PUT', body });
    const propio = await PERMJ({ rol: 'jefe_de_bodega', otorgar: ['proveedores.ver'] });
    afirmar('6B: darse un permiso a su propio rol queda como solicitud y no se aplica', propio.status === 200 && propio.json.solicitados.join() === 'proveedores.ver'
      && propio.json.otorgados.length === 0 && !(await asignadosJ()).split(',').includes('proveedores.ver'), JSON.stringify(propio.json));
    afirmar('6B: ...y pedirlo otra vez no repite la solicitud', (await PERMJ({ rol: 'jefe_de_bodega', otorgar: ['proveedores.ver'] })).json?.yaPedidos.join() === 'proveedores.ver');
    const aOtro = await PERMJ({ rol: 'contador', otorgar: ['dashboard.ver'] });
    afirmar('6B: dar permisos a otro rol rige de inmediato', aOtro.status === 200 && aOtro.json.otorgados.join() === 'dashboard.ver' && !aOtro.json.solicitados.length);
    const aprobarOtro = await PERMJ({ rol: 'contador', otorgar: ['permisos.aprobar'] });
    afirmar('6B: dar «Aprobar permisos» a cualquier rol también queda como solicitud', aprobarOtro.json?.solicitados.join() === 'permisos.aprobar', JSON.stringify(aprobarOtro.json));
    const deAdmin = await PERM({ rol: 'contador', otorgar: ['categorias.ver'] });
    afirmar('6B: el Administrador queda fuera de la regla: lo que da rige de inmediato', deAdmin.json?.otorgados.join() === 'categorias.ver' && !deAdmin.json.solicitados.length);
    const solicitudes = async (frasco = A.frasco) => (await pedir(frasco, '/api/admin/permisos')).json.solicitudes;
    const solJ = (await solicitudes(JB.frasco)).find(x => x.rol === 'jefe_de_bodega' && x.permiso === 'proveedores.ver' && x.estado === 'pendiente');
    const solC = (await solicitudes()).find(x => x.rol === 'contador' && x.permiso === 'permisos.aprobar' && x.estado === 'pendiente');
    afirmar('6B: la solicitud se ve con quién la pidió, y quien la pidió no puede aprobarla', solJ?.mia === true && solJ.puedoAprobar === false && solJ.pedidaPorNombre === 'Julio Bodega', JSON.stringify(solJ));
    afirmar('6B: quien pidió no responde su propia solicitud (403)', (await pedir(JB.frasco, `/api/admin/solicitudes/${solJ.id}/aprobar`, { method: 'POST' })).status === 403);
    afirmar('6B: los días para aprobar salen de Parámetros (30 al empezar)', (await pedir(A.frasco, '/api/admin/permisos')).json.diasParaAprobar === 30);
    // Nadie tiene «Aprobar permisos» hace 30 días: aprueba quien lo tiene hace más tiempo (el administrador, 10 días).
    // EN: Nobody has held it for 30 days: the longest holder (the administrator, 10 days) approves.
    await idDb.query(`UPDATE "Cuenta" SET "CueRolDes" = now() - CASE "CueRolNom" WHEN 'administrador' THEN interval '10 days' ELSE interval '5 days' END WHERE "CueRolNom" IN ('administrador', 'gerente')`);
    await idDb.query(`UPDATE "RolPermiso" SET "RolPrmCreEn" = now() - interval '5 days', "RolPrmActEn" = NULL WHERE "RolPrmRolNom" = 'gerente' AND "RolPrmPrmCod" = 'permisos.aprobar'`);
    const deA = (await solicitudes()).find(x => x.id === solJ.id), deG = (await solicitudes(G2.frasco)).find(x => x.id === solJ.id);
    const noG = await pedir(G2.frasco, `/api/admin/solicitudes/${solJ.id}/aprobar`, { method: 'POST' });
    afirmar('6B: si nadie cumple los días, aprueba quien lo tiene hace más tiempo; el Gerente todavía no (403)',
      deA?.puedoAprobar === true && deG?.puedoAprobar === false && noG.status === 403 && /30 días/.test(noG.json?.error), JSON.stringify([deA?.puedoAprobar, deG?.puedoAprobar, noG.status, noG.json]));
    // El Gerente lleva 40 días con el permiso y en su rol: ahora él aprueba (y el administrador, recién creado, no).
    // EN: The Gerente has held it for 40 days in the same role: now they approve (the new administrator does not).
    await idDb.query(`UPDATE "Cuenta" SET "CueRolDes" = now() - interval '40 days' WHERE "CueRolNom" = 'gerente'`);
    await idDb.query(`UPDATE "RolPermiso" SET "RolPrmCreEn" = now() - interval '40 days', "RolPrmActEn" = NULL WHERE "RolPrmRolNom" = 'gerente' AND "RolPrmPrmCod" = 'permisos.aprobar'`);
    afirmar('6B: con 30 días o más en el permiso y en su rol, el Gerente aprueba; el administrador recién creado ya no',
      (await solicitudes(G2.frasco)).find(x => x.id === solJ.id)?.puedoAprobar === true && (await solicitudes()).find(x => x.id === solJ.id)?.puedoAprobar === false);
    const campanaG = (await pedir(G2.frasco, '/api/notificaciones')).json.items;
    afirmar('6B: la campana de quien puede aprobar muestra las solicitudes (no se quitan) y los accesos nuevos que otros dieron a un rol',
      campanaG.some(i => i.id === `solicitud_permiso:${solJ.id}` && !i.descartable && /Julio Bodega pide/.test(i.detalle))
      && campanaG.some(i => i.tipo === 'acceso_nuevo' && i.descartable && /Contador/.test(i.titulo) && /Ver la pantalla de inicio/.test(i.detalle)), JSON.stringify(campanaG.filter(i => /solicitud|acceso/.test(i.tipo))));
    const rechazo = await pedir(G2.frasco, `/api/admin/solicitudes/${solC.id}/rechazar`, { method: 'POST', body: { motivo: 'El contador no aprueba permisos' } });
    afirmar('6B: rechazar una solicitud (con motivo): el rol no recibe el permiso', rechazo.status === 200 && rechazo.json.estado === 'rechazada'
      && !(await pedir(A.frasco, '/api/admin/permisos')).json.asignados.some(x => x.rol === 'contador' && x.permiso === 'permisos.aprobar'));
    const aprobada = await pedir(G2.frasco, `/api/admin/solicitudes/${solJ.id}/aprobar`, { method: 'POST' });
    afirmar('6B: aprobarla le da el permiso al rol, y rige en el siguiente ingreso', aprobada.status === 200 && (await asignadosJ()).split(',').includes('proveedores.ver')
      && (await permisosDe((await entrar(emailJefe)).frasco)).includes('proveedores.ver'), JSON.stringify(aprobada.json));
    afirmar('6B: una solicitud respondida no se vuelve a responder (409)', (await pedir(G2.frasco, `/api/admin/solicitudes/${solJ.id}/rechazar`, { method: 'POST', body: {} })).status === 409);
    const campanaJ = (await pedir(JB.frasco, '/api/notificaciones')).json.items;
    afirmar('6B: quien pidió ve la respuesta en la campana (y la puede quitar)', campanaJ.some(i => i.id === `solicitud_respondida:${solJ.id}` && i.descartable && /Aprobaron/.test(i.titulo))
      && (await pedir(JB.frasco, '/api/notificaciones/quitar', { method: 'POST', body: { id: `solicitud_respondida:${solJ.id}` } })).status === 200);
    // La campana nunca lleva a una pantalla que la persona no puede abrir: ahí el aviso queda sin enlace.
    // EN: The bell never links to a screen the person cannot open: there the notice has no link.
    const menuJ = (await pedir(JB.frasco, '/api/menu')).json, abreJ = new Set([...menuJ.arriba, ...menuJ.grupos.flatMap(g => g.pantallas)].map(x => x.ruta).concat('perfil'));
    afirmar('M3.3: la campana solo enlaza pantallas que la persona puede abrir (la respuesta a su solicitud, sin Roles, queda sin enlace)',
      campanaJ.every(i => !i.enlace || abreJ.has(/^#\/([a-z-]+)/.exec(i.enlace)?.[1]))
      && campanaJ.find(i => i.id === `solicitud_respondida:${solJ.id}`)?.enlace === (abreJ.has('roles') ? '#/roles?solicitudes=1' : null), JSON.stringify(campanaJ.map(i => i.enlace)));
    const otraSol = (await PERMJ({ rol: 'jefe_de_bodega', otorgar: ['categorias.ver'] })).json;
    const idOtra = (await solicitudes(JB.frasco)).find(x => x.permiso === 'categorias.ver' && x.estado === 'pendiente')?.id;
    afirmar('6B: solo quien pidió retira su solicitud (403 para otro; 200 para quien la pidió) y no se borra',
      otraSol.solicitados.join() === 'categorias.ver' && (await pedir(G2.frasco, `/api/admin/solicitudes/${idOtra}/retirar`, { method: 'POST' })).status === 403
      && (await pedir(JB.frasco, `/api/admin/solicitudes/${idOtra}/retirar`, { method: 'POST' })).json?.estado === 'retirada'
      && (await solicitudes()).find(x => x.id === idOtra)?.estado === 'retirada');
    const bit = (await idDb.query(`SELECT "BitSegTip" FROM "BitacoraSeguridad" WHERE "BitSegTip" LIKE 'permiso\\_%' AND "BitSegCreEn" > now() - interval '5 minutes'`)).rows.map(x => x.tipo ?? x.BitSegTip);
    afirmar('6B: cada paso queda en la bitácora (solicitado, aprobado, rechazado, retirado)', ['permiso_solicitado', 'permiso_aprobado', 'permiso_rechazado', 'permiso_retirado'].every(t => bit.includes(t)), bit.join());
    await idDb.query(`UPDATE "Cuenta" SET "CueRolDes" = now() WHERE "CueRolNom" IN ('administrador', 'gerente')`);
    await idDb.query(`UPDATE "RolPermiso" SET "RolPrmCreEn" = now() WHERE "RolPrmRolNom" = 'gerente' AND "RolPrmPrmCod" = 'permisos.aprobar'`);
    await PERM({ rol: 'jefe_de_bodega', quitar: ['roles.ver', 'roles.permisos', 'proveedores.ver'] });
    await PERM({ rol: 'contador', quitar: ['dashboard.ver', 'categorias.ver'] });
    afirmar('6A.1: el rol Externo solo agrupa: no se asigna a una cuenta (400)', (await pedir(A.frasco, '/api/admin/usuarios', { method: 'POST', body: { email: `test-ext-${sufijo}@vivero.test`, rol: 'externo', nombre: 'A', apellidos: 'B' } })).status === 400);
    afirmar('6A.1: renombrar un rol -> 200; el identificador no cambia', (await RL('PATCH', '/jefe_de_bodega', { etiqueta: 'Jefe de Almacén' })).json?.nombre === 'jefe_de_bodega');
    afirmar('6A.1: ...y la sesión muestra el nombre nuevo', (await pedir((await entrar(emailJefe)).frasco, '/api/me')).json?.rolNombre === 'Jefe de Almacén');
    const conCuentas = await RL('PATCH', '/jefe_de_bodega', { activo: false });
    afirmar('6A.1: no se desactiva un rol con cuentas activas (409, dice cuántas)', conCuentas.status === 409 && /una cuenta activa/.test(conCuentas.json?.error), conCuentas.json?.error);
    const rolDesde = async () => (await idDb.query('SELECT "CueRolDes" FROM "Cuenta" WHERE "CueId" = $1', [cuentaJefe.json.id])).rows[0];
    await idDb.query(`UPDATE "Cuenta" SET "CueRolDes" = now() - interval '40 days' WHERE "CueId" = $1`, [cuentaJefe.json.id]);
    await pedir(A.frasco, `/api/admin/usuarios/${cuentaJefe.json.id}`, { method: 'PATCH', body: { rol: 'empleado' } });
    afirmar('6B: cambiar el rol de una cuenta reinicia desde cuándo tiene su rol (cuenta para poder aprobar permisos)', await (async () => { const f = await rolDesde(); return Date.now() - new Date(f.rol_desde ?? f.CueRolDes).getTime() < 60000; })());
    afirmar('6A.1: no se desactiva un rol con hijos activos (409)', (await RL('PATCH', '/jefe_de_bodega', { activo: false })).status === 409);
    afirmar('6A.1: un rol sin cuentas ni hijos se desactiva (200)', (await RL('PATCH', '/auxiliar_de_bodega', { activo: false })).status === 200 && (await RL('PATCH', '/jefe_de_bodega', { activo: false })).json?.activo === false);
    afirmar('6A.1: un rol desactivado no se asigna (400)', (await pedir(A.frasco, `/api/admin/usuarios/${cuentaJefe.json.id}`, { method: 'PATCH', body: { rol: 'jefe_de_bodega' } })).status === 400);
    afirmar('6A.1: no se reactiva un hijo con el padre desactivado (409)', (await RL('PATCH', '/auxiliar_de_bodega', { activo: true })).status === 409);
    afirmar('6A.1: un rol desactivado sigue existiendo y se reactiva (nada se borra)', (await RL('GET', '')).json.some(r => r.nombre === 'jefe_de_bodega' && !r.activo) && (await RL('PATCH', '/jefe_de_bodega', { activo: true })).json?.activo === true);
    const tiposRol = (await idDb.query(`SELECT DISTINCT "BitSegTip" FROM "BitacoraSeguridad" WHERE "BitSegTip" LIKE 'rol_%'`)).rows.map(x => x.tipo);
    afirmar('6A.1: la bitácora guarda la creación, los cambios, la desactivación y la reactivación de roles', ['rol_creado', 'rol_modificado', 'rol_desactivado', 'rol_activado'].every(t => tiposRol.includes(t)), JSON.stringify(tiposRol));
    afirmar('6A.1: la app no puede borrar roles ni asignaciones, ni cambiar el catálogo de permisos (permisos de la base)',
      !(await comoApp(cfg.identidad, cfg.identidad.database, `DELETE FROM "Rol" WHERE "RolNom" = 'auxiliar_de_bodega'`)).ok
      && !(await comoApp(cfg.identidad, cfg.identidad.database, `DELETE FROM "RolPermiso" WHERE "RolPrmRolNom" = 'jefe_de_bodega'`)).ok
      && !(await comoApp(cfg.identidad, cfg.identidad.database, `UPDATE "Permiso" SET "PrmAlc" = 'ambos'`)).ok
      && !(await comoApp(cfg.identidad, cfg.identidad.database, `UPDATE "Rol" SET "RolNom" = 'otro' WHERE "RolNom" = 'auxiliar_de_bodega'`)).ok);
    await RL('PATCH', '/contador', { activo: false }); await RL('PATCH', '/subgerente', { activo: false });
    await pedir(A.frasco, `/api/admin/usuarios/${cuentaJefe.json.id}`, { method: 'PATCH', body: { activo: false } });
    const unaCatP = (await pedir(A.frasco, '/api/categorias')).json[0].id;
    const unPrvP = (await pedir(A.frasco, '/api/proveedores')).json[0].id;
    afirmar('5B.11: el proveedor no crea productos (403), ni siquiera de otra categoría', (await pedir(P3.frasco, '/api/productos', { method: 'POST', body: { nombre: 'Producto del proveedor', categoria_id: unaCatP, proveedores: [{ proveedor_id: unPrvP }], precio_base: 1000, pct_ganancia: 20, pct_iva: 19, stock: 1, stock_minimo: 1 } })).status === 403);
    afirmar('5B.11: ...no crea categorías (403) ni cambia las categorías de un proveedor (403)', (await pedir(P3.frasco, '/api/categorias', { method: 'POST', body: { nombre: 'Categoría del proveedor' } })).status === 403
      && (await pedir(P3.frasco, `/api/proveedores/${unPrvP}`, { method: 'PUT', body: { categorias: [unaCatP] } })).status === 403);
    const miCat = await pedir(P3.frasco, '/api/mi-proveedor', { method: 'PUT', body: { categorias: [unaCatP] } });
    afirmar('5B.11: ...y desde «Mi empresa» tampoco cambia sus categorías (400)', miCat.status === 400 && /categorias/.test(miCat.json?.error), miCat.json?.error);
    // Limpieza de la prueba. | EN: Test cleanup.
    await idDb.query(`DELETE FROM "RolPermiso" WHERE "RolPrmRolNom" = 'proveedor' AND "RolPrmPrmCod" IN ('inventario.ver', 'inventario.editar', 'categorias.total', 'proveedores.editar')`);

    console.log('\n── Gestión de productos ──');
    const P_ = (frasco, metodo, ruta, body) => pedir(frasco, `/api/productos${ruta}`, { method: metodo, body });
    afirmar('sin sesión no se crean productos (401)', (await P_(null, 'POST', '', {})).status === 401);
    afirmar('empleado NO crea, edita, ni activa productos (403)', (await P_(E.frasco, 'POST', '', {})).status === 403 && (await P_(E.frasco, 'PUT', '/1', {})).status === 403 && (await P_(E.frasco, 'PATCH', '/1/activo', { activo: false })).status === 403);
    afirmar('empleado NO ve las opciones del formulario (403)', (await P_(E.frasco, 'GET', '/opciones')).status === 403);
    afirmar('proveedor NO toca el inventario (403)', (await P_(P.frasco, 'POST', '', {})).status === 403);
    const op = (await P_(G2.frasco, 'GET', '/opciones')).json;
    afirmar('el gerente recibe categorías, proveedores activos y los valores por defecto de Parámetros', op.categorias.length === 6 && op.proveedores.length === 20 && op.defaults.iva === 19 && op.defaults.stock_minimo === 5, JSON.stringify(op.defaults));
    const vistaE = (await P_(E.frasco, 'GET', '')).json[0], vistaG = (await P_(G2.frasco, 'GET', '')).json[0];
    afirmar('quien solo consulta NO ve costos ni márgenes; quien edita sí', !('precio_base' in vistaE) && !('pct_ganancia' in vistaE) && 'precio_base' in vistaG && 'activo' in vistaG);

    const prov0 = op.proveedores[0];
    const prodBase = { nombre: 'Prueba Helecho', descripcion: 'Planta de sombra', categoria_id: prov0.categoria_id, proveedores: [{ proveedor_id: prov0.id }], precio_base: 10000, pct_ganancia: 30, pct_iva: 19, stock: 3, stock_minimo: 5 };
    const malo = async (cambios, etiqueta) => afirmar(`validación: ${etiqueta} -> 400`, (await P_(G2.frasco, 'POST', '', { ...prodBase, ...cambios })).status === 400);
    await malo({ nombre: '' }, 'nombre vacío'); await malo({ nombre: 'A' }, 'nombre de 1 letra'); await malo({ nombre: 'x'.repeat(121) }, 'nombre de 121 letras');
    await malo({ descripcion: 'x'.repeat(501) }, 'descripción de 501 letras');
    await malo({ categoria_id: 9999 }, 'categoría inexistente'); await malo({ proveedores: [{ proveedor_id: 9999 }] }, 'proveedor inexistente');
    await malo({ proveedor_id: prov0.id }, '5B.15: el campo viejo proveedor_id ya no se acepta'); await malo({ proveedores: [{ proveedor_id: prov0.id }, { proveedor_id: prov0.id }] }, '5B.15: proveedor repetido');
    await malo({ proveedores: { proveedor_id: prov0.id } }, '5B.15: proveedores que no son una lista'); await malo({ proveedores: [{ proveedor_id: prov0.id, precio: 5 }] }, '5B.15: campo desconocido en un proveedor');
    await malo({ precio_base: -1 }, 'costo negativo'); await malo({ precio_base: 10.5 }, 'costo con decimales'); await malo({ precio_base: '10000' }, 'costo como texto'); await malo({ precio_base: 100000001 }, 'costo desmedido');
    await malo({ pct_ganancia: 1001 }, 'ganancia sobre 1000'); await malo({ pct_ganancia: -5 }, 'ganancia negativa'); await malo({ pct_ganancia: 10.123 }, 'ganancia con 3 decimales');
    await malo({ pct_iva: 101 }, 'IVA sobre 100'); await malo({ stock: -1 }, 'stock negativo'); await malo({ stock: 1.5 }, 'stock decimal'); await malo({ stock_minimo: -2 }, 'stock mínimo negativo');
    await malo({ precio_venta: 15000.5 }, 'precio de venta con decimales'); await malo({ precio_venta: 0 }, 'precio de venta en 0'); await malo({ precio_venta: '15000' }, 'precio de venta como texto');
    const bajoCosto = await P_(G2.frasco, 'POST', '', { ...prodBase, precio_venta: 11000 });
    afirmar('validación: un precio que no cubre el costo con IVA (10.000 + 19 % = 11.900) -> 400', bajoCosto.status === 400 && /11\.900/.test(bajoCosto.json?.error || ''), bajoCosto.json?.error);
    afirmar('validación: campos desconocidos se rechazan', (await P_(G2.frasco, 'POST', '', { ...prodBase, activo: false })).status === 400);
    const faltante = { ...prodBase }; delete faltante.stock;
    afirmar('validación: faltar un campo obligatorio -> 400', (await P_(G2.frasco, 'POST', '', faltante)).status === 400);
    const provId = prov0.id;
    await ngDb.query('UPDATE "Proveedor" SET "PrvAct" = false WHERE "PrvId" = $1', [provId]);
    const conInactivo = await P_(G2.frasco, 'POST', '', { ...prodBase, nombre: 'Prueba Con Inactivo' });
    await ngDb.query('UPDATE "Proveedor" SET "PrvAct" = true WHERE "PrvId" = $1', [provId]);
    afirmar('5B.12: un proveedor inactivo sí se puede elegir en el inventario (solo no recibe pedidos)', conInactivo.status === 201, conInactivo.json?.error);
    // No debe contar en las pruebas de catálogo y alertas que siguen.
    // EN: Must not count in the following catalog and alert tests.
    if (conInactivo.json?.id) {
      await ngDb.query('DELETE FROM "Abastecimiento" WHERE "AbaProId" = $1', [conInactivo.json.id]);
      await ngDb.query('DELETE FROM "Producto" WHERE "ProId" = $1', [conInactivo.json.id]);
    }

    const bajosAntes = (await pedir(G2.frasco, '/api/dashboard')).json.kpis.bajoStock;
    const nuevoP = await P_(G2.frasco, 'POST', '', prodBase);
    afirmar('crear sin precio -> 201 con el SUGERIDO del servidor (10.000 × 1,30 × 1,19 = 15.470 -> al mil: 15.000)', nuevoP.status === 201 && nuevoP.json.precio_venta === 15000 && nuevoP.json.pct_ganancia === 30, nuevoP.json?.precio_venta);
    const pid = nuevoP.json?.id;
    afirmar('un producto nuevo recibe la imagen de su categoría (por su dirección fija; para el catálogo, mientras no tenga foto)', nuevoP.json?.imagen_url === `/api/catalogo/categorias/${prodBase.categoria_id}/imagen`, nuevoP.json?.imagen_url);
    afirmar('el producto nuevo aparece en el inventario y en el catálogo público como "pocas unidades"', (await P_(G2.frasco, 'GET', '')).json.some(p => p.id === pid) && (await pedir(null, '/api/catalogo')).json.some(p => p.nombre === 'Prueba Helecho' && p.disponibilidad === 'pocas'));
    afirmar('la alerta de stock bajo lo cuenta (+1)', (await pedir(G2.frasco, '/api/dashboard')).json.kpis.bajoStock === bajosAntes + 1);
    afirmar('queda registrado quién lo creó y la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'producto_creado' AND "AudEntId" = $1`, [pid])).rowCount === 1);

    // Alias y transporte: el precio sugerido se calcula sobre el costo total (unitario + transporte).
    // EN: Alias and transport: the suggested price uses total cost (unit + transport).
    const conTransp = await P_(G2.frasco, 'POST', '', { ...prodBase, nombre: 'Prueba Transporte', alias: 'Prueba 1A', precio_base: 9000, costo_transporte: 1000 });
    afirmar('alias y transporte: (9.000 + 1.000) × 1,30 × 1,19 = 15.470 -> sugerido 15.000', conTransp.status === 201 && conTransp.json.precio_venta === 15000 && conTransp.json.costo_transporte === 1000 && conTransp.json.alias === 'Prueba 1A', JSON.stringify(conTransp.json?.precio_venta));
    afirmar('precio a mano: la ganancia se calcula sobre el costo total (18.000 / (10.000 × 1,19) = 51,26 %)', (await P_(G2.frasco, 'PUT', `/${conTransp.json.id}`, { ...prodBase, nombre: 'Prueba Transporte', alias: 'Prueba 1A', precio_base: 9000, costo_transporte: 1000, precio_venta: 18000 })).json?.pct_ganancia === 51.26);
    afirmar('transporte negativo -> 400; alias de 1 letra -> 400', (await P_(G2.frasco, 'POST', '', { ...prodBase, costo_transporte: -5 })).status === 400 && (await P_(G2.frasco, 'POST', '', { ...prodBase, alias: 'X' })).status === 400);
    await P_(G2.frasco, 'PATCH', `/${conTransp.json.id}/activo`, { activo: false });
    afirmar('nueva categoría Soportes con sus características (material, forma, medida, color)', (await pedir(E.frasco, '/api/categorias')).json.some(c => c.nombre === 'Soportes' && c.caracteristicas.length === 4 && c.imagen_url));
    const edicion = await P_(G2.frasco, 'PUT', `/${pid}`, { ...prodBase, precio_base: 20000, stock: 50 });
    afirmar('editar: el sugerido se recalcula (20.000 × 1,30 × 1,19 = 30.940 -> 31.000)', edicion.status === 200 && edicion.json.precio_venta === 31000 && edicion.json.stock === 50);
    const aud = (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'producto_modificado' AND "AudEntId" = $1`, [pid])).rows;
    afirmar('la auditoría guarda cada campo cambiado como [antes, después]', aud.length === 1 && JSON.parse(aud[0].detalle).precio_base[0] === 10000 && JSON.parse(aud[0].detalle).precio_base[1] === 20000 && JSON.parse(aud[0].detalle).stock[1] === 50);
    await P_(G2.frasco, 'PUT', `/${pid}`, { ...prodBase, precio_base: 20000, stock: 50 });
    afirmar('guardar sin cambios NO ensucia la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'producto_modificado' AND "AudEntId" = $1`, [pid])).rowCount === 1);
    afirmar('la alerta baja cuando se repone el stock (stock 50 > mínimo 5)', (await pedir(G2.frasco, '/api/dashboard')).json.kpis.bajoStock === bajosAntes);
    const aMano = await P_(G2.frasco, 'PUT', `/${pid}`, { ...prodBase, precio_base: 20000, stock: 50, precio_venta: 36000 });
    afirmar('precio elegido a mano: se respeta y la ganancia se recalcula (36.000 / (20.000 × 1,19) = 51,26 %)', aMano.status === 200 && aMano.json.precio_venta === 36000 && aMano.json.pct_ganancia === 51.26, `${aMano.json?.precio_venta} ${aMano.json?.pct_ganancia}`);
    const chico = await P_(G2.frasco, 'PUT', `/${pid}`, { ...prodBase, precio_base: 5000, stock: 50 });
    afirmar('menos de $10.000 se redondea a la centena (5.000 × 1,30 × 1,19 = 7.735 -> 7.700)', chico.status === 200 && chico.json.precio_venta === 7700);
    // La pantalla siempre envía el precio: si es el sugerido de esa ganancia, la ganancia no se mueve.
    // EN: The screen always sends the price: if it is the suggested one for that margin, the margin stays.
    const base20 = await P_(G2.frasco, 'PUT', `/${pid}`, { ...prodBase, precio_base: 14590, pct_ganancia: 20, stock: 50 });
    const otraVez = await P_(G2.frasco, 'PUT', `/${pid}`, { ...prodBase, precio_base: 14590, pct_ganancia: 20, precio_venta: base20.json.precio_venta, stock: 51 });
    const audUlt = (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'producto_modificado' AND "AudEntId" = $1 ORDER BY "AudId" DESC LIMIT 1`, [pid])).rows[0];
    afirmar('guardar con el precio sugerido no cambia la ganancia (20 % sigue en 20 %) ni la pone en la auditoría', base20.json.pct_ganancia === 20
      && otraVez.status === 200 && otraVez.json.pct_ganancia === 20 && !('pct_ganancia' in JSON.parse(audUlt.detalle)), `${otraVez.json?.pct_ganancia} ${audUlt?.detalle}`);
    await P_(G2.frasco, 'PUT', `/${pid}`, { ...prodBase, precio_base: 20000, stock: 50 });
    afirmar('editar un producto que no existe -> 404', (await P_(G2.frasco, 'PUT', '/999999', prodBase)).status === 404 && (await P_(G2.frasco, 'PUT', '/abc', prodBase)).status === 404);

    const desactivado = await P_(G2.frasco, 'PATCH', `/${pid}/activo`, { activo: false });
    afirmar('desactivar: deja de verse en el catálogo y en el inventario normal', desactivado.status === 200 && desactivado.json.activo === false
      && !(await pedir(null, '/api/catalogo')).json.some(p => p.nombre === 'Prueba Helecho') && !(await P_(G2.frasco, 'GET', '')).json.some(p => p.id === pid));
    afirmar('...pero quien edita lo ve con "mostrar inactivos"; quien consulta, no', (await P_(G2.frasco, 'GET', '?inactivos=1')).json.some(p => p.id === pid && p.activo === false) && !(await P_(E.frasco, 'GET', '?inactivos=1')).json.some(p => p.id === pid));
    afirmar('activar de nuevo lo devuelve al catálogo', (await P_(G2.frasco, 'PATCH', `/${pid}/activo`, { activo: true })).status === 200 && (await pedir(null, '/api/catalogo')).json.some(p => p.nombre === 'Prueba Helecho'));
    // El producto de prueba no debe contar en lo que sigue. | EN: The test product must not count in what follows.
    await P_(G2.frasco, 'PATCH', `/${pid}/activo`, { activo: false });
    afirmar('activar sin indicar el estado -> 400', (await P_(G2.frasco, 'PATCH', `/${pid}/activo`, {})).status === 400);
    afirmar('la base rechaza un IVA o una ganancia fuera de rango aunque se salte la API',
      !(await comoApp(cfg.negocio, cfg.negocio.database, `INSERT INTO "Producto"("ProNom", "ProPreBas", "ProPreVen", "ProPctIva") VALUES ('x', 1, 1, 150)`)).ok
      && !(await comoApp(cfg.negocio, cfg.negocio.database, `INSERT INTO "Producto"("ProNom", "ProPreBas", "ProPreVen", "ProPctGan") VALUES ('x', 1, 1, 5000)`)).ok);
    const pf = await import(pathToFileURL(path.join(RAIZ, 'public/js/prices.js')).href), pb = require('../shared/prices');
    let iguales = true; for (let i = 0; i < 500; i++) { const a = Math.floor(Math.random() * 5e6), g = Math.round(Math.random() * 100000) / 100, v = Math.round(Math.random() * 10000) / 100, pv = 1 + Math.floor(Math.random() * 5e7);
      if (pf.calcularPrecioVenta(a, g, v) !== pb.calcularPrecioVenta(a, g, v) || pf.precioSugerido(a, g, v) !== pb.precioSugerido(a, g, v) || pf.gananciaDesdePrecio(pv, a, v) !== pb.gananciaDesdePrecio(pv, a, v)) iguales = false; }
    afirmar('las fórmulas del formulario (navegador) y del servidor dan siempre lo mismo (500 casos)', iguales);
    const R = pb.redondearPrecio;
    afirmar('redondeo: 9.949 -> 9.900, 9.950 -> 10.000, 10.499 -> 10.000, 10.500 -> 11.000, 30 -> 100, 0 -> 0', R(9949) === 9900 && R(9950) === 10000 && R(10499) === 10000 && R(10500) === 11000 && R(30) === 100 && R(0) === 0);

    console.log('\n── Categorías y características (4C) ──');
    const C_ = (frasco, metodo, ruta, body) => pedir(frasco, `/api/categorias${ruta}`, { method: metodo, body });
    const catsE = await C_(E.frasco, 'GET', '');
    const catPub = await pedir(null, '/api/catalogo/categorias');
    afirmar('el catálogo público lista las categorías activas, incluida Canastas aunque aún no tenga productos', catPub.status === 200 && catPub.json.some(c => c.nombre === 'Canastas' && c.productos === 0 && c.imagen_url) && !catPub.json.some(c => 'id' in c));
    afirmar('quien ve el inventario lista las categorías, incluida Canastas aunque no tenga productos', catsE.status === 200 && catsE.json.some(c => c.nombre === 'Canastas' && c.productos === 0 && c.caracteristicas.length === 6));
    afirmar('empleado y proveedor NO crean categorías (403)', (await C_(E.frasco, 'POST', '', { nombre: 'Prueba X' })).status === 403 && (await C_(P.frasco, 'GET', '')).status === 403);
    const nc = await C_(G2.frasco, 'POST', '', { nombre: 'Prueba Semillas', descripcion: 'Sobres de semillas' });
    afirmar('el gerente crea una categoría -> 201 y queda en la auditoría', nc.status === 201 && nc.json.activo && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'categoria_creada' AND "AudEntId" = $1`, [nc.json.id])).rowCount === 1);
    afirmar('no se repite el nombre de una categoría (409, sin importar mayúsculas)', (await C_(G2.frasco, 'POST', '', { nombre: 'PRUEBA semillas' })).status === 409);
    afirmar('característica de lista con una sola opción -> 400; tipo inválido -> 400', (await C_(G2.frasco, 'POST', `/${nc.json.id}/caracteristicas`, { nombre: 'Prueba Color', tipo: 'opciones', opciones: ['Rojo'] })).status === 400
      && (await C_(G2.frasco, 'POST', `/${nc.json.id}/caracteristicas`, { nombre: 'Prueba Raro', tipo: 'fecha' })).status === 400);
    const catProd = (await ngDb.query('SELECT "ProCatId" FROM "Producto" WHERE "ProId" = $1', [pid])).rows[0].categoria_id;
    // La unidad se elige de la tabla Unidades de medida (por id). | EN: The unit is picked from the table (by id).
    const uniCm = (await ngDb.query(`SELECT "UniMedId" FROM "UnidadMedida" WHERE "UniMedAbr" = 'cm'`)).rows[0]?.id;
    afirmar('6C.1: la migración pasó «cm» de las características a la tabla («Centímetro») y ya no hay unidad escrita a mano',
      !!uniCm && (await ngDb.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'Caracteristica' AND column_name = 'CarUni'`)).rowCount === 0
      && (await ngDb.query(`SELECT 1 FROM "UnidadMedida" WHERE "UniMedId" = $1 AND "UniMedNom" = 'Centímetro'`, [uniCm])).rowCount === 1);
    const unidadesCat = await C_(G2.frasco, 'GET', '/unidades');
    afirmar('6C.1: el formulario de características trae la lista de unidades; el empleado no (403)', unidadesCat.status === 200 && unidadesCat.json.some(u => u.id === uniCm && u.abreviatura === 'cm')
      && (await C_(E.frasco, 'GET', '/unidades')).status === 403);
    afirmar('6C.1: unidad escrita a mano o que no existe -> 400', (await C_(G2.frasco, 'POST', `/${catProd}/caracteristicas`, { nombre: 'Prueba Ancho', tipo: 'numero', unidad: 'cm' })).status === 400
      && (await C_(G2.frasco, 'POST', `/${catProd}/caracteristicas`, { nombre: 'Prueba Ancho', tipo: 'numero', unidad_id: 999999 })).status === 400);
    const ka = await C_(G2.frasco, 'POST', `/${catProd}/caracteristicas`, { nombre: 'Prueba Altura', tipo: 'numero', unidad_id: uniCm });
    const kb = await C_(G2.frasco, 'POST', `/${catProd}/caracteristicas`, { nombre: 'Prueba Luz', tipo: 'opciones', opciones: ['Sol', 'Sombra'], publico: false });
    const kAlt = ka.json?.caracteristicas.find(k => k.nombre === 'Prueba Altura'), kLuz = kb.json?.caracteristicas.find(k => k.nombre === 'Prueba Luz');
    afirmar('agregar características (número con unidad y lista interna) -> 201', ka.status === 201 && kb.status === 201 && kAlt?.unidad === 'cm' && kAlt?.unidad_id === uniCm && kLuz?.publico === false);
    const conCar = body => P_(G2.frasco, 'PUT', `/${pid}`, { ...prodBase, precio_base: 20000, stock: 50, ...body });
    afirmar('valor inválido en una característica -> 400 (opción que no existe, número negativo, característica de otra categoría)',
      (await conCar({ caracteristicas: { [kLuz.id]: 'Lluvia' } })).status === 400 && (await conCar({ caracteristicas: { [kAlt.id]: -3 } })).status === 400
      && (await conCar({ caracteristicas: { 999999: 'x' } })).status === 400);
    const gc = await conCar({ caracteristicas: { [kAlt.id]: 45.5, [kLuz.id]: 'Sombra' } });
    const leidas = (await P_(E.frasco, 'GET', `/${pid}/caracteristicas`)).json;
    afirmar('guardar el producto con sus características -> 200; se leen con su valor', gc.status === 200 && leidas.find(k => k.id === kAlt.id)?.valor === '45.5' && leidas.find(k => k.id === kLuz.id)?.valor === 'Sombra', JSON.stringify(leidas));
    afirmar('la auditoría del producto registra las características [antes, después]', (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'producto_modificado' AND "AudEntId" = $1 ORDER BY "AudId" DESC LIMIT 1`, [pid])).rows[0]?.detalle.includes('"Prueba Altura":[null,"45.5"]'));
    afirmar('no se cambia el tipo de una característica con valores (409) ni se quita una opción en uso (409)',
      (await C_(G2.frasco, 'PUT', `/caracteristicas/${kAlt.id}`, { tipo: 'texto' })).status === 409 && (await C_(G2.frasco, 'PUT', `/caracteristicas/${kLuz.id}`, { opciones: ['Sol', 'Media sombra'] })).status === 409);
    await P_(G2.frasco, 'PATCH', `/${pid}/activo`, { activo: true });
    const pubCar = (await pedir(null, `/api/catalogo/${pid}`)).json?.caracteristicas || [];
    afirmar('el catálogo público muestra solo las características públicas', pubCar.some(k => k.nombre === 'Prueba Altura') && !pubCar.some(k => k.nombre === 'Prueba Luz'));
    await P_(G2.frasco, 'PATCH', `/${pid}/activo`, { activo: false });
    afirmar('quitar el valor (vacío) lo borra', (await conCar({ caracteristicas: { [kAlt.id]: null } })).status === 200 && !(await P_(G2.frasco, 'GET', `/${pid}/caracteristicas`)).json.some(k => k.id === kAlt.id));
    const catCanastas = catsE.json.find(c => c.nombre === 'Canastas');
    afirmar('no se desactiva una categoría con productos o proveedores activos (409)', (await C_(G2.frasco, 'PUT', `/${catProd}`, { activo: false })).status === 409);
    afirmar('desactivar una categoría vacía -> 200; ya no sale en la lista normal', (await C_(G2.frasco, 'PUT', `/${nc.json.id}`, { activo: false })).json?.activo === false
      && !(await C_(G2.frasco, 'GET', '')).json.some(c => c.id === nc.json.id) && (await C_(G2.frasco, 'GET', '?todas=1')).json.some(c => c.id === nc.json.id));
    afirmar('no se crea un producto en una categoría inactiva (400)', (await P_(G2.frasco, 'POST', '', { ...prodBase, nombre: 'Prueba Inactiva', categoria_id: nc.json.id })).status === 400 && !!catCanastas);
    console.log('\n── Código del navegador ──');
    // Revisa cada archivo de public/js COMO MÓDULO (así lo carga el navegador); node --check solo no lo ve.
    // EN: Checks each public/js file AS A MODULE (as the browser loads it); plain node --check misses it.
    const os = require('os'), { spawnSync } = require('child_process');
    const tmpMod = fs.mkdtempSync(path.join(os.tmpdir(), 'srm-mod-')), conError = [];
    const archivosJs = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? archivosJs(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []);
    for (const a of archivosJs(path.join(RAIZ, 'public', 'js'))) {
      const copia = path.join(tmpMod, path.basename(a, '.js') + '.mjs');
      fs.copyFileSync(a, copia);
      const r = spawnSync(process.execPath, ['--check', copia], { encoding: 'utf8' });
      if (r.status !== 0) conError.push(`${path.relative(RAIZ, a)}: ${(r.stderr.split('\n').find(l => /Error/.test(l)) || '').trim()}`);
    }
    fs.rmSync(tmpMod, { recursive: true, force: true });
    afirmar('todos los archivos del navegador tienen sintaxis válida como módulo', !conError.length, conError.join(' | '));
    const scriptsMal = archivosJs(path.join(RAIZ, 'scripts')).map(s => [s, spawnSync(process.execPath, ['--check', s], { encoding: 'utf8' })]).filter(([, r]) => r.status !== 0).map(([s]) => path.relative(RAIZ, s));
    afirmar('todos los scripts de mantenimiento tienen sintaxis válida', !scriptsMal.length, scriptsMal.join(' | '));
    // Las revisiones de arriba bloquean el proceso varios segundos: el servidor alcanza a cerrar las conexiones
    // inactivas. Una pausa corta deja que se registren como cerradas, para no reutilizar una ya cortada (ECONNRESET en
    // equipos lentos).
    await pausa(200);
    console.log('\n── Fuerza bruta (límite guardado en la base de datos) ──');
    await pedir(A.frasco, '/api/admin/usuarios', { method: 'POST', body: { email: emailBloqueo, rol: 'proveedor', nombre: 'Bloqueo', apellidos: 'Prueba' } });
    const codigos = []; for (let i = 0; i < 6; i++) codigos.push((await entrar(emailBloqueo, 'mala-clave')).status);
    afirmar('el 6.º intento fallido queda bloqueado (429)', codigos.join() === '401,401,401,401,401,429', codigos.join());
    afirmar('el bloqueo queda registrado en la base de datos', (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'bloqueo' AND lower("BitSegEmaInt") = $1`, [emailBloqueo])).rowCount >= 1);
    // Desbloqueo por el administrador (sin esperar los 15 minutos y sin borrar el historial).
    // EN: Unlock by the admin (no 15-minute wait, history kept).
    {
      const cuentaB = async () => (await pedir(A.frasco, '/api/admin/usuarios')).json.find(u => u.email === emailBloqueo);
      const ub = await cuentaB(), hasta = ub && new Date(ub.bloqueadaHasta).getTime();
      afirmar('la lista de usuarios muestra la cuenta bloqueada y hasta cuándo (~15 min)', hasta > Date.now() + 14 * 60e3 && hasta <= Date.now() + 15 * 60e3 + 5e3, ub?.bloqueadaHasta);
      afirmar('las cuentas sin fallos no aparecen bloqueadas', (await pedir(A.frasco, '/api/admin/usuarios')).json.filter(u => u.bloqueadaHasta).length === 1);
      afirmar('el empleado NO desbloquea (403)', (await pedir(E.frasco, `/api/admin/usuarios/${ub.id}/desbloquear`, { method: 'POST' })).status === 403);
      const fallosAntes = (await idDb.query(`SELECT count(*)::int n FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'login_fallido' AND lower("BitSegEmaInt") = $1`, [emailBloqueo])).rows[0].n;
      const des = await pedir(A.frasco, `/api/admin/usuarios/${ub.id}/desbloquear`, { method: 'POST' });
      afirmar('el administrador desbloquea -> 200 y la cuenta ya no figura bloqueada', des.status === 200 && !(await cuentaB()).bloqueadaHasta, JSON.stringify(des.json));
      afirmar('desbloquear una cuenta que no está bloqueada -> 409', (await pedir(A.frasco, `/api/admin/usuarios/${ub.id}/desbloquear`, { method: 'POST' })).status === 409);
      afirmar('...después del desbloqueo vuelve a poder intentar (401, no 429)', (await entrar(emailBloqueo, 'mala-clave')).status === 401);
      afirmar('el desbloqueo no borra los fallos y queda en la bitácora con quién lo hizo',
        (await idDb.query(`SELECT count(*)::int n FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'login_fallido' AND lower("BitSegEmaInt") = $1`, [emailBloqueo])).rows[0].n === fallosAntes + 1
        && (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'desbloqueo' AND lower("BitSegEmaInt") = $1 AND "BitSegActCueId" IS NOT NULL`, [emailBloqueo])).rowCount === 1);
      afirmar('...y en la auditoría del negocio', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'cuenta_desbloqueada' AND "AudDet" = $1`, [emailBloqueo])).rowCount === 1);
      for (let i = 0; i < 4; i++) await entrar(emailBloqueo, 'mala-clave');
      afirmar('tras el desbloqueo, 5 fallos nuevos lo bloquean otra vez', (await entrar(emailBloqueo, 'mala-clave')).status === 429);
      afirmar('desbloquear un id inválido -> 400 / inexistente -> 404',
        (await pedir(A.frasco, '/api/admin/usuarios/no-es-id/desbloquear', { method: 'POST' })).status === 400
        && (await pedir(A.frasco, '/api/admin/usuarios/00000000-0000-4000-8000-000000000000/desbloquear', { method: 'POST' })).status === 404);
    }
    // Correo de avisos: se configura desde la pantalla Correo con la contraseña propia; antes de guardar se prueba
    // la conexión (aquí, contra un servidor falso local). La clave queda cifrada en la base y nunca vuelve.
    // EN: Notice email: set up from the Mail screen with the user's own password; the connection is tested
    // first (here, against a fake local server). The password is stored encrypted and never comes back.
    {
      const ruta = '/api/admin/correo', put = body => pedir(A.frasco, ruta, { method: 'PUT', body });
      const c = await pedir(A.frasco, ruta);
      afirmar('6C: el administrador ve el estado del correo (sin configurar, sin clave)', c.status === 200 && c.json.configurado === false && c.json.claveGuardada === false && !('clave' in c.json), JSON.stringify(c.json));
      afirmar('6C: el gerente NO ve, ni cambia, ni prueba el correo (403)',
        [await pedir(G2.frasco, ruta), await pedir(G2.frasco, ruta, { method: 'PUT', body: {} }), await pedir(G2.frasco, `${ruta}/prueba`, { method: 'POST', body: {} })].every(x => x.status === 403));
      afirmar('prueba con destino inválido -> 400', (await pedir(A.frasco, `${ruta}/prueba`, { method: 'POST', body: { para: 'no-es-correo' } })).status === 400);
      afirmar('M3.6: el correo de prueba dice que se envió desde la pantalla Correo (no «Parámetros → Correo»)',
        /desde la pantalla Correo/.test(fs.readFileSync(path.join(__dirname, '..', 'identity', 'lib', 'notices.js'), 'utf8'))
        && !fs.readFileSync(path.join(__dirname, '..', 'identity', 'lib', 'notices.js'), 'utf8').includes('Parámetros → Correo'));
      afirmar('6C: sin configurar, el mensaje lleva a la pantalla Correo (ya no al .env)', /pantalla Correo/.test(require('../shared/mail').explicar({ estado: 'no_configurado' })));
      const srv = await servidorSmtpFalso({ clave: 'clave-app-buena' });
      try {
        const datos = { servidor: 'localhost', puerto: srv.puerto, usuario: 'avisos@vivero.test', remitente: 'Vivero Pruebas <avisos@vivero.test>' };
        afirmar('6C: datos mal escritos -> 400 con el campo que falló (sin pedir la contraseña todavía)',
          (await put({ ...datos, servidor: 'no válido', clave: 'x', contrasena: CLAVE })).json?.campo === 'servidor'
          && (await put({ ...datos, puerto: 70000, clave: 'x', contrasena: CLAVE })).json?.campo === 'puerto'
          && (await put({ ...datos, usuario: '', clave: 'x', contrasena: CLAVE })).json?.campo === 'usuario'
          && (await put({ ...datos, remitente: 'sin correo', clave: 'x', contrasena: CLAVE })).json?.campo === 'remitente'
          && (await put({ ...datos, contrasena: CLAVE })).json?.campo === 'clave');
        const mala = await put({ ...datos, clave: 'clave-app-buena', contrasena: 'no-es-mi-clave' });
        afirmar('6C: con una contraseña equivocada no se guarda (400) y queda en la bitácora', mala.status === 400 && mala.json.campo === 'contrasena'
          && (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'correo_config_rechazada' AND "BitSegDet" = 'contraseña incorrecta'`)).rowCount === 1, JSON.stringify(mala.json));
        afirmar('6C: enseguida otro intento -> 429 (evita adivinar la contraseña)', (await put({ ...datos, clave: 'clave-app-buena', contrasena: CLAVE })).status === 429);
        await pausa(5100);
        const rechazada = await put({ ...datos, clave: 'clave-app-mala', contrasena: CLAVE });
        afirmar('6C: si el servidor rechaza la clave, no se guarda nada y se explica', rechazada.status === 400 && rechazada.json.campo === 'prueba'
          && /No se guardó/.test(rechazada.json.error) && /rechazó/.test(rechazada.json.error) && !(await idDb.query('SELECT 1 FROM "ServidorCorreo"')).rowCount, JSON.stringify(rechazada.json));
        await pausa(5100);
        const ok = await put({ ...datos, clave: 'clave-app-buena', contrasena: CLAVE });
        afirmar('6C: con la contraseña y una conexión que funciona, se guarda (la clave no vuelve)', ok.status === 200 && ok.json.configurado && ok.json.claveGuardada
          && ok.json.servidor === 'localhost' && !('clave' in ok.json) && !JSON.stringify(ok.json).includes('clave-app-buena') && !!ok.json.actualizadoPorNombre, JSON.stringify(ok.json));
        const fila = (await idDb.query('SELECT "SerCorCla" AS c FROM "ServidorCorreo"')).rows[0];
        afirmar('6C: la clave queda cifrada en la base (sin la llave de keys/ no se lee)', /^v1:/.test(fila?.c || '') && !fila.c.includes('clave-app-buena'));
        afirmar('6C: la llave de cifrado es un archivo aparte de 32 bytes', Buffer.from(fs.readFileSync(process.env.CORREO_KEY_FILE, 'utf8').trim(), 'base64').length === 32);
        const bit = (await idDb.query(`SELECT "BitSegDet" AS d FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'correo_configurado' ORDER BY "BitSegId" DESC LIMIT 1`)).rows[0]?.d || '';
        afirmar('6C: el cambio queda en la bitácora (sin la clave) y en la auditoría', /servidor/.test(bit) && /clave cambiada/.test(bit) && !bit.includes('clave-app')
          && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'correo_configurado'`)).rowCount === 1, bit);
        const p = await pedir(A.frasco, `${ruta}/prueba`, { method: 'POST', body: { para: 'destino@vivero.test' } });
        afirmar('6C: la prueba de envío sale por el servidor guardado, con la cuenta guardada', p.json?.estado === 'enviado'
          && srv.recibidos.some(m => /destino@vivero\.test/.test(m.para) && m.usuario === 'avisos@vivero.test' && /avisos@vivero\.test/.test(m.de)), JSON.stringify(p.json));
        afirmar('una segunda prueba enseguida -> 429 (evita envíos repetidos)', (await pedir(A.frasco, `${ruta}/prueba`, { method: 'POST', body: {} })).status === 429);
        afirmar('la prueba queda en la bitácora de seguridad', (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'correo_prueba' AND "BitSegDet" = 'enviado'`)).rowCount >= 1);
        await pausa(5100);
        const sinClave = await put({ ...datos, remitente: 'Otra Firma <avisos@vivero.test>', clave: '', contrasena: CLAVE });
        afirmar('6C: con la clave vacía se conserva la guardada (la conexión vuelve a funcionar)', sinClave.status === 200 && sinClave.json.remitente === 'Otra Firma <avisos@vivero.test>', JSON.stringify(sinClave.json));
      } finally {
        // El resto de las pruebas corre sin correo configurado. | EN: The remaining tests run without mail settings.
        await idDb.query('DELETE FROM "ServidorCorreo"'); await srv.cerrar();
      }
      const S = require('../identity/lib/secret'), x = S.cifrar('clave secreta');
      afirmar('6C: el cifrado de la clave: cada vez distinto, se lee con la llave y un dato alterado no se lee',
        x !== S.cifrar('clave secreta') && S.descifrar(x) === 'clave secreta' && S.descifrar(x.slice(0, -4) + (x.endsWith('AAAA') ? 'BBBB' : 'AAAA')) === null && S.descifrar('texto plano') === null);
      // Diseño de los correos (HTML con logo + texto plano), sin enviar nada.
      // EN: Email layout (HTML with logo + plain text), without sending anything.
      {
        const modCorreo = require('../shared/mail'), original = modCorreo.enviarCorreo, origConf = modCorreo.configurado, enviados = [];
        modCorreo.enviarCorreo = async (cfg, m) => { enviados.push(m); return { estado: 'enviado' }; };
        modCorreo.configurado = () => true;
        // El nombre y el logo se piden al negocio de las pruebas.
        // EN: Name and logo are fetched from the test business service.
        const appPort = process.env.APP_PORT; process.env.APP_PORT = String(NG_PORT);
        for (const m of ['notices', 'brand']) delete require.cache[require.resolve(`../identity/lib/${m}`)];
        const av = require('../identity/lib/notices');
        try {
          await av.claveTemporal('a<b>@x.co', 'Clave"<i>', true); await av.claveCambiada('persona@x.co'); await av.prueba('persona@x.co');
        } finally {
          modCorreo.enviarCorreo = original; modCorreo.configurado = origConf;
          if (appPort === undefined) delete process.env.APP_PORT; else process.env.APP_PORT = appPort;
          for (const m of ['notices', 'brand']) delete require.cache[require.resolve(`../identity/lib/${m}`)];
        }
        afirmar('los 3 avisos salen en HTML y en texto plano, con el logo dentro del correo', enviados.length === 3
          && enviados.every(m => m.html.includes('cid:logo@empresa') && m.enLinea?.[0]?.contenido?.length > 1000 && m.texto.length > 100));
        // El nombre de la empresa sale de Parámetros (no de una variable ni del código).
        // EN: The company name comes from Settings (not from a variable or the code).
        const nombreEmp = (await ngDb.query(`SELECT "ParVal" AS v FROM "Parametro" WHERE "ParCla" = 'empresa.nombre'`)).rows[0].v;
        afirmar('el asunto, el encabezado y el pie llevan el nombre de la empresa de Parámetros', !!nombreEmp
          && enviados.every(m => m.asunto.startsWith(`${nombreEmp}:`) && m.texto.includes(`© ${new Date().getFullYear()} ${nombreEmp}`)), enviados[0]?.asunto);
        afirmar('todos dicen que es automático y que no se responda (en HTML y en texto)', enviados.every(m => /no lo respondas/.test(m.html) && /no lo respondas/.test(m.texto)));
        afirmar('los avisos no nombran un tipo de negocio fijo («del vivero»): solo «el administrador»',
          enviados.every(m => !/del vivero|el vivero/i.test(m.texto + m.html)) && !/el vivero/i.test(fs.readFileSync(path.join(RAIZ, 'public/js/pages/users.js'), 'utf8')));
        afirmar('el enlace «Si el botón no funciona» solo va en los correos que tienen botón',
          enviados[0].html.includes('Si el botón no funciona') && !enviados[2].html.includes('Si el botón no funciona'));
        afirmar('los datos variables se escapan en el HTML (sin etiquetas inyectadas)', !enviados[0].html.includes('<b>@x.co') && !enviados[0].html.includes('<i>') && enviados[0].html.includes('Clave&quot;&lt;i&gt;'));
        const mime = modCorreo.armarMensaje({ remitente: 'V <v@x.co>', deCorreo: 'v@x.co', para: 'a@x.co', asunto: 'Prueba ñ', texto: enviados[1].texto, html: enviados[1].html, enLinea: enviados[1].enLinea });
        afirmar('el mensaje MIME: related > alternative (texto + HTML) + logo, marcado como automático',
          /multipart\/related[\s\S]*multipart\/alternative[\s\S]*text\/plain[\s\S]*text\/html[\s\S]*image\/png/.test(mime) && /Content-ID: <logo@empresa>/.test(mime)
          && /^Auto-Submitted: auto-generated$/m.test(mime) && !/^\./m.test(mime) && mime.split('\r\n').every(l => l.length <= 998));
      }
      const { explicar } = require('../shared/mail');
      afirmar('los errores del servidor de correo se explican en palabras sencillas',
        /contraseña de aplicación/.test(explicar({ estado: 'fallo', detalle: 'SMTP respondió 535-5.7.8 Username and Password not accepted' }))
        && /smtp\.gmail\.com/.test(explicar({ estado: 'fallo', detalle: 'getaddrinfo ENOTFOUND smtp.gmal.com' }))
        && /no respondió/.test(explicar({ estado: 'fallo', detalle: 'tiempo de espera agotado' })));
    }
    afirmar('Origin ajeno en un POST -> 403 (anti-CSRF)', (await pedir(null, '/api/auth/login', { method: 'POST', body: { email: 'x@y.co', password: 'z' }, headers: { Origin: 'http://sitio-malo.example' } })).status === 403);
    afirmar('Origin propio -> permitido', (await pedir(null, '/api/auth/login', { method: 'POST', body: { email: 'x@y.co', password: 'z' }, headers: { Origin: NG } })).status === 401);

    console.log('\n── Público, front y cabeceras ──');
    const cat = await pedir(null, '/api/catalogo');
    afirmar('catálogo público sin sesión (100 productos)', cat.status === 200 && cat.json.length === 100);
    const claves = Object.keys(cat.json[0]);
    afirmar('catálogo NO expone proveedor, stock ni costos', !['proveedor', 'proveedor_id', 'stock', 'stock_minimo', 'precio_base'].some(k => claves.includes(k)), claves.join(','));
    afirmar('apellido compuesto "De la Cruz Rojas" -> "De la Cruz"', primerApellido('De la Cruz Rojas') === 'De la Cruz');
    const raiz = await fetch(`${NG}/`), login = await fetch(`${NG}/login.html`);
    afirmar('sirve catálogo (/) y /login.html con cabeceras de seguridad', raiz.status === 200 && login.status === 200 && raiz.headers.get('x-frame-options') === 'DENY');
    afirmar('ruta de API inexistente da 404', (await pedir(null, '/api/nada')).status === 404);

    console.log('\n── Teléfonos y WhatsApp de proveedores ──');
    const n = v => { const r = normalizar(v); return r.ok ? r.e164 : null; };
    afirmar('celular sin indicativo (3101234567) -> +573101234567', n('3101234567') === '+573101234567');
    afirmar('con espacios, guiones o paréntesis -> mismo resultado', ['310 123 4567', '(310) 123-4567', '310-123-4567', '+57 310 123 4567', '573101234567', '0057 310 123 4567'].every(v => n(v) === '+573101234567'));
    afirmar('prefijo incorrecto: "+" sin el 57 (+3101234567) -> se corrige', n('+3101234567') === '+573101234567');
    afirmar('prefijo incorrecto: 57 repetido (+57 57 310…) -> se corrige', n('+57 57 310 123 4567') === '+573101234567');
    afirmar('un fijo (601…) se normaliza pero NO recibe WhatsApp', n('6011234567') === '+576011234567' && !puedeWhatsapp('+576011234567') && puedeWhatsapp('+573101234567'));
    afirmar('número extranjero válido se respeta (+1 555…)', n('+1 555 123 4567') === '+15551234567');
    afirmar('7 dígitos, texto o número corto NO se aceptan (no se inventa nada)', !normalizar('1234567').ok && !normalizar('abc').ok && !normalizar('+57 12').ok);
    afirmar('5B.11: un número largo no se acepta: +57 lleva 10 dígitos; otro país, su indicativo y hasta 10', !normalizar('+57 310 123 45678').ok && /10 dígitos/.test(normalizar('+57 310 123 45678').motivo)
      && !normalizar('+1 555 123 4567 999').ok && n('+44 20 7946 0958') === '+442079460958' && n('+57 601 123 4567') === '+576011234567');
    afirmar('vacío es válido y queda sin teléfono', normalizar('').ok && normalizar('   ').e164 === null && normalizar(null).e164 === null);
    const provs = (await pedir(G2.frasco, '/api/proveedores')).json;
    afirmar('los 20 proveedores quedan con teléfono internacional', provs.length === 20 && provs.every(p => /^\+57[36][0-9]{9}$/.test(p.telefono)), provs.find(p => !/^\+57/.test(p.telefono))?.telefono);
    afirmar('...y todos tienen WhatsApp (son celulares), igual al teléfono', provs.every(p => p.whatsapp === p.telefono));
    const insApp = sql => comoApp(cfg.negocio, cfg.negocio.database, sql);
    afirmar('la base rechaza un teléfono sin indicativo en un registro nuevo', !(await insApp(`INSERT INTO "Proveedor"("PrvNom", "PrvTel") VALUES ('Prueba', '3101234567')`)).ok);
    afirmar('la base rechaza un WhatsApp sin formato internacional', !(await insApp(`INSERT INTO "Proveedor"("PrvNom", "PrvWha") VALUES ('Prueba', '3101234567')`)).ok);
    const ui = await import(pathToFileURL(path.join(RAIZ, 'public/js/ui.js')).href);
    afirmar('el enlace de WhatsApp usa solo dígitos (wa.me no admite el "+")', ui.urlWhatsapp('+573101234567', 'Hola mundo') === 'https://wa.me/573101234567?text=Hola%20mundo');
    afirmar('el teléfono se muestra legible (+57 310 123 4567)', ui.formatoTel('+573101234567') === '+57 310 123 4567' && ui.formatoTel('+15551234567') === '+15551234567');

    console.log('\n── Mi perfil ──');
    const mi = (await pedir(G2.frasco, '/api/me')).json;
    afirmar('/api/me incluye teléfono y foto (vacíos al inicio)', mi.telefono === '' && mi.fotoUrl === null);
    const tel = await pedir(G2.frasco, '/api/me', { method: 'PATCH', body: { telefono: '+57 300 123 4567' } });
    afirmar('actualizar el teléfono propio -> 200 (se guarda en formato internacional)', tel.status === 200 && tel.json.telefono === '+573001234567', tel.json?.telefono);
    afirmar('intentar cambiar el rol desde el perfil -> 400', (await pedir(G2.frasco, '/api/me', { method: 'PATCH', body: { rol: 'administrador' } })).status === 400);
    afirmar('intentar cambiar el correo desde el perfil -> 400', (await pedir(G2.frasco, '/api/me', { method: 'PATCH', body: { email: 'otro@x.co' } })).status === 400);
    const telMalo = await pedir(G2.frasco, '/api/me', { method: 'PATCH', body: { telefono: 'abc' } });
    afirmar('teléfono inválido -> 400, y dice el campo (la pantalla lleva el foco ahí)', telMalo.status === 400 && telMalo.json.campo === 'telefono', JSON.stringify(telMalo.json));
    const nomAntes = mi.nombre, apeAntes = mi.apellidos;
    const mayus = await pedir(G2.frasco, '/api/me', { method: 'PATCH', body: { nombre: '  ANtonio  josé ', apellidos: 'de la CRUZ McDonald' } });
    afirmar('M3.3: el nombre se guarda con las mayúsculas arregladas solo donde se ven mal', mayus.status === 200 && mayus.json.nombre === 'Antonio José'
      && mayus.json.apellidos === 'De la Cruz McDonald', `${mayus.json?.nombre} ${mayus.json?.apellidos}`);
    await pedir(G2.frasco, '/api/me', { method: 'PATCH', body: { nombre: nomAntes, apellidos: apeAntes } });
    const V_ = require(path.join(RAIZ, 'shared', 'validation'));
    afirmar('M3.3: «ANTONIO» -> «Antonio», «juan de la cruz» -> «Juan de la Cruz», «o\'neil» -> «O\'Neil», «María-josé» -> «María-José»',
      V_.nombrePersona('ANTONIO', 1, 80) === 'Antonio' && V_.nombrePersona('juan de la cruz', 1, 80) === 'Juan de la Cruz' && V_.nombrePersona("o'neil", 1, 80) === "O'Neil"
      && V_.nombrePersona('María-josé', 1, 80) === 'María-José');
    afirmar('nombre vacío -> 400', (await pedir(G2.frasco, '/api/me', { method: 'PATCH', body: { nombre: '   ' } })).status === 400);
    afirmar('sin cambios -> 400', (await pedir(G2.frasco, '/api/me', { method: 'PATCH', body: {} })).status === 400);
    afirmar('sin sesión no se edita el perfil (401)', (await pedir(null, '/api/me', { method: 'PATCH', body: { telefono: '3001234567' } })).status === 401);
    await pedir(G2.frasco, '/api/me', { method: 'PATCH', body: { telefono: '' } });

    console.log('\n── Foto de perfil y archivos ──');
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const gId = (await pedir(G2.frasco, '/api/me')).json.id;
    const up = await pedir(G2.frasco, '/api/me/foto', { method: 'PUT', raw: PNG, tipo: 'image/png' });
    afirmar('subir una foto PNG válida -> 200 con su URL', up.status === 200 && /^\/api\/archivos\/[0-9a-f-]{36}$/.test(up.json?.fotoUrl || ''), up.json?.fotoUrl);
    const bajar = (frasco, url) => fetch(NG + url, { headers: frasco ? { Cookie: frasco.header } : {} });
    const f1 = await bajar(G2.frasco, up.json.fotoUrl);
    afirmar('el dueño descarga su foto con tipo y cabeceras de seguridad', f1.status === 200 && f1.headers.get('content-type') === 'image/png'
      && f1.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(f1.headers.get('content-security-policy') || '') && Buffer.from(await f1.arrayBuffer()).equals(PNG));
    afirmar('otro empleado NO ve la foto (403)', (await bajar(E.frasco, up.json.fotoUrl)).status === 403);
    afirmar('quien administra usuarios sí la ve (200)', (await bajar(A.frasco, up.json.fotoUrl)).status === 200);
    afirmar('sin sesión no se descarga (401)', (await bajar(null, up.json.fotoUrl)).status === 401);
    afirmar('un id que no es UUID -> 404 (no hay rutas por nombre de archivo)', (await bajar(G2.frasco, '/api/archivos/..%2F..%2F.env')).status === 404);
    const reg = (await ngDb.query('SELECT * FROM "Archivo" WHERE "ArcId" = $1', [up.json.fotoUrl.split('/').pop()])).rows[0];
    const enDisco = path.join(ALMACEN, reg.ruta);
    afirmar('queda registrada con huella SHA-256, en la carpeta del usuario y con nombre ordenado', reg.sha256.length === 64 && new RegExp(`^usuarios/miguel-angel-ray-soto_${gId.replace(/-/g, '').slice(0, 8)}/foto_`).test(reg.ruta) && /foto_\d{8}-\d{6}_[0-9a-f]{8}\.png$/.test(reg.ruta), reg.ruta);
    afirmar('el archivo existe en disco y su huella coincide con la registrada', fs.existsSync(enDisco) && crypto.createHash('sha256').update(fs.readFileSync(enDisco)).digest('hex') === reg.sha256);
    const up2 = await pedir(G2.frasco, '/api/me/foto', { method: 'PUT', raw: PNG, tipo: 'image/png' });
    afirmar('subir otra foto reemplaza a la anterior (la vieja deja de servirse)', up2.status === 200 && up2.json.fotoUrl !== up.json.fotoUrl && (await bajar(G2.frasco, up.json.fotoUrl)).status === 404 && (await bajar(G2.frasco, up2.json.fotoUrl)).status === 200);
    const regViejo = (await ngDb.query('SELECT "ArcEliEn", "ArcBorEn" FROM "Archivo" WHERE "ArcId" = $1', [reg.id])).rows[0];
    afirmar('...y la foto anterior se BORRA del disco (no quedan copias); su registro queda como historial', !!regViejo.eliminado_en && !!regViejo.borrado_en && !fs.existsSync(enDisco));
    afirmar('foto con bytes que no son imagen -> 400', (await pedir(G2.frasco, '/api/me/foto', { method: 'PUT', raw: Buffer.from('<html><script>alert(1)</script></html>'), tipo: 'image/png' })).status === 400);
    afirmar('PNG declarado como JPEG -> 400 (no se confía en lo que diga el navegador)', (await pedir(G2.frasco, '/api/me/foto', { method: 'PUT', raw: PNG, tipo: 'image/jpeg' })).status === 400);
    afirmar('SVG (puede llevar código) -> 415', (await pedir(G2.frasco, '/api/me/foto', { method: 'PUT', raw: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), tipo: 'image/svg+xml' })).status === 415);
    afirmar('foto de más de 600 KB -> 413', (await pedir(G2.frasco, '/api/me/foto', { method: 'PUT', raw: Buffer.concat([PNG, Buffer.alloc(700 * 1024)]), tipo: 'image/png' })).status === 413);
    afirmar('sin sesión no se sube foto (401)', (await pedir(null, '/api/me/foto', { method: 'PUT', raw: PNG, tipo: 'image/png' })).status === 401);
    const quitar = await pedir(G2.frasco, '/api/me/foto', { method: 'DELETE' });
    afirmar('quitar la foto -> el perfil queda sin foto y el archivo deja de servirse', quitar.status === 200 && quitar.json.fotoUrl === null && (await bajar(G2.frasco, up2.json.fotoUrl)).status === 404);
    const lista2 = await pedir(A.frasco, '/api/admin/usuarios');
    afirmar('la lista de usuarios del administrador incluye fotoUrl', lista2.json.every(u => 'fotoUrl' in u));

    console.log('\n── Fotos de producto ──');
    // WebP armados a mano: uno real de 1×1 y variantes con metadatos (GPS), animación o medidas falsas.
    // EN: Hand-built WebPs: a real 1×1 one and variants with metadata (GPS), animation or fake sizes.
    const almacen = require('../src/storage');
    const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
    const trozo = (id, d) => Buffer.concat([Buffer.from(id, 'ascii'), u32(d.length), d, Buffer.alloc(d.length & 1)]);
    const riff = (...t) => { const c = Buffer.concat(t); return Buffer.concat([Buffer.from('RIFF'), u32(c.length + 4), Buffer.from('WEBP'), c]); };
    const vp8x = (flags, w, h) => { const d = Buffer.alloc(10); d[0] = flags; d.writeUIntLE(w - 1, 4, 3); d.writeUIntLE(h - 1, 7, 3); return trozo('VP8X', d); };
    const WEBP = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64'), VP8L = WEBP.subarray(12);
    const CON_GPS = riff(vp8x(0x0c, 1, 1), VP8L, trozo('EXIF', Buffer.from('GPS 4.6097,-74.0817 iPhone 15')), trozo('XMP ', Buffer.from('<x:xmpmeta>secreto</x:xmpmeta>')));
    const urlFotos = `/api/productos/${pid}/fotos`;
    const subir = (frasco, mini, grande, cab = { 'X-Mini-Bytes': String(mini.length) }, tipo = 'image/webp') =>
      pedir(frasco, urlFotos, { method: 'POST', raw: Buffer.concat([mini, grande]), tipo, headers: cab });
    const F_ = (frasco, metodo, ruta = '') => pedir(frasco, urlFotos + ruta, { method: metodo });
    const Pnuevo = await entrar('proveedor@vivero.com');
    afirmar('sin sesión no se suben fotos (401)', (await subir(null, WEBP, WEBP)).status === 401);
    afirmar('empleado (solo consulta) y proveedor NO suben fotos (403)', (await subir(E.frasco, WEBP, WEBP)).status === 403 && (await subir(Pnuevo.frasco, WEBP, WEBP)).status === 403);
    afirmar('fotos de un producto que no existe -> 404', (await pedir(G2.frasco, '/api/productos/999999/fotos', { method: 'POST', raw: Buffer.concat([WEBP, WEBP]), tipo: 'image/webp', headers: { 'X-Mini-Bytes': String(WEBP.length) } })).status === 404);
    afirmar('solo se acepta WebP: un PNG -> 415', (await subir(G2.frasco, PNG, PNG, { 'X-Mini-Bytes': String(PNG.length) }, 'image/png')).status === 415);
    afirmar('bytes PNG declarados como WebP -> 400', (await subir(G2.frasco, PNG, PNG, { 'X-Mini-Bytes': String(PNG.length) })).status === 400);
    afirmar('sin indicar dónde termina la miniatura -> 400', (await subir(G2.frasco, WEBP, WEBP, {})).status === 400);
    afirmar('WebP animado -> 400', (await subir(G2.frasco, WEBP, riff(vp8x(0x02, 1, 1), trozo('ANIM', Buffer.alloc(6)), VP8L))).status === 400);
    afirmar('WebP recortado (tamaño declarado falso) -> 400', (await subir(G2.frasco, WEBP, WEBP.subarray(0, WEBP.length - 2))).status === 400);
    afirmar('foto grande de más de 1200 px -> 400', (await subir(G2.frasco, WEBP, riff(vp8x(0, 2000, 900), VP8L))).status === 400);
    afirmar('miniatura de más de 400 px -> 400', (await subir(G2.frasco, riff(vp8x(0, 500, 500), VP8L), WEBP)).status === 400);
    afirmar('miniatura de más de 80 KB -> 413', (await subir(G2.frasco, Buffer.alloc(81 * 1024), WEBP)).status === 413);
    afirmar('envío de más de 480 KB -> 413', (await subir(G2.frasco, WEBP, Buffer.alloc(500 * 1024))).status === 413);
    afirmar('ningún intento fallido dejó registros', (await ngDb.query('SELECT count(*)::int n FROM "ProductoFoto" WHERE "ProFotProId" = $1', [pid])).rows[0].n === 0);

    const s1 = await subir(G2.frasco, CON_GPS, CON_GPS);
    afirmar('subir una foto válida -> 201; la primera queda como principal', s1.status === 201 && s1.json.length === 1 && s1.json[0].principal === true && s1.json[0].ancho === 1, JSON.stringify(s1.json));
    const fA = s1.json[0], idsF1 = { grande: fA.grandeUrl.split('/').pop(), mini: fA.miniUrl.split('/').pop() };
    const regs = (await ngDb.query('SELECT * FROM "Archivo" WHERE "ArcId" IN ($1, $2)', [idsF1.grande, idsF1.mini])).rows;
    const catSlug = almacen.slug((await ngDb.query('SELECT c."CatNom" FROM "Producto" p JOIN "Categoria" c ON c."CatId" = p."ProCatId" WHERE p."ProId" = $1', [pid])).rows[0].nombre);
    const reGrande = new RegExp(`^imagenes/${catSlug}/${pid}/producto_\\d{8}-\\d{6}_[0-9a-f]{8}_grande\\.webp$`);
    const rg = regs.find(a => a.id === idsF1.grande), rm = regs.find(a => a.id === idsF1.mini);
    afirmar('se guarda en imagenes/{categoría}/{producto}/ con nombre ordenado; grande y miniatura comparten nombre', reGrande.test(rg.ruta) && rm.ruta === rg.ruta.replace('_grande', '_mini'), rg.ruta);
    const enDiscoF = fs.readFileSync(almacen.rutaAbs(rg.ruta, ALMACEN));
    afirmar('el archivo guardado NO lleva EXIF ni XMP (ubicación GPS, teléfono)', !enDiscoF.includes('GPS') && !enDiscoF.includes('xmpmeta') && (enDiscoF[20] & 0x0c) === 0 && enDiscoF.length < CON_GPS.length);
    afirmar('...y sigue siendo un WebP válido, con huella SHA-256 de lo guardado', !!almacen.limpiarWebp(enDiscoF) && rg.sha256 === almacen.sha256(enDiscoF) && rg.tipo === 'foto_producto');
    const audF = (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'foto_producto_agregada' AND "AudEntId" = $1`, [String(pid)])).rows;
    afirmar('la auditoría registra la foto y los metadatos quitados', audF.length === 1 && JSON.stringify(JSON.parse(audF[0].detalle).metadatos_quitados) === '["EXIF","XMP"]', audF[0]?.detalle);

    const s2 = await subir(G2.frasco, WEBP, WEBP);
    afirmar('una segunda foto NO quita la principal', s2.status === 201 && s2.json.length === 2 && s2.json[0].id === fA.id && !s2.json[1].principal);
    const fB = s2.json[1];
    afirmar('empleado ve la lista de fotos y las descarga; el proveedor no (403)', (await F_(E.frasco, 'GET')).json?.length === 2 && (await bajar(E.frasco, fA.miniUrl)).status === 200 && (await bajar(Pnuevo.frasco, fA.miniUrl)).status === 403);
    afirmar('el inventario trae la miniatura principal de cada producto', (await P_(G2.frasco, 'GET', '?inactivos=1')).json.find(p => p.id === pid)?.foto_mini_url === fA.miniUrl);
    const pub = id => bajar(null, `/api/catalogo/imagenes/${id}`);
    afirmar('producto inactivo: sus fotos NO salen en el catálogo público (404)', (await pub(idsF1.mini)).status === 404);
    afirmar('producto inactivo: su detalle público tampoco (404)', (await pedir(null, `/api/catalogo/${pid}`)).status === 404);
    await P_(G2.frasco, 'PATCH', `/${pid}/activo`, { activo: true });
    const rp = await pub(idsF1.mini);
    afirmar('producto activo: la foto sale pública como WebP, con caché y cabeceras de seguridad', rp.status === 200 && rp.headers.get('content-type') === 'image/webp' && /public/.test(rp.headers.get('cache-control')) && /sandbox/.test(rp.headers.get('content-security-policy') || ''));
    const enCat = () => pedir(null, '/api/catalogo').then(r => r.json.find(p => p.id === pid));
    afirmar('el catálogo trae la foto principal (miniatura y grande)', (await enCat())?.foto_mini === `/api/catalogo/imagenes/${idsF1.mini}` && (await enCat()).foto_grande === `/api/catalogo/imagenes/${idsF1.grande}`);
    const det = await pedir(null, `/api/catalogo/${pid}`);
    afirmar('detalle público: las fotos ya no traen créditos (5A.3)', det.json?.fotos?.length > 0 && det.json.fotos.every(f => !('credito' in f) && !('credito_url' in f)));
    afirmar('la base ya no guarda créditos de fotos', (await ngDb.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'ProductoFoto' AND column_name IN ('ProFotCre', 'ProFotCreUrl')`)).rowCount === 0);
    afirmar('detalle público: trae descripción y galería (la principal primero)', det.status === 200 && det.json.descripcion === 'Planta de sombra' && det.json.fotos.length === 2
      && det.json.fotos[0].grande === `/api/catalogo/imagenes/${idsF1.grande}` && (await bajar(null, det.json.fotos[1].mini)).status === 200, JSON.stringify(det.json?.fotos));
    afirmar('detalle público: NO expone costo, margen, proveedor ni unidades exactas', !['precio_base', 'pct_ganancia', 'proveedor', 'proveedor_id', 'stock', 'stock_minimo'].some(k => k in (det.json || {})));
    const sinFotoId = (await pedir(null, '/api/catalogo')).json.find(p => !p.foto_mini).id;
    afirmar('detalle público de un producto SIN fotos: galería vacía (se usa la imagen de su categoría)', (await pedir(null, `/api/catalogo/${sinFotoId}`)).json?.fotos?.length === 0);
    afirmar('detalle público de un producto que no existe o con id inválido -> 404', (await pedir(null, '/api/catalogo/999999')).status === 404 && (await pedir(null, '/api/catalogo/abc')).status === 404);
    afirmar('los productos sin fotos siguen con foto_mini en null (usan la imagen de su categoría)', (await pedir(null, '/api/catalogo')).json.some(p => p.foto_mini === null));
    const fp = await pedir(G2.frasco, '/api/me/foto', { method: 'PUT', raw: PNG, tipo: 'image/png' });
    afirmar('una foto de PERFIL nunca sale por la ruta pública (404)', fp.status === 200 && (await pub(fp.json.fotoUrl.split('/').pop())).status === 404);
    await pedir(G2.frasco, '/api/me/foto', { method: 'DELETE' });
    afirmar('ruta pública con id que no es UUID -> 404', (await bajar(null, '/api/catalogo/imagenes/..%2F..%2F.env')).status === 404);

    afirmar('empleado NO cambia la principal ni quita fotos (403)', (await F_(E.frasco, 'PATCH', `/${fB.id}/principal`)).status === 403 && (await F_(E.frasco, 'DELETE', `/${fB.id}`)).status === 403);
    afirmar('foto que no es de ese producto o id inválido -> 404', (await pedir(G2.frasco, `/api/productos/1/fotos/${fB.id}/principal`, { method: 'PATCH' })).status === 404 && (await F_(G2.frasco, 'PATCH', '/abc/principal')).status === 404);
    const pr = await F_(G2.frasco, 'PATCH', `/${fB.id}/principal`);
    afirmar('elegir otra principal: queda una sola y el catálogo la usa', pr.status === 200 && pr.json[0].id === fB.id && pr.json.filter(f => f.principal).length === 1 && (await enCat()).foto_mini === fB.miniUrl.replace('/api/archivos/', '/api/catalogo/imagenes/'));
    afirmar('la base no permite dos fotos principales aunque se salte la API', !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "ProductoFoto" SET "ProFotPri" = true WHERE "ProFotProId" = ${pid}`)).ok);
    afirmar('la app no puede borrar fotos ni cambiar a qué archivo apuntan', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "ProductoFoto"')).ok && !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "ProductoFoto" SET "ProFotGraId" = "ProFotMinId" WHERE "ProFotProId" = ${pid}`)).ok);

    for (let i = 0; i < 4; i++) await subir(G2.frasco, WEBP, WEBP);
    const carpeta = path.dirname(almacen.rutaAbs(rg.ruta, ALMACEN)), nArchivos = fs.readdirSync(carpeta).length;
    const septima = await subir(G2.frasco, WEBP, WEBP);
    afirmar('máximo 6 fotos por producto: la séptima -> 409 sin dejar archivos sueltos', septima.status === 409 && (await F_(G2.frasco, 'GET')).json.length === 6 && fs.readdirSync(carpeta).length === nArchivos, `${septima.status} ${nArchivos}`);
    const q = await F_(G2.frasco, 'DELETE', `/${fB.id}`);
    afirmar('quitar la principal: la más antigua de las que quedan pasa a ser la principal', q.status === 200 && q.json.length === 5 && q.json[0].id === fA.id && q.json[0].principal);
    afirmar('la foto quitada deja de servirse (pública e interna)...', (await pub(fB.miniUrl.split('/').pop())).status === 404 && (await bajar(G2.frasco, fB.grandeUrl)).status === 404);
    const marcados = (await ngDb.query('SELECT a."ArcRut", a."ArcEliEn", a."ArcBorEn" FROM "Archivo" a JOIN "ProductoFoto" f ON a."ArcId" IN (f."ProFotGraId", f."ProFotMinId") WHERE f."ProFotId" = $1', [fB.id])).rows;
    afirmar('...sus dos archivos se BORRAN del disco y el registro queda como historial', marcados.length === 2 && marcados.every(a => a.eliminado_en && a.borrado_en && !fs.existsSync(almacen.rutaAbs(a.ruta, ALMACEN))));
    afirmar('quitar una foto ya quitada -> 404', (await F_(G2.frasco, 'DELETE', `/${fB.id}`)).status === 404);
    const reem = await pedir(G2.frasco, `${urlFotos}?reemplazar=1`, { method: 'POST', raw: Buffer.concat([WEBP, WEBP]), tipo: 'image/webp', headers: { 'X-Mini-Bytes': String(WEBP.length) } });
    const viejaA = (await ngDb.query('SELECT f."ProFotEliEn", a."ArcBorEn", a."ArcRut" FROM "ProductoFoto" f JOIN "Archivo" a ON a."ArcId" = f."ProFotGraId" WHERE f."ProFotId" = $1', [fA.id])).rows[0];
    afirmar('cambiar la foto principal: la nueva queda principal y la anterior se quita y se borra del disco',
      reem.status === 201 && reem.json.length === 5 && reem.json[0].principal && reem.json[0].id !== fA.id && !reem.json.some(f => f.id === fA.id) && !!viejaA.eliminado_en && !!viejaA.borrado_en && !fs.existsSync(almacen.rutaAbs(viejaA.ruta, ALMACEN)), `${reem.status} ${reem.json?.length}`);
    // Sesión bien firmada de una cuenta que ya no existe (pasa al recrear las bases con el navegador abierto).
    // EN: Validly signed session of a deleted account (happens when DBs are rebuilt with the browser open).
    const huerfano = await new jose.SignJWT({ ...carga }).setProtectedHeader({ alg: 'EdDSA' }).setSubject(crypto.randomUUID())
      .setIssuer('srm-identidad').setAudience('srm-vivero').setExpirationTime('5m').sign(privReal);
    const nDisco = fs.readdirSync(carpeta).length;
    const sinCuenta = await pedir(null, urlFotos, { method: 'POST', raw: Buffer.concat([WEBP, WEBP]), tipo: 'image/webp', cookie: `access=${huerfano}`, headers: { 'X-Mini-Bytes': String(WEBP.length) } });
    afirmar('sesión de una cuenta que ya no existe -> 401 claro (no 500), se pide entrar de nuevo y sin archivos sueltos', sinCuenta.status === 401 && sinCuenta.json?.codigo === 'SESION_CERRADA' && fs.readdirSync(carpeta).length === nDisco, `${sinCuenta.status} ${sinCuenta.json?.error}`);
    // El producto de prueba vuelve a quedar inactivo. | EN: The test product goes back to inactive.
    await P_(G2.frasco, 'PATCH', `/${pid}/activo`, { activo: false });

    console.log('\n── Documentos de los usuarios (4D) ──');
    const idE = (await pedir(E.frasco, '/api/me')).json.id, idG = (await pedir(G2.frasco, '/api/me')).json.id;
    const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n' + ' '.repeat(40) + '\n%%EOF\n', 'latin1');
    const PDF_JS = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >> endobj\n%%EOF\n', 'latin1');
    const subirDoc = (frasco, cuenta, buf, tipo, q = 'tipo=hoja_vida&titulo=Hoja%20de%20vida') => pedir(frasco, `/api/documentos/usuario/${cuenta}?${q}`, { method: 'POST', raw: buf, tipo });
    afirmar('sin sesión no se suben documentos (401)', (await subirDoc(null, idE, PDF, 'application/pdf')).status === 401);
    afirmar('un empleado NO sube ni ve documentos de otra persona (403)', (await subirDoc(E.frasco, idG, PDF, 'application/pdf')).status === 403 && (await pedir(E.frasco, `/api/documentos/usuario/${idG}`)).status === 403);
    afirmar('validación: sin tipo o con título corto -> 400', (await subirDoc(E.frasco, idE, PDF, 'application/pdf', 'titulo=Hoja')).status === 400 && (await subirDoc(E.frasco, idE, PDF, 'application/pdf', 'tipo=otro&titulo=x')).status === 400);
    afirmar('un archivo que dice ser PDF pero no lo es -> 400; PNG declarado como PDF -> 400', (await subirDoc(E.frasco, idE, Buffer.from('<html>hola</html>'.repeat(10)), 'application/pdf')).status === 400 && (await subirDoc(E.frasco, idE, PNG, 'application/pdf')).status === 400);
    afirmar('un PDF con código (JavaScript / acción automática) se rechaza -> 400', (await subirDoc(E.frasco, idE, PDF_JS, 'application/pdf')).status === 400);
    afirmar('formato no permitido (Word, HTML) -> 415', (await subirDoc(E.frasco, idE, PDF, 'application/msword')).status === 415 && (await subirDoc(E.frasco, idE, PDF, 'text/html')).status === 415);
    afirmar('más de 5 MB -> 413', (await subirDoc(E.frasco, idE, Buffer.concat([PDF, Buffer.alloc(5.5 * 1024 * 1024)]), 'application/pdf')).status === 413);
    const sd = await subirDoc(E.frasco, idE, PDF, 'application/pdf');
    const doc1 = sd.json?.[0];
    afirmar('el empleado sube su hoja de vida (PDF) -> 201', sd.status === 201 && doc1?.titulo === 'Hoja de vida' && doc1.tipoTexto === 'Hoja de vida' && doc1.mime === 'application/pdf');
    const regDoc = (await ngDb.query('SELECT a."ArcRut", a."ArcSha" FROM "Archivo" a WHERE a."ArcId" = $1', [doc1.archivo_id])).rows[0];
    afirmar('se guarda en la carpeta privada del usuario (nombre legible + id), con huella SHA-256', regDoc.ruta.startsWith(`usuarios/juan-vargas_${idE.replace(/-/g, '').slice(0, 8)}/documentos/hoja_vida_`) && regDoc.sha256 === crypto.createHash('sha256').update(PDF).digest('hex'), regDoc.ruta);
    const bajadaPdf = await bajar(E.frasco, doc1.url);
    afirmar('el dueño descarga su PDF: se DESCARGA (attachment), con nosniff y sandbox', bajadaPdf.status === 200 && /^attachment; filename="Hoja de vida\.pdf"$/.test(bajadaPdf.headers.get('content-disposition') || '')
      && bajadaPdf.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(bajadaPdf.headers.get('content-security-policy') || ''), bajadaPdf.headers.get('content-disposition'));
    afirmar('otro usuario (gerente) NO descarga el documento (403); el administrador sí (200)', (await bajar(G2.frasco, doc1.url)).status === 403 && (await bajar(A.frasco, doc1.url)).status === 200);
    afirmar('el administrador ve la lista de documentos del empleado', (await pedir(A.frasco, `/api/documentos/usuario/${idE}`)).json?.length === 1);
    const sdA = await subirDoc(A.frasco, idE, PNG, 'image/png', 'tipo=identidad&titulo=C%C3%A9dula');
    afirmar('el administrador sube un documento a un empleado (imagen) y queda marcado', sdA.status === 201 && sdA.json.find(d => d.tipo === 'identidad')?.subido_por_admin === true);
    afirmar('la auditoría registra la subida', (await ngDb.query(`SELECT count(*)::int n FROM "Auditoria" WHERE "AudAcc" = 'documento_subido' AND "AudDet" LIKE $1`, [`%${idE}%`])).rows[0].n === 2);
    afirmar('el gerente NO quita documentos de otro (403)', (await pedir(G2.frasco, `/api/documentos/${doc1.id}`, { method: 'DELETE' })).status === 403);
    const qd = await pedir(E.frasco, `/api/documentos/${doc1.id}`, { method: 'DELETE' });
    afirmar('quitar: deja de listarse y de descargarse, y el archivo se BORRA del disco', qd.status === 200 && !qd.json.some(d => d.id === doc1.id)
      && (await bajar(E.frasco, doc1.url)).status === 404 && !fs.existsSync(path.join(ALMACEN, regDoc.ruta)));
    afirmar('...el registro queda como historial (quién lo subió, su huella y cuándo se borró)', !!(await ngDb.query('SELECT "ArcBorEn" FROM "Archivo" WHERE "ArcId" = $1 AND "ArcSha" IS NOT NULL', [doc1.archivo_id])).rows[0]?.borrado_en);
    const cspApp = (await fetch(NG + '/app.html')).headers.get('content-security-policy') || '';
    afirmar('la vista previa (blob:) se permite solo para imágenes y el visor de PDF; los scripts siguen siendo solo propios', /img-src 'self' data: blob:/.test(cspApp) && /frame-src blob:/.test(cspApp) && /object-src 'none'/.test(cspApp) && /script-src 'self';/.test(cspApp) && !/script-src[^;]*blob:/.test(cspApp), cspApp);
    afirmar('la app no puede borrar documentos de la base (solo marcarlos)', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "UsuarioDocumento"')).ok);
    console.log('\n── Subida de archivos solo para el personal ──');
    const idP = (await pedir(P.frasco, '/api/me')).json.id;
    afirmar('el proveedor NO sube documentos (403) ni foto de perfil (403)', (await subirDoc(P.frasco, idP, PDF, 'application/pdf')).status === 403
      && (await pedir(P.frasco, '/api/me/foto', { method: 'PUT', raw: PNG, tipo: 'image/png' })).status === 403);
    afirmar('el administrador tampoco sube documentos a la cuenta de un proveedor (403)', (await subirDoc(A.frasco, idP, PDF, 'application/pdf')).status === 403);

    console.log('\n── Repositorios de archivos ──');
    const R_ = (frasco, metodo, ruta = '', body) => pedir(frasco, `/api/repositorios${ruta}`, { method: metodo, body });
    const repLista = await R_(A.frasco, 'GET');
    const repDoc = repLista.json?.repositorios.find(r => r.codigo === 'DOCUSU');
    const secDoc = repDoc?.secuencia, secPro = repLista.json?.repositorios.find(r => r.codigo === 'FOTPRO')?.secuencia;
    afirmar('el administrador ve la grilla de repositorios (secuencia, código, carpeta, máximo, tipos)', repLista.status === 200 && repLista.json.repositorios.length === 4 && repDoc.carpeta === 'usuarios' && repDoc.tipos.includes('pdf'));
    // Un repositorio retirado (LOGOS: las imágenes van a la carpeta del proyecto) no cuenta como «sin activo».
    // EN: A retired repository (LOGOS: images go to the project folder) does not count as «no active repository».
    await ngDb.query(`INSERT INTO "Repositorio" ("RepCod", "RepNom", "RepCar", "RepMaxByt", "RepTip", "RepTipPos", "RepDes", "RepEliEn")
      VALUES ('LOGOS', 'Logos', 'logos', 512000, '{webp,png}', '{webp,png}', 'Ya no se usa: prueba', now())`);
    const conRetirado = (await R_(A.frasco, 'GET')).json?.repositorios || [];
    afirmar('M3.4: Repositorios marca cuáles usa la aplicación; el retirado LOGOS no (no pide reemplazo)', conRetirado.find(r => r.codigo === 'LOGOS')?.en_uso === false
      && conRetirado.filter(r => r.codigo !== 'LOGOS').every(r => r.en_uso === true), JSON.stringify(conRetirado.map(r => [r.codigo, r.en_uso])));
    const usados = [...new Set(['src/routes/documents.js', 'src/routes/me.js', 'src/routes/products.js', 'src/orders.js']
      .flatMap(x => [...fs.readFileSync(path.join(RAIZ, x), 'utf8').matchAll(/repos\.obtener\(negocio, '([A-Z]+)'\)/g)].map(m => m[1])))].sort();
    afirmar('M3.4: la lista de códigos en uso es la que usan las rutas', usados.join() === [...require(path.join(RAIZ, 'src/repositories.js')).EN_USO].sort().join(), usados.join());
    await ngDb.query(`DELETE FROM "Repositorio" WHERE "RepCod" = 'LOGOS'`);
    afirmar('el gerente y el empleado NO administran repositorios (403)', (await R_(G2.frasco, 'PUT', `/${secDoc}`, { nombre: 'X' })).status === 403 && (await R_(E.frasco, 'GET')).status === 403);
    afirmar('tipos «xls» o «doc» se rechazan (pueden traer macros)', /macros/.test((await R_(A.frasco, 'PUT', `/${secDoc}`, { tipos: 'pdf, xls' })).json?.error || ''));
    afirmar('un tipo que el sistema no sabe verificar se rechaza', (await R_(A.frasco, 'PUT', `/${secDoc}`, { tipos: 'pdf, mp3' })).status === 400);
    afirmar('un tipo que no aplica al repositorio se rechaza (fotos de producto solo WebP)', (await R_(A.frasco, 'PUT', `/${secPro}`, { tipos: 'webp, pdf' })).status === 400);
    const conOffice = await R_(A.frasco, 'PUT', `/${secDoc}`, { tipos: 'pdf, jpg, png, webp, docx, xlsx' });
    afirmar('los tipos se escriben separados por coma (pdf, jpg, docx, xlsx…)', conOffice.status === 200 && conOffice.json.tipos.join() === 'pdf,jpg,png,webp,docx,xlsx', JSON.stringify(conOffice.json?.tipos));
    const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const zipCon = txt => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(txt.padEnd(200, ' '), 'latin1')]);
    afirmar('se sube un Word (docx) sin macros', (await subirDoc(E.frasco, idE, zipCon('[Content_Types].xml word/document.xml'), MIME_DOCX, 'tipo=certificado_laboral&titulo=Certificado')).status === 201);
    afirmar('un Excel con macros (vbaProject.bin) se rechaza', (await subirDoc(E.frasco, idE, zipCon('[Content_Types].xml xl/workbook.xml xl/vbaProject.bin'), MIME_XLSX, 'tipo=otro&titulo=Planilla')).status === 400);
    afirmar('un archivo que dice ser Excel pero no lo es se rechaza', (await subirDoc(E.frasco, idE, PDF, MIME_XLSX, 'tipo=otro&titulo=Planilla')).status === 400);
    afirmar('quitar un tipo del repositorio lo deja de aceptar (415)', (await R_(A.frasco, 'PUT', `/${secDoc}`, { tipos: 'pdf' })).status === 200
      && (await subirDoc(E.frasco, idE, PNG, 'image/png', 'tipo=otro&titulo=Foto')).status === 415);
    afirmar('el tamaño máximo del repositorio se aplica (413)', (await R_(A.frasco, 'PUT', `/${secDoc}`, { max_kb: 10 })).status === 200
      && (await subirDoc(E.frasco, idE, Buffer.concat([PDF, Buffer.alloc(20 * 1024)]), 'application/pdf')).status === 413);
    await R_(A.frasco, 'PUT', `/${secDoc}`, { max_kb: 5120, tipos: 'pdf, jpg, png, webp' });
    afirmar('ubicación relativa o dentro del programa -> 400', (await R_(A.frasco, 'PUT', `/${secDoc}`, { ubicacion: 'archivos' })).status === 400
      && (await R_(A.frasco, 'PUT', `/${secDoc}`, { ubicacion: path.join(RAIZ, 'src') })).status === 400);
    afirmar('carpeta con caracteres no permitidos -> 400', (await R_(A.frasco, 'PUT', `/${secDoc}`, { carpeta: '../fuera' })).status === 400);
    // Mover el repositorio a otra ubicación y carpeta: los archivos viajan y se siguen descargando.
    // EN: Move the repository to another location and folder: files travel and still download.
    const docsAntes = (await pedir(A.frasco, `/api/documentos/usuario/${idE}`)).json;
    const otraUbic = fs.mkdtempSync(path.join(require('os').tmpdir(), 'srm-repo-'));
    // El separador va al revés a propósito: el servidor lo adapta a su sistema operativo.
    // EN: The separator is reversed on purpose: the server adapts it to its OS.
    const alReves = process.platform === 'win32' ? otraUbic.replace(/\\/g, '/') : otraUbic;
    const mov = await R_(A.frasco, 'PUT', `/${secDoc}`, { ubicacion: alReves, carpeta: 'vivero/documentos' });
    afirmar('la ubicación se guarda con el separador del servidor', mov.json?.ubicacion === path.resolve(otraUbic), mov.json?.ubicacion);
    const rutaMovida = (await ngDb.query('SELECT "ArcRut" FROM "Archivo" WHERE "ArcId" = $1', [docsAntes[0].archivo_id])).rows[0].ruta;
    afirmar('cambiar ubicación y carpeta mueve los archivos y actualiza sus rutas', mov.status === 200 && mov.json.trasladados === docsAntes.length && rutaMovida.startsWith('vivero/documentos/')
      && fs.existsSync(path.join(otraUbic, rutaMovida)), `${mov.status} ${mov.json?.trasladados} ${rutaMovida}`);
    afirmar('...el documento se sigue descargando desde el nuevo lugar', (await bajar(E.frasco, docsAntes[0].url)).status === 200);
    afirmar('...y los nuevos se guardan allí', (await subirDoc(E.frasco, idE, PDF, 'application/pdf', 'tipo=otro&titulo=Nuevo')).status === 201
      && (await ngDb.query(`SELECT "ArcRut" FROM "Archivo" WHERE "ArcRepCod" = 'DOCUSU' ORDER BY "ArcCreEn" DESC LIMIT 1`)).rows[0].ruta.startsWith('vivero/documentos/'));
    afirmar('el traslado queda en la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'repositorio_modificado' AND "AudDet" LIKE '%archivos_trasladados%'`)).rowCount >= 1);
    // Sin un repositorio disponible NO se guarda nada (no hay almacén por defecto ni escape).
    // EN: Without an available repository NOTHING is saved (no default store, no escape hatch).
    const cuentaArc = async () => (await ngDb.query('SELECT count(*)::int AS n FROM "Archivo"')).rows[0].n;
    const apartada = otraUbic + '-apartada';
    fs.renameSync(otraUbic, apartada);
    // 1) La carpeta no existe: el sistema la crea con todas sus carpetas internas y guarda.
    // EN: 1) The folder does not exist: the system creates it with all subfolders and saves.
    const creaSola = await subirDoc(E.frasco, idE, PDF, 'application/pdf', 'tipo=otro&titulo=Carpeta nueva');
    const rutaNueva = (await ngDb.query(`SELECT "ArcRut" FROM "Archivo" WHERE "ArcRepCod" = 'DOCUSU' ORDER BY "ArcCreEn" DESC LIMIT 1`)).rows[0].ruta;
    afirmar('si la ubicación no existe, el sistema la crea con sus carpetas internas y guarda', creaSola.status === 201 && fs.existsSync(path.join(otraUbic, rutaNueva)), `${creaSola.status} ${creaSola.json?.error}`);
    fs.mkdirSync(path.dirname(path.join(apartada, rutaNueva)), { recursive: true });
    fs.renameSync(path.join(otraUbic, rutaNueva), path.join(apartada, rutaNueva));
    fs.rmSync(otraUbic, { recursive: true, force: true });
    // 2) No se puede crear (hay un archivo en su lugar, como un disco que no responde): no se guarda nada.
    // EN: 2) It cannot be created (a file is in the way, like a dead disk): nothing is saved.
    fs.writeFileSync(otraUbic, 'no soy una carpeta');
    const arcAntes2 = await cuentaArc();
    const sinDisco = await subirDoc(E.frasco, idE, PDF, 'application/pdf', 'tipo=otro&titulo=Sin disco');
    afirmar('si no se puede guardar en la ubicación, la subida falla (503) y no se guarda nada', sinDisco.status === 503 && /No se pudo guardar/.test(sinDisco.json?.error || '') && await cuentaArc() === arcAntes2, `${sinDisco.status} ${sinDisco.json?.error}`);
    afirmar('...y la grilla lo marca como «no disponible»', (await R_(A.frasco, 'GET')).json.repositorios.find(r => r.codigo === 'DOCUSU').estado === 'no_disponible');
    fs.rmSync(otraUbic, { force: true });
    fs.renameSync(apartada, otraUbic);
    const RUTA_OTRO_SO = process.platform === 'win32' ? '/srv/vivero/archivos' : 'D:\\ArchivosVivero';
    const aOtroSo = await R_(A.frasco, 'PUT', `/${secDoc}`, { ubicacion: RUTA_OTRO_SO });
    afirmar('con archivos, no se cambia a una ruta de otro sistema operativo (no se podrían mover) -> 409', aOtroSo.status === 409 && /servidor es/.test(aOtroSo.json?.error || ''), JSON.stringify(aOtroSo.json));
    afirmar('la grilla informa el sistema del servidor y su ejemplo de ruta', ['Windows', 'Linux'].includes((await R_(A.frasco, 'GET')).json.servidor?.so));
    afirmar('la ubicación es obligatoria: vaciarla -> 400', (await R_(A.frasco, 'PUT', `/${secDoc}`, { ubicacion: '' })).status === 400);
    afirmar('la raíz de un disco no se acepta como ubicación -> 400', (await R_(A.frasco, 'PUT', `/${secDoc}`, { ubicacion: path.parse(otraUbic).root })).status === 400);
    const vuelta = await R_(A.frasco, 'PUT', `/${secDoc}`, { ubicacion: ALMACEN, carpeta: 'usuarios' });
    afirmar('volver a la ubicación anterior trae los archivos de regreso', vuelta.status === 200 && path.resolve(vuelta.json.ubicacion) === path.resolve(ALMACEN) && vuelta.json.estado === 'ok'
      && vuelta.json.trasladados >= docsAntes.length && (await bajar(E.frasco, docsAntes[0].url)).status === 200, JSON.stringify(vuelta.json));
    afirmar('M3.5: al volver, las carpetas que quedaron vacías en la ubicación anterior se quitan (la ubicación se queda)',
      fs.existsSync(otraUbic) && !fs.existsSync(path.join(otraUbic, 'vivero')), fs.readdirSync(otraUbic).join());
    fs.rmSync(otraUbic, { recursive: true, force: true });
    // Crear repositorios nuevos (otra tarea u otra ubicación) sin tocar los existentes; el código queda fijo.
    // EN: Create new repositories (another task or place) without touching existing ones; code is fixed.
    const ubiNueva = fs.mkdtempSync(path.join(require('os').tmpdir(), 'srm-repo-nuevo-'));
    const nuevoRep = { codigo: 'prueba', nombre: 'Repositorio de prueba', ubicacion: ubiNueva, carpeta: 'prueba', max_kb: 100, tipos: 'pdf', descripcion: 'Para una tarea futura' };
    const creado = await R_(A.frasco, 'POST', '', nuevoRep);
    afirmar('el administrador crea un repositorio nuevo con su código (201, en mayúsculas, ubicación lista)', creado.status === 201 && creado.json.codigo === 'PRUEBA' && creado.json.estado === 'ok'
      && (await R_(A.frasco, 'GET')).json.repositorios.length === 5, JSON.stringify(creado.json));
    afirmar('...los repositorios existentes no cambian', (await R_(A.frasco, 'GET')).json.repositorios.find(r => r.codigo === 'DOCUSU').carpeta === 'usuarios');
    afirmar('...queda en la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'repositorio_creado' AND "AudDet" LIKE '%PRUEBA%'`)).rowCount === 1);
    afirmar('código repetido -> 409', (await R_(A.frasco, 'POST', '', nuevoRep)).status === 409);
    afirmar('código inválido o sin ubicación -> 400', (await R_(A.frasco, 'POST', '', { ...nuevoRep, codigo: '1 malo' })).status === 400
      && (await R_(A.frasco, 'POST', '', { ...nuevoRep, codigo: 'OTROS', ubicacion: '' })).status === 400);
    afirmar('el código no se puede cambiar después de crearlo -> 400', /código no se cambia/.test((await R_(A.frasco, 'PUT', `/${creado.json.secuencia}`, { codigo: 'OTRO' })).json?.error || ''));
    afirmar('el gerente no crea repositorios (403)', (await R_(G2.frasco, 'POST', '', { ...nuevoRep, codigo: 'GEREN' })).status === 403);
    afirmar('5B.7: código de más de 6 letras o con números -> 400', (await R_(A.frasco, 'POST', '', { ...nuevoRep, codigo: 'SIETELE' })).status === 400
      && (await R_(A.frasco, 'POST', '', { ...nuevoRep, codigo: 'ABC1' })).status === 400);
    // El disco de DOCUSU «se llenó»: se elimina y se crea otro con el mismo código en otra ubicación.
    // EN: DOCUSU's disk «is full»: delete it and create another with the same code elsewhere.
    {
      const docs0 = (await pedir(A.frasco, `/api/documentos/usuario/${idE}`)).json;
      afirmar('5B.7: el gerente no elimina repositorios (403)', (await R_(G2.frasco, 'DELETE', `/${secDoc}`)).status === 403);
      const elim = await R_(A.frasco, 'DELETE', `/${secDoc}`);
      afirmar('5B.7: eliminar un repositorio no borra nada: queda «eliminado» con sus archivos', elim.status === 200 && elim.json.eliminado === true && elim.json.archivos >= 1, JSON.stringify(elim.json));
      afirmar('5B.7: ...sus archivos se siguen consultando', docs0.length > 0 && (await bajar(E.frasco, docs0[0].url)).status === 200);
      afirmar('5B.7: ...y sin repositorio activo no se guardan archivos nuevos de esa clase (503 con el motivo)', await (async () => {
        const x = await subirDoc(E.frasco, idE, PDF, 'application/pdf');
        return x.status === 503 && /repositorio activo con el código DOCUSU/.test(x.json?.error || ''); })());
      afirmar('5B.7: eliminarlo otra vez -> 409', (await R_(A.frasco, 'DELETE', `/${secDoc}`)).status === 409);
      const ubiReemplazo = fs.mkdtempSync(path.join(require('os').tmpdir(), 'srm-repo-reemplazo-'));
      const reemp = await R_(A.frasco, 'POST', '', { codigo: 'DOCUSU', nombre: 'Documentos de usuarios (disco 2)', ubicacion: ubiReemplazo, carpeta: 'usuarios', max_kb: 5120, tipos: 'pdf, jpg, png, webp' });
      afirmar('5B.7: se crea el reemplazo con el mismo código', reemp.status === 201 && reemp.json.codigo === 'DOCUSU' && reemp.json.secuencia !== secDoc, JSON.stringify(reemp.json));
      afirmar('5B.7: solo un repositorio activo por código (otro DOCUSU -> 409)', (await R_(A.frasco, 'POST', '', { codigo: 'DOCUSU', nombre: 'Otro más', ubicacion: ubiReemplazo, carpeta: 'otro', max_kb: 100, tipos: 'pdf' })).status === 409);
      const nuevoDoc = await subirDoc(E.frasco, idE, PDF, 'application/pdf');
      const dondeQuedo = nuevoDoc.status === 201 && (await ngDb.query('SELECT "ArcRepSec" FROM "Archivo" ORDER BY "ArcCreEn" DESC LIMIT 1')).rows[0].repositorio_sec;
      afirmar('5B.7: lo nuevo se guarda en el reemplazo; lo viejo se sigue leyendo del eliminado', dondeQuedo === reemp.json.secuencia
        && (await bajar(E.frasco, docs0[0].url)).status === 200, JSON.stringify({ s: nuevoDoc.status, e: nuevoDoc.json?.error, dondeQuedo }));
      afirmar('5B.7: con un activo del mismo código no se restaura el eliminado (409)', (await R_(A.frasco, 'POST', `/${secDoc}/restaurar`)).status === 409);
      await pedir(E.frasco, `/api/documentos/${nuevoDoc.json?.id}`, { method: 'DELETE' });
      await R_(A.frasco, 'DELETE', `/${reemp.json.secuencia}`);
      const restaurado = await R_(A.frasco, 'POST', `/${secDoc}/restaurar`);
      afirmar('5B.7: restaurar el eliminado (sin otro activo) lo vuelve a usar', restaurado.status === 200 && restaurado.json.eliminado === false);
      const audRep = (await ngDb.query(`SELECT "AudAcc" FROM "Auditoria" WHERE "AudEnt" = 'repositorio' AND "AudAcc" IN ('repositorio_eliminado', 'repositorio_restaurado')`)).rows.map(x => x.accion);
      afirmar('5B.7: eliminar y restaurar quedan en la auditoría', audRep.filter(a => a === 'repositorio_eliminado').length >= 2 && audRep.includes('repositorio_restaurado'));
      afirmar('5B.7: la lista trae primero los activos y marca los eliminados', (await R_(A.frasco, 'GET')).json.repositorios.some(x => x.eliminado && x.codigo === 'DOCUSU'));
      fs.rmSync(ubiReemplazo, { recursive: true, force: true });
    }
    // Prueba real de disponibilidad de una ubicación (puede estar en otro servidor o volumen).
    // EN: Real availability test of a location (may be on another server or volume).
    const dirProbar = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'srm-probar-')), 'nueva', 'interna');
    const prob = await R_(A.frasco, 'POST', '/probar', { ubicacion: dirProbar });
    afirmar('probar una ubicación crea, escribe, lee y borra; el disco queda como estaba', prob.status === 200 && prob.json.ok === true && prob.json.pasos.length >= 4
      && !fs.existsSync(path.dirname(dirProbar)), JSON.stringify(prob.json));
    fs.rmSync(path.dirname(path.dirname(dirProbar)), { recursive: true, force: true });
    const probOtro = await R_(A.frasco, 'POST', '/probar', { ubicacion: RUTA_OTRO_SO });
    afirmar('probar una ruta de otro sistema operativo informa que no se puede usar aquí', probOtro.status === 200 && probOtro.json.ok === false && /servidor es/.test(probOtro.json.mensaje));
    afirmar('probar sin ubicación -> 400; el gerente no prueba ubicaciones (403)', (await R_(A.frasco, 'POST', '/probar', {})).status === 400
      && (await R_(G2.frasco, 'POST', '/probar', { ubicacion: dirProbar })).status === 403);
    // El sistema del servidor no limita el registro: sin archivos, se guarda una ruta de otro sistema.
    // EN: The server OS does not limit the record: without files, another OS's path is saved.
    const otroSo = await R_(A.frasco, 'PUT', `/${creado.json.secuencia}`, { ubicacion: RUTA_OTRO_SO });
    afirmar('sin archivos, una ruta de otro sistema operativo se guarda (con su propio separador) y queda como «otro sistema»', otroSo.status === 200 && otroSo.json.estado === 'otro_sistema'
      && otroSo.json.ubicacion === (process.platform === 'win32' ? '/srv/vivero/archivos' : 'D:\\ArchivosVivero'), JSON.stringify(otroSo.json));
    await ngDb.query(`UPDATE "Repositorio" SET "RepUbi" = NULL WHERE "RepCod" = 'PRUEBA'`);
    afirmar('un repositorio sin ubicación aparece como «sin ubicación»', (await R_(A.frasco, 'GET')).json.repositorios.find(r => r.codigo === 'PRUEBA').estado === 'sin_ubicacion');
    const avisoRep = (await pedir(A.frasco, '/api/notificaciones')).json.items.find(i => i.tipo === 'repositorios');
    afirmar('...y el administrador recibe el aviso para revisarlo', avisoRep && /Repositorio de prueba/.test(avisoRep.detalle) && avisoRep.enlace === '#/repositorios', JSON.stringify(avisoRep));
    afirmar('el gerente no recibe el aviso de repositorios', !(await pedir(G2.frasco, '/api/notificaciones')).json.items.some(i => i.tipo === 'repositorios'));
    afirmar('las descripciones no muestran la estructura interna de carpetas', (await R_(A.frasco, 'GET')).json.repositorios.every(r => !/[{}/]/.test(r.descripcion || '')));
    fs.rmSync(ubiNueva, { recursive: true, force: true });
    console.log('\n── Parámetros del sistema ──');
    afirmar('gerente NO ve parámetros (403)', (await pedir(G2.frasco, '/api/parametros')).status === 403);
    const par = await pedir(A.frasco, '/api/parametros'), emp = await pedir(A.frasco, '/api/empresa');
    afirmar('6C: Parámetros solo trae valores sueltos (sin los de la empresa ni las unidades)', par.status === 200 && par.json.length === 8
      && !par.json.some(p => /^(empresa|imagen|redes|proveedores)\./.test(p.clave)), par.json?.map(p => p.clave).join(','));
    afirmar('6C: la pantalla Empresa trae sus datos e imágenes', emp.status === 200 && emp.json.length === 12 && emp.json.every(p => /^(empresa|imagen)\./.test(p.clave)), emp.json?.map(p => p.clave).join(','));
    afirmar('6C: el gerente no ve la Empresa ni las unidades (403)', (await pedir(G2.frasco, '/api/empresa')).status === 403 && (await pedir(G2.frasco, '/api/unidades')).status === 403);
    // La pantalla arma las pestañas con el orden y las ayudas que da la base.
    // EN: The screen builds tabs with the order and help text from the DB.
    {
      const todos = [...emp.json, ...par.json], ords = par.json.map(p => p.orden), grupos = [...new Set(par.json.map(p => p.grupo))], gruposE = [...new Set(emp.json.map(p => p.grupo))];
      afirmar('los parámetros llegan ordenados por su orden', ords.every((o, i) => i === 0 || ords[i - 1] <= o), ords.join(','));
      afirmar('los grupos quedan en el orden previsto', grupos.join('|') === 'Inventario|Pedidos|Alertas|Seguridad', grupos.join('|'));
      afirmar('6C: las pestañas de la Empresa son «Datos» e «Imagen» (y Redes, aparte)', gruposE.join('|') === 'Datos|Imagen', gruposE.join('|'));
      afirmar('cada parámetro trae su ayuda (o null) y una etiqueta corta', todos.every(p => 'ayuda' in p && p.descripcion.length <= 45), todos.filter(p => p.descripcion.length > 45).map(p => p.clave).join(','));
      afirmar('los grupos de un parámetro quedan juntos (sin saltos)', [par.json, emp.json].every(l => new Set(l.map(p => p.grupo)).size === l.filter((p, i, a) => i === 0 || a[i - 1].grupo !== p.grupo).length));
    }
    const todos = () => [...emp.json, ...par.json];
    const ponerParametro = (clave, valor, frasco = A.frasco) => pedir(frasco, `/api/parametros/${clave}`, { method: 'PUT', body: { valor } });
    afirmar('cambiar un parámetro válido -> 200', (await ponerParametro('alertas.meses_proveedor_inactivo', '4')).status === 200);
    afirmar('valor no numérico -> 400', (await ponerParametro('alertas.meses_proveedor_inactivo', 'abc')).status === 400);
    afirmar('por debajo del mínimo (0) -> 400', (await ponerParametro('alertas.meses_proveedor_inactivo', '0')).status === 400);
    afirmar('por encima del máximo (61) -> 400', (await ponerParametro('alertas.meses_proveedor_inactivo', '61')).status === 400);
    const ivaComa = await ponerParametro('inventario.iva_por_defecto', '19,5');
    afirmar('M3.4: un decimal con coma (19,5) se acepta y se guarda como 19.5', ivaComa.status === 200 && ivaComa.json.valor === '19.5', JSON.stringify(ivaComa.json));
    const audComa = (await pedir(A.frasco, '/api/auditoria/cambios?modulo=parametro&limite=1')).json?.filas?.[0]?.detalle?.join(' | ') || '';
    afirmar('M3.5: la auditoría muestra el decimal con coma (→ 19,5)', /→ 19,5$/.test(audComa), audComa);
    await ponerParametro('inventario.iva_por_defecto', '19');
    afirmar('parámetro inexistente -> 404', (await ponerParametro('no.existe', '1')).status === 404);
    afirmar('gerente NO cambia parámetros (403)', (await ponerParametro('alertas.meses_proveedor_inactivo', '5', G2.frasco)).status === 403);
    const ponerEmpresa = (clave, valor, frasco = A.frasco) => pedir(frasco, `/api/empresa/${clave}`, { method: 'PUT', body: { valor } });
    afirmar('6C: un dato de la empresa no se cambia desde Parámetros, ni uno de Parámetros desde Empresa (404)',
      (await ponerParametro('empresa.ciudad', 'X')).status === 404 && (await ponerEmpresa('alertas.meses_proveedor_inactivo', '4')).status === 404);
    afirmar('6C: el gerente no cambia los datos de la empresa (403)', (await ponerEmpresa('empresa.ciudad', 'X', G2.frasco)).status === 403);
    afirmar('WhatsApp sin indicativo -> 400', (await ponerEmpresa('empresa.whatsapp', '3001234567')).status === 400);
    const wa = await ponerEmpresa('empresa.whatsapp', '+57 300 123 4567');
    afirmar('WhatsApp con indicativo se guarda compacto', wa.status === 200 && wa.json.valor === '+573001234567');
    // Redes sociales sin lista fija (tabla propia; se guarda la lista completa).
    // EN: Social networks without a fixed list (own table; the full list is saved).
    const redesAntes = await pedir(A.frasco, '/api/empresa/redes');
    afirmar('5B.3: las redes de la semilla: Instagram, Facebook y TikTok, visibles y sin enlace propio', redesAntes.status === 200
      && redesAntes.json.redes.map(x => `${x.red}:${x.visible}:${x.url}`).join(',') === 'instagram:true:null,facebook:true:null,tiktok:true:null'
      && redesAntes.json.maximo === 3 && redesAntes.json.catalogo.length >= 8, JSON.stringify(redesAntes.json?.redes));
    afirmar('5B.3: ya no son parámetros (redes.*)', !todos().some(p => p.clave.startsWith('redes.')));
    const infoBase = await pedir(null, '/api/catalogo/info');
    afirmar('5B.3: una red sin enlace propio no se muestra en el catálogo (no lleva a la página principal de la red)', Array.isArray(infoBase.json?.redes)
      && infoBase.json.redes.length === 0 && !('instagram' in infoBase.json), JSON.stringify(infoBase.json?.redes));
    const putRedes = (redes, frasco = A.frasco) => pedir(frasco, '/api/empresa/redes', { method: 'PUT', body: { redes } });
    const cuatro = [{ red: 'youtube', url: 'youtube.com/@vivero', visible: true }, { red: 'instagram', url: '', visible: true },
      { red: 'x', url: 'https://twitter.com/vivero', visible: true }, { red: 'linkedin', url: null, visible: false }];
    const rgR = await putRedes(cuatro);
    afirmar('5B.3: guardar la lista: orden nuevo, red nueva y enlace sin https que se completa', rgR.status === 200
      && rgR.json.redes.map(x => x.red).join(',') === 'youtube,instagram,x,linkedin' && rgR.json.redes[0].url === 'https://youtube.com/@vivero' && rgR.json.redes[1].url === null, JSON.stringify(rgR.json));
    const infoR = await pedir(null, '/api/catalogo/info');
    afirmar('5B.3: el catálogo muestra solo las visibles con enlace, en su orden', infoR.json.redes.map(x => x.red).join(',') === 'youtube,x'
      && infoR.json.redes[0].nombre === 'YouTube' && infoR.json.redes[1].url === 'https://twitter.com/vivero', JSON.stringify(infoR.json.redes));
    afirmar('5B.3: más de 3 visibles en el catálogo -> 400', (await putRedes(cuatro.map(x => ({ ...x, visible: true })))).status === 400);
    afirmar('5B.3: un enlace solo vale para su propia red (otro sitio -> 400)', (await putRedes([{ red: 'instagram', url: 'https://sitio-malo.example/vivero', visible: true }])).status === 400);
    afirmar('5B.3: enlaces peligrosos -> 400', (await putRedes([{ red: 'facebook', url: 'javascript:alert(1)', visible: true }])).status === 400
      && (await putRedes([{ red: 'facebook', url: 'http://facebook.com/vivero', visible: true }])).status === 400
      && (await putRedes([{ red: 'facebook', url: 'https://usuario:clave@facebook.com/x', visible: true }])).status === 400);
    afirmar('5B.3: una red que el sistema no conoce o repetida -> 400', (await putRedes([{ red: 'myspace', url: '', visible: true }])).status === 400
      && (await putRedes([{ red: 'tiktok', visible: true }, { red: 'tiktok', visible: false }])).status === 400 && (await putRedes('nada')).status === 400);
    afirmar('5B.3: el gerente no cambia las redes (403)', (await putRedes([], G2.frasco)).status === 403 && (await pedir(G2.frasco, '/api/empresa/redes')).status === 403);
    const audR = await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'redes_sociales' ORDER BY "AudId" DESC LIMIT 1`);
    afirmar('5B.3: el cambio de redes queda en la auditoría', /youtube \(en el catálogo\) https:\/\/youtube\.com\/@vivero/.test(audR.rows[0]?.detalle || ''), audR.rows[0]?.detalle);
    const detR = (() => { try { return JSON.parse(audR.rows[0]?.detalle); } catch { return null; } })();
    afirmar('redes: la auditoría guarda cómo estaban antes y cómo quedaron (las anteriores no se pierden)', Array.isArray(detR?.redes) && detR.redes.length === 2
      && redesAntes.json.redes.every(x => detR.redes[0].includes(x.red)) && /^youtube \(en el catálogo\)/.test(detR.redes[1]), audR.rows[0]?.detalle);
    afirmar('5B.3: sin redes, el catálogo no muestra ninguna', (await putRedes([])).status === 200 && (await pedir(null, '/api/catalogo/info')).json.redes.length === 0);
    await putRedes(redesAntes.json.redes);   // Vuelve a las de la semilla. | EN: Back to the seed ones.
    const info = await pedir(null, '/api/catalogo/info');
    afirmar('el catálogo público muestra solo datos marcados como públicos', info.status === 200 && info.json.nombre === 'Vivero Las Magnolias' && info.json.whatsapp === '+573001234567' && !('nit' in info.json) && 'correo' in info.json, JSON.stringify(info.json));
    afirmar('el catálogo público incluye horario y ciudad para la sección de contacto (5A.3)', 'horario' in info.json && 'ciudad' in info.json);
    // Ninguna categoría escrita en el código; la presentación del catálogo es un parámetro.
    // EN: No category is hardcoded; the catalog layout is a setting.
    afirmar('la presentación del catálogo es un parámetro público (5A.5)', /^Empresa familiar/.test(info.json.presentacion || ''), info.json.presentacion);
    afirmar('presentación: más de 300 caracteres o con < > -> 400', (await ponerEmpresa('empresa.presentacion', 'x'.repeat(301))).status === 400 && (await ponerEmpresa('empresa.presentacion', 'Hola <b>vivero</b>')).status === 400);
    const pres = await ponerEmpresa('empresa.presentacion', 'Vivero familiar. Consulta lo que tenemos disponible hoy.');
    afirmar('presentación válida -> 200 y el catálogo la muestra', pres.status === 200 && (await pedir(null, '/api/catalogo/info')).json.presentacion === 'Vivero familiar. Consulta lo que tenemos disponible hoy.');
    const htmlCat = fs.readFileSync(path.join(RAIZ, 'public', 'index.html'), 'utf8') + fs.readFileSync(path.join(RAIZ, 'public', 'js', 'catalog.js'), 'utf8');
    const nombresCat = (await ngDb.query('SELECT "CatNom" FROM "Categoria"')).rows.map(x => x.nombre ?? x.CatNom);
    afirmar('el catálogo público no tiene categorías escritas en el código', nombresCat.length > 0 && !nombresCat.some(n => new RegExp(n.split('-')[0], 'i').test(htmlCat)), nombresCat.join(', '));
    const avisoContacto = async () => (await pedir(A.frasco, '/api/notificaciones')).json.items.find(i => i.tipo === 'contacto_catalogo');
    const av1 = await avisoContacto();
    afirmar('con datos de contacto vacíos, el administrador recibe el aviso con lo que falta', !!av1 && /teléfono/.test(av1.detalle) && /horario/.test(av1.detalle) && /correo/.test(av1.detalle) && !/WhatsApp/.test(av1.detalle) && av1.enlace === '#/empresa', av1?.detalle);
    for (const [k, v] of [['empresa.telefono', '607 123 4567'], ['empresa.direccion', 'Km 2 vía principal'], ['empresa.ciudad', 'Bucaramanga'], ['empresa.horario', 'Lunes a sábado, 7 a. m. a 5 p. m.'], ['empresa.correo', 'contacto@vivero.test']]) await ponerEmpresa(k, v);
    afirmar('con todo el contacto lleno, el aviso desaparece', !(await avisoContacto()));
    afirmar('el gerente (sin permiso de editar la empresa) no recibe ese aviso', !(await pedir(G2.frasco, '/api/notificaciones')).json.items.some(i => i.tipo === 'contacto_catalogo'));
    for (const k of ['empresa.telefono', 'empresa.direccion', 'empresa.ciudad', 'empresa.horario', 'empresa.correo']) await ponerEmpresa(k, '');
    await ponerParametro('alertas.meses_proveedor_inactivo', '3'); await ponerEmpresa('empresa.whatsapp', '');

    console.log('\n── Notificaciones ──');
    const nG = await pedir(G2.frasco, '/api/notificaciones');
    afirmar('el gerente ve la alerta de stock bajo', nG.status === 200 && nG.json.items.some(i => i.tipo === 'stock_bajo' && /23 productos/.test(i.titulo)), nG.json?.items?.[0]?.titulo);
    // «Más urgente»: el que está más lejos de su mínimo en proporción (no el que le faltan más unidades).
    // EN: «Most urgent»: the one furthest below its minimum proportionally (not the one missing more units).
    const bajos = (await ngDb.query('SELECT "ProNom" n, "ProSto" s, "ProStoMin" m FROM "Producto" WHERE "ProAct" AND "ProSto" <= "ProStoMin"')).rows
      .map(x => ({ ...x, r: x.m > 0 ? x.s / x.m : 0 })).sort((a, b) => a.r - b.r || (b.m - b.s) - (a.m - a.s) || a.n.localeCompare(b.n));
    const avisoBajo = nG.json.items.find(i => i.tipo === 'stock_bajo');
    afirmar('M3.3: «Más urgente» es el producto más lejos de su mínimo (en porcentaje)', avisoBajo?.detalle.startsWith(`Más urgente: ${bajos[0].n} (`), `${avisoBajo?.detalle} / ${bajos[0].n}`);
    afirmar('el proveedor no recibe alertas de inventario', (await pedir(P.frasco, '/api/notificaciones')).json?.total === 0);
    afirmar('sin sesión no hay notificaciones (401)', (await pedir(null, '/api/notificaciones')).status === 401);

    console.log('\n── Actualización de datos, rol por rol ──');
    {
      const H = (frasco, metodo, ruta, body) => pedir(frasco, ruta, { method: metodo, body });
      const roles = { admin: A.frasco, gerente: G2.frasco, empleado: E.frasco, proveedor: P.frasco };
      const permitido = async (frasco, metodo, ruta, body) => { const s = (await H(frasco, metodo, ruta, body)).status; return s !== 403 && s !== 401; };
      const matriz = async (etiqueta, metodo, ruta, body, esperado) => {
        const real = {}; for (const [rol, frasco] of Object.entries(roles)) real[rol] = await permitido(frasco, metodo, ruta, body);
        afirmar(`${etiqueta}: ${JSON.stringify(esperado)}`, Object.entries(esperado).every(([r, v]) => real[r] === v), JSON.stringify(real));
      };
      await matriz('editar productos', 'PUT', '/api/productos/999999', prodBase, { admin: true, gerente: true, empleado: false, proveedor: false });
      await matriz('editar cualquier proveedor', 'PUT', '/api/proveedores/999999', { ciudad: 'X' }, { admin: true, gerente: true, empleado: false, proveedor: false });
      await matriz('editar la empresa propia (Mi empresa)', 'GET', '/api/mi-proveedor', undefined, { admin: true, gerente: false, empleado: false, proveedor: true });
      await matriz('ver usuarios (6G: el gerente, para desbloquear)', 'GET', '/api/admin/usuarios', undefined, { admin: true, gerente: true, empleado: false, proveedor: false });
      await matriz('crear usuarios', 'POST', '/api/admin/usuarios', {}, { admin: true, gerente: false, empleado: false, proveedor: false });
      await matriz('cambiar parámetros del sistema', 'GET', '/api/parametros', undefined, { admin: true, gerente: false, empleado: false, proveedor: false });
      await matriz('6C: ver la empresa', 'GET', '/api/empresa', undefined, { admin: true, gerente: false, empleado: false, proveedor: false });
      await matriz('6C: ver las unidades de medida', 'GET', '/api/unidades', undefined, { admin: true, gerente: false, empleado: false, proveedor: false });
      await matriz('6C: ver el correo', 'GET', '/api/admin/correo', undefined, { admin: true, gerente: false, empleado: false, proveedor: false });
      await matriz('6D: ver la auditoría de cambios', 'GET', '/api/auditoria/cambios?limite=1', undefined, { admin: true, gerente: true, empleado: false, proveedor: false });
      await matriz('6D: ver la bitácora de seguridad', 'GET', '/api/auditoria/seguridad?limite=1', undefined, { admin: true, gerente: true, empleado: false, proveedor: false });
      await matriz('6D: exportar la auditoría', 'POST', '/api/auditoria/exportar', { pestana: 'cambios', formato: 'nada' }, { admin: true, gerente: true, empleado: false, proveedor: false });

      // ── 6D: pantalla de auditoría ── | EN: ── 6D: audit screen ──
      {
        const AU = (frasco, ruta) => H(frasco, 'GET', `/api/auditoria${ruta}`);
        const op = (await AU(G2.frasco, '/opciones')).json;
        const yoG = op?.personas.find(p => p.email === 'gerente@vivero.com');
        afirmar('6D: las opciones dicen qué puede hacer el gerente y traen personas, módulos y acciones en palabras', op?.puede.cambios && op.puede.seguridad && op.puede.exportar && !!yoG
          && op.modulos.some(m => m.valor === 'producto' && m.texto === 'Inventario') && op.acciones.some(a => a.valor === 'producto_modificado' && a.texto === 'Modificó el producto')
          && op.eventos.some(e => e.valor === 'login_ok' && e.texto === 'Ingresó'), JSON.stringify(op?.puede));
        const mod = (await ngDb.query(`SELECT "AudEntId" AS ent FROM "Auditoria" WHERE "AudAcc" = 'producto_modificado' AND "AudDet" LIKE '%"precio_base":[%' ORDER BY "AudId" DESC LIMIT 1`)).rows[0];
        const hist = (await AU(G2.frasco, `/cambios?modulo=producto&registro=${mod.ent}`)).json;
        const nomProd = (await ngDb.query('SELECT "ProNom" FROM "Producto" WHERE "ProId" = $1', [mod.ent])).rows[0].nombre;
        afirmar('6D: el historial de un producto trae solo ese producto, con su nombre y el detalle en palabras («Costo unitario: 10.000 → 20.000»)',
          hist.filas.length > 0 && hist.filas.every(f => f.entidad === 'producto' && f.entidad_id === mod.ent) && hist.filas.some(f => f.registro === nomProd && f.modulo === 'Inventario'
            && f.detalle.some(l => /^Costo unitario: [\d.]+ → [\d.]+$/.test(l))), JSON.stringify(hist.filas.slice(0, 2)));
        const p1 = (await AU(G2.frasco, '/cambios?limite=2')).json, p2 = (await AU(G2.frasco, `/cambios?limite=2&antes=${p1.filas.at(-1).id}`)).json;
        afirmar('6D: la lista va por partes, de la más nueva a la más vieja, sin repetir', p1.filas.length === 2 && p1.mas === true && p2.filas.length > 0
          && p1.filas[0].id > p1.filas[1].id && p2.filas[0].id < p1.filas[1].id);
        const deG = (await AU(G2.frasco, `/cambios?persona=${yoG.id}&limite=20`)).json;
        afirmar('6D: filtrar por persona trae solo lo que ella hizo (con su nombre y rol)', deG.filas.length > 0 && deG.filas.every(f => f.persona_id === yoG.id && f.rol === 'Gerente'), JSON.stringify(deG.filas[0]));
        const viejo = (await ngDb.query(`INSERT INTO "Auditoria"("AudAcc", "AudDet") VALUES ('Prueba Acción Manual', 'Texto libre de prueba 6D') RETURNING "AudId"`)).rows[0].id;
        const libre = (await AU(G2.frasco, '/cambios?q=' + encodeURIComponent('Texto libre de prueba 6D'))).json.filas;
        afirmar('6D: un registro viejo escrito a mano se muestra tal cual (sin módulo, «Sistema»)', libre.length === 1 && libre[0].accion_texto === 'Prueba Acción Manual'
          && libre[0].detalle[0] === 'Texto libre de prueba 6D' && libre[0].modulo === 'Sin módulo (datos anteriores)' && libre[0].persona === 'Sistema', JSON.stringify(libre));
        await ngDb.query('DELETE FROM "Auditoria" WHERE "AudId" = $1', [viejo]);
        afirmar('6D: filtros inválidos -> 400 (fecha, persona, registro sin módulo, desde después de hasta)', (await AU(G2.frasco, '/cambios?desde=2026-13-45')).status === 400
          && (await AU(G2.frasco, '/cambios?persona=abc')).status === 400 && (await AU(G2.frasco, '/cambios?registro=5')).status === 400
          && (await AU(G2.frasco, '/cambios?desde=2026-12-10&hasta=2026-12-01')).status === 400 && (await AU(G2.frasco, '/seguridad?desde=ayer')).status === 400);
        const hoy = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Bogota' }).format(new Date());
        const deHoy = (await AU(G2.frasco, `/cambios?desde=${hoy}&hasta=${hoy}&limite=5`)).json;
        afirmar('6D: filtrar por fechas (días de Colombia)', deHoy.filas.length > 0 && (await AU(G2.frasco, '/cambios?hasta=2000-01-01')).json.filas.length === 0);
        await pedir(null, '/api/auth/login', { method: 'POST', body: { email: 'nadie-6d@vivero.test', password: 'clave-que-no' } });
        const fallo = (await AU(G2.frasco, '/seguridad?accion=login_fallido&q=nadie-6d')).json.filas;
        afirmar('6D: la pestaña Seguridad muestra el intento fallido con el correo que se escribió, en palabras', fallo.length >= 1 && fallo[0].persona === 'nadie-6d@vivero.test'
          && fallo[0].accion_texto === 'Intento de ingreso fallido' && 'ip' in fallo[0] && 'equipo' in fallo[0], JSON.stringify(fallo[0]));
        const ingresos = (await AU(G2.frasco, `/seguridad?persona=${yoG.id}&accion=login_ok&limite=3`)).json.filas;
        afirmar('6D: Seguridad filtra por persona y evento («Ingresó», con su equipo)', ingresos.length > 0 && ingresos.every(f => f.persona_id === yoG.id && f.accion_texto === 'Ingresó'));

        // Exportar y verificar. | EN: Export and verify.
        const bajar = async (frasco, body) => {
          const r = await fetch(NG + '/api/auditoria/exportar', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: frasco.header }, body: JSON.stringify(body) });
          const archivo = Buffer.from(await r.arrayBuffer());
          return { status: r.status, archivo, huella: r.headers.get('x-huella'), nombre: r.headers.get('x-archivo'), tipo: r.headers.get('content-type') };
        };
        const sha = b => require('crypto').createHash('sha256').update(b).digest('hex');
        const xl = await bajar(G2.frasco, { pestana: 'cambios', formato: 'excel', filtros: { modulo: 'producto', registro: String(mod.ent) } });
        const regXl = (await ngDb.query(`SELECT "AudCueId", "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'auditoria_exportada' ORDER BY "AudId" DESC LIMIT 1`)).rows[0];
        const detXl = JSON.parse(regXl?.detalle || '{}');
        afirmar('6D: exportar a Excel: un .xlsx real cuya huella SHA-256 es la del archivo', xl.status === 200 && /spreadsheetml/.test(xl.tipo) && xl.archivo.subarray(0, 2).toString() === 'PK'
          && xl.huella === sha(xl.archivo) && /^auditoria-cambios-\d{8}-\d{6}\.xlsx$/.test(xl.nombre), JSON.stringify({ s: xl.status, n: xl.nombre }));
        afirmar('6D: la exportación queda en la auditoría con quién, filtros en palabras, filas y huella', regXl?.usuario_id === yoG.id && detXl.huella === xl.huella && detXl.formato === 'excel'
          && detXl.filas === hist.filas.length && /módulo: Inventario/.test(detXl.filtros) && detXl.filtros.includes(`registro n.º ${mod.ent}`), regXl?.detalle);
        const pdf = await bajar(G2.frasco, { pestana: 'seguridad', formato: 'pdf', filtros: { accion: 'login_fallido' } });
        afirmar('6D: exportar Seguridad a PDF: un PDF real con su huella', pdf.status === 200 && pdf.tipo === 'application/pdf' && pdf.archivo.subarray(0, 5).toString() === '%PDF-' && pdf.huella === sha(pdf.archivo));
        const verificar = (frasco, b) => pedir(frasco, '/api/auditoria/verificar', { method: 'POST', raw: b, tipo: 'application/octet-stream' });
        const ok = (await verificar(G2.frasco, xl.archivo)).json;
        afirmar('6D: verificar el archivo tal cual: coincide y dice quién lo exportó, cuándo y con qué filtros', ok?.coincide === true && ok.huella === xl.huella && ok.exportacion.formato === 'excel'
          && /gerente@vivero\.com/.test(ok.exportacion.persona) && ok.exportacion.filtros === detXl.filtros, JSON.stringify(ok));
        const cambiado = Buffer.from(pdf.archivo); cambiado[cambiado.length - 10] ^= 1;
        const no = (await verificar(G2.frasco, cambiado)).json;
        afirmar('6D: un byte cambiado ya no coincide', no?.coincide === false && no.huella !== pdf.huella && (await verificar(G2.frasco, pdf.archivo)).json.coincide === true);
        afirmar('6D: verificar sin archivo -> 400; el empleado no verifica (403)', (await verificar(G2.frasco, Buffer.alloc(0))).status === 400 && (await verificar(E.frasco, xl.archivo)).status === 403);
        afirmar('6D: exportar con formato o pestaña inválidos -> 400; el empleado no exporta (403)', (await bajar(G2.frasco, { pestana: 'cambios', formato: 'csv' })).status === 400
          && (await bajar(G2.frasco, { pestana: 'otra', formato: 'pdf' })).status === 400 && (await bajar(E.frasco, { pestana: 'cambios', formato: 'pdf' })).status === 403);
        afirmar('6D: la exportación aparece en la propia auditoría («Exportó la auditoría», módulo Auditoría)',
          (await AU(G2.frasco, '/cambios?modulo=auditoria&limite=5')).json.filas.some(f => f.accion_texto === 'Exportó la auditoría' && f.detalle.some(l => l === `Huella SHA-256: ${xl.huella}`)));
        // Que todo deje rastro: la foto de un artículo (antes no quedaba).
        // EN: Everything leaves a trace: item photos.
        const art = (await ngDb.query(`SELECT "PrvArtId" AS aid, "PrvArtPrvId" AS prv FROM "ProveedorArticulo" WHERE "PrvArtAct" ORDER BY "PrvArtId" LIMIT 1`)).rows[0];
        const fotoArt = metodo => pedir(G2.frasco, `/api/proveedores/${art.prv}/articulos/${art.aid}/foto`, { method: metodo, ...(metodo === 'PUT' ? { raw: PNG, tipo: 'image/png' } : {}) });
        const subida = await fotoArt('PUT'), quitada = await fotoArt('DELETE'), otraVez = await fotoArt('DELETE');
        const rastro = (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'articulo_foto' AND "AudEntId" = $1 ORDER BY "AudId"`, [art.prv])).rows.map(x => JSON.parse(x.detalle));
        afirmar('6D: subir y quitar la foto de un artículo queda en la auditoría (quitar sin foto no deja un registro vacío)', subida.status === 200 && quitada.status === 200 && otraVez.status === 200
          && rastro.length === 2 && rastro[0].foto === 'nueva' && rastro[1].foto === 'quitada' && rastro[0].articulo === art.aid && rastro[0].por === 'vivero', JSON.stringify({ s: subida.status, e: subida.json?.error, rastro }));
        afirmar('6D: la app no puede cambiar ni borrar la auditoría ni la bitácora (permisos de la base)', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "Auditoria"')).ok
          && !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "Auditoria" SET "AudAcc" = 'x'`)).ok && !(await comoApp(cfg.identidad, cfg.identidad.database, 'DELETE FROM "BitacoraSeguridad"')).ok
          && !(await comoApp(cfg.identidad, cfg.identidad.database, `UPDATE "BitacoraSeguridad" SET "BitSegTip" = 'logout'`)).ok);
      }
      // ── 6E: menú configurable ── | EN: ── 6E: configurable menu ──
      {
        await matriz('6E: ver la configuración del menú', 'GET', '/api/menu/configuracion', undefined, { admin: true, gerente: false, empleado: false, proveedor: false });
        await matriz('6E: guardar el menú', 'PUT', '/api/menu', {}, { admin: true, gerente: false, empleado: false, proveedor: false });
        const MN = (frasco, metodo = 'GET', ruta = '', body) => H(frasco, metodo, `/api/menu${ruta}`, body);
        const rutas = m => [...m.arriba.map(p => p.ruta), ...m.grupos.flatMap(g => g.pantallas.map(p => p.ruta))];
        const [mA, mG, mP] = [(await MN(A.frasco)).json, (await MN(G2.frasco)).json, (await MN(P.frasco)).json];
        afirmar('6E: cada uno recibe su menú ya filtrado: el admin ve «Menú» en Configuración; el gerente no; el proveedor solo «Mi empresa»',
          mA.grupos.find(g => g.nombre === 'Configuración')?.pantallas.some(p => p.ruta === 'menu' && p.titulo === 'Menú') && !rutas(mG).includes('menu') && rutas(mG).includes('inventario')
          && mP.grupos.length === 1 && mP.grupos[0].nombre === 'Mi empresa' && ['mi-empresa', 'perfil'].every(r => rutas(mP).includes(r)) && !rutas(mP).includes('inventario')
          && !rutas(mA).includes('mi-empresa'), JSON.stringify(mP));
        afirmar('6E: «Pronto» marca solo lo que falta hacer: con la recepción (7D) ya no queda ninguna', mA.grupos.flatMap(g => g.pantallas).every(p => p.pronto !== true)
          && mA.grupos.flatMap(g => g.pantallas).some(p => p.ruta === 'recepcion'));
        const cfg0 = (await MN(A.frasco, 'GET', '/configuracion')).json;
        const gid = n => cfg0.grupos.find(g => g.nombre === n).id;
        afirmar('6E: la configuración trae el menú de hoy (Inicio arriba y 5 grupos), las pantallas con su permiso y los roles con sus permisos efectivos',
          cfg0.arriba.join() === 'dashboard' && cfg0.grupos.map(g => g.nombre).join() === 'Operación,Personal,Configuración,Control,Mi empresa' && /^[0-9a-f]{16}$/.test(cfg0.version)
          && cfg0.pantallas.find(p => p.ruta === 'auditoria').permiso.join() === 'auditoria.ver,auditoria.seguridad' && cfg0.roles.find(r => r.nombre === 'proveedor')?.externo === true
          && cfg0.roles.find(r => r.nombre === 'gerente')?.permisos.includes('auditoria.exportar') && !cfg0.roles.some(r => r.nombre === 'externo'), JSON.stringify(cfg0.roles?.map(r => r.nombre)));
        const base = () => ({ version: cfg0.version, arriba: [...cfg0.arriba], grupos: cfg0.grupos.map(g => ({ id: g.id, nombre: g.nombre, activo: g.activo, pantallas: [...g.pantallas] })) });
        const con = cambio => { const b = base(); cambio(b); return b; };
        const guardar = body => MN(A.frasco, 'PUT', '', body);
        const malos = [
          ['otra versión (alguien guardó antes) -> 409', con(b => { b.version = '0000000000000000'; }), 409],
          ['falta una pantalla', con(b => { b.grupos[0].pantallas.pop(); }), 400],
          ['una pantalla que no existe', con(b => { b.arriba.push('inventada'); }), 400],
          ['una pantalla dos veces', con(b => { b.arriba.push('inventario'); }), 400],
          ['dos grupos con el mismo nombre (sin importar mayúsculas)', con(b => { b.grupos.push({ nombre: 'operación', pantallas: [] }); }), 400],
          ['desactivar un grupo que tiene pantallas', con(b => { b.grupos[1].activo = false; }), 400],
          ['falta un grupo (no se borran)', con(b => { b.grupos.splice(3, 1); b.arriba.push('auditoria'); }), 400],
          ['nombre de una letra', con(b => { b.grupos[0].nombre = 'O'; }), 400],
          ['un grupo que no existe', con(b => { b.grupos.push({ id: 999999, nombre: 'Fantasma', pantallas: [] }); }), 400],
        ];
        const res = []; for (const [, body, st] of malos) res.push((await guardar(body)).status === st);
        afirmar('6E: validaciones al guardar el menú (versión, pantallas, nombres, grupos)', res.every(Boolean), JSON.stringify(malos.map(([n], i) => `${n}: ${res[i]}`)));
        const audAntes = (await ngDb.query(`SELECT count(*)::int n FROM "Auditoria" WHERE "AudAcc" = 'menu_modificado'`)).rows[0].n;
        // Grupo nuevo «Compras» primero con Órdenes y Recepción; Control pasa a llamarse Seguimiento.
        // EN: New group, rename.
        const nuevo = con(b => {
          const op = b.grupos.find(g => g.nombre === 'Operación');
          op.pantallas = op.pantallas.filter(r => !['ordenes', 'recepcion'].includes(r));
          b.grupos.find(g => g.nombre === 'Control').nombre = 'Seguimiento';
          b.grupos.unshift({ nombre: '  Compras  ', pantallas: ['recepcion', 'ordenes'] });
        });
        const g1 = await guardar(nuevo);
        const mA1 = (await MN(A.frasco)).json;
        afirmar('6E: guardar crea el grupo, renombra, mueve y ordena; el menú de todos cambia al instante', g1.status === 200 && g1.json.version !== cfg0.version
          && mA1.grupos.map(g => g.nombre).join() === 'Compras,Operación,Personal,Configuración,Seguimiento' && mA1.grupos[0].pantallas.map(p => p.ruta).join() === 'recepcion,ordenes',
          JSON.stringify({ st: g1.status, e: g1.json?.error, g: mA1.grupos?.map(g => g.nombre) }));
        const aud = (await ngDb.query(`SELECT "AudDet", "AudEnt" FROM "Auditoria" WHERE "AudAcc" = 'menu_modificado' ORDER BY "AudId" DESC LIMIT 1`)).rows[0];
        const det = JSON.parse(aud.detalle);
        // Un grupo nuevo no cambia el orden entre los que ya estaban.
        // EN: A new group does not reorder the existing ones.
        afirmar('6E: queda en la auditoría en palabras (grupo nuevo, renombrado, pantallas movidas)', aud.entidad === 'menu' && det.grupos_creados?.join() === 'Compras'
          && det.grupos_renombrados?.join() === 'Control → Seguimiento' && det.pantallas_movidas?.includes('Órdenes de compra: Operación → Compras') && !det.orden_grupos, aud.detalle);
        const lineas = (await H(A.frasco, 'GET', '/api/auditoria/cambios?modulo=menu&limite=1')).json.filas[0];
        afirmar('6E: la pantalla Auditoría lo muestra como «Modificó el menú», módulo Menú', lineas.accion_texto === 'Modificó el menú' && lineas.modulo === 'Menú'
          && lineas.detalle.includes('Grupos renombrados: Control → Seguimiento'), JSON.stringify(lineas.detalle));
        const cfg1 = (await MN(A.frasco, 'GET', '/configuracion')).json;
        const igual = await guardar({ version: cfg1.version, arriba: cfg1.arriba, grupos: cfg1.grupos });
        afirmar('6E: guardar sin cambios no ensucia la auditoría', igual.status === 200 && igual.json.cambios === null
          && (await ngDb.query(`SELECT count(*)::int n FROM "Auditoria" WHERE "AudAcc" = 'menu_modificado'`)).rows[0].n === audAntes + 1);
        // Intercambiar dos nombres y desactivar Compras vacío. | EN: Swap two names and deactivate the empty group.
        const cambio2 = { version: cfg1.version, arriba: cfg1.arriba, grupos: cfg1.grupos.map(g => ({ ...g, pantallas: [...g.pantallas] })) };
        const [gc, gop, gper] = ['Compras', 'Operación', 'Personal'].map(n => cambio2.grupos.find(g => g.nombre === n));
        gop.pantallas.push(...gc.pantallas); gc.pantallas = []; gc.activo = false; gop.nombre = 'Personal'; gper.nombre = 'Operación';
        const g2 = await guardar(cambio2);
        const mA2 = (await MN(A.frasco)).json, cfg2 = (await MN(A.frasco, 'GET', '/configuracion')).json;
        afirmar('6E: dos grupos pueden intercambiar su nombre; un grupo vacío se desactiva (no sale en el menú, sigue en la configuración)', g2.status === 200
          && mA2.grupos[0].nombre === 'Personal' && mA2.grupos[0].pantallas.some(p => p.ruta === 'inventario') && !mA2.grupos.some(g => g.nombre === 'Compras')
          && cfg2.grupos.find(g => g.nombre === 'Compras')?.activo === false, JSON.stringify({ st: g2.status, e: g2.json?.error }));
        // Una pantalla que no está guardada (p. ej. una nueva del código) aparece sola al final de su grupo inicial.
        // EN: A screen not stored (e.g. a new one in code) shows up at the end of its initial group.
        await ngDb.query(`DELETE FROM "MenuPantalla" WHERE "MenPanRut" = 'unidades'`);
        const cfg3 = (await MN(A.frasco, 'GET', '/configuracion')).json;
        afirmar('6E: una pantalla nueva del código aparece sola, al final de su grupo', cfg3.grupos.find(g => g.nombre === 'Configuración').pantallas.at(-1) === 'unidades');
        // Volver al menú inicial (Compras queda inactivo: no se borra).
        // EN: Back to the initial menu (Compras stays inactive).
        const vuelta = { version: cfg3.version, arriba: cfg0.arriba, grupos: [...cfg0.grupos.map(g => ({ ...g, pantallas: [...g.pantallas] })), { ...cfg3.grupos.find(g => g.nombre === 'Compras'), pantallas: [] }] };
        const g3 = await guardar(vuelta);
        afirmar('6E: se puede volver al menú inicial', g3.status === 200 && (await MN(A.frasco)).json.grupos.map(g => g.nombre).join() === 'Operación,Personal,Configuración,Control', JSON.stringify(g3.json?.error));
        // Mover un grupo: Control primero, y de vuelta. | EN: Move a group: Control first, and back.
        const cfg4 = (await MN(A.frasco, 'GET', '/configuracion')).json, mover = { version: cfg4.version, arriba: cfg4.arriba, grupos: cfg4.grupos.map(g => ({ ...g })) };
        const ctl = mover.grupos.findIndex(g => g.nombre === 'Control'); mover.grupos.unshift(...mover.grupos.splice(ctl, 1));
        const g4 = await guardar(mover);
        const detV = JSON.parse((await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'menu_modificado' ORDER BY "AudId" DESC LIMIT 1`)).rows[0].detalle);
        afirmar('6E: mover un grupo queda como «Orden de los grupos» (antes → después)', g4.status === 200 && detV.orden_grupos?.[0] === 'Operación · Personal · Configuración · Control · Mi empresa'
          && detV.orden_grupos?.[1] === 'Control · Operación · Personal · Configuración · Mi empresa', JSON.stringify(detV));
        const cfg5 = (await MN(A.frasco, 'GET', '/configuracion')).json;
        await guardar({ version: cfg5.version, arriba: cfg5.arriba, grupos: [...cfg5.grupos.slice(1, 4), cfg5.grupos[0], ...cfg5.grupos.slice(4)] });
        afirmar('6E: el nombre de un grupo no se repite tampoco en la base', !(await ngDb.query(`INSERT INTO "MenuGrupo" ("MenGruNom", "MenGruOrd") VALUES ('CONTROL', 9)`).then(() => true, () => false)));
      }
      // ── 6F: preguntas de seguridad ── | EN: ── 6F: security questions ──
      {
        await matriz('6F: ver el banco de preguntas', 'GET', '/api/preguntas', undefined, { admin: true, gerente: false, empleado: false, proveedor: false });
        await matriz('6F: crear preguntas', 'POST', '/api/preguntas', { texto: '' }, { admin: true, gerente: false, empleado: false, proveedor: false });
        await matriz('6F: ver las propias (todas las cuentas)', 'GET', '/api/mis-preguntas', undefined, { admin: true, gerente: true, empleado: true, proveedor: true });
        await matriz('6F: reiniciar las de otro', 'POST', '/api/admin/usuarios/00000000-0000-4000-8000-000000000000/reiniciar-preguntas', undefined, { admin: true, gerente: false, empleado: false, proveedor: false });
        const MP = (frasco, metodo = 'GET', ruta = '', body) => H(frasco, metodo, `/api/mis-preguntas${ruta}`, body);
        const PB = (metodo = 'GET', ruta = '', body) => H(A.frasco, metodo, `/api/preguntas${ruta}`, body);
        const yoE = (await pedir(E.frasco, '/api/me')).json.id;
        const eventos = async tipo => (await idDb.query('SELECT count(*)::int n FROM "BitacoraSeguridad" WHERE "BitSegCueId" = $1 AND "BitSegTip" = $2', [yoE, tipo])).rows[0].n;
        const m0 = (await MP(E.frasco)).json;
        afirmar('6F: las cuentas de demostración ya tienen sus 5 preguntas (solo el texto, nunca la respuesta)', m0.completas === true && m0.preguntas.length === 5 && m0.cuantas === 5
          && m0.preguntas.every(p => p.texto.startsWith('¿') && !('respuesta' in p) && !('respuesta_hash' in p)), JSON.stringify(m0));
        const banco0 = (await PB()).json;
        afirmar('6F: el banco trae las 20 preguntas, el mínimo (8) y cuántas personas usa cada una', banco0.preguntas.length === 20 && banco0.minimo === 8 && banco0.cuantas === 5
          && banco0.preguntas[0].cuentas >= 4 && banco0.preguntas.every(p => p.activa), JSON.stringify(banco0.preguntas[0]));
        const ops = (await MP(E.frasco, 'GET', '/opciones')).json;
        // Cada persona elige: se ofrecen todas las activas. | EN: All active ones are offered.
        afirmar('6F: para elegir se ofrecen las 20 activas (solo id y texto)', ops.length === 20 && ops.map(p => p.id).sort((x, y) => x - y).join() === banco0.preguntas.map(p => p.id).sort((x, y) => x - y).join()
          && ops.every(p => Object.keys(p).join() === 'id,texto'), JSON.stringify(ops.slice(0, 2)));
        const ids5 = ops.slice(3, 8).map(p => p.id);
        const rs = (ids, resp = ['Bogotá', 'Firulais', 'Rosa', 'Azul marino', 'La Cumbre']) => ids.map((id, i) => ({ pregunta_id: id, respuesta: resp[i] }));
        const malas = [
          ['solo 4 respuestas', { clave: CLAVE, respuestas: rs(ids5).slice(0, 4) }],
          ['una pregunta dos veces', { clave: CLAVE, respuestas: rs([ids5[0], ids5[0], ...ids5.slice(2)]) }],
          ['la misma respuesta sin importar mayúsculas ni tildes', { clave: CLAVE, respuestas: rs(ids5, ['Bogotá', '  BOGOTA ', 'Rosa', 'Azul', 'Cumbre']) }],
          ['una respuesta de una letra', { clave: CLAVE, respuestas: rs(ids5, ['B', 'Firulais', 'Rosa', 'Azul', 'Cumbre']) }],
          ['una pregunta que no existe', { clave: CLAVE, respuestas: rs([999999, ...ids5.slice(1)]) }],
        ];
        const rMalas = []; for (const [, body] of malas) rMalas.push(await MP(E.frasco, 'PUT', '', body));
        afirmar('6F: validaciones al guardar (5 respuestas, sin repetir pregunta ni respuesta, 2 a 60 letras, preguntas del banco) -> 400',
          rMalas.every(r => r.status === 400) && rMalas[1].json.campo === 'pregunta1' && rMalas[2].json.campo === 'respuesta1' && rMalas[3].json.campo === 'respuesta0',
          JSON.stringify(rMalas.map((r, i) => `${malas[i][0]}: ${r.status} ${r.json?.error}`)));
        const fall0 = await eventos('preguntas_clave_fallida');
        const malaClave = await MP(E.frasco, 'PUT', '', { clave: 'equivocada', respuestas: rs(ids5) });
        afirmar('6F: con la contraseña equivocada no se guardan y queda en la bitácora', malaClave.status === 400 && malaClave.json.campo === 'clave'
          && (await eventos('preguntas_clave_fallida')) === fall0 + 1 && (await MP(E.frasco)).json.preguntas[0].id === m0.preguntas[0].id);
        const camb0 = await eventos('preguntas_cambiadas');
        const ok1 = await MP(E.frasco, 'PUT', '', { clave: CLAVE, respuestas: rs(ids5) });
        const filas = (await idDb.query('SELECT "CuePreHue", "CuePreAct" FROM "CuentaPregunta" WHERE "CuePreCueId" = $1', [yoE])).rows;
        afirmar('6F: cambiarlas: quedan las 5 nuevas, las anteriores inactivas (no se borran) y el evento «cambiadas»', ok1.status === 200 && ok1.json.completas
          && ok1.json.preguntas.map(p => p.id).sort().join() === [...ids5].sort().join() && filas.length === 10 && filas.filter(f => f.vigente).length === 5
          && (await eventos('preguntas_cambiadas')) === camb0 + 1, JSON.stringify(ok1.json));
        afirmar('6F: la respuesta se guarda como huella argon2id, sin el texto', filas.every(f => /^\$argon2id\$/.test(f.respuesta_hash) && !/bogot|firulais/i.test(f.respuesta_hash)));
        // Reiniciar: el admin las deja sin efecto; la persona vuelve a «pendientes». | EN: Reset by the admin.
        const reini = await H(A.frasco, 'POST', `/api/admin/usuarios/${yoE}/reiniciar-preguntas`);
        const lista1 = (await H(A.frasco, 'GET', '/api/admin/usuarios')).json;
        afirmar('6F: el admin las reinicia: la persona queda pendiente, con evento y auditoría', reini.status === 200 && (await MP(E.frasco)).json.completas === false
          && lista1.find(u => u.id === yoE)?.preguntasCompletas === false && lista1.find(u => u.email === 'gerente@vivero.com')?.preguntasCompletas === true
          && (await eventos('preguntas_reiniciadas')) === 1
          && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'preguntas_reiniciadas' AND "AudDet" = 'empleado@vivero.com'`)).rowCount === 1, JSON.stringify(reini.json));
        afirmar('6F: reiniciar otra vez -> 409; una cuenta que no existe -> 404', (await H(A.frasco, 'POST', `/api/admin/usuarios/${yoE}/reiniciar-preguntas`)).status === 409
          && (await H(A.frasco, 'POST', '/api/admin/usuarios/00000000-0000-4000-8000-000000000000/reiniciar-preguntas')).status === 404);
        const conf0 = await eventos('preguntas_configuradas');
        const ok2 = await MP(E.frasco, 'PUT', '', { clave: CLAVE, respuestas: rs(ids5) });
        afirmar('6F: tras el reinicio las responde de nuevo: evento «configuradas» (primera vez)', ok2.status === 200 && ok2.json.completas && (await eventos('preguntas_configuradas')) === conf0 + 1);
        // El banco. | EN: The bank.
        const nueva = await PB('POST', '', { texto: '  cuál es el nombre de tu primer jefe ' });
        afirmar('6F: crear una pregunta agrega ¿?, la mayúscula y limpia los espacios', nueva.status === 201 && nueva.json.texto === '¿Cuál es el nombre de tu primer jefe?' && nueva.json.activa, JSON.stringify(nueva.json));
        afirmar('6F: no se repite una pregunta (sin importar mayúsculas ni tildes) -> 409; muy corta -> 400',
          (await PB('POST', '', { texto: '¿CUAL es el nombre de tu primer jefe?' })).status === 409 && (await PB('POST', '', { texto: 'Hola' })).status === 400);
        const corr = await PB('PUT', `/${nueva.json.id}`, { texto: '¿Cómo se llamaba tu primer jefe?' });
        afirmar('6F: corregir el texto', corr.status === 200 && corr.json.texto === '¿Cómo se llamaba tu primer jefe?' && !('antes' in corr.json));
        // Desactivar una que el gerente tiene: queda pendiente; al activarla vuelve a estar completo.
        // EN: Deactivating one the manager has makes them pending; reactivating restores it.
        const delG = (await MP(G2.frasco)).json.preguntas[0];
        const des = await PB('PATCH', `/${delG.id}`, { activa: false });
        const mG = (await MP(G2.frasco)).json;
        afirmar('6F: desactivar una pregunta: quien la tenía queda pendiente (la verá «Ya no se usa») y no se ofrece para elegir', des.status === 200 && des.json.activa === false && !('cambio' in des.json)
          && mG.completas === false && mG.preguntas.find(p => p.id === delG.id)?.activa === false
          && !(await MP(G2.frasco, 'GET', '/opciones')).json.some(p => p.id === delG.id));
        await PB('PATCH', `/${delG.id}`, { activa: true });
        afirmar('6F: al activarla de nuevo vuelve a estar completo', (await MP(G2.frasco)).json.completas === true);
        // Mínimo 8 activas. | EN: At least 8 active.
        const activasIds = (await PB()).json.preguntas.filter(p => p.activa).map(p => p.id);
        const sobran = activasIds.slice(8);
        await idDb.query('UPDATE "PreguntaSeguridad" SET "PreSegAct" = false WHERE "PreSegId" = ANY($1::int[])', [sobran]);
        const min = await PB('PATCH', `/${activasIds[0]}`, { activa: false });
        await idDb.query('UPDATE "PreguntaSeguridad" SET "PreSegAct" = true WHERE "PreSegId" = ANY($1::int[])', [sobran]);
        afirmar('6F: con 8 activas no se desactiva otra -> 409', min.status === 409 && /al menos 8/.test(min.json?.error), JSON.stringify(min.json));
        const aud = (await ngDb.query(`SELECT "AudAcc", "AudDet" FROM "Auditoria" WHERE "AudEnt" = 'pregunta_seguridad' ORDER BY "AudId"`)).rows;
        afirmar('6F: los cambios al banco quedan en la auditoría (creada, corregida con antes → después, desactivada, activada)',
          aud.map(a => a.accion).join() === 'pregunta_creada,pregunta_modificada,pregunta_desactivada,pregunta_activada'
          && JSON.parse(aud[1].detalle).texto?.join(' → ') === '¿Cuál es el nombre de tu primer jefe? → ¿Cómo se llamaba tu primer jefe?', JSON.stringify(aud));
        const cam = (await H(A.frasco, 'GET', '/api/auditoria/cambios?limite=50')).json;
        const filaAud = (cam.filas || cam.registros || cam).find?.(f => f.accion === 'pregunta_modificada');
        afirmar('6F: en la pantalla de auditoría se lee el módulo, la acción y la pregunta', filaAud?.modulo === 'Preguntas de seguridad' && filaAud?.accion_texto === 'Corrigió la pregunta de seguridad'
          && filaAud?.registro === '¿Cómo se llamaba tu primer jefe?', JSON.stringify(filaAud));
        afirmar('6F: nada se borra y la huella no se cambia: la app no puede borrar preguntas ni respuestas, ni cambiar una respuesta',
          !(await comoApp(cfg.identidad, cfg.identidad.database, 'DELETE FROM "CuentaPregunta"')).ok && !(await comoApp(cfg.identidad, cfg.identidad.database, 'DELETE FROM "PreguntaSeguridad"')).ok
          && !(await comoApp(cfg.identidad, cfg.identidad.database, `UPDATE "CuentaPregunta" SET "CuePreHue" = 'x'`)).ok);
        // Cinco contraseñas equivocadas en 15 minutos bloquean el cambio.
        // EN: Five wrong passwords in 15 minutes block it.
        for (let i = 0; i < 5; i++) await MP(E.frasco, 'PUT', '', { clave: 'equivocada', respuestas: rs(ids5) });
        afirmar('6F: tras 5 contraseñas equivocadas en 15 minutos -> 429 (ni con la correcta)', (await MP(E.frasco, 'PUT', '', { clave: CLAVE, respuestas: rs(ids5) })).status === 429);
      }
      // ── 6G: olvidé mi contraseña ── | EN: ── 6G: forgot my password ──
      {
        await matriz('6G: ver la lista de usuarios para desbloquear', 'GET', '/api/admin/usuarios', undefined, { admin: true, gerente: true, empleado: false, proveedor: false });
        const SEC = require('../identity/lib/secret'), { hash: hashP } = require('../identity/lib/password');
        const srv = await servidorSmtpFalso({ clave: 'k' });
        await idDb.query(`INSERT INTO "ServidorCorreo" ("SerCorHos", "SerCorPue", "SerCorUsu", "SerCorCla", "SerCorRem") VALUES ('localhost', $1, 'avisos@vivero.test', $2, '')
          ON CONFLICT ("SerCorId") DO UPDATE SET "SerCorHos" = 'localhost', "SerCorPue" = EXCLUDED."SerCorPue", "SerCorCla" = EXCLUDED."SerCorCla"`, [srv.puerto, SEC.cifrar('k')]);
        try {
          const OLV = email => pedir(null, '/api/auth/olvide', { method: 'POST', body: { email } });
          const ABR = token => pedir(null, '/api/auth/recuperacion/abrir', { method: 'POST', body: { token } });
          const COM = body => pedir(null, '/api/auth/recuperacion/completar', { method: 'POST', body });
          const correos = para => srv.recibidos.filter(m => m.para.includes(para));
          // El cuerpo va en base64 (texto y HTML). | EN: The body is base64 (text and HTML).
          const texto = m => m.datos.split(/\r?\n\r?\n/).map(p => { const t = p.replace(/\s+/g, ''); return /^[A-Za-z0-9+/=]{16,}$/.test(t) ? Buffer.from(t, 'base64').toString('utf8') : p; }).join('\n');
          // El siguiente correo que llegue a esa dirección (después de los ya vistos).
          // EN: The next email to that address.
          const vistos = new Map(), marcar = para => vistos.set(para, correos(para).length);
          const proximo = async para => { const n = (vistos.get(para) || 0) + 1; for (let i = 0; i < 60 && correos(para).length < n; i++) await pausa(100); vistos.set(para, n); return correos(para)[n - 1]; };
          const tokenDe = m => m && texto(m).match(/recover\.html#t=([A-Za-z0-9_-]{43})/)?.[1];
          // Una cuenta con sus 5 respuestas. | EN: An account with its 5 answers.
          const RESP = ['Rojo', 'Perro', 'Cali', 'Tunja', 'Lima'];
          const banco5 = (await idDb.query('SELECT "PreSegId" FROM "PreguntaSeguridad" WHERE "PreSegAct" ORDER BY 1 LIMIT 5')).rows.map(x => x.id);
          const conPreguntas = async (email, rol) => {
            const c = await H(A.frasco, 'POST', '/api/admin/usuarios', { email, rol, nombre: 'Rita', apellidos: 'Recupera' });
            marcar(email);
            for (const [i, id] of banco5.entries()) await idDb.query('INSERT INTO "CuentaPregunta"("CuePreCueId", "CuePrePreId", "CuePreHue") VALUES ($1, $2, $3)', [c.json.id, id, await hashP(RESP[i].toLowerCase())]);
            return c.json;
          };
          const bien = (ids, extra = {}) => ids.map(id => ({ pregunta_id: id, respuesta: `  ${RESP[banco5.indexOf(id)].toUpperCase()} `, ...extra }));
          const mal = ids => ids.map(id => ({ pregunta_id: id, respuesta: 'no es' }));
          const emailR = `test-rec-${sufijo}@vivero.test`, cR = await conPreguntas(emailR, 'empleado');
          const evR = async tipo => (await idDb.query('SELECT count(*)::int n FROM "BitacoraSeguridad" WHERE "BitSegCueId" = $1 AND "BitSegTip" = $2', [cR.id, tipo])).rows[0].n;

          const [o1, o2, o3] = [await OLV(emailR), await OLV(`nadie-${sufijo}@vivero.test`), await OLV('no-es-correo')];
          const m1 = await proximo(emailR); await pausa(300);
          afirmar('6G: pedir el enlace responde lo mismo exista o no la cuenta; un correo mal escrito -> 400', o1.status === 200 && o2.status === 200 && o1.json.mensaje === o2.json.mensaje
            && /Si el correo está registrado/.test(o1.json.mensaje) && o3.status === 400 && correos(`nadie-${sufijo}`).length === 0, JSON.stringify([o1.json, o2.json]));
          const t1 = tokenDe(m1);
          const fila1 = (await idDb.query('SELECT "RecClaHue", "RecClaPre", "RecClaVenEn" FROM "RecuperacionClave" WHERE "RecClaCueId" = $1', [cR.id])).rows[0];
          afirmar('6G: llega el enlace por correo; en la base solo queda su huella, con 3 de sus preguntas y vence en 30 minutos', !!t1 && fila1.huella !== t1
            && fila1.huella === require('crypto').createHash('sha256').update(t1).digest('hex') && fila1.preguntas.length === 3 && fila1.preguntas.every(id => banco5.includes(id))
            && Math.abs(new Date(fila1.vence_en) - Date.now() - 30 * 60e3) < 60e3 && /recuperar la contraseña/.test(texto(m1)), JSON.stringify(fila1));
          const a1 = await ABR(t1);
          afirmar('6G: el enlace abre con las 3 preguntas y la cuenta tapada; uno inventado -> 400', a1.status === 200 && a1.json.preguntas.length === 3 && a1.json.preguntas.every(p => p.texto.startsWith('¿'))
            && a1.json.cuenta.startsWith('te•••@') && (await ABR('x'.repeat(43))).json?.codigo === 'ENLACE', JSON.stringify(a1.json));
          await OLV(emailR); const t2 = tokenDe(await proximo(emailR));
          afirmar('6G: pedir otro enlace anula el anterior', (await ABR(t1)).json?.codigo === 'ENLACE' && (await ABR(t2)).status === 200);
          const ids2 = (await ABR(t2)).json.preguntas.map(p => p.id);
          const debil = await COM({ token: t2, respuestas: bien(ids2), nueva: 'corta' });
          afirmar('6G: una contraseña nueva débil -> 400 (no gasta intentos)', debil.status === 400 && debil.json.campo === 'nueva' && (await evR('recuperacion_fallida')) === 0);
          const f1 = await COM({ token: t2, respuestas: [...bien(ids2).slice(0, 2), ...mal(ids2.slice(2))], nueva: 'RecuperadaNueva2026!' });
          afirmar('6G: una respuesta mal -> 400 sin decir cuál, y queda en la bitácora', f1.status === 400 && f1.json.codigo === 'RESPUESTAS' && !/[123]/.test(f1.json.error) && (await evR('recuperacion_fallida')) === 1);
          const ok = await COM({ token: t2, respuestas: bien(ids2), nueva: 'RecuperadaNueva2026!' });
          const ent = await entrar(emailR, 'RecuperadaNueva2026!');
          afirmar('6G: con las 3 bien (sin importar mayúsculas ni espacios) cambia la contraseña y entra con la nueva (sin pedir cambiarla)', ok.status === 200 && ent.status === 200
            && ent.json.debeCambiarClave === false && (await entrar(emailR, cR.claveTemporal)).status === 401 && (await evR('recuperacion_completada')) === 1, JSON.stringify(ok.json));
          afirmar('6G: el enlace usado ya no sirve, y llega el aviso «tu contraseña fue cambiada»', (await COM({ token: t2, respuestas: bien(ids2), nueva: 'OtraNueva2026!!' })).json?.codigo === 'ENLACE'
            && /contraseña fue cambiada/.test(texto(await proximo(emailR) || { datos: '' })));
          afirmar('6G: la campana de la persona avisa que su contraseña se cambió', (await pedir(ent.frasco, '/api/notificaciones')).json.items.some(i => i.tipo === 'clave_cambiada'));
          // 5 fallos detienen la recuperación (el fallo de antes ya no cuenta: hubo una completada).
          // EN: 5 failures stop the recovery (the earlier failure no longer counts: one was completed).
          await OLV(emailR); const t3 = tokenDe(await proximo(emailR)), ids3 = (await ABR(t3)).json.preguntas.map(p => p.id);
          const r5 = []; for (let i = 0; i < 5; i++) r5.push((await COM({ token: t3, respuestas: mal(ids3), nueva: 'RecuperadaOtra2026!' })).json?.codigo);
          afirmar('6G: a los 5 fallos: «No fue posible completar la recuperación», sin revelar el bloqueo', r5.join() === 'RESPUESTAS,RESPUESTAS,RESPUESTAS,RESPUESTAS,NO_POSIBLE'
            && (x => x.codigo === 'NO_POSIBLE' && !/bloque/i.test(x.error))((await COM({ token: t3, respuestas: bien(ids3), nueva: 'RecuperadaOtra2026!' })).json) && (await evR('recuperacion_bloqueada')) === 1, r5.join());
          await OLV(emailR); const m5 = await proximo(emailR);
          afirmar('6G: detenida, pedir otro enlace manda «pide ayuda» sin enlace (y la contraseña de siempre sigue sirviendo)', !!m5 && !tokenDe(m5) && /administrador/.test(texto(m5))
            && (await entrar(emailR, 'RecuperadaNueva2026!')).status === 200);
          const lista = (await H(G2.frasco, 'GET', '/api/admin/usuarios')).json;
          const campanaG = (await pedir(G2.frasco, '/api/notificaciones')).json.items.find(i => i.tipo === 'recuperacion_bloqueada' && i.titulo.includes(emailR));
          afirmar('6G: Usuarios la marca «recuperación bloqueada» y la campana avisa a quien desbloquea (no al empleado)', lista.find(u => u.id === cR.id)?.recuperacionBloqueada === true
            && !!campanaG && campanaG.enlace === '#/usuarios' && !(await pedir(E.frasco, '/api/notificaciones')).json.items.some(i => i.tipo === 'recuperacion_bloqueada'), JSON.stringify(campanaG));
          const des = await H(G2.frasco, 'POST', `/api/admin/usuarios/${cR.id}/desbloquear`);
          afirmar('6G: el gerente la desbloquea (usuarios.desbloquear): queda en la bitácora y ya no figura', des.status === 200 && des.json.recuperacion === true && des.json.ingreso === false
            && (await evR('recuperacion_desbloqueada')) === 1 && (await H(A.frasco, 'GET', '/api/admin/usuarios')).json.find(u => u.id === cR.id)?.recuperacionBloqueada === false, JSON.stringify(des.json));
          afirmar('6G: el gerente NO restablece contraseñas ni reinicia preguntas (403)', (await H(G2.frasco, 'POST', `/api/admin/usuarios/${cR.id}/reset-clave`)).status === 403
            && (await H(G2.frasco, 'POST', `/api/admin/usuarios/${cR.id}/reiniciar-preguntas`)).status === 403);
          // Límite de pedidos (5 cada 15 minutos por correo): la misma respuesta, sin correo. | EN: Request limit.
          await OLV(emailR); await proximo(emailR);
          const antes = correos(emailR).length; const o9 = await OLV(emailR); await pausa(800);
          afirmar('6G: más de 5 pedidos en 15 minutos: la misma respuesta, sin enviar nada', o9.status === 200 && o9.json.mensaje === o1.json.mensaje && correos(emailR).length === antes);
          // Sin preguntas: «pide ayuda». | EN: No questions: «ask for help».
          const emailS = `test-recsin-${sufijo}@vivero.test`;
          await H(A.frasco, 'POST', '/api/admin/usuarios', { email: emailS, rol: 'empleado', nombre: 'Sin', apellidos: 'Preguntas' }); marcar(emailS);
          await OLV(emailS); const mS = await proximo(emailS);
          afirmar('6G: una cuenta sin preguntas recibe «pide ayuda al administrador», sin enlace', !!mS && !tokenDe(mS) && /Pide ayuda/i.test(texto(mS)));
          // Un administrador detenido: aviso por correo a los demás administradores y al gerente. | EN: Admin stopped.
          const emailAd = `test-recadm-${sufijo}@vivero.test`, cAd = await conPreguntas(emailAd, 'administrador');
          marcar('gerente@vivero.com'); marcar('admin@vivero.com');
          await OLV(emailAd); const tA = tokenDe(await proximo(emailAd)), idsA = (await ABR(tA)).json.preguntas.map(p => p.id);
          for (let i = 0; i < 5; i++) await COM({ token: tA, respuestas: mal(idsA), nueva: 'AdminNueva2026!!' });
          const aviso = await proximo('gerente@vivero.com');
          afirmar('6G: si se detiene la de un administrador, se avisa por correo al gerente y a los demás administradores (no a él)', /recuperación de un administrador/.test(texto(aviso || { datos: '' }))
            && texto(aviso).includes(emailAd) && /recuperación de un administrador/.test(texto((await proximo('admin@vivero.com')) || { datos: '' })) && !correos(emailAd).some(m => /recuperación de un administrador/.test(texto(m))));
          afirmar('6G: en la campana, la de un administrador sale primero', (await pedir(A.frasco, '/api/notificaciones')).json.items.filter(i => i.tipo === 'recuperacion_bloqueada')[0]?.titulo.includes(emailAd));
          await H(A.frasco, 'POST', `/api/admin/usuarios/${cAd.id}/desbloquear`);
          afirmar('6G: nada se borra: la app no puede borrar enlaces ni cambiar su huella', !(await comoApp(cfg.identidad, cfg.identidad.database, 'DELETE FROM "RecuperacionClave"')).ok
            && !(await comoApp(cfg.identidad, cfg.identidad.database, `UPDATE "RecuperacionClave" SET "RecClaHue" = 'x'`)).ok);
          const seg = (await H(A.frasco, 'GET', '/api/auditoria/seguridad?limite=200')).json.filas;
          afirmar('6G: la bitácora se lee en palabras', ['Pidió recuperar la contraseña', 'Recuperó su contraseña', 'Recuperación de contraseña detenida (5 intentos fallidos)', 'Recuperación de contraseña desbloqueada']
            .every(t => seg.some(f => f.accion_texto === t)), JSON.stringify([...new Set(seg.map(f => f.accion_texto))]));
          const pedidoDesdeOtroEquipo = await H(A.frasco, 'GET', '/api/admin/usuarios');
          afirmar('6G: el administrador también ve la marca (sin cuentas bloqueadas al final)', !pedidoDesdeOtroEquipo.json.some(u => u.recuperacionBloqueada));
        } finally {
          // El resto de las pruebas corre sin correo configurado. | EN: The rest runs without mail settings.
          await idDb.query('DELETE FROM "ServidorCorreo"'); await srv.cerrar();
        }
      }
      // ── 6H: registro de empleados desde el ingreso ── | EN: ── 6H: employee sign-up from the login page ──
      {
        await matriz('6H: ver las solicitudes de cuenta', 'GET', '/api/admin/usuarios/solicitudes', undefined, { admin: true, gerente: false, empleado: false, proveedor: false });
        const SEC = require('../identity/lib/secret');
        const srv = await servidorSmtpFalso({ clave: 'k' });
        await idDb.query(`INSERT INTO "ServidorCorreo" ("SerCorHos", "SerCorPue", "SerCorUsu", "SerCorCla", "SerCorRem") VALUES ('localhost', $1, 'avisos@vivero.test', $2, '')
          ON CONFLICT ("SerCorId") DO UPDATE SET "SerCorHos" = 'localhost', "SerCorPue" = EXCLUDED."SerCorPue", "SerCorCla" = EXCLUDED."SerCorCla"`, [srv.puerto, SEC.cifrar('k')]);
        try {
          const REG = body => pedir(null, '/api/auth/registro', { method: 'POST', body });
          const CONF = token => pedir(null, '/api/auth/registro/confirmar', { method: 'POST', body: { token } });
          const SOL = async () => (await H(A.frasco, 'GET', '/api/admin/usuarios/solicitudes')).json;
          const correos = para => srv.recibidos.filter(m => m.para.includes(para));
          const texto = m => m ? m.datos.split(/\r?\n\r?\n/).map(p => { const t = p.replace(/\s+/g, ''); return /^[A-Za-z0-9+/=]{16,}$/.test(t) ? Buffer.from(t, 'base64').toString('utf8') : p; }).join('\n') : '';
          const vistos = new Map(), marcar = para => vistos.set(para, correos(para).length);
          const proximo = async para => { const n = (vistos.get(para) || 0) + 1; for (let i = 0; i < 60 && correos(para).length < n; i++) await pausa(100); vistos.set(para, n); return correos(para)[n - 1]; };
          const tokenDe = m => texto(m).match(/register\.html#t=([A-Za-z0-9_-]{43})/)?.[1];
          const filas = async email => (await idDb.query('SELECT * FROM "SolicitudCuenta" WHERE "SolCueEma" = $1 ORDER BY "SolCueId"', [email])).rows;
          const CLAVE_R = 'MiClaveNueva2026!';
          const datos = (email, extra = {}) => ({ nombre: 'Nora', apellidos: 'Nueva Pérez', tipo_doc: 'Cédula', numero_doc: `7${String(sufijo).slice(-8)}`, telefono: '300 555 0199', email, clave: CLAVE_R, ...extra });
          const emailN = `test-reg-${sufijo}@vivero.test`;
          marcar(emailN); marcar('admin@vivero.com'); marcar('empleado@vivero.com');

          const malos = await Promise.all([REG(datos(emailN, { nombre: '' })), REG(datos(emailN, { tipo_doc: 'NIT' })), REG(datos(emailN, { clave: 'corta' })), REG(datos(emailN, { telefono: '12' })), REG(datos('no-es-correo'))]);
          afirmar('6H: datos incompletos o inválidos -> 400 marcando el campo (nombre, tipo de documento, contraseña, teléfono, correo)', malos.every(x => x.status === 400)
            && malos.map(x => x.json.campo).join() === 'nombre,tipo_doc,clave,telefono,email' && !(await filas(emailN)).length, JSON.stringify(malos.map(x => x.json)));
          // El nombre viaja en el correo a quienes crean usuarios: sin enlaces, correos ni dígitos.
          // EN: The name goes in the email to user admins: no links, emails or digits.
          const conEnlace = await Promise.all([REG(datos(emailN, { nombre: 'Visita www.malo.com' })), REG(datos(emailN, { apellidos: 'ana@malo.com' })),
            REG(datos(emailN, { nombre: 'Juan2' })), REG(datos(`test-regnom-${sufijo}@vivero.test`, { nombre: "María José", apellidos: "O'Neil Ruiz-Peña" }))]);
          afirmar('registro: nombre o apellidos con enlace, correo o dígitos -> 400; con tildes, apóstrofo y guion sí', conEnlace.slice(0, 3).every(x => x.status === 400)
            && conEnlace.map(x => x.json.campo).slice(0, 3).join() === 'nombre,apellidos,nombre' && conEnlace[3].status === 200, JSON.stringify(conEnlace.map(x => x.json)));
          // El número de documento se valida según el tipo. | EN: The document number is validated by type.
          const conLetras = await REG(datos(emailN, { numero_doc: 'fffff' }));
          const VD = require('../shared/validation');
          const casos = [[VD.numeroDoc('1.098.765.432', 'Cédula'), '1098765432'], [VD.numeroDoc('12345', 'Cédula'), 'error'], [VD.numeroDoc('E-123456', 'Cédula de extranjería'), 'error'],
            [VD.numeroDoc('900.123.456-7', 'NIT'), '900123456-7'], [VD.numeroDoc('900123456', 'NIT'), '900123456'], [VD.numeroDoc('90012345678', 'NIT'), 'error'], [VD.numeroDoc('ABC123', 'NIT'), 'error'],
            [VD.numeroDoc('AB123456', 'Pasaporte'), 'AB123456'], [VD.numeroDoc('X-12', 'Otro'), 'X-12'], [VD.numeroDoc('', 'Cédula'), '']];
          afirmar('6H: el documento se valida según el tipo (cédulas solo números de 6 a 10, sin puntos; NIT de 8 a 10 con dígito de verificación opcional; pasaporte con letras)',
            conLetras.status === 400 && conLetras.json.campo === 'numero_doc' && /solo números/.test(conLetras.json.error)
            && casos.every(([r, esperado]) => esperado === 'error' ? !!r?.error : r === esperado), JSON.stringify([conLetras.json, casos]));
          const [r1, r2] = [await REG(datos(emailN)), await REG(datos('empleado@vivero.com'))];
          const m1 = await proximo(emailN), mYa = await proximo('empleado@vivero.com');
          afirmar('6H: pedir la cuenta responde lo mismo exista o no el correo; al que ya tiene cuenta solo le llega «Ya tienes una cuenta»', r1.status === 200 && r2.status === 200
            && r1.json.mensaje === r2.json.mensaje && /Ya tienes una cuenta/.test(texto(mYa)) && !(await filas('empleado@vivero.com')).length, JSON.stringify([r1.json, r2.json]));
          const f1 = (await filas(emailN))[0], t1 = tokenDe(m1);
          afirmar('6H: llega el enlace para confirmar; en la base: los datos, la huella de la contraseña (argon2), solo la huella del enlace y vence en 24 horas',
            !!t1 && f1.estado === 'sin_confirmar' && f1.password_hash.startsWith('$argon2') && f1.huella === require('crypto').createHash('sha256').update(t1).digest('hex')
            && f1.telefono === '+573005550199' && Math.abs(new Date(f1.vence_en) - Date.now() - 24 * 3600e3) < 120e3 && /Confirma tu correo/.test(texto(m1)), JSON.stringify({ ...f1, password_hash: '…' }));
          await REG(datos(emailN)); const t2 = tokenDe(await proximo(emailN));
          afirmar('6H: pedirla otra vez anula el enlace anterior (queda «anulada», no se borra)', (await CONF(t1)).json?.codigo === 'ENLACE'
            && (await filas(emailN)).map(f => f.estado).join() === 'anulada,sin_confirmar');
          const ent0 = await entrar(emailN, CLAVE_R);
          afirmar('6H: sin aprobar no se puede entrar', ent0.status !== 200, String(ent0.status));
          const c2 = await CONF(t2);
          const mRec = await proximo(emailN), mAdm = await proximo('admin@vivero.com');
          afirmar('6H: confirmar el correo la deja «pendiente»; le llega «Recibimos tu solicitud» y a quien crea usuarios «Nueva solicitud de cuenta»', c2.status === 200 && c2.json.nombre === 'Nora'
            && (await filas(emailN))[1].estado === 'pendiente' && /Recibimos tu solicitud/.test(texto(mRec)) && /Nueva solicitud de cuenta/.test(texto(mAdm)) && texto(mAdm).includes(emailN)
            && !correos('gerente@vivero.com').some(m => /Nueva solicitud de cuenta/.test(texto(m))));
          afirmar('6H: el enlace confirmado ya no sirve', (await CONF(t2)).json?.codigo === 'ENLACE');
          await REG(datos(emailN));
          afirmar('6H: con una en revisión no se crea otra: le llega «Tu solicitud ya está en revisión»', /ya está en revisión/.test(texto(await proximo(emailN))) && (await filas(emailN)).length === 2);

          // Coincidencias: el documento ya es de otra persona. | EN: Matches: the document already belongs to someone.
          const idEmp = (await idDb.query(`SELECT "CueId" FROM "Cuenta" WHERE "CueEma" = 'empleado@vivero.com'`)).rows[0].id;
          const docEmp = (await ngDb.query('SELECT "PerNumDoc", "PerTipDoc" FROM "Perfil" WHERE "PerCueId" = $1', [idEmp])).rows[0];
          await ngDb.query(`UPDATE "Perfil" SET "PerNumDoc" = $1, "PerTipDoc" = 'Cédula' WHERE "PerCueId" = $2`, [`7${String(sufijo).slice(-8)}`, idEmp]);
          const lista = await SOL(), sN = lista.solicitudes.find(s => s.email === emailN);
          afirmar('6H: la lista trae la pendiente (sin huellas), los roles internos para aprobar y avisa que el documento ya lo tiene otra persona', sN?.estado === 'pendiente' && !('password_hash' in sN) && !('huella' in sN)
            && lista.roles.length && lista.roles.every(r => r.nombre !== 'proveedor' && r.nombre !== 'externo') && sN.coincidencias.some(c => /documento ya lo tiene/.test(c))
            && !lista.solicitudes.some(s => s.estado === 'anulada'), JSON.stringify({ sN, roles: lista.roles }));
          await ngDb.query('UPDATE "Perfil" SET "PerNumDoc" = $1, "PerTipDoc" = $2 WHERE "PerCueId" = $3', [docEmp.numero_doc, docEmp.tipo_doc, idEmp]);
          const campanaA = (await H(A.frasco, 'GET', '/api/notificaciones')).json.items, campanaG = (await H(G2.frasco, 'GET', '/api/notificaciones')).json.items;
          afirmar('6H: en la campana de quien crea usuarios (no del gerente)', campanaA.some(i => i.id === `solicitud_cuenta:${sN.id}` && i.titulo.includes('Nora'))
            && !campanaG.some(i => i.tipo === 'solicitud_cuenta'));

          const AP = (frasco, id, body) => pedir(frasco, `/api/admin/usuarios/solicitudes/${id}/aprobar`, { method: 'POST', body });
          const [apExt, apG] = [await AP(A.frasco, sN.id, { rol: 'proveedor' }), await AP(G2.frasco, sN.id, { rol: 'empleado' })];
          afirmar('6H: aprobar con un rol externo -> 400; el gerente no aprueba (403)', apExt.status === 400 && apExt.json.campo === 'rol' && apG.status === 403, JSON.stringify([apExt.json, apG.json]));
          const ap = await AP(A.frasco, sN.id, { rol: 'empleado', cargo: 'Auxiliar de vivero' });
          const cuentaN = (await idDb.query('SELECT * FROM "Cuenta" WHERE "CueEma" = $1', [emailN])).rows[0];
          const perfilN = (await ngDb.query('SELECT * FROM "Perfil" WHERE "PerCueId" = $1', [ap.json?.id])).rows[0];
          afirmar('6H: aprobar crea la cuenta (con la contraseña que eligió, sin clave temporal) y su perfil con los datos de la solicitud y el cargo', ap.status === 201 && cuentaN?.rol === 'empleado'
            && cuentaN.debe_cambiar_clave === false && cuentaN.password_hash === (await filas(emailN))[1].password_hash && perfilN?.nombre === 'Nora' && perfilN.apellidos === 'Nueva Pérez'
            && perfilN.telefono === '+573005550199' && perfilN.tipo_doc === 'Cédula' && perfilN.cargo === 'Auxiliar de vivero', JSON.stringify({ ap: ap.json, perfilN }));
          afirmar('6H: le llega «Tu cuenta fue aprobada» con el rol', /Tu cuenta fue aprobada/.test(texto(await proximo(emailN))));
          const entN = await entrar(emailN, CLAVE_R);
          afirmar('6H: entra con la contraseña que eligió y se le piden las preguntas de seguridad', entN.status === 200
            && (await H(entN.frasco, 'GET', '/api/mis-preguntas')).json?.completas === false);
          afirmar('6H: aprobarla otra vez -> 409', (await AP(A.frasco, sN.id, { rol: 'empleado' })).status === 409);
          const audA = (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'solicitud_cuenta_aprobada' ORDER BY "AudId" DESC LIMIT 1`)).rows[0];
          afirmar('6H: queda en la auditoría', audA?.detalle?.includes(emailN));

          // Rechazo, espera de 7 días e historial. | EN: Rejection, 7-day wait and history.
          const emailR = `test-regr-${sufijo}@vivero.test`; marcar(emailR);
          await REG(datos(emailR, { numero_doc: `8${String(sufijo).slice(-8)}`, telefono: '310 555 0123' })); await CONF(tokenDe(await proximo(emailR))); await proximo(emailR);
          const sR = (await SOL()).solicitudes.find(s => s.email === emailR);
          const RE = (id, motivo) => pedir(A.frasco, `/api/admin/usuarios/solicitudes/${id}/rechazar`, { method: 'POST', body: { motivo } });
          const reCorto = await RE(sR.id, 'no');
          const re = await RE(sR.id, 'No trabaja en el vivero');
          afirmar('6H: rechazar pide el motivo (400 sin él); con motivo queda «rechazada» y le llega por correo', reCorto.status === 400 && reCorto.json.campo === 'motivo' && re.status === 200
            && (await filas(emailR))[0].estado === 'rechazada' && /No trabaja en el vivero/.test(texto(await proximo(emailR))));
          await REG(datos(emailR, { numero_doc: `8${String(sufijo).slice(-8)}`, telefono: '310 555 0123' }));
          afirmar('6H: con una rechazada hace menos de 7 días no se crea otra: «Aún no puedes pedir otra cuenta»', /Aún no puedes/.test(texto(await proximo(emailR))) && (await filas(emailR)).length === 1);
          await idDb.query(`UPDATE "SolicitudCuenta" SET "SolCueResEn" = now() - interval '8 days' WHERE "SolCueEma" = $1`, [emailR]);
          await REG(datos(emailR, { numero_doc: `8${String(sufijo).slice(-8)}`, telefono: '310 555 0123' })); const tR2 = tokenDe(await proximo(emailR));
          afirmar('6H: pasados 7 días puede pedirla de nuevo', !!tR2 && (await filas(emailR)).length === 2);
          // Enlace vencido: no confirma y la lista la muestra «vencida». | EN: Expired link.
          await idDb.query(`UPDATE "SolicitudCuenta" SET "SolCueVenEn" = now() - interval '1 minute' WHERE "SolCueEma" = $1 AND "SolCueEst" = 'sin_confirmar'`, [emailR]);
          const lR = (await SOL()).solicitudes.filter(s => s.email === emailR);
          afirmar('6H: un enlace vencido no confirma, y la lista la muestra «vencida» junto a la rechazada (historial)', (await CONF(tR2)).json?.codigo === 'ENLACE'
            && lR.map(s => s.estado).sort().join() === 'rechazada,vencida' && lR.find(s => s.estado === 'rechazada').motivo === 'No trabaja en el vivero', JSON.stringify(lR));

          // Límite de pedidos: 5 cada 15 minutos por correo. | EN: Request limit.
          const emailL = `test-regl-${sufijo}@vivero.test`;
          for (let i = 0; i < 6; i++) await REG(datos(emailL));
          await pausa(800);
          afirmar('6H: más de 5 pedidos en 15 minutos: la misma respuesta, sin correo', correos(emailL).length === 5 && (await REG(datos(emailL))).json.mensaje === r1.json.mensaje);

          afirmar('6H: nada se borra: la app no puede borrar solicitudes ni cambiar su contraseña o su enlace', !(await comoApp(cfg.identidad, cfg.identidad.database, 'DELETE FROM "SolicitudCuenta"')).ok
            && !(await comoApp(cfg.identidad, cfg.identidad.database, `UPDATE "SolicitudCuenta" SET "SolCuePas" = 'x'`)).ok && !(await comoApp(cfg.identidad, cfg.identidad.database, `UPDATE "SolicitudCuenta" SET "SolCueHue" = 'x'`)).ok);
          const seg = (await H(A.frasco, 'GET', '/api/auditoria/seguridad?limite=300')).json.filas;
          afirmar('6H: la bitácora se lee en palabras', ['Pidió una cuenta desde el ingreso', 'Confirmó el correo de su solicitud de cuenta', 'Solicitud de cuenta aprobada', 'Solicitud de cuenta rechazada']
            .every(t => seg.some(f => f.accion_texto === t)), JSON.stringify([...new Set(seg.map(f => f.accion_texto))]));
          // La cuenta de prueba no queda activa para el resto. | EN: The test account is deactivated for the rest.
          await H(A.frasco, 'PATCH', `/api/admin/usuarios/${ap.json.id}`, { activo: false });
        } finally {
          await idDb.query('DELETE FROM "ServidorCorreo"'); await srv.cerrar();
        }
      }
      // ── 6I: verificación en dos pasos ── | EN: ── 6I: two-step verification ──
      {
        const T = require('../identity/lib/two-factor');
        const SEC = require('../identity/lib/secret');
        const srv = await servidorSmtpFalso({ clave: 'k' });
        await idDb.query(`INSERT INTO "ServidorCorreo" ("SerCorHos", "SerCorPue", "SerCorUsu", "SerCorCla", "SerCorRem") VALUES ('localhost', $1, 'avisos@vivero.test', $2, '')
          ON CONFLICT ("SerCorId") DO UPDATE SET "SerCorHos" = 'localhost', "SerCorPue" = EXCLUDED."SerCorPue", "SerCorCla" = EXCLUDED."SerCorCla"`, [srv.puerto, SEC.cifrar('k')]);
        const emailD = `test-2p-${sufijo}@vivero.test`;
        let idD = null, rolPrueba = null;
        try {
          const correos = para => srv.recibidos.filter(m => m.para.includes(para));
          const asuntoDe = m => { const s = /^Subject: (.*)$/mi.exec(m?.datos || '')?.[1] || ''; return /=\?utf-8\?B\?/i.test(s) ? s.replace(/=\?utf-8\?B\?([^?]+)\?=/gi, (_, b) => Buffer.from(b, 'base64').toString('utf8')).replace(/\s+/g, ' ') : s; };
          const esperarCorreo = async (para, re) => { for (let i = 0; i < 60; i++) { if (correos(para).some(m => re.test(asuntoDe(m)))) return true; await pausa(100); } return false; };
          const cod = (secreto, d = 0) => T.codigoEn(secreto, T.pasoActual() + d);
          // Un código de la aplicación no sirve dos veces: las pruebas sueltan el último intervalo antes de usar otro.
          // EN: An app code never works twice: tests release the last step before using another one.
          const soltar = () => idDb.query('UPDATE "VerificacionDosPasos" SET "VerDosUltPas" = NULL WHERE "VerDosCueId" = $1', [idD]);
          const copia = f => { const c = new Frasco(); c.c = new Map(f.c); return c; };
          const VER = (f, codigo, recordar = false) => pedir(f, '/api/auth/dos-pasos/verificar', { method: 'POST', body: { codigo, recordar } });
          const ev = async tipo => (await idDb.query('SELECT "BitSegDet" FROM "BitacoraSeguridad" WHERE "BitSegCueId" = $1 AND "BitSegTip" = $2 ORDER BY "BitSegId"', [idD, tipo])).rows.map(x => x.detalle);

          // Cuenta de prueba (empleado: la verificación es opcional). | EN: Test account (employee: optional).
          const nueva = await H(A.frasco, 'POST', '/api/admin/usuarios', { email: emailD, rol: 'empleado', nombre: 'Dora', apellidos: 'Dos Pasos' });
          idD = nueva.json.id;
          await idDb.query('UPDATE "Cuenta" SET "CuePas" = (SELECT "CuePas" FROM "Cuenta" WHERE "CueEma" = $1), "CueDebCamCla" = false WHERE "CueId" = $2', ['empleado@vivero.com', idD]);
          let D = await entrar(emailD);
          afirmar('6I: sin la verificación activa (y opcional para su rol) entra solo con la contraseña', D.status === 200 && !D.json.dosPasos && D.frasco.c.has('access'));
          const e0 = (await H(D.frasco, 'GET', '/api/mis-dos-pasos')).json;
          afirmar('6I: Mi perfil la muestra inactiva y opcional', e0.activa === false && e0.exigida === false && e0.codigosRestantes === 0, JSON.stringify(e0));

          // Activarla desde Mi perfil. | EN: Turn it on from My profile.
          const ini = (await H(D.frasco, 'POST', '/api/mis-dos-pasos/iniciar')).json;
          const secreto = String(ini.secreto || '').replace(/\s/g, '');
          const fila = (await idDb.query('SELECT "VerDosSec", "VerDosActEn" FROM "VerificacionDosPasos" WHERE "VerDosCueId" = $1 ORDER BY "VerDosId" DESC LIMIT 1', [idD])).rows[0];
          afirmar('6I: activar entrega el QR (SVG), la clave y el enlace para la aplicación; en la base la clave va cifrada y sin activar',
            /^<svg/.test(ini.qr) && /^[A-Z2-7]{32}$/.test(secreto) && ini.enlace.startsWith('otpauth://totp/') && ini.enlace.includes(encodeURIComponent(emailD)) && ini.enlace.includes(`secret=${secreto}`)
            && fila.secreto.startsWith('v1:') && !fila.secreto.includes(secreto) && SEC.descifrar(fila.secreto) === secreto && fila.activada_en === null, JSON.stringify({ ...ini, qr: ini.qr?.slice(0, 20) }));
          const malA = await H(D.frasco, 'POST', '/api/mis-dos-pasos/activar', { codigo: '000000' === cod(secreto) ? '111111' : '000000' });
          afirmar('6I: con un código equivocado no se activa (400, marca el código) y queda en la bitácora', malA.status === 400 && malA.json.campo === 'codigo' && (await ev('dos_pasos_fallido')).length === 1);
          const act = await H(D.frasco, 'POST', '/api/mis-dos-pasos/activar', { codigo: cod(secreto) });
          const codigos = act.json?.codigos || [];
          const huellas = (await idDb.query('SELECT c."CodResHue" FROM "CodigoRespaldo" c JOIN "VerificacionDosPasos" v ON v."VerDosId" = c."CodResVerDosId" WHERE v."VerDosCueId" = $1', [idD])).rows.map(x => x.huella);
          afirmar('6I: con el código correcto queda activa y entrega 10 códigos de respaldo; en la base solo sus huellas',
            act.status === 200 && act.json.activa && codigos.length === 10 && codigos.every(c => /^[a-z2-9]{4}-[a-z2-9]{4}$/.test(c)) && new Set(codigos).size === 10
            && huellas.length === 10 && !huellas.some(h => codigos.some(c => h.includes(c.replace('-', '')))) && act.json.codigosRestantes === 10, JSON.stringify(act.json));
          afirmar('6I: le llega «activaste la verificación en dos pasos» y no se puede iniciar otra mientras esté activa',
            await esperarCorreo(emailD, /activaste la verificación en dos pasos/) && (await H(D.frasco, 'POST', '/api/mis-dos-pasos/iniciar')).status === 409);

          // Al entrar: el segundo paso. | EN: At login: the second step.
          D = await entrar(emailD);
          afirmar('6I: con la verificación activa, la contraseña sola no abre la sesión: pide el código (sin cookies de sesión)',
            D.status === 200 && D.json.dosPasos === 'codigo' && !D.frasco.c.has('access') && !D.frasco.c.has('refresh') && D.frasco.c.has('desafio')
            && (await H(D.frasco, 'GET', '/api/me')).status === 401);
          afirmar('6I: un código ya usado (el de la activación) no sirve otra vez', (await VER(D.frasco, cod(secreto))).status === 400);
          await soltar();
          const antes = copia(D.frasco);
          const ok1 = await VER(D.frasco, cod(secreto), true);
          afirmar('6I: el código correcto abre la sesión y, si lo pide, recuerda el equipo 30 días; queda en la bitácora',
            ok1.status === 200 && D.frasco.c.has('access') && D.frasco.c.has('equipo') && !D.frasco.c.has('desafio') && (await H(D.frasco, 'GET', '/api/me')).status === 200
            && (await ev('dos_pasos_ok')).some(x => /aplicación; equipo recordado 30 días/.test(x)) && (await ev('login_ok')).some(x => x === 'con código de la aplicación'), JSON.stringify(ok1.json));
          await soltar();
          afirmar('6I: el paso pendiente ya usado no sirve otra vez (hay que volver a la contraseña)', (await VER(antes, cod(secreto))).json?.codigo === 'DESAFIO');
          const conEquipo = new Frasco(); conEquipo.c.set('equipo', D.frasco.c.get('equipo'));
          const rEq = await pedir(conEquipo, '/api/auth/login', { method: 'POST', body: { email: emailD, password: CLAVE } });
          afirmar('6I: en el equipo de confianza entra sin el código; en otro equipo lo pide', rEq.status === 200 && !rEq.json.dosPasos && conEquipo.c.has('access')
            && (await ev('login_ok')).includes('equipo de confianza') && (await entrar(emailD)).json.dosPasos === 'codigo');

          // Cinco códigos equivocados: de vuelta a la contraseña. | EN: Five wrong codes: back to the password.
          D = await entrar(emailD);
          const malos = []; for (let i = 0; i < 5; i++) malos.push((await VER(D.frasco, '12345' + i)).status);
          await soltar();
          afirmar('6I: al quinto código equivocado el paso se anula y ni el correcto sirve: hay que escribir de nuevo la contraseña',
            malos.slice(0, 4).every(s => s === 400) && malos[4] === 401 && (await VER(D.frasco, cod(secreto))).json?.codigo === 'DESAFIO', JSON.stringify(malos));

          // Códigos de respaldo. | EN: Backup codes.
          D = await entrar(emailD);
          const rRes = await VER(D.frasco, codigos[0].toUpperCase());
          afirmar('6I: un código de respaldo también sirve (sin importar mayúsculas), dice cuántos quedan y llega el aviso por correo',
            rRes.status === 200 && rRes.json.respaldoRestantes === 9 && await esperarCorreo(emailD, /usaste un código de respaldo/) && (await ev('dos_pasos_respaldo_usado')).includes('quedan 9'), JSON.stringify(rRes.json));
          D = await entrar(emailD);
          afirmar('6I: un código de respaldo ya usado no sirve otra vez', (await VER(D.frasco, codigos[0])).status === 400);
          await soltar(); await VER(D.frasco, cod(secreto)); await soltar();
          const nuevosMal = await H(D.frasco, 'POST', '/api/mis-dos-pasos/codigos', { codigo: codigos[1] });
          const nuevos = await H(D.frasco, 'POST', '/api/mis-dos-pasos/codigos', { codigo: cod(secreto) });
          await soltar();
          // Los fallos de arriba ya suman 10 (frenarían la cuenta): se vuelven antiguos. | EN: Age earlier failures.
          await idDb.query(`UPDATE "BitacoraSeguridad" SET "BitSegCreEn" = now() - interval '1 hour' WHERE "BitSegCueId" = $1 AND "BitSegTip" = 'dos_pasos_fallido'`, [idD]);
          const D2 = await entrar(emailD);
          afirmar('6I: códigos nuevos piden un código de la aplicación (no uno de respaldo); los anteriores dejan de servir',
            nuevosMal.status === 400 && nuevos.status === 200 && nuevos.json.codigos.length === 10 && nuevos.json.codigosRestantes === 10
            && (await VER(D2.frasco, codigos[2])).status === 400 && (await VER(D2.frasco, nuevos.json.codigos[0])).status === 200, JSON.stringify([nuevosMal.status, nuevos.status]));
          await soltar();

          // Freno por cuenta: 10 códigos equivocados en 15 minutos. | EN: Per-account brake.
          await idDb.query(`INSERT INTO "BitacoraSeguridad" ("BitSegCueId", "BitSegTip") SELECT $1, 'dos_pasos_fallido' FROM generate_series(1, 10)`, [idD]);
          D = await entrar(emailD);
          const frenada = await VER(D.frasco, cod(secreto));
          await idDb.query(`UPDATE "BitacoraSeguridad" SET "BitSegCreEn" = now() - interval '1 hour' WHERE "BitSegCueId" = $1 AND "BitSegTip" = 'dos_pasos_fallido'`, [idD]);
          afirmar('6I: con 10 códigos equivocados en 15 minutos la cuenta se frena (429), aunque el código sea correcto', frenada.status === 429, JSON.stringify(frenada.json));

          // Olvidar equipos y cambiar la contraseña olvidan los equipos de confianza. | EN: Forgetting trusted devices.
          D = await entrar(emailD); await soltar(); await VER(D.frasco, cod(secreto), true); await soltar();
          const eqAntes = (await H(D.frasco, 'GET', '/api/mis-dos-pasos')).json.equipos;
          const olv = await H(D.frasco, 'POST', '/api/mis-dos-pasos/olvidar-equipos');
          D = await entrar(emailD); await VER(D.frasco, cod(secreto), true); await soltar();
          const cambio = await H(D.frasco, 'POST', '/api/auth/cambiar-clave', { actual: CLAVE, nueva: 'OtraClaveSegura2026!' });
          const vivos = (await idDb.query('SELECT count(*)::int n FROM "EquipoConfianza" WHERE "EquConCueId" = $1 AND "EquConRetEn" IS NULL', [idD])).rows[0].n;
          await idDb.query('UPDATE "Cuenta" SET "CuePas" = (SELECT "CuePas" FROM "Cuenta" WHERE "CueEma" = $1) WHERE "CueId" = $2', ['empleado@vivero.com', idD]);
          afirmar('6I: «Olvidar equipos» y cambiar la contraseña dejan sin efecto los equipos de confianza', eqAntes >= 1 && olv.json.equipos === 0 && cambio.status === 200 && vivos === 0, JSON.stringify([eqAntes, olv.json, cambio.status, vivos]));

          // Desactivarla (opcional para su rol). | EN: Turn it off (optional for the role).
          D = await entrar(emailD); await VER(D.frasco, cod(secreto)); await soltar();
          const desMal = await H(D.frasco, 'POST', '/api/mis-dos-pasos/desactivar', { clave: 'equivocada' });
          const des = await H(D.frasco, 'POST', '/api/mis-dos-pasos/desactivar', { clave: CLAVE });
          const sinD = await entrar(emailD);
          afirmar('6I: desactivarla pide la contraseña; después entra solo con la contraseña y le llega el aviso',
            desMal.status === 400 && desMal.json.campo === 'clave' && des.status === 200 && des.json.activa === false && !sinD.json.dosPasos && sinD.frasco.c.has('access')
            && await esperarCorreo(emailD, /desactivaste la verificación en dos pasos/), JSON.stringify([desMal.json, des.json]));

          // Un rol que la exige. | EN: A role that requires it.
          const rolN = await H(A.frasco, 'POST', '/api/admin/roles', { etiqueta: `Prueba 2P ${String(sufijo).slice(-5)}`, externo: false });
          rolPrueba = rolN.json.nombre;
          const sinPermiso = await H(E.frasco, 'PATCH', `/api/admin/roles/${rolPrueba}`, { exige_dos_pasos: true });
          const exige = await H(A.frasco, 'PATCH', `/api/admin/roles/${rolPrueba}`, { exige_dos_pasos: true });
          const externo = await H(A.frasco, 'PATCH', '/api/admin/roles/externo', { exige_dos_pasos: true });
          const lista = (await H(A.frasco, 'GET', '/api/admin/roles')).json;
          afirmar('6I: el rol dice si la exige; lo cambia quien edita roles (no Externo, que solo agrupa) y queda en la bitácora',
            sinPermiso.status === 403 && exige.status === 200 && exige.json.exige_dos_pasos === true && externo.status === 400
            && lista.find(r => r.nombre === rolPrueba).exige_dos_pasos === true && lista.find(r => r.nombre === 'empleado').exige_dos_pasos === false
            && (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'rol_modificado' AND "BitSegDet" LIKE $1`, [`${rolPrueba}: verificación en dos pasos exigida%`])).rowCount === 1,
            JSON.stringify([sinPermiso.status, exige.status, externo.status]));
          await H(A.frasco, 'PATCH', `/api/admin/usuarios/${idD}`, { rol: rolPrueba });
          const dosPasosDe = async () => (await H(A.frasco, 'GET', '/api/admin/usuarios')).json.find(u => u.id === idD)?.dosPasos;
          afirmar('6I: la lista de usuarios la muestra «pendiente» si su rol la exige y aún no la configura', await dosPasosDe() === 'pendiente'
            && (await H(A.frasco, 'GET', '/api/admin/usuarios')).json.find(u => u.email === 'empleado@vivero.com').dosPasos === 'no');
          D = await entrar(emailD);
          afirmar('6I: si su rol la exige y no la tiene, debe configurarla antes de entrar (sin sesión; el paso de «código» no sirve)',
            D.json.dosPasos === 'configurar' && !D.frasco.c.has('access') && (await VER(D.frasco, '123456')).json?.codigo === 'DESAFIO');
          D = await entrar(emailD);
          const cfgI = (await pedir(D.frasco, '/api/auth/dos-pasos/configurar/iniciar', { method: 'POST' })).json;
          const sec2 = String(cfgI.secreto || '').replace(/\s/g, '');
          const cfgMal = await pedir(D.frasco, '/api/auth/dos-pasos/configurar/confirmar', { method: 'POST', body: { codigo: cod(sec2) === '000000' ? '111111' : '000000' } });
          const cfgOk = await pedir(D.frasco, '/api/auth/dos-pasos/configurar/confirmar', { method: 'POST', body: { codigo: cod(sec2) } });
          afirmar('6I: la configura al entrar (QR, primer código) y entra con sus 10 códigos de respaldo; queda «activa» en la lista',
            /^<svg/.test(cfgI.qr) && cfgI.email === emailD && cfgMal.status === 400 && cfgOk.status === 200 && cfgOk.json.codigos.length === 10
            && (await H(D.frasco, 'GET', '/api/me')).status === 200 && (await ev('dos_pasos_activada')).includes('al entrar (la exige su rol)') && await dosPasosDe() === 'activa', JSON.stringify(cfgOk.json));
          const desX = await H(D.frasco, 'POST', '/api/mis-dos-pasos/desactivar', { clave: CLAVE });
          afirmar('6I: si su rol la exige no se puede desactivar', desX.status === 409 && (await H(D.frasco, 'GET', '/api/mis-dos-pasos')).json.exigida === true);

          // Reiniciar la de otra persona. | EN: Reset someone else's.
          const sesionesAntes = (await idDb.query('SELECT count(*)::int n FROM "Sesion" WHERE "SesCueId" = $1 AND NOT "SesRev"', [idD])).rows[0].n;
          const rE = await H(E.frasco, 'POST', `/api/admin/usuarios/${idD}/reiniciar-dos-pasos`);
          const rPropia = await H(A.frasco, 'POST', `/api/admin/usuarios/${A.json?.id || (await H(A.frasco, 'GET', '/api/me')).json.id}/reiniciar-dos-pasos`);
          const rOk = await H(A.frasco, 'POST', `/api/admin/usuarios/${idD}/reiniciar-dos-pasos`);
          const vR = (await idDb.query('SELECT "VerDosRetMot", "VerDosRetPor" FROM "VerificacionDosPasos" WHERE "VerDosCueId" = $1 AND "VerDosActEn" IS NOT NULL ORDER BY "VerDosId" DESC LIMIT 1', [idD])).rows[0];
          const sesionesDespues = (await idDb.query('SELECT count(*)::int n FROM "Sesion" WHERE "SesCueId" = $1 AND NOT "SesRev"', [idD])).rows[0].n;
          afirmar('6I: reiniciarla pide el permiso usuarios.reiniciar_2fa y nunca la propia', rE.status === 403 && rPropia.status === 403, JSON.stringify([rE.status, rPropia.status, rPropia.json]));
          afirmar('6I: reiniciada: la configuración queda retirada (no se borra) con quién lo hizo, se cierran sus sesiones, se avisa y queda en la auditoría',
            rOk.status === 200 && vR.motivo === 'reiniciada' && !!vR.retirada_por && sesionesAntes > 0 && sesionesDespues === 0 && await esperarCorreo(emailD, /tu verificación en dos pasos fue reiniciada/)
            && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'dos_pasos_reiniciada'`)).rowCount >= 1 && await dosPasosDe() === 'pendiente'
            && (await H(A.frasco, 'POST', `/api/admin/usuarios/${idD}/reiniciar-dos-pasos`)).status === 409, JSON.stringify([rOk.json, vR, sesionesAntes, sesionesDespues]));
          afirmar('6I: tras el reinicio, como su rol la exige, la configura de nuevo al entrar', (await entrar(emailD)).json.dosPasos === 'configurar');

          afirmar('6I: nada se borra: la app no puede borrar configuraciones ni códigos, ni cambiar la clave secreta o una huella',
            !(await comoApp(cfg.identidad, cfg.identidad.database, 'DELETE FROM "VerificacionDosPasos"')).ok && !(await comoApp(cfg.identidad, cfg.identidad.database, 'DELETE FROM "CodigoRespaldo"')).ok
            && !(await comoApp(cfg.identidad, cfg.identidad.database, `UPDATE "VerificacionDosPasos" SET "VerDosSec" = 'x'`)).ok && !(await comoApp(cfg.identidad, cfg.identidad.database, `UPDATE "CodigoRespaldo" SET "CodResHue" = 'x'`)).ok
            && !(await comoApp(cfg.identidad, cfg.identidad.database, `UPDATE "EquipoConfianza" SET "EquConHue" = 'x'`)).ok);
          const seg = (await H(A.frasco, 'GET', '/api/auditoria/seguridad?limite=300')).json.filas;
          afirmar('6I: la bitácora se lee en palabras', ['Activó la verificación en dos pasos', 'Completó la verificación en dos pasos', 'Código de verificación equivocado', 'Entró con un código de respaldo',
            'Generó códigos de respaldo nuevos', 'Desactivó la verificación en dos pasos', 'Verificación en dos pasos reiniciada', 'Olvidó sus equipos de confianza']
            .every(t => seg.some(f => f.accion_texto === t)), JSON.stringify([...new Set(seg.map(f => f.accion_texto))]));
        } finally {
          // La cuenta y el rol de prueba no quedan activos. | EN: The test account and role are deactivated.
          if (idD) await H(A.frasco, 'PATCH', `/api/admin/usuarios/${idD}`, { activo: false });
          if (rolPrueba) await H(A.frasco, 'PATCH', `/api/admin/roles/${rolPrueba}`, { activo: false });
          await idDb.query('DELETE FROM "ServidorCorreo"'); await srv.cerrar();
        }
      }
      // ── 6J: sesión que se cierra por inactividad y validada en cada acción ── | EN: ── 6J: inactivity timeout ──
      {
        const emailJ = `test-6j-${sufijo}@vivero.test`;
        let idJ = null;
        const PAR = valor => pedir(A.frasco, '/api/parametros/seguridad.minutos_inactividad', { method: 'PUT', body: { valor } });
        try {
          const nueva = await H(A.frasco, 'POST', '/api/admin/usuarios', { email: emailJ, rol: 'empleado', nombre: 'Julia', apellidos: 'Inactiva' });
          idJ = nueva.json.id;
          await idDb.query('UPDATE "Cuenta" SET "CuePas" = (SELECT "CuePas" FROM "Cuenta" WHERE "CueEma" = $1), "CueDebCamCla" = false WHERE "CueId" = $2', ['empleado@vivero.com', idJ]);
          // Las pruebas no esperan 10 minutos: corren hacia atrás la última actividad.
          // EN: Tests move the last activity back.
          const quieta = (frasco, min) => idDb.query(`UPDATE "Sesion" SET "SesUltAct" = now() - make_interval(secs => $2) WHERE "SesFam" = $1`, [familia(frasco), min * 60]);
          const familia = frasco => deb64(frasco.c.get('access').split('.')[1]).sid;
          const ev = async () => (await idDb.query(`SELECT "BitSegDet" FROM "BitacoraSeguridad" WHERE "BitSegCueId" = $1 AND "BitSegTip" = 'sesion_inactiva' ORDER BY "BitSegId"`, [idJ])).rows.map(x => x.detalle);
          const copia = f => { const c = new Frasco(); c.c = new Map(f.c); return c; };
          const SES = f => pedir(f, '/api/sesion');
          const ACT = f => pedir(f, '/api/sesion/actividad', { method: 'POST' });

          let J = await entrar(emailJ);
          const filas = (await idDb.query('SELECT "SesFam", "SesUltAct" FROM "Sesion" WHERE "SesCueId" = $1', [idJ])).rows;
          afirmar('6J: el token lleva su sesión y la sesión guarda su última actividad al entrar', J.status === 200 && filas.length === 1 && familia(J.frasco) === filas[0].familia
            && Math.abs(Date.now() - new Date(filas[0].ultima_actividad).getTime()) < 5000, JSON.stringify(filas));
          const s0 = await SES(J.frasco);
          afirmar('6J: /api/sesion dice los minutos de Parámetros (10) y cuánto le queda', s0.status === 200 && s0.json.minutos === 10 && s0.json.restanteSeg > 590 && s0.json.restanteSeg <= 600, JSON.stringify(s0.json));
          await quieta(J.frasco, 3);
          const s1 = await SES(J.frasco), s1b = await SES(J.frasco);
          afirmar('6J: preguntar no cuenta como actividad (con 3 minutos quieta le quedan unos 7)', s1.json.restanteSeg > 410 && s1.json.restanteSeg <= 420 && s1b.json.restanteSeg <= s1.json.restanteSeg, `${s1.json.restanteSeg} ${s1b.json.restanteSeg}`);
          const a1 = await ACT(J.frasco);
          afirmar('6J: avisar actividad reinicia el plazo (10 minutos otra vez)', a1.status === 200 && a1.json.restanteSeg === 600 && (await SES(J.frasco)).json.restanteSeg > 595, JSON.stringify(a1.json));

          // El tiempo vive en Parámetros → Seguridad. | EN: The time lives in Parámetros → Seguridad.
          const malos = [await PAR('4'), await PAR('121'), await PAR('diez'), await pedir(G2.frasco, '/api/parametros/seguridad.minutos_inactividad', { method: 'PUT', body: { valor: '30' } })];
          afirmar('6J: el tiempo va de 5 a 120 minutos y solo lo cambia quien maneja Parámetros', malos.slice(0, 3).every(x => x.status === 400) && malos[3].status === 403, malos.map(x => x.status).join());
          // Quien baja el tiempo no pierde su sesión aunque llevara más de 5 minutos sin actividad.
          // EN: Whoever lowers the time keeps their session even after more than 5 idle minutes.
          await quieta(A.frasco, 7);
          const p5 = await PAR('5'), sA = await SES(A.frasco);
          afirmar('M3.5: guardar los minutos cuenta como actividad: con 7 minutos quieto, bajarlo a 5 no cierra la sesión de quien lo guarda',
            p5.status === 200 && sA.status === 200 && sA.json.minutos === 5 && sA.json.restanteSeg > 290, JSON.stringify(sA.json));
          afirmar('6J: cambiarlo aplica de inmediato y queda en la auditoría', p5.status === 200 && (await SES(J.frasco)).json.minutos === 5
            && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudDet"::text LIKE '%seguridad.minutos_inactividad%'`)).rowCount >= 1);
          const audPar = (await pedir(A.frasco, '/api/auditoria/cambios?modulo=parametro&limite=5')).json?.filas?.[0];
          afirmar('M3.3: en la auditoría el parámetro sale con su nombre y «antes → después», sin la clave técnica',
            audPar?.detalle?.join(' | ') === 'Minutos sin actividad para cerrar la sesión: 10 → 5', JSON.stringify(audPar?.detalle));
          const sinCambio = (await ngDb.query(`SELECT count(*)::int n FROM "Auditoria" WHERE "AudAcc" = 'parametro_modificado'`)).rows[0].n;
          afirmar('M3.3: guardar el mismo valor no deja una línea en la auditoría', (await PAR('5')).status === 200
            && (await ngDb.query(`SELECT count(*)::int n FROM "Auditoria" WHERE "AudAcc" = 'parametro_modificado'`)).rows[0].n === sinCambio);
          await quieta(J.frasco, 6);
          const fuera = await pedir(J.frasco, '/api/me');
          afirmar('6J: con 5 minutos y 6 sin actividad, la siguiente acción se rechaza: «Tu sesión se cerró por inactividad»', fuera.status === 401 && fuera.json?.codigo === 'SESION_INACTIVA' && /inactividad/.test(fuera.json.error), JSON.stringify(fuera.json));
          afirmar('6J: queda en la bitácora con los minutos, una sola vez', JSON.stringify(await ev()) === JSON.stringify(['5 minutos sin actividad']), JSON.stringify(await ev()));
          await PAR('10');
          const otra = await pedir(J.frasco, '/api/me'), act = await ACT(J.frasco), ren = await pedir(J.frasco, '/api/auth/refresh', { method: 'POST' });
          afirmar('6J: cerrada no revive: ni otra acción, ni avisar actividad, ni renovar (aunque el tiempo vuelva a 10)', otra.status === 401 && otra.json.codigo === 'SESION_CERRADA'
            && act.status === 401 && ren.status === 401 && (await ev()).length === 1, `${otra.json?.codigo} ${act.status} ${ren.status}`);
          afirmar('6J: solo se cierra la sesión: la cuenta no se bloquea y entra de nuevo con su contraseña', (await entrar(emailJ)).status === 200);

          // Renovar tampoco salta la inactividad (y no cuenta como actividad). | EN: Refreshing never skips inactivity.
          J = await entrar(emailJ);
          await quieta(J.frasco, 4);
          const r1 = await pedir(J.frasco, '/api/auth/refresh', { method: 'POST' }), s2 = await SES(J.frasco);
          afirmar('6J: renovar conserva la última actividad (con 4 minutos quieta le siguen quedando unos 6)', r1.status === 200 && s2.status === 200 && s2.json.restanteSeg > 350 && s2.json.restanteSeg <= 360, `${r1.status} ${s2.json?.restanteSeg}`);
          await quieta(J.frasco, 11);
          const r2 = await pedir(J.frasco, '/api/auth/refresh', { method: 'POST', headers: { 'X-Minutos-Inactividad': '120' } });
          afirmar('6J: renovar después del plazo -> 401 «por inactividad», quita las cookies y queda en la bitácora; la cabecera del navegador no cambia los minutos',
            r2.status === 401 && r2.json.codigo === 'SESION_INACTIVA' && !J.frasco.c.has('refresh') && (await ev()).length === 2, JSON.stringify(r2.json));

          // Validada en cada acción: una sesión cerrada o una cuenta desactivada se cortan al instante.
          // EN: Checked on every action: a closed session or a deactivated account is cut off at once.
          J = await entrar(emailJ);
          const vieja = copia(J.frasco);
          await pedir(J.frasco, '/api/auth/logout', { method: 'POST' });
          const tras = await pedir(vieja, '/api/me');
          afirmar('6J: después de «Cerrar sesión», el token anterior ya no sirve (antes duraba hasta 10 minutos)', tras.status === 401 && tras.json.codigo === 'SESION_CERRADA', JSON.stringify(tras.json));
          J = await entrar(emailJ);
          afirmar('6J: el token también se comprueba en identidad (Mi perfil: dos pasos)', (await pedir(J.frasco, '/api/mis-dos-pasos')).status === 200);
          await H(A.frasco, 'PATCH', `/api/admin/usuarios/${idJ}`, { activo: false });
          const des = await pedir(J.frasco, '/api/me');
          afirmar('6J: al desactivar la cuenta, su sesión abierta se corta en la siguiente acción', des.status === 401 && des.json.codigo === 'SESION_CERRADA', JSON.stringify(des.json));
          afirmar('6J: nada se borra: las sesiones cerradas siguen en la base', (await idDb.query('SELECT COUNT(*)::int n FROM "Sesion" WHERE "SesCueId" = $1 AND "SesRev"', [idJ])).rows[0].n >= 5);
          afirmar('6J: la bitácora lo dice en palabras', require('../src/audit').EVENTOS.sesion_inactiva === 'Sesión cerrada por inactividad');
        } finally {
          await PAR('10').catch(() => null);
          if (idJ) await H(A.frasco, 'PATCH', `/api/admin/usuarios/${idJ}`, { activo: false }).catch(() => null);
        }
      }
      const propios = {}; for (const [rol, frasco] of Object.entries(roles)) propios[rol] = (await H(frasco, 'PATCH', '/api/me', { telefono: '3151112233' })).status;
      afirmar('todos los roles actualizan su propio perfil', Object.values(propios).every(s => s === 200), JSON.stringify(propios));
      for (const frasco of Object.values(roles)) await H(frasco, 'PATCH', '/api/me', { telefono: '' });
      const mePatch = await H(G2.frasco, 'PATCH', '/api/me', { ciudad: 'Bucaramanga', direccion: 'Calle 10 # 5-20', telefono: '300 123 4567' });
      afirmar('Mi perfil: ciudad, dirección y teléfono (normalizado) se guardan', mePatch.status === 200 && mePatch.json.ciudad === 'Bucaramanga' && mePatch.json.direccion === 'Calle 10 # 5-20' && mePatch.json.telefono === '+573001234567');
      const noPropio = await H(G2.frasco, 'PATCH', '/api/me', { cargo: 'Dueño' });
      afirmar('Mi perfil: el cargo y el documento NO los cambia el usuario (los define el administrador)', noPropio.status === 400 && /administrador/.test(noPropio.json?.error) && (await H(G2.frasco, 'PATCH', '/api/me', { numero_doc: '123456' })).status === 400 && (await H(G2.frasco, 'PATCH', '/api/me', { tipo_doc: 'NIT' })).status === 400);
      await H(G2.frasco, 'PATCH', '/api/me', { ciudad: '', direccion: '', telefono: '' });

      console.log('\n── Proveedores: edición por gerente y administrador ──');
      const lis = id => (frasco) => H(frasco, 'GET', '/api/proveedores').then(r => r.json.find(p => p.id === id));
      const provs2 = (await H(G2.frasco, 'GET', '/api/proveedores')).json;
      const pA = provs2[0], pB = provs2[1];
      const datosOriginales = (await ngDb.query('SELECT "PrvId", "PrvTel", "PrvWha", "PrvCor", "PrvCiu", "PrvDir" FROM "Proveedor" WHERE "PrvId" = ANY($1)', [[pA.id, pB.id]])).rows;
      // Crear proveedor y ver sus artículos. | EN: Create a supplier and view its items.
      const nuevoProv = { nombre: 'Prueba Canastas Ltda', categorias: [pA.categoria_id], ciudad: 'Tunja', telefono: '3104445566', whatsapp: '3104445566' };
      afirmar('empleado NO crea proveedores (403); sin sesión (401)', (await H(E.frasco, 'POST', '/api/proveedores', nuevoProv)).status === 403 && (await H(null, 'POST', '/api/proveedores', nuevoProv)).status === 401);
      afirmar('crear proveedor sin categoría -> 400', (await H(G2.frasco, 'POST', '/api/proveedores', { nombre: 'Prueba Sin Cat' })).status === 400);
      const cp = await H(G2.frasco, 'POST', '/api/proveedores', nuevoProv);
      afirmar('crear proveedor -> 201, teléfono en formato internacional y auditoría', cp.status === 201 && cp.json.telefono === '+573104445566' && cp.json.activo === true
        && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'proveedor_creado' AND "AudEntId" = $1`, [cp.json.id])).rowCount === 1, JSON.stringify(cp.json));
      afirmar('no se repite un proveedor con el mismo nombre (409, sin importar mayúsculas)', (await H(G2.frasco, 'POST', '/api/proveedores', { ...nuevoProv, nombre: 'PRUEBA canastas ltda' })).status === 409);
      afirmar('el proveedor nuevo sale en la lista con 0 artículos', (await lis(cp.json.id)(G2.frasco))?.productos === 0);
      const artA = await H(G2.frasco, 'GET', `/api/proveedores/${pA.id}/productos`), artE = await H(E.frasco, 'GET', `/api/proveedores/${pA.id}/productos`);
      afirmar('artículos de un proveedor: quien edita el inventario ve el costo; quien consulta, no', artA.status === 200 && artA.json.filter(a => a.activo).length === (await lis(pA.id)(G2.frasco)).productos
        && artA.json.length > 0 && 'precio_base' in artA.json[0] && artE.status === 200 && !('precio_base' in artE.json[0]), `${artA.json?.length}`);
      afirmar('artículos de un proveedor que no existe -> 404; el proveedor (rol) no consulta esto (403)', (await H(G2.frasco, 'GET', '/api/proveedores/999999/productos')).status === 404 && (await H(P.frasco, 'GET', `/api/proveedores/${pA.id}/productos`)).status === 403);
      await ngDb.query('DELETE FROM "ProveedorCategoria" WHERE "PrvCatPrvId" = $1', [cp.json.id]);
      await ngDb.query('DELETE FROM "Proveedor" WHERE "PrvId" = $1', [cp.json.id]);
      afirmar('quien solo consulta NO ve documento ni dirección del proveedor; quien edita sí', !('numero_doc' in (await H(E.frasco, 'GET', '/api/proveedores')).json[0]) && 'numero_doc' in provs2[0] && 'direccion' in provs2[0]);
      afirmar('las opciones del formulario (categorías y tipos de documento) son solo para quien edita', (await H(E.frasco, 'GET', '/api/proveedores/opciones')).status === 403 && (await H(G2.frasco, 'GET', '/api/proveedores/opciones')).json.categorias.length === 6);
      afirmar('sin sesión no se edita un proveedor (401)', (await H(null, 'PUT', `/api/proveedores/${pA.id}`, { ciudad: 'X' })).status === 401);
      afirmar('empleado y proveedor NO editan proveedores (403)', (await H(E.frasco, 'PUT', `/api/proveedores/${pA.id}`, { ciudad: 'X' })).status === 403 && (await H(P.frasco, 'PUT', `/api/proveedores/${pA.id}`, { ciudad: 'X' })).status === 403);
      const nuevosDatos = { telefono: '310 555 0101', whatsapp: '3105550101', correo: 'Contacto@Prueba.CO', ciudad: 'Medellín', direccion: 'Calle 1 # 2-3' };
      const ed = await H(G2.frasco, 'PUT', `/api/proveedores/${pA.id}`, nuevosDatos);
      afirmar('el gerente actualiza teléfono, WhatsApp, correo y dirección (todo se normaliza)', ed.status === 200 && ed.json.telefono === '+573105550101' && ed.json.whatsapp === '+573105550101' && ed.json.correo === 'contacto@prueba.co' && ed.json.ciudad === 'Medellín', JSON.stringify([ed.json?.telefono, ed.json?.correo]));
      const audP = (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'proveedor_modificado' AND "AudEntId" = $1 ORDER BY "AudId" DESC LIMIT 1`, [pA.id])).rows[0];
      afirmar('la auditoría guarda cada campo como [antes, después]', audP && JSON.parse(audP.detalle).telefono[1] === '+573105550101' && JSON.parse(audP.detalle).correo[1] === 'contacto@prueba.co');
      const cuenta = (await ngDb.query(`SELECT count(*)::int n FROM "Auditoria" WHERE "AudAcc" = 'proveedor_modificado' AND "AudEntId" = $1`, [pA.id])).rows[0].n;
      await H(G2.frasco, 'PUT', `/api/proveedores/${pA.id}`, nuevosDatos);
      afirmar('guardar sin cambios no ensucia la auditoría', (await ngDb.query(`SELECT count(*)::int n FROM "Auditoria" WHERE "AudAcc" = 'proveedor_modificado' AND "AudEntId" = $1`, [pA.id])).rows[0].n === cuenta);
      const malP = async (cambios, etiqueta) => afirmar(`proveedor, validación: ${etiqueta} -> 400`, (await H(G2.frasco, 'PUT', `/api/proveedores/${pA.id}`, cambios)).status === 400);
      await malP({ telefono: '123' }, 'teléfono corto'); await malP({ telefono: 'abc' }, 'teléfono con letras'); await malP({ whatsapp: '601 123 4567' }, 'WhatsApp que es un fijo');
      await malP({ correo: 'no-es-correo' }, 'correo inválido'); await malP({ nombre: 'A' }, 'nombre de 1 letra'); await malP({ categorias: [9999] }, 'categoría inexistente'); await malP({ categorias: [] }, 'sin categorías'); await malP({ categoria_id: 1 }, 'campo viejo categoria_id');
      await malP({ tipo_doc: 'Licencia' }, 'tipo de documento inválido'); await malP({ activo: false }, 'campo no permitido'); await malP({}, 'sin cambios');
      const otraCat = (await H(G2.frasco, 'GET', '/api/proveedores/opciones')).json.categorias.find(c => c.id !== pA.categoria_id).id;
      const cambioCat = await H(G2.frasco, 'PUT', `/api/proveedores/${pA.id}`, { categorias: [otraCat] });
      afirmar('no se quita una categoría de la que el proveedor tiene productos', cambioCat.status === 400 && /producto/.test(cambioCat.json?.error), cambioCat.json?.error);
      // Varias categorías por proveedor. | EN: Several categories per supplier.
      const dosCat = await H(G2.frasco, 'PUT', `/api/proveedores/${pA.id}`, { categorias: [pA.categoria_id, otraCat] });
      afirmar('5A: un proveedor suministra varias categorías; la principal se conserva', dosCat.status === 200 && dosCat.json.categorias.length === 2 && dosCat.json.categoria_id === pA.categoria_id && dosCat.json.categorias[0].id === pA.categoria_id, JSON.stringify(dosCat.json?.categorias ?? dosCat.json));
      afirmar('5A: el cambio de categorías queda en la auditoría', (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'proveedor_modificado' AND "AudEntId" = $1 ORDER BY "AudId" DESC LIMIT 1`, [pA.id])).rows[0].detalle.includes('"categorias"'));
      const prodOtra = await H(G2.frasco, 'POST', '/api/productos', { nombre: 'Prueba Multi', categoria_id: otraCat, proveedores: [{ proveedor_id: pA.id }], precio_base: 1000, pct_ganancia: 20, pct_iva: 19, stock: 10, stock_minimo: 1 });
      afirmar('5A: se crea un producto de la segunda categoría con ese proveedor', prodOtra.status === 201, prodOtra.json?.error);
      const sinCat = (await ngDb.query('SELECT v."PrvId" FROM "Proveedor" v WHERE v."PrvAct" AND NOT EXISTS (SELECT 1 FROM "ProveedorCategoria" pc WHERE pc."PrvCatPrvId" = v."PrvId" AND pc."PrvCatCatId" = $1) LIMIT 1', [otraCat])).rows[0].id;
      const ajena = await H(G2.frasco, 'POST', '/api/productos', { nombre: 'Prueba Ajena', categoria_id: otraCat, proveedores: [{ proveedor_id: sinCat }], precio_base: 1000, pct_ganancia: 20, pct_iva: 19, stock: 1, stock_minimo: 1 });
      afirmar('5B.15: un proveedor que NO tenía la categoría del producto la recibe al guardarlo (y se avisa)', ajena.status === 201 && ajena.json.categoria_agregada_a?.length === 1
        && (await ngDb.query('SELECT 1 FROM "ProveedorCategoria" WHERE "PrvCatPrvId" = $1 AND "PrvCatCatId" = $2', [sinCat, otraCat])).rowCount === 1, ajena.json?.error);
      afirmar('5A: la segunda categoría no se puede quitar mientras tenga productos', (await H(G2.frasco, 'PUT', `/api/proveedores/${pA.id}`, { categorias: [pA.categoria_id] })).status === 400);
      // El selector de categorías sabe cuáles tienen productos (esas no se pueden quitar).
      // EN: The category picker knows which have products (those cannot be removed).
      const opUso = (await H(G2.frasco, 'GET', `/api/proveedores/opciones?proveedor=${pA.id}`)).json;
      afirmar('5B.11: las opciones con ?proveedor dicen cuántos productos tiene en cada categoría', opUso.enUso?.[otraCat] >= 1 && opUso.enUso?.[pA.categoria_id] >= 1, JSON.stringify(opUso.enUso));
      afirmar('5B.11: sin ?proveedor (o con uno inválido) no hay categorías en uso', JSON.stringify((await H(G2.frasco, 'GET', '/api/proveedores/opciones')).json.enUso) === '{}'
        && JSON.stringify((await H(G2.frasco, 'GET', '/api/proveedores/opciones?proveedor=abc')).json.enUso) === '{}');
      afirmar('5A: el formulario de productos sabe todas las categorías de cada proveedor', (await H(G2.frasco, 'GET', '/api/productos/opciones')).json.proveedores.find(v => v.id === pA.id)?.categorias.includes(otraCat));
      await ngDb.query('DELETE FROM "Abastecimiento" WHERE "AbaProId" = $1', [prodOtra.json?.id ?? 0]);
      await ngDb.query('DELETE FROM "Producto" WHERE "ProId" = $1', [prodOtra.json?.id ?? 0]);
      // El producto le creó un artículo en esa categoría; sin él, la categoría queda libre.
      // EN: The product created an item in that category; without it, the category is free.
      await ngDb.query('DELETE FROM "ProveedorArticuloPrecio" WHERE "PrvArtPrePrvArtId" IN (SELECT "PrvArtId" FROM "ProveedorArticulo" WHERE "PrvArtPrvId" = $1 AND "PrvArtCatId" = $2)', [pA.id, otraCat]);
      await ngDb.query('DELETE FROM "ProveedorArticulo" WHERE "PrvArtPrvId" = $1 AND "PrvArtCatId" = $2', [pA.id, otraCat]);
      const unaCat = await H(G2.frasco, 'PUT', `/api/proveedores/${pA.id}`, { categorias: [pA.categoria_id] });
      afirmar('5A: sin productos de esa categoría, ya se puede quitar', unaCat.status === 200 && unaCat.json.categorias.length === 1);
      afirmar('el administrador también edita proveedores', (await H(A.frasco, 'PUT', `/api/proveedores/${pB.id}`, { ciudad: 'Cali' })).status === 200);
      afirmar('proveedor inexistente -> 404', (await H(G2.frasco, 'PUT', '/api/proveedores/999999', { ciudad: 'X' })).status === 404);

      console.log('\n── Mi empresa: el proveedor actualiza lo suyo ──');
      const mio = await H(P.frasco, 'GET', '/api/mi-proveedor');
      afirmar('el proveedor ve los datos de SU empresa, sin calificaciones', mio.status === 200 && !!mio.json.nombre && !/promedio|calificacion|puntaje/i.test(JSON.stringify(mio.json)), mio.json?.nombre);
      const miosDatos = { telefono: '3201112233', whatsapp: '3201112233', correo: 'Nuevo@Plantas.co', ciudad: 'Cali', direccion: 'Carrera 5 # 6-7' };
      // La empresa del proveedor puede no estar entre las guardadas antes: se guarda aquí para restaurarla.
      // EN: The supplier's company may not be among the ones saved earlier: save it here to restore it.
      if (!datosOriginales.some(o => o.id === mio.json.id)) datosOriginales.push(...(await ngDb.query('SELECT "PrvId", "PrvTel", "PrvWha", "PrvCor", "PrvCiu", "PrvDir" FROM "Proveedor" WHERE "PrvId" = $1', [mio.json.id])).rows);
      const cambioPropio = await H(P.frasco, 'PUT', '/api/mi-proveedor', miosDatos);
      afirmar('el proveedor actualiza su teléfono, WhatsApp, correo y dirección sin el administrador', cambioPropio.status === 200 && cambioPropio.json.telefono === '+573201112233' && cambioPropio.json.correo === 'nuevo@plantas.co' && cambioPropio.json.direccion === 'Carrera 5 # 6-7');
      const misId = mio.json.id;
      afirmar('el vivero ve el cambio en la ficha del proveedor', (await lis(misId)(G2.frasco)).telefono === '+573201112233');
      afirmar('la auditoría registra que lo hizo el propio proveedor', (await ngDb.query(`SELECT 1 FROM "Auditoria" a JOIN "Perfil" p ON p."PerCueId" = a."AudCueId" WHERE a."AudAcc" = 'proveedor_modificado' AND a."AudEntId" = $1 AND p."PerNom" = 'Gustavo'`, [misId])).rowCount >= 1);
      for (const [campo, valor] of [['nombre', 'Otro nombre'], ['categorias', [1]], ['numero_doc', '999999'], ['tipo_doc', 'NIT'], ['pais', 'Chile']])
        afirmar(`el proveedor NO puede cambiar "${campo}" (lo define el vivero)`, (await H(P.frasco, 'PUT', '/api/mi-proveedor', { [campo]: valor })).status === 400);
      afirmar('el proveedor tampoco puede editar OTRA empresa (403)', (await H(P.frasco, 'PUT', `/api/proveedores/${pA.id}`, { ciudad: 'X' })).status === 403);
      afirmar('gerente y empleado no usan Mi empresa (403); sin sesión (401)', (await H(G2.frasco, 'GET', '/api/mi-proveedor')).status === 403 && (await H(E.frasco, 'GET', '/api/mi-proveedor')).status === 403 && (await H(null, 'GET', '/api/mi-proveedor')).status === 401);
      afirmar('una cuenta de proveedor sin empresa vinculada recibe un aviso claro (404)', (await H(A.frasco, 'GET', '/api/mi-proveedor')).status === 404);
      for (const o of datosOriginales) await ngDb.query('UPDATE "Proveedor" SET "PrvTel" = $2, "PrvWha" = $3, "PrvCor" = $4, "PrvCiu" = $5, "PrvDir" = $6 WHERE "PrvId" = $1', [o.id, o.telefono, o.whatsapp, o.correo, o.ciudad, o.direccion]);
      await ngDb.query(`DELETE FROM "Auditoria" WHERE "AudAcc" = 'proveedor_modificado' AND "AudCreEn" >= $1`, [inicio]);

      console.log('\n── Panel de usuarios del administrador: todos los campos ──');
      const emailU = `test-full-${sufijo}@vivero.test`, emailU2 = `test-nuevo-${sufijo}@vivero.test`;
      const antesN = (await H(A.frasco, 'GET', '/api/admin/usuarios')).json.length;
      const completo = { email: emailU, rol: 'empleado', nombre: 'Laura', apellidos: 'De la Cruz Pérez', telefono: '300 444 5566', tipo_doc: 'Cédula', numero_doc: '1098765432', cargo: 'Vendedora', ciudad: 'Bucaramanga', direccion: 'Carrera 27 # 10-15' };
      afirmar('crear usuario con teléfono inválido -> 400 y NO queda una cuenta a medias', (await H(A.frasco, 'POST', '/api/admin/usuarios', { ...completo, telefono: 'abc' })).status === 400 && (await H(A.frasco, 'GET', '/api/admin/usuarios')).json.length === antesN);
      afirmar('crear usuario con tipo de documento inválido -> 400', (await H(A.frasco, 'POST', '/api/admin/usuarios', { ...completo, tipo_doc: 'Licencia' })).status === 400);
      afirmar('número de documento sin indicar el tipo -> 400', (await H(A.frasco, 'POST', '/api/admin/usuarios', { ...completo, tipo_doc: '' })).status === 400);
      const cre = await H(A.frasco, 'POST', '/api/admin/usuarios', completo);
      afirmar('crear usuario con todos los datos -> 201', cre.status === 201 && cre.json.claveTemporal?.length === 14);
      const uu = (await H(A.frasco, 'GET', '/api/admin/usuarios')).json.find(u => u.email === emailU);
      afirmar('el panel muestra teléfono (internacional), documento, cargo, ciudad y dirección', uu && uu.telefono === '+573004445566' && uu.tipoDoc === 'Cédula' && uu.numeroDoc === '1098765432' && uu.cargo === 'Vendedora' && uu.ciudad === 'Bucaramanga' && uu.direccion === 'Carrera 27 # 10-15' && !!uu.creadaEn);
      const idU = cre.json.id;
      const p1 = await H(A.frasco, 'PATCH', `/api/admin/usuarios/${idU}`, { telefono: '3109998877', cargo: 'Jefa de ventas', ciudad: 'Floridablanca' });
      const uu2 = (await H(A.frasco, 'GET', '/api/admin/usuarios')).json.find(u => u.id === idU);
      afirmar('editar teléfono, cargo y ciudad de otro usuario', p1.status === 200 && uu2.telefono === '+573109998877' && uu2.cargo === 'Jefa de ventas' && uu2.ciudad === 'Floridablanca');
      afirmar('vaciar un campo opcional lo deja vacío', (await H(A.frasco, 'PATCH', `/api/admin/usuarios/${idU}`, { cargo: '' })).status === 200 && (await H(A.frasco, 'GET', '/api/admin/usuarios')).json.find(u => u.id === idU).cargo === '');
      const mixto = await H(A.frasco, 'PATCH', `/api/admin/usuarios/${idU}`, { rol: 'gerente', telefono: 'abc' });
      afirmar('si un dato es inválido NO se aplica nada (ni el rol)', mixto.status === 400 && (await H(A.frasco, 'GET', '/api/admin/usuarios')).json.find(u => u.id === idU).rol === 'empleado');
      afirmar('campos que no existen o intentan colarse (password) -> 400', (await H(A.frasco, 'PATCH', `/api/admin/usuarios/${idU}`, { password: 'x' })).status === 400 && (await H(A.frasco, 'PATCH', `/api/admin/usuarios/${idU}`, {})).status === 400);
      const sesionU = await entrar(emailU, cre.json.claveTemporal);
      const cmail = await H(A.frasco, 'PATCH', `/api/admin/usuarios/${idU}`, { email: emailU2 });
      afirmar('el administrador cambia el correo de otra cuenta y se cierran sus sesiones', cmail.status === 200 && (await pedir(sesionU.frasco, '/api/auth/refresh', { method: 'POST' })).status === 401);
      afirmar('con el correo nuevo entra; con el viejo ya no', (await entrar(emailU2, cre.json.claveTemporal)).status === 200 && (await entrar(emailU, cre.json.claveTemporal)).status === 401);
      afirmar('correo repetido (de otra cuenta) -> 409', (await H(A.frasco, 'PATCH', `/api/admin/usuarios/${idU}`, { email: 'gerente@vivero.com' })).status === 409);
      afirmar('correo inválido -> 400', (await H(A.frasco, 'PATCH', `/api/admin/usuarios/${idU}`, { email: 'no-es-correo' })).status === 400);
      const miIdA = (await H(A.frasco, 'GET', '/api/me')).json.id;
      afirmar('el administrador NO se cambia su propio rol ni su propio correo', (await H(A.frasco, 'PATCH', `/api/admin/usuarios/${miIdA}`, { email: 'otro@vivero.com' })).status === 400 && (await H(A.frasco, 'PATCH', `/api/admin/usuarios/${miIdA}`, { rol: 'gerente' })).status === 400);
      afirmar('...pero sí sus datos personales (teléfono, cargo)', (await H(A.frasco, 'PATCH', `/api/admin/usuarios/${miIdA}`, { cargo: 'Administrador del sistema', telefono: '3001230000' })).status === 200);
      await H(A.frasco, 'PATCH', `/api/admin/usuarios/${miIdA}`, { cargo: '', telefono: '' });
      afirmar('el gerente NO edita usuarios (403)', (await H(G2.frasco, 'PATCH', `/api/admin/usuarios/${idU}`, { cargo: 'x' })).status === 403);

      console.log('\n── Coherencia de datos y formato en la base ──');
      afirmar('ningún producto tiene un proveedor que no tenga su categoría', (await ngDb.query('SELECT count(*)::int n FROM "Abastecimiento" a JOIN "Producto" p ON p."ProId" = a."AbaProId" WHERE a."AbaAct" AND NOT EXISTS (SELECT 1 FROM "ProveedorCategoria" x WHERE x."PrvCatPrvId" = a."AbaPrvId" AND x."PrvCatCatId" = p."ProCatId")')).rows[0].n === 0);
      const cat2 = (await H(G2.frasco, 'GET', '/api/productos/opciones')).json;
      const ajeno = cat2.proveedores.find(x => x.categoria_id !== prov0.categoria_id);
      const mism = await H(G2.frasco, 'POST', '/api/productos', { ...prodBase, nombre: 'Prueba Ajeno', proveedores: [{ proveedor_id: ajeno.id }] });
      afirmar('5B.15: con un proveedor de otra categoría, el producto se crea y la categoría se le agrega', mism.status === 201 && mism.json.categoria_agregada_a?.includes(ajeno.nombre), mism.json?.error);
      afirmar('las opciones del formulario traen la categoría de cada proveedor (para filtrar)', cat2.proveedores.every(x => Number.isInteger(x.categoria_id)));
      afirmar('la base rechaza un teléfono de persona sin formato internacional', !(await comoApp(cfg.negocio, cfg.negocio.database, `INSERT INTO "Perfil"("PerCueId", "PerTel") VALUES (gen_random_uuid(), '3101234567')`)).ok);
    }

    console.log('\n── 5B: teléfonos repetidos y cuenta de la empresa proveedora ──');
    {
      const provs = (await pedir(A.frasco, '/api/proveedores')).json, miProvId = (await pedir(P.frasco, '/api/mi-proveedor')).json?.id;
      const libres = provs.filter(p => p.telefono && p.whatsapp && !p.numero_repetido && p.id !== miProvId);
      const [p1, p2] = libres, repetido = provs.find(p => p.numero_repetido);
      afirmar('la lista marca los proveedores que comparten número con otro (datos viejos)', !!repetido && provs.filter(p => p.numero_repetido).length >= 2);
      const putP = (id, body, frasco = A.frasco) => pedir(frasco, `/api/proveedores/${id}`, { method: 'PUT', body });
      const t1 = await putP(p2.id, { telefono: p1.telefono.replace('+57', '') });
      afirmar('entre proveedores: un teléfono que ya es de otro -> 409 con el nombre del otro', t1.status === 409 && t1.json.error.includes(p1.nombre), JSON.stringify(t1.json));
      afirmar('...también si el WhatsApp es el teléfono de otro', (await putP(p2.id, { whatsapp: p1.telefono })).status === 409);
      afirmar('...y al crear un proveedor nuevo', (await pedir(A.frasco, '/api/proveedores', { method: 'POST', body: { nombre: `Prueba Repetido ${sufijo}`, categorias: [p1.categorias[0].id], telefono: p1.whatsapp } })).status === 409);
      afirmar('...pero su propio número sí se guarda (mismo teléfono y WhatsApp)', (await putP(p1.id, { telefono: p1.telefono, whatsapp: p1.telefono })).status === 200 && (await putP(p1.id, { whatsapp: p1.whatsapp })).status === 200);
      const ciudadAntes = repetido.ciudad ?? '';
      afirmar('un repetido que ya existía no impide editar otros datos de ese proveedor', (await putP(repetido.id, { ciudad: 'Ciudad Prueba', telefono: repetido.telefono, whatsapp: repetido.whatsapp })).status === 200);
      await putP(repetido.id, { ciudad: ciudadAntes });
      const mio = await pedir(P.frasco, '/api/mi-proveedor', { method: 'PUT', body: { telefono: p1.telefono } });
      afirmar('«Mi empresa»: el proveedor tampoco usa el número de otro, y no se le dice de cuál empresa', mio.status === 409 && !mio.json.error.includes(p1.nombre), JSON.stringify(mio.json));
      // Revisión al salir del campo. | EN: Check on leaving the field.
      const dup = q => pedir(A.frasco, `/api/telefonos/duplicados?${new URLSearchParams(q)}`);
      const d1 = await dup({ numero: p1.telefono.replace('+57', ''), para: 'proveedor' });
      afirmar('al escribir: avisa que el número es de otro proveedor y que no se podrá guardar', d1.status === 200 && d1.json.bloquea && d1.json.proveedores.some(x => x.id === p1.id) && /no se podrá guardar/.test(d1.json.mensaje), JSON.stringify(d1.json));
      afirmar('...editando ese mismo proveedor, su número no cuenta como repetido', !(await dup({ numero: p1.telefono, para: 'proveedor', proveedor: p1.id })).json.bloquea);
      const d3 = await dup({ numero: p1.telefono, para: 'usuario' });
      afirmar('...en un usuario solo avisa (no bloquea)', !d3.json.bloquea && d3.json.mensaje.includes(p1.nombre) && /Revisa/.test(d3.json.mensaje));
      const dRep = await dup({ numero: repetido.telefono, para: 'proveedor', proveedor: repetido.id });
      afirmar('5B.11: el formulario de un proveedor repetido sabe con quién comparte el número (nombre, campo y si está activo)', dRep.json.numero === repetido.telefono
        && dRep.json.proveedores.length > 0 && dRep.json.proveedores.every(x => x.id !== repetido.id && x.nombre && x.campo && 'activo' in x), JSON.stringify(dRep.json));
      const dVarios = await dup({ numero: repetido.telefono, para: 'usuario' });
      afirmar('M3.3: con varios dueños el aviso concuerda («lo tienen»); con uno, «lo tiene»', /ya lo tienen /.test(dVarios.json.mensaje)
        && /ya lo tiene /.test(d3.json.mensaje), `${dVarios.json.mensaje} / ${d3.json.mensaje}`);
      afirmar('...un número mal escrito o vacío no da aviso', (await dup({ numero: 'abc', para: 'proveedor' })).json.numero === null);
      const dP = await pedir(P.frasco, `/api/telefonos/duplicados?numero=${encodeURIComponent(p1.telefono)}`);
      afirmar('...el proveedor ve que está repetido, pero no de quién', dP.json.bloquea && !dP.json.proveedores.length && !JSON.stringify(dP.json).includes(p1.nombre));
      afirmar('...el empleado no puede consultar números (403)', (await pedir(E.frasco, `/api/telefonos/duplicados?numero=${encodeURIComponent(p1.telefono)}`)).status === 403);

      // Cuenta de la empresa proveedora. | EN: Supplier company account.
      const usuarios = async () => (await pedir(A.frasco, '/api/admin/usuarios')).json;
      const cuentaPrv = (await usuarios()).find(u => u.email === 'proveedor@vivero.com');
      afirmar('la cuenta del proveedor muestra su empresa', cuentaPrv?.empresa?.id === miProvId, JSON.stringify(cuentaPrv?.empresa));
      const emps = (await pedir(A.frasco, '/api/admin/usuarios/empresas')).json;
      afirmar('la lista de empresas dice cuáles ya tienen cuenta', emps.find(x => x.id === miProvId)?.cuentaId === cuentaPrv.id && emps.some(x => !x.cuentaId));
      const nuevoU = body => pedir(A.frasco, '/api/admin/usuarios', { method: 'POST', body: { nombre: 'Contacto', apellidos: 'Prueba', ...body } });
      afirmar('una empresa con cuenta no recibe otra (409)', (await nuevoU({ email: `test-emp1-${sufijo}@vivero.test`, rol: 'proveedor', empresa_id: miProvId })).status === 409);
      afirmar('solo una cuenta con rol Proveedor se vincula a una empresa (400)', (await nuevoU({ email: `test-emp2-${sufijo}@vivero.test`, rol: 'empleado', empresa_id: p2.id })).status === 400);
      const emailEmp = `test-emp3-${sufijo}@vivero.test`;
      const cu = await nuevoU({ email: emailEmp, rol: 'proveedor', empresa_id: p2.id, telefono: p2.telefono, cargo: 'Ventas' });
      afirmar('crear la cuenta de una empresa: queda vinculada (y su contacto puede tener el número de la empresa)', cu.status === 201 && (await usuarios()).find(u => u.id === cu.json.id)?.empresa?.id === p2.id, JSON.stringify(cu.json));
      // Teléfono entre usuarios y proveedores: solo se avisa en las listas (el de su misma empresa no cuenta).
      // EN: Phone shared between users and suppliers: list warning only (their own company does not count).
      afirmar('M3.3: el contacto con el número de su empresa no sale como «Teléfono repetido», ni la empresa como «Número de un usuario»',
        (await usuarios()).find(u => u.id === cu.json.id)?.telefonoRepetido === false
        && (await pedir(A.frasco, '/api/proveedores')).json.find(x => x.id === p2.id)?.numero_de_usuario === false);
      const ger = (await usuarios()).find(u => u.email === 'gerente@vivero.com');
      const telGer = await pedir(A.frasco, `/api/admin/usuarios/${ger.id}`, { method: 'PATCH', body: { telefono: p1.telefono } });
      afirmar('M3.3: un usuario con el número de un proveedor se guarda (no bloquea) y las dos listas lo avisan', telGer.status === 200
        && (await usuarios()).find(u => u.id === ger.id)?.telefonoRepetido === true
        && (await pedir(A.frasco, '/api/proveedores')).json.find(x => x.id === p1.id)?.numero_de_usuario === true, JSON.stringify(telGer.json).slice(0, 200));
      await pedir(A.frasco, `/api/admin/usuarios/${ger.id}`, { method: 'PATCH', body: { telefono: ger.telefono || '' } });
      afirmar('M3.3: al devolverle su número, el aviso desaparece', (await usuarios()).find(u => u.id === ger.id)?.telefono === ger.telefono);
      const sesionVieja = await entrarConTemporal(emailEmp, cu.json.claveTemporal);
      afirmar('el contacto entra y ve «Mi empresa» de su empresa', sesionVieja.status === 200 && (await pedir(sesionVieja.frasco, '/api/mi-proveedor')).json?.id === p2.id);
      // Cambio de persona de contacto. | EN: Contact person change.
      afirmar('cambiar contacto: solo en cuentas de empresa (400) y solo el administrador (403)',
        (await pedir(A.frasco, `/api/admin/usuarios/${cuentaPrv.id === cu.json.id ? '' : (await usuarios()).find(u => u.email === 'empleado@vivero.com').id}/cambiar-contacto`, { method: 'POST', body: { nombre: 'A', apellidos: 'B' } })).status === 400
        && (await pedir(G2.frasco, `/api/admin/usuarios/${cu.json.id}/cambiar-contacto`, { method: 'POST', body: { nombre: 'A', apellidos: 'B' } })).status === 403);
      afirmar('cambiar contacto sin nombre -> 400', (await pedir(A.frasco, `/api/admin/usuarios/${cu.json.id}/cambiar-contacto`, { method: 'POST', body: { nombre: '', apellidos: 'B' } })).status === 400);
      const emailNuevo = `test-emp4-${sufijo}@vivero.test`;
      const cc = await pedir(A.frasco, `/api/admin/usuarios/${cu.json.id}/cambiar-contacto`, { method: 'POST', body: { nombre: 'María', apellidos: 'Nueva', telefono: '310 555 0199', email: emailNuevo } });
      afirmar('cambiar contacto -> nueva clave temporal para el nuevo correo', cc.status === 200 && cc.json.claveTemporal?.length === 14 && cc.json.email === emailNuevo && cc.json.empresa?.id === p2.id, JSON.stringify({ ...cc.json, claveTemporal: '…' }));
      afirmar('...quien atendía antes pierde el acceso (sesión cerrada y la clave vieja ya no sirve)',
        (await pedir(sesionVieja.frasco, '/api/auth/refresh', { method: 'POST' })).status === 401 && (await entrar(emailEmp, sesionVieja.clave)).status === 401);
      const tras = (await usuarios()).find(u => u.id === cu.json.id);
      afirmar('...la cuenta sigue siendo de la empresa, con los datos de la nueva persona',
        tras.empresa?.id === p2.id && tras.nombre === 'María' && tras.telefono === '+573105550199' && !tras.cargo, JSON.stringify(tras));
      const hist0 = (await pedir(A.frasco, `/api/proveedores/${p2.id}/contactos`)).json;
      afirmar('5B.4: ...pero los del anterior NO se borran: quedan en el historial, inactivos, con su cargo y su correo',
        hist0.some(h => h.nombre === 'Contacto' && !h.vigente && h.cargo === 'Ventas' && h.email === emailEmp && !!h.hasta) && hist0.some(h => h.nombre === 'María' && h.vigente && h.email === emailNuevo), JSON.stringify(hist0));
      afirmar('...la nueva persona entra con su clave y ve la misma empresa', await (async () => { const s = await entrarConTemporal(emailNuevo, cc.json.claveTemporal); return s.status === 200 && (await pedir(s.frasco, '/api/mi-proveedor')).json?.id === p2.id; })());
      afirmar('...y queda en la auditoría con la persona anterior y la nueva', (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'contacto_cambiado' ORDER BY "AudId" DESC LIMIT 1`)).rows[0]?.detalle?.includes('"antes":"Contacto Prueba"'));
      // Desvincular: deja de ser proveedor o se quita la empresa.
      // EN: Unlink: no longer a supplier, or the company is removed.
      afirmar('al cambiar el rol a uno que no es Proveedor, la cuenta se desvincula de la empresa',
        (await pedir(A.frasco, `/api/admin/usuarios/${cu.json.id}`, { method: 'PATCH', body: { rol: 'empleado' } })).status === 200 && !(await usuarios()).find(u => u.id === cu.json.id).empresa
        && (await pedir(A.frasco, '/api/admin/usuarios/empresas')).json.find(x => x.id === p2.id).cuentaId === null);

      console.log('\n── 5B.4: cuenta titular de la empresa, cambio de contacto e historial ──');
      const cu2 = await nuevoU({ email: `test-emp5-${sufijo}@vivero.test`, rol: 'proveedor', empresa_id: p2.id, empresa_tipo: 'contacto', nombre: 'Pedro', apellidos: 'Contacto' });
      const emailTit = `test-tit1-${sufijo}@vivero.test`;
      const tit = await nuevoU({ email: emailTit, rol: 'proveedor', empresa_id: p2.id, empresa_tipo: 'titular', nombre: 'Tatiana', apellidos: 'Titular' });
      afirmar('crear la cuenta del titular de una empresa que ya tiene contacto', cu2.status === 201 && tit.status === 201
        && (await usuarios()).find(u => u.id === tit.json.id)?.empresa?.tipo === 'titular', JSON.stringify(tit.json));
      afirmar('...la lista de empresas dice cuál ya tiene titular; una segunda cuenta titular -> 409; tipo inválido -> 400',
        (await pedir(A.frasco, '/api/admin/usuarios/empresas')).json.find(x => x.id === p2.id)?.titularId === tit.json.id
        && (await nuevoU({ email: `test-tit2-${sufijo}@vivero.test`, rol: 'proveedor', empresa_id: p2.id, empresa_tipo: 'titular' })).status === 409
        && (await nuevoU({ email: `test-tit3-${sufijo}@vivero.test`, rol: 'proveedor', empresa_id: p2.id, empresa_tipo: 'dueño' })).status === 400);
      const T = await entrarConTemporal(emailTit, tit.json.claveTemporal), C2 = await entrarConTemporal(`test-emp5-${sufijo}@vivero.test`, cu2.json.claveTemporal);
      const miT = (await pedir(T.frasco, '/api/mi-proveedor')).json;
      afirmar('el titular entra y ve «Mi empresa» de su empresa, con la persona de contacto actual', miT?.id === p2.id && miT.tipo_cuenta === 'titular' && miT.contacto?.nombre === 'Pedro', JSON.stringify(miT));
      afirmar('...su cuenta se reconoce como titular (menú «Titular»)', (await pedir(T.frasco, '/api/me')).json?.empresa?.tipo === 'titular');
      afirmar('la cuenta de contacto ve su empresa pero NO cambia el contacto ni ve el historial (403)', (await pedir(C2.frasco, '/api/mi-proveedor')).json?.tipo_cuenta === 'contacto'
        && (await pedir(C2.frasco, '/api/mi-proveedor/contacto', { method: 'POST', body: { nombre: 'X', apellidos: 'Y' } })).status === 403
        && (await pedir(C2.frasco, '/api/mi-proveedor/contactos')).status === 403);
      const directo = (frasco, cuenta) => fetch(`http://127.0.0.1:${ID_PORT}/interno/cuentas/${cuenta}/nuevo-contacto`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${frasco.c.get('access')}` }, body: JSON.stringify({ empresa: 'X', despues: 'Intruso' }) }).then(r => r.status);
      afirmar('identidad confirma con el negocio que quien pide es el titular: el contacto (403) y un titular sobre otra empresa (403) no pueden',
        await directo(C2.frasco, cu2.json.id) === 403 && await directo(T.frasco, cuentaPrv.id) === 403);
      afirmar('cambiar contacto sin nombre -> 400', (await pedir(T.frasco, '/api/mi-proveedor/contacto', { method: 'POST', body: { nombre: '', apellidos: 'B' } })).status === 400);
      const emailNuevo2 = `test-emp6-${sufijo}@vivero.test`;
      const ct = await pedir(T.frasco, '/api/mi-proveedor/contacto', { method: 'POST', body: { nombre: 'Laura', apellidos: 'Nueva', telefono: '311 555 0123', email: emailNuevo2 } });
      afirmar('el titular cambia a la persona de contacto (correo nuevo y clave temporal; sin correo configurado, la ve para entregarla)',
        ct.status === 200 && ct.json.email === emailNuevo2 && ct.json.por === 'titular' && ct.json.claveTemporal?.length === 14, JSON.stringify({ ...ct.json, claveTemporal: '…' }));
      afirmar('...quien atendía antes pierde el acceso', (await pedir(C2.frasco, '/api/auth/refresh', { method: 'POST' })).status === 401);
      afirmar('...la persona nueva entra a la misma empresa', await (async () => { const s = await entrarConTemporal(emailNuevo2, ct.json.claveTemporal); return s.status === 200 && (await pedir(s.frasco, '/api/mi-proveedor')).json?.id === p2.id; })());
      const histT = (await pedir(T.frasco, '/api/mi-proveedor/contactos')).json;
      afirmar('...el historial: Pedro inactivo (con su correo y fecha de salida), Laura y el titular vigentes',
        histT.some(h => h.nombre === 'Pedro' && !h.vigente && h.email === `test-emp5-${sufijo}@vivero.test` && !!h.hasta)
        && histT.filter(h => h.vigente && h.tipo === 'contacto').length === 1 && histT.some(h => h.nombre === 'Laura' && h.vigente) && histT.some(h => h.tipo === 'titular' && h.vigente), JSON.stringify(histT));
      afirmar('...queda en la auditoría (por el titular) y en la bitácora de seguridad',
        JSON.parse((await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'contacto_cambiado' ORDER BY "AudId" DESC LIMIT 1`)).rows[0].detalle).por === 'titular'
        && (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'contacto_cambiado' AND "BitSegEmaInt" = $1`, [emailNuevo2])).rowCount === 1);
      const avisoG = (await pedir(G2.frasco, '/api/notificaciones')).json.items.find(i => i.tipo === 'contacto_cambiado' && i.titulo.includes(p2.nombre) && i.detalle.includes('Laura'));
      afirmar('campana: el gerente y el administrador ven «Cambió el contacto de…», que se puede quitar', !!avisoG?.descartable && /titular/.test(avisoG.detalle)
        && (await pedir(A.frasco, '/api/notificaciones')).json.items.some(i => i.id === avisoG.id), JSON.stringify(avisoG));
      afirmar('...el empleado y el titular no lo reciben', !(await pedir(E.frasco, '/api/notificaciones')).json.items.some(i => i.tipo === 'contacto_cambiado')
        && !(await pedir(T.frasco, '/api/notificaciones')).json.items.some(i => i.tipo === 'contacto_cambiado'));
      afirmar('...el gerente lo quita y deja de verlo; el administrador lo sigue viendo', (await pedir(G2.frasco, '/api/notificaciones/quitar', { method: 'POST', body: { id: avisoG.id } })).status === 200
        && !(await pedir(G2.frasco, '/api/notificaciones')).json.items.some(i => i.id === avisoG.id) && (await pedir(A.frasco, '/api/notificaciones')).json.items.some(i => i.id === avisoG.id));
      afirmar('el administrador no usa «Cambiar persona de contacto» en la cuenta del titular (400)', (await pedir(A.frasco, `/api/admin/usuarios/${tit.json.id}/cambiar-contacto`, { method: 'POST', body: { nombre: 'A', apellidos: 'B' } })).status === 400);
      // El Titular restablece la contraseña de su Personal. | EN: The Titular resets their Personal's password.
      {
        const rp = await pedir(T.frasco, '/api/mi-proveedor/personal/restablecer-clave', { method: 'POST' });
        const sP = await entrar(emailNuevo2, rp.json?.claveTemporal || 'x');
        afirmar('6G: el titular restablece la contraseña de su personal (clave temporal; sin correo configurado la ve para entregarla)', rp.status === 200 && rp.json.por === 'titular'
          && rp.json.email === emailNuevo2 && rp.json.claveTemporal?.length === 14 && sP.status === 200 && sP.json.debeCambiarClave === true
          && (await entrar(emailNuevo2, ct.json.claveTemporal)).status === 401, JSON.stringify({ ...rp.json, claveTemporal: '…' }));
        afirmar('6G: ...el personal no lo hace (403), ni el titular sobre otra empresa (403 en identidad)', (await pedir(sP.frasco, '/api/mi-proveedor/personal/restablecer-clave', { method: 'POST' })).status === 403
          && (await fetch(`http://127.0.0.1:${ID_PORT}/interno/cuentas/${cuentaPrv.id}/reset-clave`, { method: 'POST', headers: { Authorization: `Bearer ${T.frasco.c.get('access')}` } })).status === 403);
        afirmar('6G: ...queda en la auditoría y en la bitácora (por el titular)', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'personal_clave_restablecida' AND "AudEntId" = $1`, [p2.id])).rowCount === 1
          && (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'clave_restablecida' AND "BitSegDet" = 'por el titular de la empresa'`)).rowCount === 1);
      }
      afirmar('el historial lo ven quienes consultan proveedores, no un proveedor (403)', (await pedir(E.frasco, `/api/proveedores/${p2.id}/contactos`)).json?.length === histT.length
        && (await pedir(P.frasco, `/api/proveedores/${p2.id}/contactos`)).status === 403);
      afirmar('quitar la empresa al titular: queda inactivo en el historial (no se borra)', (await pedir(A.frasco, `/api/admin/usuarios/${tit.json.id}`, { method: 'PATCH', body: { empresa_id: null } })).status === 200
        && (await pedir(E.frasco, `/api/proveedores/${p2.id}/contactos`)).json.some(h => h.tipo === 'titular' && h.nombre === 'Tatiana' && !h.vigente));
      afirmar('la app no puede borrar el historial de contactos', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "ProveedorContacto" WHERE false')).ok);
      // p2 vuelve a quedar sin cuenta. | EN: p2 is left without an account again.
      await pedir(A.frasco, `/api/admin/usuarios/${cu2.json.id}`, { method: 'PATCH', body: { empresa_id: null } });

      // Empresa con Titular pero SIN persona de contacto: el Titular la agrega (se crea su cuenta).
      // EN: Company with a Titular but NO contact: the Titular adds one (its account is created).
      const tit4 = await nuevoU({ email: `test-tit4-${sufijo}@vivero.test`, rol: 'proveedor', empresa_id: p2.id, empresa_tipo: 'titular', nombre: 'Tomás', apellidos: 'Titular' });
      const T4 = await entrarConTemporal(`test-tit4-${sufijo}@vivero.test`, tit4.json.claveTemporal);
      afirmar('titular de una empresa sin contacto: ve su empresa sin persona de contacto', (await pedir(T4.frasco, '/api/mi-proveedor')).json?.contacto === null);
      const crearDirecto = frasco => fetch(`http://127.0.0.1:${ID_PORT}/interno/cuentas/contacto-empresa`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${frasco.c.get('access')}` }, body: JSON.stringify({ email: `test-intruso-${sufijo}@vivero.test`, despues: 'Intruso' }) }).then(r => r.status);
      afirmar('...sin correo no se agrega (400); identidad no crea la cuenta si quien pide no es titular de una empresa sin contacto (403)',
        (await pedir(T4.frasco, '/api/mi-proveedor/contacto', { method: 'POST', body: { nombre: 'Ana', apellidos: 'Primera' } })).status === 400
        && await crearDirecto(P.frasco) === 403 && await crearDirecto(E.frasco) === 403);
      const emailPrim = `test-emp7-${sufijo}@vivero.test`;
      const ag = await pedir(T4.frasco, '/api/mi-proveedor/contacto', { method: 'POST', body: { nombre: 'Ana', apellidos: 'Primera', telefono: '311 555 0456', email: emailPrim } });
      afirmar('el titular agrega la persona de contacto: se crea su cuenta (rol Proveedor) con clave temporal', ag.status === 200 && ag.json.nueva === true && ag.json.email === emailPrim
        && (await usuarios()).find(u => u.email === emailPrim)?.empresa?.tipo === 'contacto' && (await usuarios()).find(u => u.email === emailPrim)?.rol === 'proveedor', JSON.stringify({ ...ag.json, claveTemporal: '…' }));
      afirmar('...la persona entra a su empresa y el titular la ve como contacto, vigente en el historial', await (async () => {
        const s = await entrarConTemporal(emailPrim, ag.json.claveTemporal); const mi = (await pedir(s.frasco, '/api/mi-proveedor')).json;
        return mi?.id === p2.id && mi.tipo_cuenta === 'contacto' && (await pedir(T4.frasco, '/api/mi-proveedor')).json.contacto?.nombre === 'Ana'
          && (await pedir(T4.frasco, '/api/mi-proveedor/contactos')).json.some(h => h.nombre === 'Ana' && h.vigente && h.email === emailPrim); })());
      const avisoN = (await pedir(G2.frasco, '/api/notificaciones')).json.items.find(i => i.tipo === 'contacto_cambiado' && i.detalle.includes('Ana'));
      afirmar('...campana del gerente: «Nuevo personal en…» (5B.10: «Personal»)', avisoN?.titulo === `Nuevo personal en ${p2.nombre}` && /titular/.test(avisoN.detalle), JSON.stringify(avisoN));
      afirmar('...con un correo que ya existe no se crea otra cuenta (409)', await (async () => {
        await pedir(A.frasco, `/api/admin/usuarios/${(await usuarios()).find(u => u.email === emailPrim).id}`, { method: 'PATCH', body: { empresa_id: null } });
        const rep = await pedir(T4.frasco, '/api/mi-proveedor/contacto', { method: 'POST', body: { nombre: 'B', apellidos: 'C', email: emailPrim } });
        return rep.status === 409; })());

      console.log('\n── 5B.10: «Titular» y «Personal»; el administrador agrega al Personal ──');
      afirmar('Usuarios marca al titular de una empresa sin personal', (await usuarios()).find(u => u.id === tit4.json.id)?.empresa?.sinPersonal === true);
      const urlPer = id => `/api/admin/usuarios/empresas/${id}/personal`, emailAdm = `test-emp8-${sufijo}@vivero.test`;
      afirmar('agregar personal: sin correo (400), el gerente no puede (403), empresa que no existe (404)',
        (await pedir(A.frasco, urlPer(p2.id), { method: 'POST', body: { nombre: 'Rosa', apellidos: 'Admin' } })).status === 400
        && (await pedir(G2.frasco, urlPer(p2.id), { method: 'POST', body: { nombre: 'Rosa', apellidos: 'Admin', email: emailAdm } })).status === 403
        && (await pedir(A.frasco, urlPer(999999), { method: 'POST', body: { nombre: 'Rosa', apellidos: 'Admin', email: emailAdm } })).status === 404);
      const agA = await pedir(A.frasco, urlPer(p2.id), { method: 'POST', body: { nombre: 'Rosa', apellidos: 'Admin', telefono: '311 555 0789', email: emailAdm } });
      afirmar('el administrador agrega el personal de la empresa: cuenta nueva (rol Proveedor), vinculada y con clave temporal', agA.status === 201 && agA.json.nueva === true && agA.json.por === 'administrador'
        && agA.json.claveTemporal?.length === 14 && (await usuarios()).find(u => u.email === emailAdm)?.empresa?.tipo === 'contacto', JSON.stringify({ ...agA.json, claveTemporal: '…' }));
      afirmar('...la persona entra a su empresa; el titular ya no sale «sin personal»', await (async () => { const s = await entrarConTemporal(emailAdm, agA.json.claveTemporal);
        return (await pedir(s.frasco, '/api/mi-proveedor')).json?.id === p2.id && (await usuarios()).find(u => u.id === tit4.json.id)?.empresa?.sinPersonal === false; })());
      afirmar('...campana del gerente: «Nuevo personal en…», registrado por el administrador', (await pedir(G2.frasco, '/api/notificaciones')).json.items
        .some(i => i.titulo === `Nuevo personal en ${p2.nombre}` && i.detalle.includes('Rosa') && /administrador/.test(i.detalle)));
      const cambioA = await pedir(A.frasco, urlPer(p2.id), { method: 'POST', body: { nombre: 'Sara', apellidos: 'Cambio', telefono: '311 555 0790' } });
      afirmar('...con personal ya registrado, la misma ruta lo CAMBIA (detalle del proveedor): misma cuenta, clave nueva, Rosa queda inactiva', cambioA.status === 200 && cambioA.json.nueva === false
        && cambioA.json.email === emailAdm && cambioA.json.por === 'administrador'
        && (await pedir(E.frasco, `/api/proveedores/${p2.id}/contactos`)).json.some(h => h.nombre === 'Rosa' && !h.vigente)
        && (await pedir(E.frasco, `/api/proveedores/${p2.id}/contactos`)).json.some(h => h.nombre === 'Sara' && h.vigente && h.tipo === 'contacto'), JSON.stringify({ ...cambioA.json, claveTemporal: '…' }));
      await pedir(A.frasco, `/api/admin/usuarios/${(await usuarios()).find(u => u.email === emailAdm).id}`, { method: 'PATCH', body: { empresa_id: null } });
      await pedir(A.frasco, `/api/admin/usuarios/${tit4.json.id}`, { method: 'PATCH', body: { empresa_id: null } });
    }

    console.log('\n── 5B.1: nombre y logo de la empresa, logo de cada proveedor y textos neutros ──');
    {
      const info0 = (await pedir(null, '/api/catalogo/info')).json;
      afirmar('el catálogo da el nombre (de Parámetros) y la dirección del logo', !!info0.nombre && /^\/api\/catalogo\/logo\?v=/.test(info0.logo), JSON.stringify({ n: info0.nombre, l: info0.logo }));
      const base = await pedir(null, '/api/catalogo/logo');
      afirmar('sin logo propio, el logo de instalación se sirve sin sesión', base.status === 200 && base.res.headers.get('content-type') === 'image/png');
      afirmar('el gerente NO cambia el logo de la empresa (403); el valor tampoco se escribe a mano (400)',
        (await pedir(G2.frasco, '/api/empresa/logo', { method: 'PUT', raw: PNG, tipo: 'image/png' })).status === 403
        && (await pedir(A.frasco, '/api/empresa/empresa.logo', { method: 'PUT', body: { valor: 'x' } })).status === 400);
      afirmar('logo que no es imagen -> 400; tipo no permitido -> 415', (await pedir(A.frasco, '/api/empresa/logo', { method: 'PUT', raw: Buffer.from('<svg onload=alert(1)>'), tipo: 'image/png' })).status === 400
        && (await pedir(A.frasco, '/api/empresa/logo', { method: 'PUT', raw: Buffer.from('%PDF-1.4'), tipo: 'application/pdf' })).status === 415);
      const up = await pedir(A.frasco, '/api/empresa/logo', { method: 'PUT', raw: PNG, tipo: 'image/png' });
      afirmar('5B.6: el administrador sube el logo de la empresa (carpeta del proyecto: identidad/subidas)', up.status === 200 && /^identidad\/subidas\/logo-[0-9a-f]{8}\.png$/.test(up.json.valor), JSON.stringify(up.json));
      const servido = await pedir(null, '/api/catalogo/logo');
      afirmar('...el catálogo, el ingreso y los correos ya lo usan (público, aislado)', servido.status === 200 && servido.res.headers.get('etag') !== base.res.headers.get('etag')
        && /sandbox/.test(servido.res.headers.get('content-security-policy')) && (await pedir(null, '/api/catalogo/info')).json.logo.endsWith(`?v=${up.json.valor.split('-').pop().slice(0, 8)}`));
      afirmar('5B.6: ...el archivo queda en la carpeta de imágenes (en pruebas, una temporal: el proyecto no se toca) y no en un repositorio', fs.existsSync(path.join(IMGP, up.json.valor))
        && !fs.existsSync(path.join(RAIZ, 'public', 'img', up.json.valor)) && (await ngDb.query(`SELECT 1 FROM "Archivo" WHERE "ArcCreEn" >= $1 AND "ArcTip" LIKE 'logo%'`, [inicio])).rowCount === 0);
      const up2 = await pedir(A.frasco, '/api/empresa/logo', { method: 'PUT', raw: PNG, tipo: 'image/png' });
      await pausa(200);
      afirmar('al reemplazarlo, el anterior se borra del disco (no quedan copias)', up2.status === 200 && !fs.existsSync(path.join(IMGP, up.json.valor)) && fs.existsSync(path.join(IMGP, up2.json.valor)));
      afirmar('quitar el logo -> vuelve el de instalación', (await pedir(A.frasco, '/api/empresa/logo', { method: 'DELETE' })).json?.valor === ''
        && (await pedir(null, '/api/catalogo/logo')).res.headers.get('etag') === base.res.headers.get('etag'));
      afirmar('el cambio de logo queda en la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'imagen_cambiada' AND "AudDet" LIKE '%"parametro_clave":"empresa.logo"%'`)).rowCount >= 3);
      const audLogo = (await pedir(A.frasco, '/api/auditoria/cambios?modulo=parametro&accion=imagen_cambiada&limite=1')).json?.filas?.[0];
      afirmar('M3.5: la auditoría dice «Cambió una imagen de la empresa» y cuál, sin la ruta del archivo',
        audLogo?.accion_texto === 'Cambió una imagen de la empresa' && audLogo.detalle.join(' | ') === 'Imagen: Logo | Cambio: Volvió a la de instalación', JSON.stringify(audLogo));
      const params = (await pedir(A.frasco, '/api/empresa')).json;
      afirmar('Empresa: «Nombre de la empresa» y «Logo» (en la pestaña «Imagen» desde la 6C; ya no «del vivero»)', params.some(p => p.clave === 'empresa.logo' && p.tipo === 'imagen' && p.grupo === 'Imagen')
        && params.find(p => p.clave === 'empresa.nombre').descripcion === 'Nombre de la empresa' && !params.some(p => /vivero/i.test(`${p.grupo} ${p.descripcion} ${p.ayuda || ''}`)));

      // Logo de cada empresa proveedora: lo sube ella desde «Mi empresa» o el administrador desde Proveedores.
      // EN: Each supplier's logo: uploaded by itself from «Mi empresa» or by the admin from Suppliers.
      const miProv = (await pedir(P.frasco, '/api/mi-proveedor')).json;
      const lp = await pedir(P.frasco, '/api/mi-proveedor/logo', { method: 'PUT', raw: WEBP, tipo: 'image/webp' });
      afirmar('«Mi empresa»: el proveedor sube el logo de su empresa', lp.status === 200 && /^\/img\/proveedores\/subidas\/[a-z0-9_-]+\.webp$/.test(lp.json.logo_url) && lp.json.id === miProv.id, JSON.stringify(lp.json));
      afirmar('...su cuenta se ve con ese logo y con su empresa (es la cuenta de la empresa)', await (async () => { const me = (await pedir(P.frasco, '/api/me')).json; return me.fotoUrl === lp.json.logo_url && me.empresa?.nombre === miProv.nombre; })());
      afirmar('...quien consulta proveedores lo ve en la lista y puede abrirlo; el proveedor también', (await pedir(E.frasco, '/api/proveedores')).json.find(x => x.id === miProv.id)?.logo_url === lp.json.logo_url
        && (await pedir(E.frasco, lp.json.logo_url)).status === 200 && (await pedir(P.frasco, lp.json.logo_url)).status === 200);
      const otraEmpresa = (await pedir(A.frasco, '/api/proveedores')).json.find(x => x.id !== miProv.id);
      const la = await pedir(A.frasco, `/api/proveedores/${otraEmpresa.id}/logo`, { method: 'PUT', raw: PNG, tipo: 'image/png' });
      afirmar('el administrador sube el logo de otra empresa desde Proveedores', la.status === 200 && !!la.json.logo_url);
      afirmar('...pero un proveedor NO cambia el logo de otra empresa (403)', (await pedir(P.frasco, `/api/proveedores/${otraEmpresa.id}/logo`, { method: 'PUT', raw: PNG, tipo: 'image/png' })).status === 403);
      afirmar('el empleado (solo consulta) NO cambia logos (403)', (await pedir(E.frasco, `/api/proveedores/${otraEmpresa.id}/logo`, { method: 'DELETE' })).status === 403);
      afirmar('la cuenta de la empresa se ve con su logo en Usuarios', (await pedir(A.frasco, '/api/admin/usuarios')).json.find(u => u.empresa?.id === miProv.id)?.fotoUrl === lp.json.logo_url);
      const quitado = await pedir(P.frasco, '/api/mi-proveedor/logo', { method: 'DELETE' });
      afirmar('quitar el logo de la empresa -> sin logo (se ven sus iniciales)', quitado.status === 200 && quitado.json.logo_url === null && (await pedir(P.frasco, '/api/me')).json.fotoUrl === null);
      afirmar('cada cambio de logo de proveedor queda en la auditoría', (await ngDb.query(`SELECT count(*)::int n FROM "Auditoria" WHERE "AudAcc" = 'proveedor_logo'`)).rows[0].n >= 3);
      afirmar('el proveedor sigue sin subir fotos de perfil ni documentos (mensaje neutro)', await (async () => { const r = await pedir(P.frasco, '/api/me/foto', { method: 'PUT', raw: PNG, tipo: 'image/png' }); return r.status === 403 && !/vivero/i.test(r.json.error) && /Mi empresa/.test(r.json.error); })());

      // Ningún nombre de empresa escrito en lo que ve la gente. | EN: No company name hardcoded in what people see.
      const quemado = ['public/app.html', 'public/login.html', 'public/index.html', 'public/js/app.js', 'public/js/catalog.js', 'public/js/pages/profile.js', 'public/js/pages/my-company.js',
        'public/js/pages/suppliers.js', 'public/js/pages/inventory.js', 'public/js/pages/repositories.js', 'src/repositories.js', 'src/routes/me.js', 'src/routes/documents.js',
        'identity/lib/notices.js', 'identity/lib/mail-template.js', 'public/js/supplier-catalog.js', 'public/js/pages/my-items.js', 'public/js/filters.js', 'public/js/whatsapp.js', 'public/js/pages/templates.js', 'src/routes/templates.js', 'public/js/contact-history.js', 'src/routes/supplier-contacts.js'].filter(f => /Las Magnolias|el vivero|del vivero|\/vivero\//i.test(fs.readFileSync(path.join(RAIZ, f), 'utf8')));
      afirmar('ninguna pantalla ni correo tiene el nombre de la empresa ni «vivero» escrito en el código', quemado.length === 0, quemado.join(', '));
      // Cada pantalla dice su título: la pestaña del navegador no se queda con el de la anterior.
      // EN: Every screen exports its title: the browser tab never keeps the previous one.
      const sinTitulo = fs.readdirSync(path.join(RAIZ, 'public/js/pages')).filter(f => f.endsWith('.js')
        && !/export (const|function) titulo\b/.test(fs.readFileSync(path.join(RAIZ, 'public/js/pages', f), 'utf8')));
      afirmar('M3.3: cada pantalla exporta su título (la pestaña cambia con la pantalla)', sinTitulo.length === 0, sinTitulo.join(', '));
      // Singular o plural según el número, nunca «producto(s)». | EN: Singular or plural by count, never «producto(s)».
      const todos = dir => fs.readdirSync(path.join(RAIZ, dir), { withFileTypes: true })
        .flatMap(e => e.isDirectory() ? todos(`${dir}/${e.name}`) : e.name.endsWith('.js') ? [`${dir}/${e.name}`] : []);
      const conParentesis = ['public/js', 'src', 'identity/lib', 'identity/routes'].flatMap(todos).filter(f => /\b(producto|proveedor|archivo|pregunta|persona|activa|inactiva|artículo|característica|foto|dato|carpeta|equipo|cuenta|categoría|usuario)\((s|es)\)/
        .test(fs.readFileSync(path.join(RAIZ, f), 'utf8')));
      afirmar('M3.3: ningún texto usa «(s)» o «(es)» para el plural', conParentesis.length === 0, conParentesis.join(', '));
      afirmar('M3.4: las preguntas de seguridad no dicen «elegidas al azar» (cada persona las elige)', !/al azar/.test(fs.readFileSync(path.join(RAIZ, 'public/js/pages/questions.js'), 'utf8')));
      afirmar('el proveedor ve «Personal» o «Titular» en vez de «Mi perfil» (5B.10), y ya no «Persona de contacto»', /'Personal'/.test(fs.readFileSync(path.join(RAIZ, 'public/js/pages/profile.js'), 'utf8'))
        && !['public/js/app.js', 'public/js/pages/profile.js', 'public/js/pages/my-company.js', 'public/js/pages/users.js', 'public/js/pages/suppliers.js', 'public/js/staff.js', 'identity/lib/notices.js']
          .some(f => /persona de contacto/i.test(fs.readFileSync(path.join(RAIZ, f), 'utf8').replace(/^\s*\/\/.*$/gm, ''))));
    }

    console.log('\n── 5B.2: imágenes de la empresa y de cada categoría (subida → instalación → genérica) ──');
    {
      const info = (await pedir(null, '/api/catalogo/info')).json;
      afirmar('el catálogo da las direcciones del banner y del fondo del ingreso (no el id del archivo)', info.banner === '/api/catalogo/imagen/banner?v=base' && info.login === '/api/catalogo/imagen/login?v=base' && !('imagen.banner' in info), JSON.stringify({ b: info.banner, l: info.login }));
      const ban0 = await pedir(null, '/api/catalogo/imagen/banner'), log0 = await pedir(null, '/api/catalogo/imagen/login');
      afirmar('sin imagen propia se sirven las de instalación (public/img/identidad), sin sesión', ban0.status === 200 && ban0.res.headers.get('content-type') === 'image/webp' && log0.status === 200 && log0.res.headers.get('content-type') === 'image/webp');
      afirmar('...se revalidan (ETag → 304) y van aisladas', /no-cache/.test(ban0.res.headers.get('cache-control')) && /sandbox/.test(ban0.res.headers.get('content-security-policy'))
        && (await pedir(null, '/api/catalogo/imagen/banner', { headers: { 'if-none-match': ban0.res.headers.get('etag') } })).status === 304);
      afirmar('una imagen de empresa que no existe -> 404', (await pedir(null, '/api/catalogo/imagen/otra')).status === 404 && (await pedir(A.frasco, '/api/empresa/imagen/otra', { method: 'PUT', raw: WEBP, tipo: 'image/webp' })).status === 404);
      afirmar('el gerente no cambia las imágenes de la empresa (403)', (await pedir(G2.frasco, '/api/empresa/imagen/banner', { method: 'PUT', raw: WEBP, tipo: 'image/webp' })).status === 403);
      const upB = await pedir(A.frasco, '/api/empresa/imagen/banner', { method: 'PUT', raw: WEBP, tipo: 'image/webp' });
      afirmar('5B.6: el administrador sube el banner (carpeta del proyecto: identidad/subidas)', upB.status === 200 && /^identidad\/subidas\/banner-[0-9a-f]{8}\.webp$/.test(upB.json.valor)
        && fs.existsSync(path.join(IMGP, upB.json.valor)), JSON.stringify(upB.json));
      const ban1 = await pedir(null, '/api/catalogo/imagen/banner');
      afirmar('...el catálogo y el Inicio ya lo usan; con «base=1» se sigue viendo la de instalación', ban1.res.headers.get('etag') !== ban0.res.headers.get('etag')
        && (await pedir(null, '/api/catalogo/info')).json.banner === `/api/catalogo/imagen/banner?v=${upB.json.valor.split('-').pop().slice(0, 8)}`
        && (await pedir(null, '/api/catalogo/imagen/banner?base=1')).res.headers.get('etag') === ban0.res.headers.get('etag'));
      const quitaB = await pedir(A.frasco, '/api/empresa/imagen/banner', { method: 'DELETE' });
      afirmar('quitarlo vuelve a la de instalación, borra el archivo del disco y queda en la auditoría', quitaB.status === 200 && quitaB.json.valor === ''
        && (await pedir(null, '/api/catalogo/imagen/banner')).res.headers.get('etag') === ban0.res.headers.get('etag') && (await pausa(200), !fs.existsSync(path.join(IMGP, upB.json.valor)))
        && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudDet" LIKE '%"parametro_clave":"imagen.banner"%'`)).rowCount === 2);
      const upL = await pedir(A.frasco, '/api/empresa/imagen/login', { method: 'PUT', raw: PNG, tipo: 'image/png' });
      afirmar('el fondo del ingreso también se sube (PNG)', upL.status === 200 && (await pedir(null, '/api/catalogo/imagen/login')).res.headers.get('content-type') === 'image/png');
      await pedir(A.frasco, '/api/empresa/imagen/login', { method: 'DELETE' });

      const cat1 = (await pedir(A.frasco, '/api/categorias?todas=1')).json.find(c => c.nombre === 'Plantas');
      afirmar('cada categoría trae su imagen (dirección fija), la de instalación y si tiene una propia', cat1?.imagen_url === `/api/catalogo/categorias/${cat1?.id}/imagen?v=base`
        && cat1.imagen_base === `/api/catalogo/categorias/${cat1.id}/imagen?base=1` && cat1.imagen_propia === false, JSON.stringify(cat1 && { u: cat1.imagen_url, b: cat1.imagen_base }));
      const c0 = await pedir(null, cat1.imagen_url);
      afirmar('sin imagen propia se ve la de instalación (public/img/categorias), sin sesión', c0.status === 200 && c0.res.headers.get('content-type') === 'image/webp');
      afirmar('el empleado no cambia la imagen de una categoría (403)', (await pedir(E.frasco, `/api/categorias/${cat1.id}/imagen`, { method: 'PUT', raw: WEBP, tipo: 'image/webp' })).status === 403);
      const upC = await pedir(G2.frasco, `/api/categorias/${cat1.id}/imagen`, { method: 'PUT', raw: WEBP, tipo: 'image/webp' });
      afirmar('el gerente sube la imagen de la categoría', upC.status === 200 && upC.json.imagen_propia === true && upC.json.imagen_url !== cat1.imagen_url, JSON.stringify(upC.json?.imagen_url));
      const prodCat = (await ngDb.query('SELECT "ProImaUrl" AS u FROM "Producto" WHERE "ProCatId" = $1 LIMIT 1', [cat1.id])).rows[0];
      afirmar('...y la ven sus productos sin foto (misma dirección fija)', prodCat?.u === `/api/catalogo/categorias/${cat1.id}/imagen`
        && (await pedir(null, prodCat.u)).res.headers.get('etag') !== c0.res.headers.get('etag'), prodCat?.u);
      afirmar('...y el catálogo público lista la categoría con la imagen nueva', (await pedir(null, '/api/catalogo/categorias')).json.find(c => c.nombre === 'Plantas')?.imagen_url === upC.json.imagen_url);
      const quitaC = await pedir(G2.frasco, `/api/categorias/${cat1.id}/imagen`, { method: 'DELETE' });
      afirmar('quitarla vuelve a la de instalación y queda en la auditoría', quitaC.status === 200 && quitaC.json.imagen_propia === false
        && (await pedir(null, cat1.imagen_url)).res.headers.get('etag') === c0.res.headers.get('etag')
        && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'categoria_imagen' AND "AudEntId"::text = $1`, [String(cat1.id)])).rowCount === 2);
      const nuevaCat = await pedir(G2.frasco, '/api/categorias', { method: 'POST', body: { nombre: 'Prueba Sin Imagen' } });
      const gen = await pedir(null, `/api/catalogo/categorias/${nuevaCat.json?.id}/imagen`);
      afirmar('una categoría nueva usa la imagen genérica (SVG aislado)', nuevaCat.status === 201 && gen.status === 200 && gen.res.headers.get('content-type') === 'image/svg+xml' && /sandbox/.test(gen.res.headers.get('content-security-policy')));
      afirmar('una categoría que no existe -> 404', (await pedir(null, '/api/catalogo/categorias/999999/imagen')).status === 404);

      const IMGD = path.join(RAIZ, 'public', 'img');
      afirmar('public/img ordenada por tipo: identidad/, categorias/, genericas/ (y proveedores/ si ya hay logos subidos), nada suelto', fs.readdirSync(IMGD).every(d => ['categorias', 'genericas', 'identidad', 'proveedores'].includes(d))
        && fs.readFileSync(path.join(RAIZ, '.gitignore'), 'utf8').includes('public/img/*/subidas/')
        && ['logo.svg', 'login.svg', 'banner.svg', 'categoria.svg'].every(f => fs.existsSync(path.join(IMGD, 'genericas', f))), fs.readdirSync(IMGD).join(','));
      afirmar('...las genéricas no llevan nombre de empresa ni «vivero»', fs.readdirSync(path.join(IMGD, 'genericas')).every(f => !/vivero|magnolias/i.test(fs.readFileSync(path.join(IMGD, 'genericas', f), 'utf8'))));
      afirmar('ninguna pantalla usa una imagen de la empresa por ruta fija', !['public/index.html', 'public/login.html', 'public/js/pages/dashboard.js'].some(f => /\/img\/(identidad|hero|login|logo)/.test(fs.readFileSync(path.join(RAIZ, f), 'utf8'))));
    }

    console.log('\n── Separación de servicios y bases ──');
    afirmar('la API del negocio NO recibe credenciales de identidad ni la llave privada', !Object.keys(envNg).some(k => /IDENTIDAD_(DB|USER|PASSWORD)|PRIVATE|PG_ADMIN/.test(k)));
    afirmar('el servicio de identidad NO recibe credenciales del negocio', !Object.keys(envId).some(k => /NEGOCIO_|PG_ADMIN/.test(k)));
    afirmar('el correo: identidad recibe su configuración (con npm start) y el negocio nunca la clave',
      ['SMTP_HOST', 'SMTP_PUERTO', 'SMTP_USUARIO', 'SMTP_CLAVE', 'SMTP_REMITENTE'].every(k => k in envId) && !Object.keys(envNg).some(k => /SMTP/.test(k)));
    afirmar('usuario de identidad NO puede entrar a la base del negocio', !(await comoApp(cfg.identidad, cfg.negocio.database, 'SELECT 1')).ok);
    afirmar('usuario del negocio NO puede entrar a la base de identidad', !(await comoApp(cfg.negocio, cfg.identidad.database, 'SELECT 1')).ok);
    afirmar('la app NO puede crear ni borrar tablas', !(await comoApp(cfg.negocio, cfg.negocio.database, 'CREATE TABLE intruso(x int)')).ok && !(await comoApp(cfg.negocio, cfg.negocio.database, 'DROP TABLE "Producto"')).ok);
    const ins = await comoApp(cfg.negocio, cfg.negocio.database, `INSERT INTO "Auditoria"("AudAcc", "AudDet") VALUES ('prueba', 'smoke')`);
    afirmar('la auditoría admite INSERT...', ins.ok, ins.msg);
    afirmar('...pero NO UPDATE, DELETE ni TRUNCATE (inalterable)', !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "Auditoria" SET "AudDet" = 'x'`)).ok
      && !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "Auditoria"')).ok && !(await comoApp(cfg.negocio, cfg.negocio.database, 'TRUNCATE "Auditoria"')).ok);
    afirmar('los eventos de seguridad también son inalterables', !(await comoApp(cfg.identidad, cfg.identidad.database, `UPDATE "BitacoraSeguridad" SET "BitSegTip" = 'login_ok'`)).ok
      && !(await comoApp(cfg.identidad, cfg.identidad.database, 'DELETE FROM "BitacoraSeguridad"')).ok);
    afirmar('los archivos nunca se borran desde la app (sin DELETE ni TRUNCATE)', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "Archivo"')).ok && !(await comoApp(cfg.negocio, cfg.negocio.database, 'TRUNCATE "Archivo"')).ok);
    afirmar('...ni se les puede alterar la huella, solo marcarlos como eliminados', !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "Archivo" SET "ArcSha" = 'x' WHERE false`)).ok && (await comoApp(cfg.negocio, cfg.negocio.database, 'UPDATE "Archivo" SET "ArcEliEn" = "ArcEliEn" WHERE false')).ok);
    afirmar('la app NO ve el control de migraciones', !(await comoApp(cfg.identidad, cfg.identidad.database, 'SELECT * FROM "Migracion"')).ok);
    afirmar('en la base solo hay huellas de los refresh, nunca el token', (await comoApp(cfg.identidad, cfg.identidad.database, `SELECT 1 FROM "Sesion" WHERE "SesRefHue" = '` + G2.frasco.c.get('refresh') + "'")).rows.length === 0);

    console.log('\n── 5B.14: catálogo del proveedor ──');
    {
      // Sesión nueva: ya trae el permiso proveedor.catalogo. | EN: New session: already has proveedor.catalogo.
      const PC = await entrar('proveedor@vivero.com');
      const MC = (metodo, ruta = '', body) => pedir(PC.frasco, `/api/mi-catalogo${ruta}`, { method: metodo, body });
      const cat0 = (await MC('GET')).json;
      afirmar('5B.14: el proveedor abre «Mis artículos»: su empresa, unidades de medida, categorías del vivero y las suyas', cat0.empresa?.id > 0 && cat0.unidades.some(u => u.nombre === 'Bulto' && u.id === UNI.Bulto && u.abreviatura === 'bto')
        && cat0.categorias.length >= 6 && Array.isArray(cat0.mis_categorias) && Array.isArray(cat0.articulos), JSON.stringify(cat0).slice(0, 200));
      afirmar('5B.14: el empleado y el gerente no tienen «Mis artículos» (403)', (await pedir(E.frasco, '/api/mi-catalogo')).status === 403 && (await pedir(G2.frasco, '/api/mi-catalogo')).status === 403);
      const ajena = cat0.categorias.find(c => !cat0.mis_categorias.includes(c.id));
      const productosAntes = (await ngDb.query('SELECT count(*)::int n FROM "Producto"')).rows[0].n;
      // Solicitudes de categoría: el proveedor usa las de su empresa; otra la pide y la aprueba quien edita.
      // EN: Category requests: suppliers use their own; another is requested and approved by supplier editors.
      const sinPedir = await MC('POST', '', { nombre: 'Bulto de compost', categoria_id: ajena.id, unidad_id: UNI.Bulto, precio: 25000 });
      afirmar('M3.3: el proveedor NO usa una categoría que su empresa no tiene (400: la debe pedir)', sinPedir.status === 400 && /Pídela/.test(sinPedir.json?.error)
        && !(await MC('GET')).json.mis_categorias.includes(ajena.id), JSON.stringify(sinPedir.json));
      const pide = await MC('POST', '/categorias', { categoria_id: ajena.id, nota: ' Vendo  abonos ' });
      afirmar('M3.3: el proveedor pide la categoría: queda pendiente, con su nota, y la ve en su lista', pide.status === 201 && pide.json.estado === 'pendiente'
        && pide.json.nota === 'Vendo abonos' && (await MC('GET')).json.solicitudes.some(x => x.id === pide.json.id && x.estado === 'pendiente'), JSON.stringify(pide.json));
      afirmar('M3.3: no pide dos veces la misma, ni una que ya tiene (409), ni una inexistente o con campos de más (400)',
        (await MC('POST', '/categorias', { categoria_id: ajena.id })).status === 409 && (await MC('POST', '/categorias', { categoria_id: cat0.mis_categorias[0] })).status === 409
        && (await MC('POST', '/categorias', { categoria_id: 999999 })).status === 400 && (await MC('POST', '/categorias', { categoria_id: ajena.id, estado: 'aprobada' })).status === 400);
      const pedidaG = (await pedir(G2.frasco, '/api/notificaciones')).json.items.find(i => i.id === `categoria_pedida:${pide.json.id}`);
      afirmar('M3.3: la campana de quien edita proveedores muestra la solicitud (sale hasta responderla)', !!pedidaG && pedidaG.enlace === '#/proveedores?categorias=1'
        && !pedidaG.descartable && /Vendo abonos/.test(pedidaG.detalle), JSON.stringify(pedidaG));
      const SC = (id, body, frasco = G2.frasco) => pedir(frasco, `/api/proveedores/solicitudes-categoria/${id}`, { method: 'POST', body });
      afirmar('M3.3: el empleado (sin proveedores.editar) no ve ni responde solicitudes; el proveedor tampoco (403)',
        !(await pedir(E.frasco, '/api/notificaciones')).json.items.some(i => i.tipo === 'categoria_pedida') && (await pedir(E.frasco, '/api/proveedores/solicitudes-categoria')).status === 403
        && (await SC(pide.json.id, { aprobar: true }, E.frasco)).status === 403 && (await SC(pide.json.id, { aprobar: true }, PC.frasco)).status === 403);
      afirmar('M3.3: el gerente ve la solicitud pendiente con la empresa y quién la pidió', (await pedir(G2.frasco, '/api/proveedores/solicitudes-categoria')).json
        .some(x => x.id === pide.json.id && x.empresa === cat0.empresa.nombre && x.categoria === ajena.nombre && x.pedida_por_nombre));
      afirmar('M3.3: rechazar exige motivo, aprobar no lleva motivo (400) y una solicitud inexistente da 404', (await SC(pide.json.id, { aprobar: false })).status === 400
        && (await SC(pide.json.id, { aprobar: true, motivo: 'Sí' })).status === 400 && (await SC(999999, { aprobar: true })).status === 404 && (await SC('abc', { aprobar: true })).status === 404);
      const aprobada = await SC(pide.json.id, { aprobar: true });
      afirmar('M3.3: el gerente la aprueba: la categoría pasa a la empresa y las dos cosas quedan en la auditoría', aprobada.status === 200 && aprobada.json.estado === 'aprobada'
        && (await MC('GET')).json.mis_categorias.includes(ajena.id)
        && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" IN ('categoria_solicitada', 'categoria_aprobada') AND "AudEntId" = $1`, [cat0.empresa.id])).rowCount === 2, JSON.stringify(aprobada.json));
      afirmar('M3.3: una solicitud ya respondida no se responde otra vez (409) y sale de la campana', (await SC(pide.json.id, { aprobar: false, motivo: 'Tarde' })).status === 409
        && !(await pedir(G2.frasco, '/api/notificaciones')).json.items.some(i => i.id === `categoria_pedida:${pide.json.id}`));
      const avisoSi = (await pedir(PC.frasco, '/api/notificaciones')).json.items.find(i => i.id === `categoria_respondida:${pide.json.id}`);
      afirmar('M3.3: el proveedor recibe «Ya puedes usar la categoría…» y lo puede quitar', !!avisoSi && avisoSi.descartable && /Ya puedes usar/.test(avisoSi.titulo)
        && (await pedir(PC.frasco, '/api/notificaciones/quitar', { method: 'POST', body: { id: avisoSi.id } })).status === 200, JSON.stringify(avisoSi));
      // Rechazo con motivo; después la puede volver a pedir.
      // EN: Rejection with a reason; it can be asked again later.
      const ajena2 = cat0.categorias.find(c => !cat0.mis_categorias.includes(c.id) && c.id !== ajena.id);
      const pide2 = await MC('POST', '/categorias', { categoria_id: ajena2.id });
      const rechazo = await SC(pide2.json.id, { aprobar: false, motivo: '  No la manejamos con proveedores. ' });
      const avisoNo = (await pedir(PC.frasco, '/api/notificaciones')).json.items.find(i => i.id === `categoria_respondida:${pide2.json.id}`);
      afirmar('M3.3: el gerente la rechaza con motivo: el proveedor lo ve en su lista y en la campana, y la categoría no pasa', rechazo.status === 200
        && rechazo.json.estado === 'rechazada' && (await MC('GET')).json.solicitudes.some(x => x.id === pide2.json.id && x.motivo === 'No la manejamos con proveedores.')
        && /No aprobaron/.test(avisoNo?.titulo) && /No la manejamos/.test(avisoNo?.detalle) && !(await MC('GET')).json.mis_categorias.includes(ajena2.id), JSON.stringify(avisoNo));
      const otraVez = await MC('POST', '/categorias', { categoria_id: ajena2.id });
      afirmar('M3.3: tras un rechazo la puede volver a pedir', otraVez.status === 201 && otraVez.json.estado === 'pendiente');
      // Si el vivero le agrega la categoría por otro camino, la pendiente queda aprobada sola.
      // EN: If staff add the category some other way, the pending request is approved automatically.
      const idsPrv = (await pedir(G2.frasco, '/api/proveedores')).json.find(x => x.id === cat0.empresa.id).categorias.map(c => c.id);
      const conOtra = await pedir(G2.frasco, `/api/proveedores/${cat0.empresa.id}`, { method: 'PUT', body: { categorias: [...idsPrv, ajena2.id] } });
      afirmar('M3.3: si el vivero le agrega la categoría desde la ficha, la solicitud pendiente queda aprobada', conOtra.status === 200
        && (await MC('GET')).json.solicitudes.find(x => x.id === otraVez.json.id)?.estado === 'aprobada', JSON.stringify(conOtra.json).slice(0, 200));
      await pedir(G2.frasco, `/api/proveedores/${cat0.empresa.id}`, { method: 'PUT', body: { categorias: idsPrv } });
      const nuevo = await MC('POST', '', { nombre: '  Bulto de  compost ', categoria_id: ajena.id, unidad_id: UNI.Bulto, precio: 25000, descripcion: 'Bulto de 40 kg' });
      afirmar('5B.14: con la categoría aprobada, el proveedor crea el artículo', nuevo.status === 201 && nuevo.json.nombre === 'Bulto de compost' && nuevo.json.precio === 25000
        && nuevo.json.categoria_nueva === false, JSON.stringify(nuevo.json));
      afirmar('5B.14: el precio queda tal cual (sin IVA ni ganancia) y el Inventario del vivero no cambia', (await ngDb.query('SELECT count(*)::int n FROM "Producto"')).rows[0].n === productosAntes);
      const mal = async (body, etiqueta, st = 400) => afirmar(`5B.14: validación: ${etiqueta} -> ${st}`, (await MC('POST', '', { nombre: 'Prueba Mal', categoria_id: ajena.id, unidad_id: UNI.Bulto, precio: 1000, ...body })).status === st);
      await mal({ precio: 0 }, 'precio cero'); await mal({ precio: -5 }, 'precio negativo'); await mal({ precio: '1000' }, 'precio como texto'); await mal({ precio: 10.555 }, 'precio con 3 decimales');
      const enorme = await MC('POST', '', { nombre: 'Prueba Enorme', categoria_id: ajena.id, unidad_id: UNI.Bulto, precio: 99999999999 });
      afirmar('M3.3: un precio enorme dice el tope real', enorme.status === 400 && /9\.999\.999\.999,99/.test(enorme.json?.error), enorme.json?.error);
      await mal({ unidad_id: 999999 }, 'unidad que no existe'); await mal({ unidad_id: 'Bulto' }, 'unidad escrita como texto'); await mal({ categoria_id: 999999 }, 'categoría inexistente'); await mal({ nombre: 'A' }, 'nombre de 1 letra');
      await mal({ stock: 5 }, 'campo que no existe (stock)'); await mal({ nombre: 'bulto de COMPOST' }, 'nombre repetido en su catálogo', 409);
      afirmar('5B.14: el proveedor NO crea categorías (no hay ruta para eso: 403)', (await pedir(PC.frasco, '/api/categorias', { method: 'POST', body: { nombre: 'Prueba Del Proveedor' } })).status === 403);
      const art = nuevo.json.id;
      const cambio = await MC('PUT', `/${art}`, { precio: 27500 });
      const hist = (await MC('GET', `/${art}/precios`)).json;
      afirmar('5B.14: cambiar el precio deja el historial (antes, después, quién)', cambio.status === 200 && cambio.json.precio === 27500 && hist.length === 2
        && hist[0].antes === 25000 && hist[0].despues === 27500 && hist[1].antes === null && hist[1].despues === 25000 && hist[0].quien.length > 0, JSON.stringify(hist));
      afirmar('6C: el artículo apunta a su unidad (por id) y muestra su nombre', cambio.json.unidad_id === UNI.Bulto && cambio.json.unidad === 'Bulto');
      afirmar('5B.14: guardar el mismo precio no agrega historial', (await MC('PUT', `/${art}`, { precio: 27500 })).status === 200 && (await MC('GET', `/${art}/precios`)).json.length === 2);
      const desactivado = await MC('PUT', `/${art}`, { activo: false });
      afirmar('5B.14: desactivar un artículo no lo borra: sigue en su lista como inactivo', desactivado.status === 200 && desactivado.json.activo === false && (await MC('GET')).json.articulos.some(a => a.id === art && !a.activo));
      afirmar('5B.14: la app no puede borrar artículos ni cambiar el historial de precios (permisos de la base)', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "ProveedorArticulo"')).ok
        && !(await comoApp(cfg.negocio, cfg.negocio.database, 'UPDATE "ProveedorArticuloPrecio" SET "PrvArtPreNue" = 1')).ok && !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "ProveedorArticuloPrecio"')).ok);
      await MC('PUT', `/${art}`, { activo: true });
      // Unidades de medida: tabla paramétrica; se crean y se editan, no se desactivan ni se borran.
      // EN: Units of measure: parametric table; created and edited, never deactivated or deleted.
      {
        const U = (metodo, ruta = '', body, frasco = A.frasco) => pedir(frasco, `/api/unidades${ruta}`, { method: metodo, body });
        const lista = (await U('GET')).json;
        afirmar('6C: la lista de Parámetros pasó a la tabla, en su orden y con su abreviatura', lista.map(u => `${u.nombre}:${u.abreviatura}`).join(',') === 'Unidad:und,Docena:doc,Bulto:bto,Kilo:kg,Litro:L,Metro:m,Centímetro:cm'
          && lista.find(u => u.nombre === 'Bulto').articulos >= 1, JSON.stringify(lista));
        afirmar('6C: el parámetro viejo ya no existe y el artículo ya no guarda la unidad como texto',
          !(await ngDb.query(`SELECT 1 FROM "Parametro" WHERE "ParCla" = 'proveedores.unidades'`)).rowCount
          && !(await ngDb.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'ProveedorArticulo' AND column_name = 'PrvArtUni'`)).rowCount);
        const t = await U('POST', '', { nombre: '  Tonelada ', abreviatura: 't' });
        afirmar('6C: el administrador crea una unidad', t.status === 201 && t.json.nombre === 'Tonelada' && t.json.abreviatura === 't' && t.json.articulos === 0, JSON.stringify(t.json));
        afirmar('6C: nombre o abreviatura repetidos (sin importar mayúsculas) -> 409 con el campo',
          (await U('POST', '', { nombre: 'TONELADA', abreviatura: 'ton' })).json?.campo === 'nombre' && (await U('POST', '', { nombre: 'Tonel', abreviatura: 'T' })).json?.campo === 'abreviatura');
        afirmar('6C: datos no válidos -> 400 (nombre corto, abreviatura con espacios o larga, campos de más)',
          (await U('POST', '', { nombre: 'T', abreviatura: 'x' })).status === 400 && (await U('POST', '', { nombre: 'Caja grande', abreviatura: 'c g' })).status === 400
          && (await U('POST', '', { nombre: 'Caja grande', abreviatura: 'demasiado' })).status === 400 && (await U('POST', '', { nombre: 'Caja grande', abreviatura: 'cg', activo: false })).status === 400);
        afirmar('6C: el gerente no crea ni edita unidades (403)', (await U('POST', '', { nombre: 'Saco', abreviatura: 'sco' }, G2.frasco)).status === 403
          && (await U('PUT', `/${UNI.Bulto}`, { nombre: 'Saco' }, G2.frasco)).status === 403);
        const ren = await U('PUT', `/${UNI.Bulto}`, { nombre: 'Bulto 40 kg' });
        afirmar('6C: al editar una unidad, sus artículos la muestran corregida', ren.status === 200 && ren.json.nombre === 'Bulto 40 kg'
          && (await MC('GET')).json.articulos.find(a => a.id === art)?.unidad === 'Bulto 40 kg', JSON.stringify(ren.json));
        await U('PUT', `/${UNI.Bulto}`, { nombre: 'Bulto' });
        afirmar('6C: una unidad no se desactiva ni se borra (no hay ruta; la base tampoco lo permite)', (await U('DELETE', `/${t.json.id}`)).status === 404
          && (await U('PUT', `/${t.json.id}`, { activo: false })).status === 400 && !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "UnidadMedida"')).ok);
        afirmar('6C: crear y editar unidades queda en la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudEnt" = 'unidad_medida' AND "AudAcc" IN ('unidad_creada', 'unidad_modificada')`)).rowCount === 3);
        afirmar('6C: una unidad inexistente -> 404', (await U('PUT', '/999999', { nombre: 'Otra' })).status === 404 && (await U('PUT', '/abc', { nombre: 'Otra' })).status === 404);
      }
      // Otro proveedor: la empresa le registra un artículo; el proveedor de la prueba no lo ve ni lo toca.
      // EN: Another supplier: the company adds an item for it; the test supplier cannot see or touch it.
      const otroPrv = (await pedir(A.frasco, '/api/proveedores')).json.find(p => p.id !== cat0.empresa.id);
      const deOtro = await pedir(G2.frasco, `/api/proveedores/${otroPrv.id}/articulos`, { method: 'POST', body: { nombre: 'Prueba Matera', categoria_id: otroPrv.categoria_id, unidad_id: UNI.Unidad, precio: 8000 } });
      afirmar('5B.14: quien edita proveedores (gerente) registra un artículo en el catálogo de otro proveedor', deOtro.status === 201, deOtro.json?.error);
      afirmar('5B.14: el proveedor no ve ni edita artículos de otro proveedor (404)', !(await MC('GET')).json.articulos.some(a => a.id === deOtro.json.id)
        && (await MC('PUT', `/${deOtro.json.id}`, { precio: 1 })).status === 404 && (await MC('GET', `/${deOtro.json.id}/precios`)).status === 404);
      afirmar('5B.14: el proveedor no usa las rutas del vivero para tocar catálogos (403)', (await pedir(PC.frasco, `/api/proveedores/${otroPrv.id}/articulos`, { method: 'POST', body: { nombre: 'Prueba X', categoria_id: 1, unidad_id: UNI.Unidad, precio: 1 } })).status === 403);
      const vistos = await pedir(E.frasco, `/api/proveedores/${cat0.empresa.id}/articulos`);
      afirmar('5B.14: quien solo ve proveedores (empleado) ve su catálogo, pero no lo edita (403)', vistos.status === 200 && vistos.json.some(a => a.id === art)
        && (await pedir(E.frasco, `/api/proveedores/${cat0.empresa.id}/articulos/${art}`, { method: 'PUT', body: { precio: 1 } })).status === 403);
      afirmar('5B.14: el artículo de otro proveedor no se edita por la empresa equivocada (404)', (await pedir(G2.frasco, `/api/proveedores/${cat0.empresa.id}/articulos/${deOtro.json.id}`, { method: 'PUT', body: { precio: 1 } })).status === 404);
      // Las categorías con artículos activos no se quitan. | EN: Categories with active items cannot be removed.
      const quitar = await pedir(G2.frasco, `/api/proveedores/${cat0.empresa.id}`, { method: 'PUT', body: { categorias: cat0.mis_categorias } });
      afirmar('5B.14: no se quita a la empresa la categoría de un artículo activo de su catálogo', quitar.status === 400 && /catálogo/.test(quitar.json?.error), quitar.json?.error);
      afirmar('5B.14: el formulario del proveedor cuenta los artículos activos como «en uso»', (await pedir(G2.frasco, `/api/proveedores/opciones?proveedor=${cat0.empresa.id}`)).json.enUso[ajena.id] >= 1);
      // Campana: la empresa ve lo que hizo el proveedor (no lo propio), y se puede quitar.
      // EN: Bell: the company sees what the supplier did (not its own actions), and can dismiss it.
      const avisos = (await pedir(G2.frasco, '/api/notificaciones')).json.items.filter(i => i.tipo === 'catalogo');
      const nuevoAv = avisos.find(i => /^Nuevo artículo de/.test(i.titulo)), precioAv = avisos.find(i => /cambió un precio/.test(i.titulo));
      afirmar('5B.14: campana del gerente: «Nuevo artículo de…» (con precio y unidad) y «…cambió un precio»', !!nuevoAv && /\$25\.000 por bulto/.test(nuevoAv.detalle)
        && !!precioAv && /antes \$25\.000, ahora \$27\.500/.test(precioAv.detalle) && !avisos.some(i => /Prueba Matera/.test(i.detalle)), JSON.stringify(avisos));
      afirmar('5B.14: el empleado no recibe esos avisos', !(await pedir(E.frasco, '/api/notificaciones')).json.items.some(i => i.tipo === 'catalogo'));
      const q = await pedir(G2.frasco, '/api/notificaciones/quitar', { method: 'POST', body: { id: nuevoAv.id } });
      afirmar('5B.14: el aviso se puede quitar', q.status === 200 && !(await pedir(G2.frasco, '/api/notificaciones')).json.items.some(i => i.id === nuevoAv.id));
      afirmar('5B.14: Permisos muestra el permiso nuevo y el rol Proveedor lo tiene', (await pedir(A.frasco, '/api/admin/permisos')).json.asignados.some(x => x.rol === 'proveedor' && x.permiso === 'proveedor.catalogo'));
    }

    console.log('\n── 5B.15: un producto, varios proveedores ──');
    {
      const PB = (metodo, ruta = '', body) => pedir(G2.frasco, `/api/productos${ruta}`, { method: metodo, body });
      const op = (await PB('GET', '/opciones')).json;
      afirmar('5B.15: los datos de hoy pasaron a Abastecimiento (cada producto con su proveedor de antes)', (await ngDb.query('SELECT count(*)::int n FROM "Producto" p WHERE p."ProPrvId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Abastecimiento" a WHERE a."AbaProId" = p."ProId" AND a."AbaPrvId" = p."ProPrvId")')).rows[0].n === 0);
      afirmar('5B.15: las opciones traen los artículos activos del catálogo de cada proveedor', Array.isArray(op.articulos) && op.articulos.every(a => a.proveedor_id > 0 && typeof a.precio === 'number' && a.unidad));
      // Dos proveedores con artículo en su catálogo.
      // Two suppliers with an item in their catalog.
      // Z no tiene la categoría: la recibe al guardar. | EN: Z lacks the category: it gets it on save.
      const X = op.proveedores[0], Z = op.proveedores.find(y => !(y.categorias || []).includes(X.categoria_id));
      const artX = await pedir(G2.frasco, `/api/proveedores/${X.id}/articulos`, { method: 'POST', body: { nombre: 'Prueba Planta A maceta 14', categoria_id: X.categoria_id, unidad_id: UNI.Unidad, precio: 9000 } });
      const artZ = await pedir(G2.frasco, `/api/proveedores/${Z.id}/articulos`, { method: 'POST', body: { nombre: 'Prueba Planta A', categoria_id: Z.categoria_id, unidad_id: UNI.Unidad, precio: 7500.5 } });
      const base = { nombre: 'Prueba Planta A', categoria_id: X.categoria_id, precio_base: 8000, pct_ganancia: 30, pct_iva: 19, stock: 5, stock_minimo: 2 };
      const sinProv = await PB('POST', '', base);
      afirmar('5B.15: un producto se puede crear sin proveedores', sinProv.status === 201 && sinProv.json.proveedores.length === 0 && sinProv.json.proveedor === null, sinProv.json?.error);
      const pa = await PB('PUT', `/${sinProv.json.id}`, { ...base, proveedores: [{ proveedor_id: X.id, articulo_id: artX.json.id }, { proveedor_id: Z.id, articulo_id: artZ.json.id }] });
      const pv = pa.json.proveedores || [];
      afirmar('5B.15: «Planta A» con dos proveedores, cada uno con el precio de su catálogo (el más barato primero)', pa.status === 200 && pv.length === 2 && pv[0].proveedor_id === Z.id && pv[0].precio === 7500.5
        && pv[1].precio === 9000 && pv[1].articulo === 'Prueba Planta A maceta 14' && pv[0].unidad === 'Unidad', JSON.stringify(pa.json?.proveedores ?? pa.json));
      afirmar('5B.15: el stock es uno solo (no se separa por proveedor)', pa.json.stock === 5);
      afirmar('5B.15: la lista del Inventario muestra los dos nombres', (await PB('GET')).json.find(x => x.id === pa.json.id).proveedor.split(', ').length === 2);
      const vistoE = (await pedir(E.frasco, '/api/productos')).json.find(x => x.id === pa.json.id);
      afirmar('5B.15: el empleado ve los nombres de los proveedores, pero no sus precios', !!vistoE?.proveedor && !('proveedores' in vistoE));
      afirmar('5B.15: Z (de otra categoría) recibió la categoría del producto', pa.json.categoria_agregada_a?.includes(Z.nombre), JSON.stringify(pa.json.categoria_agregada_a));
      const detZ = (await pedir(G2.frasco, `/api/proveedores/${Z.id}/productos`)).json.find(x => x.id === pa.json.id);
      afirmar('5B.15: el detalle de Z muestra «Planta A» con su artículo y su precio', !!detZ && detZ.articulo === 'Prueba Planta A' && Number(detZ.precio_proveedor) === 7500.5, JSON.stringify(detZ));
      const ajeno = await PB('PUT', `/${pa.json.id}`, { ...base, proveedores: [{ proveedor_id: X.id, articulo_id: artZ.json.id }] });
      afirmar('5B.15: no se enlaza el artículo de OTRO proveedor', ajeno.status === 400 && /no es del catálogo/.test(ajeno.json?.error), ajeno.json?.error);
      const sinZ = await PB('PUT', `/${pa.json.id}`, { ...base, proveedores: [{ proveedor_id: X.id, articulo_id: artX.json.id }] });
      const filaZ = (await ngDb.query('SELECT "AbaAct" FROM "Abastecimiento" WHERE "AbaProId" = $1 AND "AbaPrvId" = $2', [pa.json.id, Z.id])).rows[0];
      afirmar('5B.15: quitar un proveedor lo desactiva en la relación (no se borra)', sinZ.status === 200 && sinZ.json.proveedores.length === 1 && filaZ && filaZ.activo === false);
      afirmar('5B.15: ...y el detalle de Z ya no lo muestra', !(await pedir(G2.frasco, `/api/proveedores/${Z.id}/productos`)).json.some(x => x.id === pa.json.id));
      const vuelve = await PB('PUT', `/${pa.json.id}`, { ...base, proveedores: [{ proveedor_id: X.id, articulo_id: artX.json.id }, { proveedor_id: Z.id }] });
      afirmar('5B.15: si vuelve, se activa la misma fila (sin duplicar)', vuelve.status === 200 && (await ngDb.query('SELECT count(*)::int n FROM "Abastecimiento" WHERE "AbaProId" = $1 AND "AbaPrvId" = $2', [pa.json.id, Z.id])).rows[0].n === 1
        && vuelve.json.proveedores.find(x => x.proveedor_id === Z.id).articulo_id === artZ.json.id);
      afirmar('6C.1: al volver sin indicar artículo, conserva el que tenía enlazado (no crea otro)', (await ngDb.query('SELECT count(*)::int n FROM "ProveedorArticulo" WHERE "PrvArtPrvId" = $1', [Z.id])).rows[0].n === 1);
      const aud = (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'producto_modificado' AND "AudEntId" = $1 ORDER BY "AudId" DESC LIMIT 1`, [String(pa.json.id)])).rows[0];
      afirmar('5B.15: el cambio de proveedores queda en la auditoría (antes y después, con el nombre de cada proveedor y su artículo)', !!aud && JSON.parse(aud.detalle).proveedores?.length === 2
        && JSON.parse(aud.detalle).proveedores[1].includes(`${Z.nombre} («`) && JSON.parse(aud.detalle).proveedores[1].includes(`${X.nombre} («`), aud?.detalle);
      const nada = await PB('PUT', `/${pa.json.id}`, { ...base });
      afirmar('5B.15: sin enviar «proveedores» al editar, se conservan', nada.status === 200 && nada.json.proveedores.length === 2);
      // Un artículo inactivo que no estaba enlazado no se puede enlazar.
      // EN: An inactive item not already linked cannot be linked.
      const artZ2 = (await pedir(G2.frasco, `/api/proveedores/${Z.id}/articulos`, { method: 'POST', body: { nombre: 'Prueba Planta A (otra)', categoria_id: X.categoria_id, unidad_id: UNI.Unidad, precio: 7000 } })).json;
      await pedir(G2.frasco, `/api/proveedores/${Z.id}/articulos/${artZ2.id}`, { method: 'PUT', body: { activo: false } });
      const artOff = await PB('PUT', `/${pa.json.id}`, { ...base, proveedores: [{ proveedor_id: X.id, articulo_id: artX.json.id }, { proveedor_id: Z.id, articulo_id: artZ2.id }] });
      afirmar('5B.15: no se enlaza un artículo inactivo', artOff.status === 400 && /inactivo/.test(artOff.json?.error), artOff.json?.error);
      afirmar('5B.15: la app no puede borrar filas de Abastecimiento (permisos de la base)', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "Abastecimiento"')).ok
        && !(await comoApp(cfg.negocio, cfg.negocio.database, 'UPDATE "Abastecimiento" SET "AbaProId" = 1')).ok);
      afirmar('5B.15: la base rechaza enlazar el artículo de otro proveedor', !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "Abastecimiento" SET "AbaPrvArtId" = ${artZ.json.id} WHERE "AbaProId" = ${pa.json.id} AND "AbaPrvId" = ${X.id}`)).ok);
      const catsZ = (await ngDb.query('SELECT "PrvCatCatId" FROM "ProveedorCategoria" WHERE "PrvCatPrvId" = $1', [Z.id])).rows.map(x => x.categoria_id).filter(c => c !== X.categoria_id);
      const quitarCat = await pedir(G2.frasco, `/api/proveedores/${Z.id}`, { method: 'PUT', body: { categorias: [Z.categoria_id, ...catsZ.filter(c => c !== Z.categoria_id)] } });
      afirmar('5B.15: a Z no se le quita la categoría de un producto que suministra', quitarCat.status === 400 && /producto/.test(quitarCat.json?.error), quitarCat.json?.error);

      // El proveedor sin artículo enlazado recibe uno hecho con el producto.
      // EN: A supplier without a linked item gets one made from the product.
      const artDe = nombre => ngDb.query(`SELECT a."PrvArtId" AS art, a."PrvArtCatId" AS cat, a."PrvArtDes" AS des, a."PrvArtPreUni"::float AS pre, m."UniMedNom" AS uni
        FROM "ProveedorArticulo" a JOIN "UnidadMedida" m ON m."UniMedId" = a."PrvArtUniMedId" WHERE a."PrvArtPrvId" = $1 AND a."PrvArtNom" = $2`, [X.id, nombre]).then(r => r.rows[0]);
      const auto = await PB('POST', '', { ...base, nombre: 'Prueba Catálogo Auto', descripcion: 'Planta de prueba para el catálogo', precio_base: 12345, costo_transporte: 500, proveedores: [{ proveedor_id: X.id }] });
      const artAuto = await artDe('Prueba Catálogo Auto');
      afirmar('6C.1: al guardar un producto, el proveedor sin artículo recibe uno: nombre, categoría y descripción del producto, «Unidad» y el costo unitario (sin transporte)',
        auto.status === 201 && !!artAuto && artAuto.cat === base.categoria_id && artAuto.des === 'Planta de prueba para el catálogo' && artAuto.pre === 12345 && artAuto.uni === 'Unidad'
        && auto.json.proveedores[0].articulo_id === artAuto.art, JSON.stringify({ e: auto.json?.error, artAuto }));
      afirmar('6C.1: la respuesta dice a qué catálogo se agregó', JSON.stringify(auto.json.articulos_creados) === JSON.stringify([{ proveedor: X.nombre, articulo: 'Prueba Catálogo Auto' }]), JSON.stringify(auto.json.articulos_creados));
      afirmar('6C.1: queda su primer precio en el historial y en la auditoría del proveedor («por inventario»)',
        (await ngDb.query('SELECT 1 FROM "ProveedorArticuloPrecio" WHERE "PrvArtPrePrvArtId" = $1', [artAuto?.art ?? 0])).rowCount === 1
        && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'articulo_creado' AND "AudEnt" = 'proveedor' AND "AudDet" LIKE '%"por":"inventario"%' AND "AudDet" LIKE $1`, [`%"articulo":${artAuto?.art}%`])).rowCount === 1);
      afirmar('6C.1: al editar sin cambiar proveedores no se crea otro artículo', (await PB('PUT', `/${auto.json.id}`, { ...base, nombre: 'Prueba Catálogo Auto', descripcion: 'Planta de prueba para el catálogo', precio_base: 12345, costo_transporte: 500, proveedores: [{ proveedor_id: X.id }] })).status === 200
        && (await ngDb.query(`SELECT count(*)::int n FROM "ProveedorArticulo" WHERE "PrvArtPrvId" = $1 AND "PrvArtNom" LIKE 'Prueba Catálogo Auto%'`, [X.id])).rows[0].n === 1);
      const gemelo = await PB('POST', '', { ...base, nombre: 'Prueba Catálogo Auto', precio_base: 0, proveedores: [{ proveedor_id: X.id }] });
      const artGemelo = await artDe('Prueba Catálogo Auto (2)');
      afirmar('6C.1: si el nombre ya está en el catálogo, el nuevo lleva « (2)»; con costo 0, el precio queda en 1', gemelo.status === 201 && !!artGemelo && artGemelo.pre === 1
        && gemelo.json.proveedores[0].articulo_id === artGemelo.art, JSON.stringify({ e: gemelo.json?.error, artGemelo }));
      const kNum = (await ngDb.query(`SELECT k."CarId" AS kid, k."CarCatId" AS kcat, k."CarNom" AS knom, m."UniMedAbr" AS kabr FROM "Caracteristica" k JOIN "UnidadMedida" m ON m."UniMedId" = k."CarUniMedId"
        WHERE k."CarTip" = 'numero' AND k."CarAct" AND k."CarNom" NOT LIKE 'Prueba%' ORDER BY k."CarId" LIMIT 1`)).rows[0];
      const sinDes = await PB('POST', '', { ...base, nombre: 'Prueba Sin Descripción', categoria_id: kNum.kcat, descripcion: '', caracteristicas: { [kNum.kid]: 45 }, proveedores: [{ proveedor_id: X.id }] });
      afirmar('6C.1: sin descripción, el artículo lleva las características del producto con su unidad', sinDes.status === 201 && (await artDe('Prueba Sin Descripción'))?.des === `${kNum.knom}: 45 ${kNum.kabr}`,
        JSON.stringify({ e: sinDes.json?.error, a: await artDe('Prueba Sin Descripción') }));
      await ngDb.query(`DELETE FROM "ProveedorArticuloPrecio" WHERE "PrvArtPrePrvArtId" IN (SELECT "PrvArtId" FROM "ProveedorArticulo" WHERE "PrvArtNom" LIKE 'Prueba %')`);
    }

    console.log('\n── 5B.12: desactivar proveedores ──');
    {
      const PC = await entrar('proveedor@vivero.com');
      const miEmpresa = (await pedir(PC.frasco, '/api/mi-catalogo')).json.empresa;
      const PA = (cuerpo, frasco = G2.frasco, id = miEmpresa.id) => pedir(frasco, `/api/proveedores/${id}/activo`, { method: 'PATCH', body: cuerpo });
      afirmar('5B.12: desactivar exige motivo', (await PA({ activo: false })).status === 400 && (await PA({ activo: false, motivo: 'ab' })).status === 400);
      afirmar('5B.12: el empleado y el proveedor no desactivan (403)', (await PA({ activo: false, motivo: 'Ya no trabajamos con él' }, E.frasco)).status === 403
        && (await PA({ activo: false, motivo: 'Ya no trabajamos con él' }, PC.frasco)).status === 403);
      afirmar('5B.12: campos de más -> 400; proveedor inexistente -> 404', (await PA({ activo: false, motivo: 'Otro motivo', borrar: true })).status === 400
        && (await PA({ activo: false, motivo: 'Otro motivo' }, G2.frasco, 999999)).status === 404);
      const desactivado = await PA({ activo: false, motivo: '  Ya no   trabajamos con él ' });
      afirmar('5B.12: el gerente lo desactiva con motivo (queda cuándo y por qué)', desactivado.status === 200 && desactivado.json.activo === false && desactivado.json.inactivo_motivo === 'Ya no trabajamos con él' && !!desactivado.json.inactivo_en, JSON.stringify(desactivado.json));
      afirmar('5B.12: desactivarlo otra vez -> 409', (await PA({ activo: false, motivo: 'Ya no trabajamos con él' })).status === 409);
      const lista = (await pedir(G2.frasco, '/api/proveedores')).json.find(x => x.id === miEmpresa.id);
      afirmar('5B.12: sigue en la lista de Proveedores, marcado inactivo, con motivo y quién', lista && lista.activo === false && lista.inactivo_motivo === 'Ya no trabajamos con él' && !!lista.inactivo_quien, JSON.stringify(lista));
      afirmar('5B.12: sus cuentas siguen viendo lo suyo (Mi empresa, Mis artículos)', (await pedir(PC.frasco, '/api/mi-proveedor')).status === 200 && (await pedir(PC.frasco, '/api/mi-catalogo')).status === 200);
      const PC2 = await entrar('proveedor@vivero.com');
      afirmar('5B.12: ...y siguen pudiendo entrar', (await pedir(PC2.frasco, '/api/mi-catalogo')).status === 200);
      afirmar('5B.12: al proveedor no se le dice que está inactivo', !('activo' in ((await pedir(PC.frasco, '/api/mi-proveedor')).json || {}))
        && !(await pedir(PC.frasco, '/api/notificaciones')).json.items.some(i => i.tipo === 'proveedor_estado'));
      afirmar('5B.12: sigue saliendo para elegir en el inventario', (await pedir(G2.frasco, '/api/productos/opciones')).json.proveedores.some(x => x.id === miEmpresa.id && x.activo === false));
      const avA = (await pedir(A.frasco, '/api/notificaciones')).json.items.find(i => i.tipo === 'proveedor_estado' && i.titulo.includes(miEmpresa.nombre));
      afirmar('5B.12: el administrador recibe el aviso con el motivo y quién lo hizo; quien lo hizo no', !!avA && /Motivo: Ya no trabajamos con él/.test(avA.detalle) && /Lo hizo/.test(avA.detalle)
        && !(await pedir(G2.frasco, '/api/notificaciones')).json.items.some(i => i.tipo === 'proveedor_estado'), JSON.stringify(avA));
      afirmar('5B.12: el aviso se puede quitar', (await pedir(A.frasco, '/api/notificaciones/quitar', { method: 'POST', body: { id: avA?.id } })).status === 200
        && !(await pedir(A.frasco, '/api/notificaciones')).json.items.some(i => i.id === avA?.id));
      afirmar('5B.12: el empleado no recibe ese aviso', !(await pedir(E.frasco, '/api/notificaciones')).json.items.some(i => i.tipo === 'proveedor_estado'));
      afirmar('5B.12: al activar no se indica motivo', (await PA({ activo: true, motivo: 'x' })).status === 400);
      const activado = await PA({ activo: true });
      afirmar('5B.12: activarlo de nuevo quita la marca y el motivo', activado.status === 200 && activado.json.activo === true && activado.json.inactivo_motivo === null);
      const aud = (await ngDb.query(`SELECT "AudAcc" FROM "Auditoria" WHERE "AudEnt" = 'proveedor' AND "AudEntId" = $1 AND "AudAcc" IN ('proveedor_desactivado', 'proveedor_activado') ORDER BY "AudId"`, [String(miEmpresa.id)])).rows.map(x => x.accion);
      afirmar('5B.12: la auditoría guarda la desactivación y la activación', aud.join() === 'proveedor_desactivado,proveedor_activado', aud.join());
      const auto = (await pedir(A.frasco, '/api/parametros')).json.find(p => p.clave === 'alertas.desactivar_proveedor_automatico');
      afirmar('5B.12: Parámetros tiene «Desactivar proveedores automáticamente» (sí/no), en «No»', auto?.tipo === 'si_no' && auto.valor === 'no');
      const PP = valor => pedir(A.frasco, '/api/parametros/alertas.desactivar_proveedor_automatico', { method: 'PUT', body: { valor } });
      afirmar('5B.12: el parámetro sí/no solo acepta «si» o «no»', (await PP('quizas')).status === 400 && (await PP('si')).status === 200);
      await PP('no');
    }

    console.log('\n── 5C: plantillas de mensajes de WhatsApp ──');
    {
      const PC = await entrar('proveedor@vivero.com');
      const PL = (frasco, metodo = 'GET', ruta = '', body) => pedir(frasco, `/api/plantillas${ruta}`, { method: metodo, body });
      const inicial = (await PL(E.frasco)).json;
      afirmar('5C: hay ocho plantillas iniciales (las cuatro de siempre y, desde la 7B, las cuatro de los pedidos)', inicial?.plantillas?.length === 8
        && ['Saludo', 'Consulta de disponibilidad', 'Solicitud de cotización', 'Seguimiento de entrega', 'Cotización de productos', 'Pedido urgente', 'Confirmación de pedido', 'Pedido recibido'].every(n => inicial.plantillas.some(p => p.nombre === n)), JSON.stringify(inicial?.plantillas?.map(p => p.nombre)));
      afirmar('5C: la lista trae los datos que se llenan solos ({proveedor}, {contacto}…, y {producto} marcado como de producto)', ['proveedor', 'contacto', 'empresa', 'mi_nombre', 'fecha'].every(k => inicial.variables.some(v => v.clave === k))
        && inicial.variables.find(v => v.clave === 'producto')?.producto === true);
      afirmar('5C: el empleado las ve (las usa) pero el proveedor no (403)', (await PL(E.frasco)).status === 200 && (await PL(PC.frasco)).status === 403);
      const permisos = async frasco => (await pedir(frasco, '/api/me')).json.permisos;
      afirmar('5C: crear plantillas lo pueden el gerente y el administrador; el empleado no', (await permisos(G2.frasco)).includes('plantillas.crear')
        && (await permisos(A.frasco)).includes('plantillas.crear') && !(await permisos(E.frasco)).includes('plantillas.crear'));
      const nueva = { nombre: 'Prueba Recordatorio', uso: 'otro', texto: 'Hola {contacto}, te recordamos de *{empresa}*\r\nque hoy es {fecha}.' };
      afirmar('5C: el empleado no crea plantillas (403)', (await PL(E.frasco, 'POST', '', nueva)).status === 403);
      const mal = async b => (await PL(G2.frasco, 'POST', '', { ...nueva, ...b })).status;
      afirmar('5C: nombre corto, uso desconocido, mensaje corto o campo de más -> 400', await mal({ nombre: 'ab' }) === 400 && await mal({ uso: 'compra' }) === 400
        && await mal({ texto: 'Hola' }) === 400 && await mal({ borrar: true }) === 400);
      const desconocido = await PL(G2.frasco, 'POST', '', { ...nueva, texto: 'Hola {nombre}, saludos de {empresa}' });
      afirmar('5C: un dato que no existe ({nombre}) -> 400 y lo nombra', desconocido.status === 400 && /\{nombre\}/.test(desconocido.json?.error), desconocido.json?.error);
      const creada = await PL(G2.frasco, 'POST', '', nueva);
      afirmar('5C: el gerente crea una plantilla (saltos de línea normalizados)', creada.status === 201 && creada.json.nombre === 'Prueba Recordatorio' && creada.json.activo === true && !creada.json.texto.includes('\r'), JSON.stringify(creada.json));
      const pid = creada.json?.id;
      afirmar('5C: nombre repetido (sin importar mayúsculas) -> 409', (await PL(A.frasco, 'POST', '', { ...nueva, nombre: 'prueba recordatorio' })).status === 409);
      afirmar('5C: queda en la auditoría quién la creó', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'plantilla_creada' AND "AudEntId" = $1`, [pid])).rowCount === 1);
      const editada = await PL(A.frasco, 'PUT', `/${pid}`, { texto: 'Hola {contacto}, te escribe {mi_nombre}.' });
      afirmar('5C: el administrador la edita', editada.status === 200 && editada.json.texto === 'Hola {contacto}, te escribe {mi_nombre}.');
      await PL(A.frasco, 'PUT', `/${pid}`, { texto: 'Hola {contacto}, te escribe {mi_nombre}.' });
      const audMod = (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'plantilla_modificada' AND "AudEntId" = $1`, [pid])).rows;
      afirmar('5C: la auditoría guarda [antes, después] y guardar sin cambios no la ensucia', audMod.length === 1 && JSON.parse(audMod[0].detalle).texto[1] === 'Hola {contacto}, te escribe {mi_nombre}.');
      afirmar('5C: editar una que no existe -> 404; con un dato desconocido -> 400', (await PL(G2.frasco, 'PUT', '/999999', { activo: false })).status === 404
        && (await PL(G2.frasco, 'PUT', `/${pid}`, { texto: 'Hola {proveedr}' })).status === 400);
      afirmar('5C: desactivarla: ya no se ofrece al empleado, pero quien edita la ve con ?todas=1', (await PL(G2.frasco, 'PUT', `/${pid}`, { activo: false })).json?.activo === false
        && !(await PL(E.frasco)).json.plantillas.some(p => p.id === pid) && (await PL(E.frasco, 'GET', '?todas=1')).json.plantillas.every(p => p.activo)
        && (await PL(G2.frasco, 'GET', '?todas=1')).json.plantillas.some(p => p.id === pid && p.activo === false));
      afirmar('5C: nada se borra: la app no puede borrar plantillas', !(await comoApp(cfg.negocio, cfg.negocio.database, `DELETE FROM "PlantillaMensaje" WHERE "PlaMenNom" LIKE 'Prueba %'`)).ok);

      // Registro de cada mensaje abierto. | EN: Record of each opened message.
      const conWa = (await ngDb.query('SELECT "PrvId", "PrvNom" FROM "Proveedor" WHERE "PrvWha" IS NOT NULL ORDER BY "PrvId" LIMIT 1')).rows[0];
      const sinWa = (await ngDb.query('SELECT "PrvId" FROM "Proveedor" WHERE "PrvWha" IS NULL ORDER BY "PrvId" LIMIT 1')).rows[0];
      const saludo = inicial.plantillas.find(p => p.uso === 'saludo');
      const ENV = (b, frasco = E.frasco) => PL(frasco, 'POST', '/envio', b);
      const env = await ENV({ proveedor_id: conWa.id, plantilla_id: saludo.id, texto: 'Hola Gustavo, te saluda Juan.' });
      afirmar('5C: el empleado abre un mensaje y queda registrado (quién, a qué proveedor, plantilla y texto)', env.status === 201);
      const reg = (await ngDb.query(`SELECT "AudCueId", "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'whatsapp_abierto' AND "AudEnt" = 'proveedor' AND "AudEntId" = $1 ORDER BY "AudId" DESC LIMIT 1`, [conWa.id])).rows[0];
      const det = reg && JSON.parse(reg.detalle);
      afirmar('5C: ...con el texto final y el nombre de la plantilla', det?.texto === 'Hola Gustavo, te saluda Juan.' && det.plantilla === 'Saludo' && det.producto_id === null && !!reg.usuario_id, JSON.stringify(det));
      const prod = (await ngDb.query('SELECT "ProId" FROM "Producto" ORDER BY "ProId" LIMIT 1')).rows[0];
      const envProd = await ENV({ proveedor_id: conWa.id, plantilla_id: null, producto_id: prod.id, texto: 'Hola, ¿tienes disponible?' });
      afirmar('5C: sin plantilla y desde un producto también queda registrado (con el producto)', envProd.status === 201
        && JSON.parse((await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'whatsapp_abierto' ORDER BY "AudId" DESC LIMIT 1`)).rows[0].detalle).producto_id === prod.id);
      afirmar('5C: proveedor sin WhatsApp -> 409; inexistente -> 404; plantilla o producto inexistente -> 404', (sinWa ? (await ENV({ proveedor_id: sinWa.id, texto: 'Hola' })).status === 409 : true)
        && (await ENV({ proveedor_id: 999999, texto: 'Hola' })).status === 404 && (await ENV({ proveedor_id: conWa.id, plantilla_id: 999999, texto: 'Hola' })).status === 404
        && (await ENV({ proveedor_id: conWa.id, producto_id: 999999, texto: 'Hola' })).status === 404);
      afirmar('5C: mensaje vacío o demasiado largo -> 400; campo de más -> 400', (await ENV({ proveedor_id: conWa.id, texto: '   ' })).status === 400
        && (await ENV({ proveedor_id: conWa.id, texto: 'x'.repeat(2001) })).status === 400 && (await ENV({ proveedor_id: conWa.id, texto: 'Hola', a: 1 })).status === 400);
      afirmar('5C: el proveedor no registra mensajes (403)', (await ENV({ proveedor_id: conWa.id, texto: 'Hola' }, PC.frasco)).status === 403);
      const conProv = (await pedir(G2.frasco, '/api/productos')).json.find(p => p.proveedores?.length);
      afirmar('5C: el detalle del producto trae el WhatsApp de cada proveedor (para escribirle desde ahí)', !!conProv && conProv.proveedores.every(x => 'whatsapp' in x), JSON.stringify(conProv?.proveedores?.[0]));
    }

    console.log('\n── 5D: ficha del proveedor e historial de contacto ──');
    {
      const PC = await entrar('proveedor@vivero.com');
      const HC = (frasco, metodo = 'GET', ruta = '', body) => pedir(frasco, `/api/contactos-proveedor${ruta}`, { method: metodo, body });
      const prv = (await ngDb.query('SELECT "PrvId", "PrvNom" FROM "Proveedor" WHERE "PrvWha" IS NOT NULL ORDER BY "PrvId" LIMIT 1')).rows[0];
      const otro = (await ngDb.query('SELECT "PrvId" FROM "Proveedor" WHERE "PrvId" <> $1 ORDER BY "PrvId" LIMIT 1', [prv.id])).rows[0];
      const lista = async (frasco = E.frasco) => (await HC(frasco, 'GET', `?proveedor=${prv.id}`)).json;
      const ini = await lista();
      afirmar('5D: el historial trae los medios para anotar (sin WhatsApp, que entra solo)', ini?.medios?.map(m => m.clave).join() === 'llamada,visita,correo,otro', JSON.stringify(ini?.medios));
      const wa = ini.contactos.find(c => c.medio === 'whatsapp' && c.texto === 'Hola Gustavo, te saluda Juan.');
      afirmar('5D: el WhatsApp abierto (5C) aparece solo en el historial, con plantilla, texto y quién lo abrió', !!wa && wa.plantilla === 'Saludo' && !!wa.quien && wa.puede_anular === false, JSON.stringify(wa));
      afirmar('5D: el que se abrió desde un producto trae el producto', ini.contactos.some(c => c.medio === 'whatsapp' && c.producto && c.texto === 'Hola, ¿tienes disponible?'));
      afirmar('5D: el proveedor no ve ni anota el historial (403): es interno del vivero', (await HC(PC.frasco, 'GET', `?proveedor=${prv.id}`)).status === 403
        && (await HC(PC.frasco, 'POST', '', { proveedor_id: prv.id, medio: 'llamada', nota: 'Prueba de proveedor' })).status === 403);
      afirmar('5D: proveedor inexistente -> 404', (await HC(E.frasco, 'GET', '?proveedor=999999')).status === 404 && (await HC(E.frasco, 'GET', '?proveedor=abc')).status === 404);
      const base = { proveedor_id: prv.id, medio: 'llamada', nota: 'Prueba: confirmó la entrega del jueves' };
      const mal = async b => (await HC(E.frasco, 'POST', '', { ...base, ...b })).status;
      const dias = n => new Date(Date.now() - n * 864e5).toISOString();
      afirmar('5D: WhatsApp a mano, medio desconocido, nota corta o campo de más -> 400', await mal({ medio: 'whatsapp' }) === 400 && await mal({ medio: 'fax' }) === 400
        && await mal({ nota: 'ok' }) === 400 && await mal({ borrar: 1 }) === 400);
      afirmar('5D: fecha del futuro, de hace más de un año o inválida -> 400', await mal({ fecha: new Date(Date.now() + 864e5).toISOString() }) === 400
        && await mal({ fecha: dias(400) }) === 400 && await mal({ fecha: 'ayer' }) === 400);
      afirmar('5D: una persona de otro proveedor -> 400; proveedor inexistente -> 404', (otro ? await mal({ persona_id: (await ngDb.query('SELECT "PrvConId" FROM "ProveedorContacto" WHERE "PrvConPrvId" <> $1 LIMIT 1', [prv.id])).rows[0]?.id ?? 999999 }) === 400 : true)
        && await mal({ proveedor_id: 999999 }) === 404);
      const n1 = await HC(E.frasco, 'POST', '', base);
      afirmar('5D: el empleado anota una llamada (y puede anularla hoy)', n1.status === 201 && n1.json.medio === 'llamada' && n1.json.nota === base.nota && n1.json.puede_anular === true && !!n1.json.quien, JSON.stringify(n1.json));
      const n2 = await HC(G2.frasco, 'POST', '', { ...base, medio: 'visita', nota: 'Prueba: visita de ayer a la bodega', fecha: dias(1) });
      afirmar('5D: el gerente anota una visita de ayer (la fecha puede ser de antes)', n2.status === 201 && n2.json.medio === 'visita' && Math.abs(new Date(n2.json.fecha) - new Date(Date.now() - 864e5)) < 60e3);
      const orden = (await lista()).contactos.map(c => c.id);
      afirmar('5D: el historial va del más reciente al más antiguo (por la fecha del contacto)', orden.indexOf(n1.json.id) < orden.indexOf(n2.json.id));
      afirmar('5D: anotar queda en la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'contacto_anotado' AND "AudEntId" = $1 AND "AudDet"::jsonb->>'contacto_id' = $2`, [prv.id, String(n1.json.id)])).rowCount === 1);
      const permisos = async frasco => (await pedir(frasco, '/api/me')).json.permisos;
      afirmar('5D: el permiso contactos.anular lo tienen el gerente y el administrador; el empleado no', (await permisos(G2.frasco)).includes('contactos.anular')
        && (await permisos(A.frasco)).includes('contactos.anular') && !(await permisos(E.frasco)).includes('contactos.anular'));
      const AN = (frasco, id, motivo = 'Prueba: lo anoté mal') => HC(frasco, 'PATCH', `/${id}/anular`, { motivo });
      afirmar('5D: el empleado no anula lo que anotó otro (403) y no lo ve como anulable', (await AN(E.frasco, n2.json.id)).status === 403
        && (await lista()).contactos.find(c => c.id === n2.json.id)?.puede_anular === false);
      afirmar('5D: anular sin motivo o con campo de más -> 400', (await AN(E.frasco, n1.json.id, 'x')).status === 400 && (await HC(E.frasco, 'PATCH', `/${n1.json.id}/anular`, { motivo: 'Prueba ok', a: 1 })).status === 400);
      const an = await AN(E.frasco, n1.json.id);
      afirmar('5D: quien la anotó la anula el mismo día: sigue en el historial, con quién, cuándo y el motivo', an.status === 200 && !!an.json.anulado_en && an.json.anulado_motivo === 'Prueba: lo anoté mal'
        && !!an.json.anulado_quien && an.json.puede_anular === false && (await lista()).contactos.some(c => c.id === n1.json.id), JSON.stringify(an.json));
      afirmar('5D: anularla otra vez -> 409; un WhatsApp no se anula (409); inexistente -> 404', (await AN(G2.frasco, n1.json.id)).status === 409
        && (await AN(G2.frasco, wa.id)).status === 409 && (await AN(G2.frasco, 999999)).status === 404);
      afirmar('5D: anular queda en la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'contacto_anulado' AND "AudDet"::jsonb->>'contacto_id' = $1`, [String(n1.json.id)])).rowCount === 1);
      // Anotación del empleado de hace dos días: él ya no la anula; el gerente sí (siempre).
      // EN: Employee's entry from two days ago: they can no longer void it; the manager always can.
      const yo = (await pedir(E.frasco, '/api/me')).json.id;
      const vieja = (await ngDb.query(`INSERT INTO "ContactoProveedor" ("ConPrvPrvId", "ConPrvMed", "ConPrvFec", "ConPrvNot", "ConPrvCreEn", "ConPrvCrePor")
        VALUES ($1, 'correo', now() - interval '2 days', 'Prueba: correo viejo', now() - interval '2 days', $2) RETURNING "ConPrvId"`, [prv.id, yo])).rows[0].id;
      afirmar('5D: lo que anotó otro día ya no lo anula quien lo anotó (403); el gerente sí', (await AN(E.frasco, vieja)).status === 403 && (await AN(G2.frasco, vieja)).status === 200);
      afirmar('5D: el proveedor no anula (403)', (await AN(PC.frasco, n2.json.id)).status === 403);
      afirmar('5D: nada se borra: la app no puede borrar anotaciones ni cambiar su nota', !(await comoApp(cfg.negocio, cfg.negocio.database, `DELETE FROM "ContactoProveedor" WHERE "ConPrvId" = ${n2.json.id}`)).ok
        && !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "ContactoProveedor" SET "ConPrvNot" = 'cambiada' WHERE "ConPrvId" = ${n2.json.id}`)).ok);
      afirmar('5D: la base exige el texto en los WhatsApp y la nota en lo anotado a mano', !(await comoApp(cfg.negocio, cfg.negocio.database, `INSERT INTO "ContactoProveedor" ("ConPrvPrvId", "ConPrvMed") VALUES (${prv.id}, 'llamada')`)).ok);
    }

    console.log('\n── 7A: órdenes de compra ──');
    {
      const OR = (frasco, metodo, ruta = '', body) => pedir(frasco, `/api/ordenes${ruta}`, { method: metodo, body });
      afirmar('7A: el empleado no ve las órdenes de compra ni sus opciones (403); el gerente sí', (await OR(E.frasco, 'GET')).status === 403
        && (await OR(E.frasco, 'GET', '/opciones')).status === 403 && (await OR(G2.frasco, 'GET')).status === 200);
      const menuG = (await pedir(G2.frasco, '/api/menu')).json;
      afirmar('7A: «Órdenes de compra» ya no dice «Pronto»', menuG.grupos.flatMap(g => g.pantallas).some(p => p.ruta === 'ordenes' && !p.pronto));
      const opc = (await OR(G2.frasco, 'GET', '/opciones')).json;
      const primerArriba = opc.findIndex(p => !p.bajo_minimo);
      afirmar('7A: las opciones traen primero los productos bajo su mínimo', primerArriba === -1 || opc.slice(primerArriba).every(p => !p.bajo_minimo));
      const pA = opc.find(p => p.nombre === 'Prueba Planta A');
      afirmar('7A: «Planta A» trae sus dos proveedores activos con el precio de su catálogo', pA?.proveedores.length === 2 && pA.proveedores.every(v => v.precio > 0 && v.unidad), JSON.stringify(pA?.proveedores));
      const [V1, V2] = pA.proveedores;
      // Otro producto de un proveedor distinto al primero. | EN: Another product from a supplier other than the first.
      const otro = opc.find(p => p.id !== pA.id && p.proveedores.some(v => v.id !== V1.id));
      const Vb = otro.proveedores.find(v => v.id !== V1.id);
      const creado = await OR(G2.frasco, 'POST', '', { nota: 'Entregar en la mañana', lineas: [
        { producto_id: pA.id, proveedor_id: V1.id, cantidad: 3, precio: Math.round(V1.precio) },
        { producto_id: otro.id, proveedor_id: Vb.id, cantidad: 2, precio: 5000 }] });
      const [o1, o2] = creado.json?.pedidos || [];
      afirmar('7A: productos de dos proveedores crean dos borradores, sin número (nace al enviarlo)', creado.status === 201 && creado.json.pedidos.length === 2
        && o1.estado === 'borrador' && o2.estado === 'borrador' && o1.numero === null && o1.codigo === null && o1.referencia === `Borrador #${o1.id}`
        && o1.proveedor.id === V1.id && o2.proveedor.id === Vb.id, JSON.stringify(creado.json).slice(0, 300));
      const l1 = o1.lineas[0];
      afirmar('7A: el total es el precio neto del proveedor por la cantidad (sin IVA aparte)', o1.total === 3 * l1.precio && !('iva' in o1) && !('pct_iva' in l1) && !l1.precio_cambiado,
        JSON.stringify({ t: o1.total, l: l1 }));
      const l2 = o2.lineas[0];
      afirmar('7A: un precio distinto al del catálogo queda marcado «precio cambiado» (sin catálogo, no se marca)', l2.precio === 5000
        && l2.precio_cambiado === (l2.precio_catalogo !== null && Math.round(l2.precio_catalogo) !== 5000), JSON.stringify(l2));
      afirmar('7A: la nota llega a cada borrador', o1.nota === 'Entregar en la mañana' && o2.nota === 'Entregar en la mañana');
      afirmar('7A: las opciones dicen cuántas unidades ya están pedidas', (await OR(G2.frasco, 'GET', '/opciones')).json.find(p => p.id === pA.id).en_pedidos === pA.en_pedidos + 3);
      // Lo que no se acepta. | EN: What is refused.
      const malo = async (body, nombre, re) => { const r = await OR(G2.frasco, 'POST', '', body); afirmar(`7A: ${nombre} -> 400`, r.status === 400 && (!re || re.test(r.json?.error)), r.json?.error); };
      const linea = x => ({ producto_id: pA.id, proveedor_id: V1.id, cantidad: 1, precio: 1000, ...x });
      await malo({ lineas: [] }, 'sin productos', /al menos un producto/);
      await malo({ lineas: [linea({ cantidad: 0 })] }, 'cantidad 0', /cantidad/);
      await malo({ lineas: [linea({ cantidad: 1.5 })] }, 'cantidad con decimales', /enteras/);
      await malo({ lineas: [linea({ precio: 1000.5 })] }, 'precio con centavos', /entero de pesos/);
      await malo({ lineas: [linea(), linea()] }, 'el mismo producto dos veces al mismo proveedor', /dos veces/);
      const ajeno = opc.find(p => !p.proveedores.some(v => v.id === V1.id));
      if (ajeno) await malo({ lineas: [linea({ producto_id: ajeno.id })] }, 'un producto que ese proveedor no suministra', /no suministra/);
      await malo({ nota: '<b>x</b>', lineas: [linea()] }, 'nota con < >', /< ni >/);
      await ngDb.query('UPDATE "Proveedor" SET "PrvAct" = false WHERE "PrvId" = $1', [V1.id]);
      await malo({ lineas: [linea()] }, 'un proveedor inactivo', /inactivo/);
      afirmar('7A: un proveedor inactivo no sale en las opciones', !(await OR(G2.frasco, 'GET', '/opciones')).json.find(p => p.id === pA.id).proveedores.some(v => v.id === V1.id));
      await ngDb.query('UPDATE "Proveedor" SET "PrvAct" = true WHERE "PrvId" = $1', [V1.id]);
      afirmar('7A: el empleado no crea pedidos (403)', (await OR(E.frasco, 'POST', '', { lineas: [linea()] })).status === 403);
      // Editar el borrador. | EN: Edit the draft.
      const ed = await OR(G2.frasco, 'PUT', `/${o1.id}`, { nota: 'Entregar en la mañana', lineas: [{ producto_id: pA.id, cantidad: 5, precio: 8800 }] });
      afirmar('7A: editar el borrador cambia cantidad y precio (el proveedor no cambia)', ed.status === 200 && ed.json.lineas[0].cantidad === 5 && ed.json.lineas[0].precio === 8800
        && ed.json.lineas[0].precio_cambiado === true && ed.json.proveedor.id === V1.id, JSON.stringify(ed.json).slice(0, 200));
      const mismo = await OR(G2.frasco, 'PUT', `/${o1.id}`, { nota: 'Entregar en la mañana', lineas: [{ producto_id: pA.id, cantidad: 5, precio: 8800 }] });
      const audMod = await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'orden_modificada' AND "AudEntId" = $1`, [o1.id]);
      afirmar('7A: la modificación queda en la auditoría con «antes → después»; guardar igual no deja otra línea', mismo.status === 200 && audMod.rowCount === 1
        && JSON.stringify(JSON.parse(audMod.rows[0].detalle).cambios['cantidad de Prueba Planta A']) === '[3,5]', audMod.rows[0]?.detalle);
      if (ajeno) afirmar('7A: al editar no se agrega un producto que su proveedor no suministra (400)', (await OR(G2.frasco, 'PUT', `/${o1.id}`, { lineas: [{ producto_id: ajeno.id, cantidad: 1, precio: 100 }] })).status === 400);
      // Anular. | EN: Cancel.
      afirmar('7A: anular pide un motivo (400) y el empleado no anula (403)', (await OR(G2.frasco, 'POST', `/${o2.id}/anular`, { motivo: 'no' })).status === 400
        && (await OR(E.frasco, 'POST', `/${o2.id}/anular`, { motivo: 'Ya no se necesita' })).status === 403);
      const an = await OR(G2.frasco, 'POST', `/${o2.id}/anular`, { motivo: 'El proveedor ya no tiene el producto' });
      afirmar('7A: anulado: queda con el motivo, quién y cuándo (no se borra)', an.status === 200 && an.json.estado === 'anulada' && an.json.anulado_motivo === 'El proveedor ya no tiene el producto'
        && !!an.json.anulado_en && (await OR(G2.frasco, 'GET')).json.some(x => x.id === o2.id), JSON.stringify(an.json).slice(0, 200));
      afirmar('7A: un pedido anulado no se edita ni se anula otra vez (409)', (await OR(G2.frasco, 'PUT', `/${o2.id}`, { lineas: [{ producto_id: otro.id, cantidad: 1, precio: 100 }] })).status === 409
        && (await OR(G2.frasco, 'POST', `/${o2.id}/anular`, { motivo: 'Otra vez por error' })).status === 409);
      const audO = (await pedir(A.frasco, `/api/auditoria/cambios?modulo=orden&limite=10`)).json?.filas || [];
      const fAn = audO.find(x => x.accion === 'orden_anulada');
      afirmar('7A: en la auditoría, módulo «Órdenes de compra», el borrador como «Borrador #id» y el estado en palabras', fAn?.modulo === 'Órdenes de compra' && fAn.registro === `Borrador #${o2.id} · ${o2.proveedor.nombre}`
        && fAn.detalle.includes('Estado: Borrador → Anulado') && audO.some(x => x.accion_texto === 'Creó un borrador de pedido'), JSON.stringify(fAn));
      const nuevoB = await OR(G2.frasco, 'POST', '', { lineas: [linea()] });
      afirmar('7A: otro borrador tampoco consume número', nuevoB.status === 201 && nuevoB.json.pedidos[0].numero === null, JSON.stringify(nuevoB.json?.pedidos?.[0]).slice(0, 120));
      // La base protege los pedidos. | EN: The database protects orders.
      afirmar('7A: la app no puede borrar pedidos ni cambiarles el proveedor; un número sin código no entra (base)', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "Pedido"')).ok
        && !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "Pedido" SET "PedNum" = 999`)).ok && !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "Pedido" SET "PedPrvId" = ${V2.id}`)).ok);
      afirmar('7A: la base exige el motivo de un pedido anulado', !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "Pedido" SET "PedEst" = 'anulada' WHERE "PedId" = ${o1.id}`)).ok);
    }

    console.log('\n── 7B: envío del pedido (cotización, pedido urgente y paso a pedido) ──');
    {
      const OR = (frasco, metodo, ruta = '', body) => pedir(frasco, `/api/ordenes${ruta}`, { method: metodo, body });
      const borradores = (await OR(G2.frasco, 'GET')).json.filter(x => x.estado === 'borrador');
      const [b1, b2] = borradores;
      const prvId = b1.proveedor.id;
      await ngDb.query('UPDATE "Proveedor" SET "PrvWha" = NULL, "PrvCor" = NULL, "PrvAct" = true WHERE "PrvId" = $1', [prvId]);
      afirmar('7B: hay dos borradores del mismo proveedor para probar', !!(b1 && b2) && b2.proveedor.id === prvId, JSON.stringify(borradores.map(x => x.referencia)));
      afirmar('7B: el empleado no arma el envío (403); el gerente sí', (await OR(E.frasco, 'GET', `/${b1.id}/envio`)).status === 403 && (await OR(G2.frasco, 'GET', `/${b1.id}/envio`)).status === 200);
      const env = (await OR(G2.frasco, 'GET', `/${b1.id}/envio`)).json;
      const usos = ['cotizacion', 'urgente', 'pedido'].map(u => env.plantillas.find(p => p.uso === u && /Cotización de productos|Pedido urgente|Confirmación de pedido/.test(p.nombre)));
      afirmar('7B: hay plantilla para cotizar, para el pedido urgente y para confirmar; ninguna lleva el número ni la entrega deseada', usos.every(Boolean)
        && env.plantillas.every(p => !/\{(pedido|entrega)\}/.test(p.texto)) && /\{lugar\}/.test(usos[1].texto), JSON.stringify(env.plantillas.map(p => [p.uso, p.nombre])));
      afirmar('7B: los datos traen la fecha de hoy, la lista sin precios y el lugar sugerido (la dirección de la empresa); no el número', env.datos.fecha && /^• \d+ und · /m.test(env.datos.productos) && !/\$|\d\.\d{3}\b/.test(env.datos.productos)
        && !('pedido' in env.datos) && !('entrega' in env.datos) && typeof env.lugar_sugerido === 'string' && env.datos.lugar === env.lugar_sugerido && !('pdf' in env) && !('prefijo' in env), JSON.stringify(env.datos));
      const [plaCot, plaUrg, plaConf] = usos;
      const pl = (await pedir(G2.frasco, '/api/plantillas')).json;
      afirmar('7B: Plantillas tiene los usos «Pedido urgente» y «Confirmación de pedido» y los datos {productos}, {lugar} y {nota}', ['urgente', 'pedido'].every(u => pl.usos.some(x => x.clave === u))
        && ['productos', 'lugar', 'nota'].every(k => pl.variables.some(v => v.clave === k && v.pedido)) && !pl.variables.some(v => ['pedido', 'entrega'].includes(v.clave)));
      afirmar('7B: un borrador no tiene PDF (409): nace al enviarlo', (await OR(G2.frasco, 'GET', `/${b1.id}/pdf`)).status === 409);
      const texto = 'Hola, queremos cotizar.\n• 5 und · Prueba Planta A';
      const ENV = (o, body, frasco = G2.frasco) => OR(frasco, 'POST', `/${o.id}/enviar`, body);
      const cot = x => ({ tipo: 'cotizacion', medio: 'whatsapp', texto, ...x });
      afirmar('7B: sin WhatsApp registrado no se envía por WhatsApp (409); medio, mensaje y tipo son obligatorios (400)', (await ENV(b1, cot())).status === 409
        && (await ENV(b1, cot({ medio: 'fax' }))).status === 400 && (await ENV(b1, cot({ texto: '  ' }))).status === 400
        && (await ENV(b1, cot({ otro: 1 }))).status === 400 && (await ENV(b1, cot({ tipo: undefined }))).json?.campo === 'tipo'
        && (await ENV(b1, cot({ tipo: 'urgente', lugar: ' ' }))).json?.campo === 'lugar');
      afirmar('7B: el empleado no envía (403)', (await ENV(b1, cot(), E.frasco)).status === 403);
      await ngDb.query(`UPDATE "Proveedor" SET "PrvWha" = '+573001112233' WHERE "PrvId" = $1`, [prvId]);
      await pedir(A.frasco, '/api/parametros/pedidos.prefijo', { method: 'PUT', body: { valor: 'OC' } });
      const empresa = (await ngDb.query(`SELECT "ParVal" AS v FROM "Parametro" WHERE "ParCla" = 'empresa.nombre'`)).rows[0]?.v || '';
      const enCodigo = String(empresa).normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Za-z0-9]+/).filter(Boolean).map(x => x[0].toUpperCase() + x.slice(1)).join('').slice(0, 40) || 'Empresa';
      const dia = new Date().toLocaleDateString('en-GB', { timeZone: 'America/Bogota' }).replace(/\//g, '');
      const w = await ENV(b1, cot({ plantilla_id: plaCot.id }));
      afirmar('7B: al pedir cotización nace el código: prefijo, empresa, fecha, hora y consecutivo', w.status === 200 && w.json.numero === 1
        && new RegExp(`^OC-${enCodigo}-${dia}-\\d{4}-0001$`).test(w.json.codigo) && w.json.referencia === w.json.codigo, w.json?.codigo || JSON.stringify(w.json));
      await pedir(A.frasco, '/api/parametros/pedidos.prefijo', { method: 'PUT', body: { valor: 'PED' } });
      afirmar('7B: por WhatsApp el borrador pasa a «Cotización» con cuándo, quién y el medio', w.json.estado === 'cotizacion' && w.json.tipo === 'cotizacion' && !!w.json.enviado_en
        && w.json.medio_envio === 'whatsapp' && !!w.json.enviado_por && w.json.envio.primera === true && w.json.pedido_en === null, JSON.stringify(w.json).slice(0, 250));
      const hist = await ngDb.query('SELECT "ConPrvMed" AS m, "ConPrvTex" AS t, "ConPrvPla" AS p FROM "ContactoProveedor" WHERE "ConPrvPedId" = $1', [b1.id]);
      afirmar('7B: el envío queda en el historial de contacto, con el pedido, la plantilla y el texto', hist.rowCount === 1 && hist.rows[0].m === 'whatsapp' && hist.rows[0].t === texto && hist.rows[0].p === plaCot.nombre);
      const hc = (await pedir(G2.frasco, `/api/contactos-proveedor?proveedor=${prvId}`)).json;
      const filaH = (hc?.contactos || []).find(c => c.pedido === w.json.codigo);
      afirmar('7B: en la ficha del proveedor se ve el código del pedido y no se puede anular', !!filaH && !filaH.puede_anular && filaH.pedido_id === b1.id, JSON.stringify(filaH));
      const audE = (await pedir(A.frasco, '/api/auditoria/cambios?modulo=orden&limite=20')).json?.filas || [];
      const fCot = audE.find(x => x.accion === 'orden_cotizacion'), dCot = [].concat(fCot?.detalle).join(' | ');
      afirmar('7B: en la auditoría: «Pidió una cotización al proveedor», con el código, el medio y el estado', fCot?.accion_texto === 'Pidió una cotización al proveedor'
        && fCot.registro === `${w.json.codigo} · ${b1.proveedor.nombre}` && dCot.includes('Estado: Borrador → Cotización') && dCot.includes('Medio: WhatsApp'), JSON.stringify(fCot));
      afirmar('7B: una cotización ya no se edita (409)', (await OR(G2.frasco, 'PUT', `/${b1.id}`, { lineas: [{ producto_id: w.json.lineas[0].producto_id, cantidad: 9, precio: 100 }] })).status === 409);
      const pdf = await fetch(`${NG}/api/ordenes/${b1.id}/pdf`, { headers: { Cookie: G2.frasco.header } });
      const bytes = Buffer.from(await pdf.arrayBuffer());
      afirmar('7B: ya enviado, el PDF se descarga con el código como nombre', pdf.status === 200 && pdf.headers.get('content-type') === 'application/pdf' && bytes.subarray(0, 5).toString() === '%PDF-'
        && pdf.headers.get('content-disposition').includes(`"${w.json.codigo}.pdf"`), `${pdf.status} ${bytes.length}`);
      afirmar('7B: el empleado no descarga el PDF (403)', (await OR(E.frasco, 'GET', `/${b1.id}/pdf`)).status === 403);
      const base = sql => comoApp(cfg.negocio, cfg.negocio.database, sql);
      afirmar('7B: la base no deja cambiar el número ni el código de un pedido enviado', !(await base(`UPDATE "Pedido" SET "PedNum" = 999 WHERE "PedId" = ${b1.id}`)).ok
        && !(await base(`UPDATE "Pedido" SET "PedCod" = 'PED-Otra-01012026-0000-0001' WHERE "PedId" = ${b1.id}`)).ok);
      afirmar('7B: la base no deja un borrador con envío ni una cotización sin envío', !(await base(`UPDATE "Pedido" SET "PedEst" = 'borrador' WHERE "PedId" = ${b1.id}`)).ok
        && !(await base(`UPDATE "Pedido" SET "PedEst" = 'cotizacion' WHERE "PedId" = ${b2.id}`)).ok);
      // Campana: todos los usuarios internos, salvo quien lo hizo. | EN: Bell: every internal user but the author.
      const avisoDe = async (frasco, titulo) => ((await pedir(frasco, '/api/notificaciones')).json?.items || []).find(i => i.tipo === 'pedido_enviado' && i.titulo === titulo);
      const avE = await avisoDe(E.frasco, 'Se pidió una cotización');
      afirmar('7B: la campana avisa a los demás que se pidió una cotización; sin permiso de órdenes, sin código ni proveedor', !!avE && /1 producto/.test(avE.detalle)
        && !avE.detalle.includes(w.json.codigo) && !avE.detalle.includes(b1.proveedor.nombre) && avE.descartable === true, JSON.stringify(avE));
      const avA = await avisoDe(A.frasco, 'Se pidió una cotización');
      afirmar('7B: quien ve las órdenes lee el código y el proveedor; quien lo hizo no recibe el aviso', !!avA && avA.detalle.includes(w.json.codigo) && avA.detalle.includes(b1.proveedor.nombre)
        && !(await avisoDe(G2.frasco, 'Se pidió una cotización')) && !(await avisoDe(P.frasco, 'Se pidió una cotización')), JSON.stringify(avA));
      afirmar('7B: el aviso se puede quitar', (await pedir(E.frasco, '/api/notificaciones/quitar', { method: 'POST', body: { id: avE.id } })).status === 200
        && !(await avisoDe(E.frasco, 'Se pidió una cotización')));
      // Pedido urgente por correo, con el servidor de correo falso. | EN: Urgent order by email, with the fake server.
      const urg = x => ({ tipo: 'urgente', lugar: 'Bodega norte, Calle 1 # 2-3', medio: 'correo', texto: 'Necesito la entrega en Bodega norte.', para: 'compras-prueba@vivero.test', ...x });
      afirmar('7B: sin correo del proveedor no se envía por correo (400)', (await ENV(b2, urg())).status === 400);
      await ngDb.query(`UPDATE "Proveedor" SET "PrvCor" = 'compras-prueba@vivero.test' WHERE "PrvId" = $1`, [prvId]);
      afirmar('7B: solo a un correo del proveedor (400)', (await ENV(b2, urg({ para: 'otro@vivero.test' }))).status === 400);
      await idDb.query('DELETE FROM "ServidorCorreo"');
      const sinCfg = await ENV(b2, urg());
      const sigue = async () => { const x = (await OR(G2.frasco, 'GET', `/${b2.id}`)).json; return x.estado === 'borrador' && x.numero === null; };
      afirmar('7B: sin correo configurado lo dice (409) y sigue en borrador, sin gastar número', sinCfg.status === 409 && /no está configurado/.test(sinCfg.json?.error) && await sigue(), sinCfg.json?.error);
      const SEC7 = require('../identity/lib/secret');
      const srv = await servidorSmtpFalso({ clave: 'k' });
      try {
        await idDb.query(`INSERT INTO "ServidorCorreo" ("SerCorHos", "SerCorPue", "SerCorUsu", "SerCorCla", "SerCorRem") VALUES ('localhost', $1, 'avisos@vivero.test', $2, '')`, [srv.puerto, SEC7.cifrar('mala')]);
        const fallo = await ENV(b2, urg());
        afirmar('7B: si el correo no sale (502), sigue en borrador, sin número ni historial', fallo.status === 502 && await sigue()
          && (await ngDb.query('SELECT 1 FROM "ContactoProveedor" WHERE "ConPrvPedId" = $1', [b2.id])).rowCount === 0, fallo.json?.error);
        await idDb.query('UPDATE "ServidorCorreo" SET "SerCorCla" = $1', [SEC7.cifrar('k')]);
        const c = await ENV(b2, urg({ texto: 'Hola, *pedido urgente* adjunto.', plantilla_id: plaUrg.id }));
        await pausa(300);
        const m = srv.recibidos.find(x => x.para.includes('compras-prueba@vivero.test'));
        const plano = m ? m.datos.split(/\r?\n\r?\n/).map(p => { const t = p.replace(/\s+/g, ''); return /^[A-Za-z0-9+/=]{16,}$/.test(t) ? Buffer.from(t, 'base64').toString('latin1') : p; }).join('\n') : '';
        afirmar('7B: el pedido urgente queda de una vez en «Pedido», con el lugar, y el consecutivo sigue (0002)', c.status === 200 && c.json.estado === 'pedido' && c.json.tipo === 'urgente'
          && c.json.lugar_entrega === 'Bodega norte, Calle 1 # 2-3' && !!c.json.pedido_en && c.json.numero === 2 && /-0002$/.test(c.json.codigo), JSON.stringify(c.json).slice(0, 250));
        const asunto = ((/^Subject: (.*)$/m.exec(m?.datos || '') || [])[1] || '').replace(/=\?UTF-8\?B\?([^?]+)\?=\s*/gi, (x, b) => Buffer.from(b, 'base64').toString());
        afirmar('7B: por correo sale con el PDF (nombre = código) y se puede responder; el asunto no lleva el número', !!m && m.datos.includes(`attachment; filename="${c.json.codigo}.pdf"`)
          && plano.includes('%PDF-') && /^Reply-To: </m.test(m.datos) && !/Auto-Submitted/.test(m.datos) && /Para responder/.test(plano)
          && /pedido urgente/.test(asunto) && !asunto.includes(c.json.codigo) && !asunto.includes('0002'), asunto);
        afirmar('7B: copia oculta al gerente que lo envía (no sale en los encabezados)', !!m && m.destinos.some(x => x.includes('gerente@vivero.com'))
          && !/^(To|Cc|Bcc):.*gerente@vivero\.com/mi.test(m.datos), JSON.stringify(m?.destinos));
        const hc2 = await ngDb.query('SELECT "ConPrvMed" AS m, "ConPrvNot" AS n FROM "ContactoProveedor" WHERE "ConPrvPedId" = $1', [b2.id]);
        afirmar('7B: el correo queda en el historial con a quién se envió', hc2.rowCount === 1 && hc2.rows[0].m === 'correo' && hc2.rows[0].n.includes('compras-prueba@vivero.test'));
        afirmar('7B: la auditoría dice «Hizo un pedido urgente al proveedor» con el lugar', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'orden_urgente' AND "AudEntId" = $1 AND "AudDet" LIKE '%Bodega norte%'`, [b2.id])).rowCount === 1);
        afirmar('7B: la campana avisa del pedido urgente', !!(await avisoDe(E.frasco, 'Se hizo un pedido urgente')));
        const r429 = await ENV(b1, { medio: 'correo', texto, para: 'compras-prueba@vivero.test' });
        afirmar('7B: dos correos seguidos de la misma persona: espera 10 s (429)', r429.status === 429, r429.json?.error);
        await pausa(10200);
        const re = await ENV(b1, { medio: 'correo', texto, para: 'compras-prueba@vivero.test' });
        afirmar('7B: reenviar no cambia el estado, el número ni la fecha del primer envío, y queda como «Reenvió»', re.status === 200 && re.json.estado === 'cotizacion' && re.json.medio_envio === 'whatsapp'
          && re.json.enviado_en === w.json.enviado_en && re.json.codigo === w.json.codigo && re.json.envio.primera === false
          && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'orden_reenviada' AND "AudEntId" = $1`, [b1.id])).rowCount === 1, JSON.stringify(re.json).slice(0, 200));
      } finally {
        await idDb.query('DELETE FROM "ServidorCorreo"'); await srv.cerrar();
      }
      // Pasar la cotización a pedido. | EN: Quotation to order.
      const PED = (o, body, frasco = G2.frasco) => OR(frasco, 'POST', `/${o.id}/pedir`, body);
      const pid = w.json.lineas[0].producto_id;
      afirmar('7B: pasar a pedido: el empleado no puede (403); un precio inválido o de otro producto -> 400; solo desde Cotización (409)', (await PED(b1, { medio: 'whatsapp', texto }, E.frasco)).status === 403
        && (await PED(b1, { medio: 'whatsapp', texto, precios: [{ producto_id: pid, precio: 0 }] })).status === 400 && (await PED(b1, { medio: 'whatsapp', texto, precios: [{ producto_id: 999999, precio: 10 }] })).status === 400
        && (await PED(b2, { medio: 'whatsapp', texto })).status === 409);
      afirmar('7B: pasar a pedido pide el mensaje por WhatsApp o correo: sin él (o «solo el aviso») no pasa (400)', (await PED(b1, { medio: 'ninguno' })).json?.campo === 'medio'
        && (await PED(b1, {})).json?.campo === 'medio' && (await PED(b1, { medio: 'whatsapp', texto: '' })).status === 400);
      const pp = await PED(b1, { precios: [{ producto_id: pid, precio: 9100 }], medio: 'whatsapp', texto: 'Te confirmamos el pedido.', plantilla_id: plaConf.id });
      afirmar('7B: pasar a pedido guarda el precio cotizado (marcado), cuándo y quién; el número no cambia', pp.status === 200 && pp.json.estado === 'pedido' && !!pp.json.pedido_en
        && !!pp.json.pedido_por && pp.json.codigo === w.json.codigo && pp.json.lineas[0].precio === 9100 && pp.json.total === 9100 * pp.json.lineas[0].cantidad, JSON.stringify(pp.json).slice(0, 250));
      const fPed = await ngDb.query(`SELECT "AudDet" AS d FROM "Auditoria" WHERE "AudAcc" = 'orden_pedida' AND "AudEntId" = $1`, [b1.id]);
      afirmar('7B: en la auditoría queda «Pasó una cotización a pedido» con el cambio de precio', fPed.rowCount === 1 && /Prueba Planta A/.test(fPed.rows[0].d) && /9100/.test(fPed.rows[0].d), fPed.rows[0]?.d);
      afirmar('7B: la confirmación queda en el historial de contacto', (await ngDb.query('SELECT 1 FROM "ContactoProveedor" WHERE "ConPrvPedId" = $1', [b1.id])).rowCount === 3);
      afirmar('7B: un pedido se puede reenviar y sigue en «Pedido»', (await ENV(b1, { medio: 'whatsapp', texto: 'Recordatorio del pedido.' })).json?.estado === 'pedido');
      await OR(G2.frasco, 'POST', `/${b1.id}/anular`, { motivo: 'Prueba de anular un pedido' });
      afirmar('7B: un pedido anulado ya no se envía (409)', (await ENV(b1, { medio: 'whatsapp', texto })).status === 409);
      await ngDb.query('UPDATE "Proveedor" SET "PrvAct" = false WHERE "PrvId" = $1', [prvId]);
      afirmar('7B: a un proveedor inactivo no se le envía (409)', (await ENV(b2, { medio: 'whatsapp', texto })).status === 409);
      await ngDb.query('UPDATE "Proveedor" SET "PrvAct" = true WHERE "PrvId" = $1', [prvId]);
    }

    console.log('\n── 7C: Mis pedidos del proveedor ──');
    {
      const OR = (frasco, metodo, ruta = '', body) => pedir(frasco, `/api/ordenes${ruta}`, { method: metodo, body });
      const MP = (frasco, metodo, ruta = '', body) => pedir(frasco, `/api/mis-pedidos${ruta}`, { method: metodo, body });
      const PV = await entrar('proveedor@vivero.com');
      const menuP = (await pedir(PV.frasco, '/api/menu')).json;
      afirmar('7C: el proveedor ve «Mis pedidos» en su menú, ya sin «Pronto», y ya no «Cotizaciones»', menuP.grupos.flatMap(g => g.pantallas).some(p => p.ruta === 'pedidos' && !p.pronto)
        && !menuP.grupos.flatMap(g => g.pantallas).some(p => p.ruta === 'cotizaciones'));
      // Avisos del sistema por correo: un servidor falso los recibe. | EN: System email notices go to a fake server.
      const SEC7C = require('../identity/lib/secret');
      const srv7 = await servidorSmtpFalso({ clave: 'k' });
      await idDb.query('DELETE FROM "ServidorCorreo"');
      await idDb.query(`INSERT INTO "ServidorCorreo" ("SerCorHos", "SerCorPue", "SerCorUsu", "SerCorCla", "SerCorRem") VALUES ('localhost', $1, 'avisos@vivero.test', $2, '')`, [srv7.puerto, SEC7C.cifrar('k')]);
      const asuntoDe = m => ((/^Subject: (.*)$/m.exec(m?.datos || '') || [])[1] || '').replace(/=\?UTF-8\?B\?([^?]+)\?=\s*/gi, (x, b) => Buffer.from(b, 'base64').toString());
      const planoDe = m => m.datos.split(/\r?\n\r?\n/).map(p => { const t = p.replace(/\s+/g, ''); return /^[A-Za-z0-9+/=]{16,}$/.test(t) ? Buffer.from(t, 'base64').toString('utf8') : p; }).join('\n');
      // Espera el aviso (sale en segundo plano). | EN: Waits for the notice (sent in the background).
      const correo7 = async (para, texto, ms = 5000) => {
        for (let t = 0; t < ms; t += 100) { const m = srv7.recibidos.find(x => x.destinos.some(d => d.includes(para)) && asuntoDe(x).includes(texto)); if (m) return m; await pausa(100); }
        return null;
      };
      try {
      const inicio7 = await MP(PV.frasco, 'GET');
      afirmar('7C: el proveedor abre sus pedidos; el empleado y el gerente no (403)', inicio7.status === 200 && !!inicio7.json.empresa?.id
        && (await MP(E.frasco, 'GET')).status === 403 && (await MP(G2.frasco, 'GET')).status === 403, JSON.stringify(inicio7.json).slice(0, 150));
      const empId = inicio7.json.empresa.id;
      await ngDb.query(`UPDATE "Proveedor" SET "PrvAct" = true, "PrvWha" = '+573009998877', "PrvCor" = 'prov-7c@vivero.test' WHERE "PrvId" = $1`, [empId]);
      // Un producto que suministre su empresa, con un artículo de su catálogo. | EN: A product its company supplies.
      if (!(await OR(G2.frasco, 'GET', '/opciones')).json.some(p => p.proveedores.some(v => v.id === empId))) {
        const art = (await ngDb.query('SELECT "PrvArtId" AS id FROM "ProveedorArticulo" WHERE "PrvArtPrvId" = $1 AND "PrvArtAct" LIMIT 1', [empId])).rows[0];
        await ngDb.query(`INSERT INTO "Abastecimiento" ("AbaProId", "AbaPrvId", "AbaPrvArtId") SELECT "ProId", $1, $2 FROM "Producto" WHERE "ProAct" ORDER BY "ProId" LIMIT 1
          ON CONFLICT ("AbaProId", "AbaPrvId") DO UPDATE SET "AbaAct" = true, "AbaPrvArtId" = EXCLUDED."AbaPrvArtId"`, [empId, art?.id ?? null]);
      }
      const prod = (await OR(G2.frasco, 'GET', '/opciones')).json.find(p => p.proveedores.some(v => v.id === empId));
      afirmar('7C: hay un producto que suministra la empresa del proveedor', !!prod);
      const nuevo = async cantidad => (await OR(G2.frasco, 'POST', '', { nota: 'Prueba 7C', lineas: [{ producto_id: prod.id, proveedor_id: empId, cantidad, precio: 5000 }] })).json.pedidos[0];
      const c1 = await nuevo(10), u1 = await nuevo(4);
      afirmar('7C: un borrador no le llega al proveedor (no está en su lista; 404)', !(await MP(PV.frasco, 'GET')).json.pedidos.some(x => x.id === c1.id)
        && (await MP(PV.frasco, 'GET', `/${c1.id}`)).status === 404);
      const cot = await OR(G2.frasco, 'POST', `/${c1.id}/enviar`, { tipo: 'cotizacion', medio: 'whatsapp', texto: 'Hola, queremos cotizar.' });
      const urg = await OR(G2.frasco, 'POST', `/${u1.id}/enviar`, { tipo: 'urgente', lugar: 'Bodega sur', medio: 'whatsapp', texto: 'Pedido urgente.' });
      afirmar('7C: se envían una cotización y un pedido urgente', cot.status === 200 && urg.status === 200 && urg.json.estado === 'pedido');
      const avCot = await correo7('prov-7c@vivero.test', 'te pidieron una cotización'), avUrg = await correo7('prov-7c@vivero.test', 'te hicieron un pedido urgente');
      afirmar('7C: aunque se mandó por WhatsApp, al proveedor le llega el aviso del sistema por correo (cotización y urgente), con el código', !!avCot && !!avUrg
        && asuntoDe(avCot).includes(cot.json.codigo) && /mensaje automático/.test(planoDe(avCot)) && planoDe(avCot).includes('#/pedidos?id='), asuntoDe(avCot));
      const lista7 = (await MP(PV.frasco, 'GET')).json.pedidos;
      const enLista = lista7.find(x => x.id === c1.id);
      afirmar('7C: en su lista: la cotización «por responder» y el urgente «por confirmar»', enLista?.pendiente === 'responder' && enLista.codigo === cot.json.codigo
        && lista7.find(x => x.id === u1.id)?.pendiente === 'confirmar', JSON.stringify(enLista));
      const det = (await MP(PV.frasco, 'GET', `/${c1.id}`)).json;
      afirmar('7C: el detalle no trae nada interno (quién lo armó, stock, precio de referencia) y trae su precio de catálogo', det.lineas.length === 1 && det.lineas[0].precio === null
        && !('stock' in det.lineas[0]) && !('creado_por' in det) && !('anulado_motivo' in det) && det.total === null && det.lineas[0].unidad
        && det.lineas[0].precio_catalogo === (prod.proveedores.find(v => v.id === empId).precio === null ? null : Math.round(prod.proveedores.find(v => v.id === empId).precio)), JSON.stringify(det).slice(0, 300));
      const otroPed = (await ngDb.query('SELECT "PedId" AS id FROM "Pedido" WHERE "PedPrvId" <> $1 AND "PedEnvEn" IS NOT NULL LIMIT 1', [empId])).rows[0];
      if (otroPed) afirmar('7C: el pedido de otra empresa no existe para él (404)', (await MP(PV.frasco, 'GET', `/${otroPed.id}`)).status === 404
        && (await MP(PV.frasco, 'POST', `/${otroPed.id}/responder`, {})).status === 404);
      const pdf7 = await fetch(`${NG}/api/mis-pedidos/${c1.id}/pdf`, { headers: { Cookie: PV.frasco.header } });
      afirmar('7C: descarga el mismo PDF (con el código como nombre)', pdf7.status === 200 && pdf7.headers.get('content-disposition').includes(`"${cot.json.codigo}.pdf"`));
      const pend = ((await pedir(PV.frasco, '/api/notificaciones')).json?.items || []).filter(i => i.tipo === 'pedido_pendiente');
      afirmar('7C: la campana del proveedor dice qué cotización responder y qué pedido confirmar (no se quitan)', pend.some(i => i.enlace === `#/pedidos?id=${c1.id}` && /respuesta/.test(i.titulo))
        && pend.some(i => i.enlace === `#/pedidos?id=${u1.id}` && /urgente/.test(i.titulo)) && pend.every(i => !i.descartable), JSON.stringify(pend));
      // Responder la cotización. | EN: Answer the quotation.
      const manana = new Date(Date.now() + 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
      const ayer = new Date(Date.now() - 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
      const RES = (body, frasco = PV.frasco, id = c1.id) => MP(frasco, 'POST', `/${id}/responder`, body);
      const linea7 = x => ({ producto_id: prod.id, cantidad: 10, precio: 7000, ...x });
      afirmar('7C: responder pide la fecha (no antes de hoy), cada producto, cuántas y el precio -> 400', (await RES({ lineas: [linea7()] })).json?.campo === 'fecha_entrega'
        && (await RES({ lineas: [linea7()], fecha_entrega: ayer })).json?.campo === 'fecha_entrega' && (await RES({ lineas: [], fecha_entrega: manana })).status === 400
        && (await RES({ lineas: [linea7({ cantidad: 100001 })], fecha_entrega: manana })).status === 400 && (await RES({ lineas: [linea7({ precio: null })], fecha_entrega: manana })).status === 400
        && (await RES({ lineas: [linea7()], fecha_entrega: manana, otro: 1 })).status === 400);
      afirmar('7C: un pedido urgente no se responde como cotización (409)', (await RES({ lineas: [linea7({ cantidad: 4 })], fecha_entrega: manana }, PV.frasco, u1.id)).status === 409);
      const r1 = await RES({ lineas: [linea7()], fecha_entrega: manana, nota: 'Precios por 15 días' });
      afirmar('7C: responde con su precio y la fecha; queda «respondida»', r1.status === 200 && !!r1.json.respondido_en && r1.json.respuesta_entrega === manana && r1.json.pendiente === null
        && r1.json.lineas[0].precio_cotizado === 7000 && r1.json.lineas[0].cantidad_cotizada === 10 && r1.json.resultado.corrige === false, JSON.stringify(r1.json).slice(0, 250));
      const vista = (await OR(G2.frasco, 'GET', `/${c1.id}`)).json;
      afirmar('7C: al responder le llega a la empresa el aviso del sistema por correo', !!(await correo7('gerente', 'el proveedor respondió la cotización')));
      afirmar('7C: la empresa ve la respuesta en el detalle, con quién y la nota', !!vista.respondido_en && vista.respuesta_nota === 'Precios por 15 días' && vista.lineas[0].precio_cotizado === 7000
        && vista.estado === 'cotizacion' && vista.lineas[0].precio === 5000, JSON.stringify(vista).slice(0, 250));
      const r2 = await RES({ lineas: [linea7({ cantidad: 0, precio: undefined })], fecha_entrega: manana });
      afirmar('7C: puede corregirla mientras siga en Cotización: «no disponible» queda sin precio', r2.status === 200 && r2.json.lineas[0].cantidad_cotizada === 0
        && r2.json.lineas[0].precio_cotizado === null && r2.json.resultado.corrige === true);
      const r3 = await RES({ lineas: [linea7({ cantidad: 8, precio: 6500 })], fecha_entrega: manana });
      const audR = (await ngDb.query(`SELECT "AudDet" AS d FROM "Auditoria" WHERE "AudAcc" = 'orden_respondida' AND "AudEntId" = $1 ORDER BY "AudId"`, [c1.id])).rows.map(x => JSON.parse(x.d));
      afirmar('7C: la auditoría guarda cada versión de la respuesta («corrige» desde la segunda)', r3.status === 200 && audR.length === 3 && !audR[0].corrige && audR[1].corrige
        && audR[1].no_disponibles?.length === 1 && /8 .* a \$6\.500/.test(audR[2].cotizado?.[0]), JSON.stringify(audR));
      const docs7 = (await OR(G2.frasco, 'GET', `/${c1.id}`)).json.negociacion;
      afirmar('7C.1: cada respuesta queda como documento de la ronda 1, con su total', docs7.length === 3 && docs7.every(n => n.tipo === 'respuesta' && n.ronda === 1 && n.origen === 'proveedor')
        && docs7[2].total === 52000 && docs7[1].total === 0, JSON.stringify(docs7.map(n => [n.tipo, n.total])));
      const pdfE = await fetch(`${NG}/api/ordenes/${c1.id}/cotizacion/${docs7[2].id}/pdf`, { headers: { Cookie: G2.frasco.header } });
      const pdfP = await fetch(`${NG}/api/mis-pedidos/${c1.id}/cotizacion/${docs7[2].id}/pdf`, { headers: { Cookie: PV.frasco.header } });
      afirmar('7C.1: la cotización se abre en PDF (para verla) desde los dos lados', pdfE.status === 200 && pdfP.status === 200
        && Buffer.from(await pdfE.arrayBuffer()).subarray(0, 5).toString() === '%PDF-' && pdfP.headers.get('content-disposition') === `inline; filename="COT${cot.json.codigo.slice(cot.json.codigo.indexOf('-'))}.pdf"`
        && !pdfE.headers.get('content-security-policy') && pdfE.headers.get('x-content-type-options') === 'nosniff', pdfP.headers.get('content-disposition'));
      const solP = await fetch(`${NG}/api/ordenes/${c1.id}/pdf`, { headers: { Cookie: G2.frasco.header } });
      afirmar('7C.1: la solicitud de pedido también se abre para verla, con el número como nombre', solP.status === 200
        && solP.headers.get('content-disposition') === `inline; filename="${cot.json.codigo}.pdf"` && !solP.headers.get('content-security-policy'));
      const audTxt = ((await pedir(A.frasco, '/api/auditoria/cambios?modulo=orden&limite=30')).json?.filas || []).find(x => x.accion === 'orden_respondida');
      afirmar('7C: en la auditoría se lee «Respondió una cotización» con la fecha de entrega', audTxt?.accion_texto === 'Respondió una cotización'
        && [].concat(audTxt.detalle).some(x => /^Fecha de entrega: /.test(x)), JSON.stringify(audTxt));
      const avisoR = ((await pedir(G2.frasco, '/api/notificaciones')).json?.items || []).find(i => i.tipo === 'pedido_respuesta' && i.enlace === `#/ordenes?id=${c1.id}`);
      afirmar('7C: la campana le avisa a quien envió el pedido; al empleado no', !!avisoR && avisoR.descartable && avisoR.detalle.includes(cot.json.codigo)
        && !((await pedir(E.frasco, '/api/notificaciones')).json?.items || []).some(i => i.tipo === 'pedido_respuesta'), JSON.stringify(avisoR));
      afirmar('7C: el aviso se puede quitar', (await pedir(G2.frasco, '/api/notificaciones/quitar', { method: 'POST', body: { id: avisoR.id } })).status === 200);
      afirmar('7C: una cotización no se confirma (409)', (await MP(PV.frasco, 'POST', `/${c1.id}/confirmar`, { fecha_entrega: manana })).status === 409);
      // La empresa la pasa a pedido con el precio cotizado. | EN: The company turns it into an order.
      // Un proveedor inactivo no recibe mensajes: se entera solo por el aviso del sistema. | EN: Inactive: notice only.
      await ngDb.query('UPDATE "Proveedor" SET "PrvAct" = false WHERE "PrvId" = $1', [empId]);
      let pp7, inaWa;
      try {
        inaWa = await OR(G2.frasco, 'POST', `/${c1.id}/pedir`, { precios: [{ producto_id: prod.id, precio: 6500 }], medio: 'whatsapp', texto: 'Hola' });
        pp7 = await OR(G2.frasco, 'POST', `/${c1.id}/pedir`, { precios: [{ producto_id: prod.id, precio: 6500 }], medio: 'ninguno' });
      } finally { await ngDb.query('UPDATE "Proveedor" SET "PrvAct" = true WHERE "PrvId" = $1', [empId]); }
      const avPed = await correo7('prov-7c@vivero.test', 'tu cotización pasó a pedido');
      afirmar('7C.1: a un proveedor inactivo no se le manda mensaje (409); pasa a pedido y se entera por el aviso del sistema, con el PDF', inaWa.status === 409
        && pp7.json?.envio?.aviso === true && !!avPed
        && avPed.datos.includes(`filename="${cot.json.codigo}.pdf"`), JSON.stringify(pp7.json?.envio));
      const det2 = (await MP(PV.frasco, 'GET', `/${c1.id}`)).json;
      afirmar('7C: ya en Pedido, el proveedor ve el precio acordado y el total, y debe confirmarlo', pp7.status === 200 && det2.estado === 'pedido' && det2.lineas[0].precio === 6500
        && det2.total === 65000 && det2.pendiente === 'confirmar', JSON.stringify(det2).slice(0, 200));
      afirmar('7C: la respuesta ya no se cambia (409)', (await RES({ lineas: [linea7()], fecha_entrega: manana })).status === 409);
      // Confirmar con faltantes. | EN: Confirm with shortages.
      const CONF = (body, frasco = PV.frasco, id = c1.id) => MP(frasco, 'POST', `/${id}/confirmar`, body);
      afirmar('7C: confirmar pide la fecha y un faltante válido (menos de lo pedido) -> 400', (await CONF({})).json?.campo === 'fecha_entrega'
        && (await CONF({ fecha_entrega: manana, faltantes: [{ producto_id: prod.id, cantidad: 10 }] })).status === 400
        && (await CONF({ fecha_entrega: manana, faltantes: [{ producto_id: 999999, cantidad: 1 }] })).status === 400);
      const cf = await CONF({ fecha_entrega: manana, faltantes: [{ producto_id: prod.id, cantidad: 7 }], nota: 'Llegamos en la mañana' });
      const vista2 = (await OR(G2.frasco, 'GET', `/${c1.id}`)).json;
      afirmar('7C: confirma con la fecha y el faltante; la cantidad pedida no cambia', cf.status === 200 && cf.json.fecha_entrega === manana && cf.json.faltantes === 1
        && vista2.confirmado_en && vista2.lineas[0].cantidad === 10 && vista2.lineas[0].cantidad_confirmada === 7 && vista2.faltantes === 1 && vista2.confirmacion_nota === 'Llegamos en la mañana',
        JSON.stringify(vista2).slice(0, 250));
      const audC = await ngDb.query(`SELECT "AudDet" AS d FROM "Auditoria" WHERE "AudAcc" = 'orden_confirmada' AND "AudEntId" = $1`, [c1.id]);
      afirmar('7C: la auditoría dice «Confirmó un pedido» con los faltantes', audC.rowCount === 1 && /entrega 7 de 10/.test(audC.rows[0].d), audC.rows[0]?.d);
      afirmar('7C: la campana avisa que confirmó con faltantes', ((await pedir(G2.frasco, '/api/notificaciones')).json?.items || [])
        .some(i => i.tipo === 'pedido_respuesta' && /confirmó el pedido/.test(i.titulo) && /1 con faltantes/.test(i.detalle)));
      const cfU = await CONF({ fecha_entrega: manana }, PV.frasco, u1.id);
      afirmar('7C: el urgente se confirma completo y ya no queda nada pendiente en la campana', cfU.status === 200 && cfU.json.faltantes === 0
        && !((await pedir(PV.frasco, '/api/notificaciones')).json?.items || []).some(i => [`#/pedidos?id=${c1.id}`, `#/pedidos?id=${u1.id}`].includes(i.enlace)));
      const dash = (await pedir(PV.frasco, '/api/dashboard')).json;
      afirmar('7C: el Inicio del proveedor cuenta sus pedidos reales', dash.kpis && Number.isInteger(dash.kpis.porConfirmar) && dash.kpis.enCurso >= 2
        && dash.recientes.some(x => x.id === c1.id) && !('ordenesPorEstado' in dash), JSON.stringify(dash.kpis));
      afirmar('7C: la base no deja confirmar más de lo pedido', !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "PedidoDetalle" SET "PedDetConCan" = 11 WHERE "PedDetPedId" = ${c1.id}`)).ok);
      // Sin «Responder», solo mira. | EN: Without «Responder», view only.
      await idDb.query(`UPDATE "RolPermiso" SET "RolPrmAct" = false WHERE "RolPrmRolNom" = 'proveedor' AND "RolPrmPrmCod" = 'pedidos.responder'`);
      const PVsolo = await entrar('proveedor@vivero.com');
      afirmar('7C: sin el permiso de responder ve sus pedidos pero no confirma (403)', (await MP(PVsolo.frasco, 'GET')).status === 200
        && (await CONF({ fecha_entrega: manana }, PVsolo.frasco)).status === 403);
      await idDb.query(`UPDATE "RolPermiso" SET "RolPrmAct" = true WHERE "RolPrmRolNom" = 'proveedor' AND "RolPrmPrmCod" = 'pedidos.responder'`);
      // Anulado. | EN: Cancelled.
      await OR(G2.frasco, 'POST', `/${u1.id}/anular`, { motivo: 'Prueba 7C: ya no se necesita' });
      const anu = (await MP(PV.frasco, 'GET', `/${u1.id}`)).json;
      afirmar('7C: un pedido anulado se ve «anulado», sin el motivo, y ya no se confirma (409) ni tiene PDF', anu.estado === 'anulada' && !JSON.stringify(anu).includes('ya no se necesita')
        && (await CONF({ fecha_entrega: manana }, PV.frasco, u1.id)).status === 409 && (await MP(PV.frasco, 'GET', `/${u1.id}/pdf`)).status === 409);
      const avAnu = await correo7('prov-7c@vivero.test', 'un pedido fue anulado');
      afirmar('7C.1: al anularlo le llega el aviso al proveedor, sin el motivo', !!avAnu && !avAnu.datos.includes('ya no se necesita'));

      // ── Negociación: no puede cotizar, pedir cambios, ofrecer más y registrar una respuesta que llegó por fuera ──
      // EN: Negotiation: refusal, change request, offering more and recording an outside answer.
      const c2 = await nuevo(5);
      await OR(G2.frasco, 'POST', `/${c2.id}/enviar`, { tipo: 'cotizacion', medio: 'whatsapp', texto: 'Hola, cotiza por favor.' });
      const CAM = body => OR(G2.frasco, 'POST', `/${c2.id}/cambios`, body);
      afirmar('7C.1: sin respuesta del proveedor aún no se piden cambios (409)', (await CAM({ nota: 'Bájanos el precio' })).status === 409);
      const RECH = (body, frasco = PV.frasco) => MP(frasco, 'POST', `/${c2.id}/rechazar`, body);
      afirmar('7C.1: «no puedo cotizar» pide el motivo (400) y la empresa no lo puede usar (403)', (await RECH({ motivo: 'no' })).json?.campo === 'motivo'
        && (await MP(G2.frasco, 'POST', `/${c2.id}/rechazar`, { motivo: 'No tengo existencias' })).status === 403);
      const rc = await RECH({ motivo: 'No tenemos existencias esta temporada' });
      const vc = (await OR(G2.frasco, 'GET', `/${c2.id}`)).json;
      afirmar('7C.1: el proveedor dice que no puede cotizar: ya no le queda pendiente y la empresa ve el motivo', rc.status === 200 && rc.json.pendiente === null && !!rc.json.rechazado_en
        && vc.rechazo_motivo === 'No tenemos existencias esta temporada' && vc.negociacion.at(-1).tipo === 'rechazo', JSON.stringify(rc.json).slice(0, 200));
      afirmar('7C.1: ...y no lo puede decir dos veces (409)', (await RECH({ motivo: 'Otra vez no podemos' })).status === 409);
      afirmar('7C.1: la campana y el correo le avisan a la empresa que no puede cotizar', ((await pedir(G2.frasco, '/api/notificaciones')).json?.items || [])
        .some(i => i.enlace === `#/ordenes?id=${c2.id}` && /no puede cotizar/.test(i.titulo)) && !!(await correo7('gerente', 'el proveedor no puede cotizar')));
      afirmar('7C.1: pedir cambios pide la nota y deja al menos un producto (400)', (await CAM({ nota: 'x' })).json?.campo === 'nota'
        && (await CAM({ nota: 'Cotiza solo una parte', lineas: [{ producto_id: prod.id, cantidad: 0 }] })).status === 400);
      const cm = await CAM({ nota: 'Con 6 unidades nos sirve', lineas: [{ producto_id: prod.id, cantidad: 6 }] });
      const pc = (await MP(PV.frasco, 'GET', `/${c2.id}`)).json;
      afirmar('7C.1: al pedir cambios empieza la ronda 2: cambia la cantidad, se borra el rechazo y vuelve a «por responder»', cm.status === 200 && cm.json.ronda === 2 && cm.json.lineas[0].cantidad === 6
        && !cm.json.rechazado_en && pc.pendiente === 'responder' && pc.ronda === 2 && pc.negociacion.at(-1).nota === 'Con 6 unidades nos sirve', JSON.stringify(pc).slice(0, 200));
      afirmar('7C.1: al proveedor le llega el aviso de los cambios, con la nota', !!(await correo7('prov-7c@vivero.test', 'te pidieron cambios')));
      afirmar('7C.1: la campana del proveedor dice que le pidieron cambios', ((await pedir(PV.frasco, '/api/notificaciones')).json?.items || [])
        .some(i => i.enlace === `#/pedidos?id=${c2.id}` && /cambios/.test(i.titulo)));
      const mas = await MP(PV.frasco, 'POST', `/${c2.id}/responder`, { lineas: [{ producto_id: prod.id, cantidad: 9, precio: 4000 }], fecha_entrega: manana });
      afirmar('7C.1: el proveedor puede ofrecer más de lo pedido (9 de 6)', mas.status === 200 && mas.json.lineas[0].cantidad_cotizada === 9 && mas.json.lineas[0].cantidad === 6);
      // La empresa registra una respuesta que llegó por WhatsApp. | EN: The company records an answer sent by WhatsApp.
      const REG = body => OR(G2.frasco, 'POST', `/${c2.id}/respuesta`, body);
      const linea2 = x => ({ producto_id: prod.id, cantidad: 6, precio: 3900, ...x });
      afirmar('7C.1: si el proveedor ya respondió en el sistema, la empresa no registra otra respuesta encima (409)', (await REG({ medio: 'whatsapp', lineas: [linea2()], fecha_entrega: manana })).status === 409);
      const cm3 = await CAM({ nota: 'Mejor cotízanos solo 6', lineas: [{ producto_id: prod.id, cantidad: 6 }] });
      afirmar('7C.1: ...pide cambios y abre la ronda 3', cm3.status === 200 && cm3.json.ronda === 3 && !cm3.json.respondido_en);
      afirmar('7C.1: registrar pide por dónde llegó y lo mismo que una respuesta (400); el empleado no registra (403)', (await REG({ lineas: [linea2()], fecha_entrega: manana })).json?.campo === 'medio'
        && (await REG({ medio: 'whatsapp', lineas: [linea2()] })).json?.campo === 'fecha_entrega'
        && (await OR(E.frasco, 'POST', `/${c2.id}/respuesta`, { medio: 'whatsapp', lineas: [linea2()], fecha_entrega: manana })).status === 403);
      const rg = await REG({ medio: 'whatsapp', lineas: [linea2()], fecha_entrega: manana, nota: 'Lo dijo por WhatsApp' });
      const pv2 = (await MP(PV.frasco, 'GET', `/${c2.id}`)).json;
      afirmar('7C.1: la respuesta registrada queda como la del proveedor (medio WhatsApp) y él no ve quién la registró', rg.status === 200 && rg.json.respuesta_medio === 'whatsapp'
        && rg.json.lineas[0].precio_cotizado === 3900 && pv2.respondido_por === null && pv2.negociacion.at(-1).origen === 'empresa' && pv2.negociacion.at(-1).creado_por === null, JSON.stringify(pv2).slice(0, 200));
      const pdfMini = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
      const ADJ = (doc, raw, tipo = 'application/pdf') => pedir(G2.frasco, `/api/ordenes/${c2.id}/cotizacion/${doc}/archivo`, { method: 'POST', raw, tipo });
      const adj = await ADJ(rg.json.documento, pdfMini);
      const cotR3 = await fetch(`${NG}/api/ordenes/${c2.id}/cotizacion/${rg.json.documento}/pdf`, { headers: { Cookie: G2.frasco.header } });
      afirmar('7C.1: desde la ronda 2 el PDF de la cotización lleva la ronda en el nombre (-R3)', cotR3.status === 200 && /^inline; filename="COT-.*-R3\.pdf"$/.test(cotR3.headers.get('content-disposition')),
        cotR3.headers.get('content-disposition'));
      const arc = adj.json?.negociacion?.at(-1)?.archivo;
      afirmar('7C.1: se le pega el PDF que mandó el proveedor (201), una sola vez (409); no a una respuesta del portal (404)', adj.status === 201 && !!arc?.id
        && (await ADJ(rg.json.documento, pdfMini)).status === 409 && (await ADJ(mas.json.negociacion.at(-1).id, pdfMini)).status === 404, JSON.stringify(adj.json).slice(0, 200));
      afirmar('7C.1: un archivo que no es lo que dice se rechaza (400)', (await ADJ(rg.json.documento, Buffer.from('hola'), 'image/png')).status >= 400);
      afirmar('7C.1: el archivo lo ve quien ve las órdenes; el proveedor no (403)', (await pedir(G2.frasco, `/api/archivos/${arc.id}`)).status === 200
        && (await pedir(PV.frasco, `/api/archivos/${arc.id}`)).status === 403);
      // Pasar a pedido con otra cantidad (más de lo pedido, como ofreció). | EN: Order a different quantity.
      const PED = body => OR(G2.frasco, 'POST', `/${c2.id}/pedir`, body);
      afirmar('7C.1: al pasar a pedido debe quedar al menos un producto (400)', (await PED({ precios: [{ producto_id: prod.id, cantidad: 0 }], medio: 'whatsapp', texto: 'Hola' })).status === 400);
      const pd2 = await PED({ precios: [{ producto_id: prod.id, cantidad: 9, precio: 3900 }], medio: 'whatsapp', texto: 'Te confirmamos el pedido.' });
      const audP = (await ngDb.query(`SELECT "AudDet" AS d FROM "Auditoria" WHERE "AudAcc" = 'orden_pedida' AND "AudEntId" = $1`, [c2.id])).rows[0]?.d || '';
      afirmar('7C.1: pasa a pedido con la cantidad acordada (9) y la auditoría guarda el cambio', pd2.status === 200 && pd2.json.lineas[0].cantidad === 9 && pd2.json.lineas[0].precio === 3900
        && pd2.json.total === 35100 && /cantidad de/.test(audP), audP);
      const audN = (await ngDb.query(`SELECT "AudAcc" AS a FROM "Auditoria" WHERE "AudEntId" = $1 AND "AudEnt" = 'orden' ORDER BY "AudId"`, [c2.id])).rows.map(x => x.a);
      afirmar('7C.1: la auditoría cuenta la negociación completa', ['orden_rechazada', 'orden_cambios', 'orden_respondida', 'orden_respuesta_registrada', 'orden_cotizacion_adjunta', 'orden_pedida']
        .every(a => audN.includes(a)), audN.join());
      afirmar('7C.1: la base no deja un rechazo junto a una respuesta', !(await comoApp(cfg.negocio, cfg.negocio.database,
        `UPDATE "Pedido" SET "PedRecEn" = now(), "PedRecPor" = "PedResPor", "PedRecMot" = 'Prueba de la base' WHERE "PedId" = ${c1.id}`)).ok);
      // Imágenes de «Mis artículos»: sin foto propia, la del producto o la de la categoría. | EN: Fallback images.
      const arts = (await pedir(PV.frasco, '/api/mi-catalogo')).json?.articulos || [];
      afirmar('7C.1: en «Mis artículos» cada artículo trae una imagen de respaldo (producto o categoría)', arts.length > 0
        && arts.every(a => /^\/api\/(archivos\/|catalogo\/categorias\/\d+\/imagen)/.test(a.imagen_respaldo || '')), JSON.stringify(arts.map(a => a.imagen_respaldo)).slice(0, 200));
      const foto = (await ngDb.query(`SELECT f."ProFotMinId" AS id, f."ProFotProId" AS producto FROM "ProductoFoto" f WHERE f."ProFotEliEn" IS NULL AND NOT EXISTS (SELECT 1 FROM "Abastecimiento" b
        WHERE b."AbaProId" = f."ProFotProId" AND b."AbaPrvId" = $1 AND b."AbaAct") LIMIT 1`, [empId])).rows[0];
      afirmar('7C.1: hay una foto de producto para probar', !!foto);
      if (foto) {
        const ajena = (await pedir(PV.frasco, `/api/archivos/${foto.id}`)).status;
        await ngDb.query(`INSERT INTO "Abastecimiento" ("AbaProId", "AbaPrvId") VALUES ($1, $2) ON CONFLICT ("AbaProId", "AbaPrvId") DO UPDATE SET "AbaAct" = true`, [foto.producto, empId]);
        const propia = (await pedir(PV.frasco, `/api/archivos/${foto.id}`)).status;
        await ngDb.query('UPDATE "Abastecimiento" SET "AbaAct" = false WHERE "AbaProId" = $1 AND "AbaPrvId" = $2', [foto.producto, empId]);
        afirmar('7C.1: el proveedor ve la foto de un producto que surte, pero no la de uno que no surte (403)', ajena === 403 && propia === 200, JSON.stringify({ ajena, propia }));
      }

      // ── 7D.1: Recepción de pedidos ── | EN: ── 7D.1: Order receiving ──
      console.log('\n── 7D.1: Recepción de pedidos ──');
      const RC7 = (frasco, metodo, ruta = '', body) => pedir(frasco, `/api/recepcion${ruta}`, { method: metodo, body });
      const stock7 = async () => (await ngDb.query('SELECT "ProSto" AS s FROM "Producto" WHERE "ProId" = $1', [prod.id])).rows[0].s;
      const u2 = await nuevo(3);
      await OR(G2.frasco, 'POST', `/${u2.id}/enviar`, { tipo: 'urgente', lugar: 'Bodega sur', medio: 'whatsapp', texto: 'Pedido urgente.' });
      const listaE7 = await RC7(E.frasco, 'GET');
      afirmar('7D.1: el empleado ve los pedidos por recibir (no los anulados), sin precios', listaE7.status === 200 && [c1.id, u2.id, c2.id].every(id => listaE7.json.some(o => o.id === id)) && !listaE7.json.some(o => o.id === u1.id)
        && !/precio|total/.test(JSON.stringify(listaE7.json)), JSON.stringify(listaE7.json).slice(0, 200));
      afirmar('7D.1: el gerente ve también el proveedor; el proveedor no entra a recepción (403)', (await RC7(G2.frasco, 'GET')).json.find(o => o.id === c2.id)?.proveedor?.id === empId
        && (await RC7(PV.frasco, 'GET')).status === 403);
      // Al recibir se avisa al proveedor por WhatsApp (o correo). | EN: Receiving notifies the supplier by WhatsApp.
      const REC7 = (o, body, frasco = E.frasco) => RC7(frasco, 'POST', `/${o.id}/recibir`, body && !('medio' in body) && Array.isArray(body.lineas) && !('precio' in body) ? { ...body, medio: 'whatsapp', texto: 'Recibimos tu entrega.' } : body);
      afirmar('7D.1: recibir pide al menos un producto, de este pedido, con enteros (400)', (await REC7(c2, { lineas: [] })).status === 400
        && (await REC7(c2, { lineas: [{ producto_id: 999999, buenas: 1 }] })).status === 400
        && (await REC7(c2, { lineas: [{ producto_id: prod.id, buenas: -1 }] })).json?.campo === `linea-${prod.id}`
        && (await REC7(c2, { lineas: [{ producto_id: prod.id, buenas: 0, mal_estado: 0 }] })).status === 400
        && (await REC7(c2, { lineas: [{ producto_id: prod.id, buenas: 1 }], precio: 5 })).status === 400);
      afirmar('7D.1: con WhatsApp o correo del proveedor, el mensaje es obligatorio: no basta el aviso del sistema (400)',
        (await REC7(c2, { lineas: [{ producto_id: prod.id, buenas: 1 }], medio: 'ninguno' })).json?.campo === 'medio'
        && (await REC7(c2, { lineas: [{ producto_id: prod.id, buenas: 1 }], medio: 'whatsapp', texto: '' })).json?.campo === 'texto');
      const av7 = await RC7(E.frasco, 'GET', `/${c2.id}/aviso`);
      afirmar('7D.1: el mensaje trae el WhatsApp, los correos y la plantilla «Pedido recibido», sin precios', av7.status === 200 && !!av7.json.proveedor.whatsapp
        && av7.json.proveedor.correos.includes('prov-7c@vivero.test') && av7.json.plantillas.some(p => p.uso === 'recibido' && /\{recibido\}/.test(p.texto))
        && !/precio|total/i.test(JSON.stringify(av7.json.datos)), JSON.stringify(av7.json).slice(0, 200));
      const st0 = await stock7();
      const rp1 = await REC7(c2, { lineas: [{ producto_id: prod.id, buenas: 5, mal_estado: 2 }], nota: 'Dos llegaron golpeadas' });
      afirmar('7D.1: una entrega parcial: suma solo las buenas al stock y queda «Recibido en parte»', rp1.status === 200 && rp1.json.estado === 'recibida_parcial'
        && rp1.json.lineas[0].recibida === 5 && rp1.json.lineas[0].mal_estado === 2 && rp1.json.faltan === 4 && await stock7() === st0 + 5, JSON.stringify(rp1.json).slice(0, 200));
      afirmar('7D.1: al proveedor le llega «Recibimos tu pedido», con lo recibido y lo que falta, sin la nota interna', rp1.json.aviso === true
        && await (async () => { const m = await correo7('prov-7c@vivero.test', 'recibimos tu pedido'); return !!m && /faltan 4/.test(planoDe(m)) && !planoDe(m).includes('golpeadas'); })());
      const audRec0 = (await ngDb.query(`SELECT "AudDet" AS d FROM "Auditoria" WHERE "AudAcc" = 'orden_recibida' AND "AudEntId" = $1`, [c2.id])).rows[0]?.d;
      const audRec = typeof audRec0 === 'string' ? JSON.parse(audRec0) : audRec0;
      afirmar('7D.1: la auditoría guarda lo recibido, el cambio de stock, lo que falta y el medio del mensaje', !!audRec && /en mal estado/.test(audRec.recibido?.[0]) && audRec.stock?.length === 1
        && audRec.faltan?.length === 1 && audRec.medio === 'WhatsApp', JSON.stringify(audRec));
      afirmar('7D.1: el mensaje por WhatsApp queda en el historial de contacto del proveedor', (await ngDb.query(`SELECT 1 FROM "ContactoProveedor" WHERE "ConPrvPedId" = $1 AND "ConPrvMed" = 'whatsapp'
        AND "ConPrvTex" = 'Recibimos tu entrega.'`, [c2.id])).rowCount === 1);
      const rp2 = await REC7(c2, { lineas: [{ producto_id: prod.id, buenas: 4 }] });
      afirmar('7D.1: con la segunda entrega queda «Recibido» y no se recibe más (409)', rp2.json?.estado === 'recibida' && rp2.json.recepciones.length === 2 && await stock7() === st0 + 9
        && (await REC7(c2, { lineas: [{ producto_id: prod.id, buenas: 1 }] })).status === 409);
      afirmar('7D.1: un pedido recibido no se anula (409)', (await OR(G2.frasco, 'POST', `/${c2.id}/anular`, { motivo: 'Ya no lo necesito' })).status === 409);
      const rp3 = await REC7(c1, { lineas: [{ producto_id: prod.id, buenas: 6 }], medio: 'correo', para: 'prov-7c@vivero.test', texto: 'Recibimos 6 unidades de tu entrega. ¡Gracias!' });
      afirmar('7D.1: por correo, el mensaje le llega al proveedor sin PDF', rp3.json?.medio === 'correo' && rp3.json.para === 'prov-7c@vivero.test'
        && await (async () => { const m = await correo7('prov-7c@vivero.test', 'recibimos tu entrega'); return !!m && planoDe(m).includes('Recibimos 6 unidades') && !/application\/pdf/i.test(m.datos); })(), JSON.stringify(rp3.json).slice(0, 200));
      const CER7 = (o, body, frasco = G2.frasco) => RC7(frasco, 'POST', `/${o.id}/cerrar`, body);
      afirmar('7D.1: cerrar con faltantes: el empleado no puede (403), pide el motivo (400) y no aplica a lo que no ha llegado (409)', rp3.json?.estado === 'recibida_parcial'
        && (await CER7(c1, { motivo: 'No llegará' }, E.frasco)).status === 403 && (await CER7(c1, { motivo: 'no' })).json?.campo === 'motivo'
        && (await CER7(u2, { motivo: 'No llegará nada más' })).status === 409);
      const cer7 = await CER7(c1, { motivo: 'El proveedor no tiene más esta temporada' });
      const vo7 = (await OR(G2.frasco, 'GET', `/${c1.id}`)).json;
      afirmar('7D.1: cerrado con faltantes: queda «Recibido» con fecha, quién y motivo; Órdenes de compra lo muestra con lo que llegó', cer7.status === 200 && cer7.json.estado === 'recibida'
        && !!cer7.json.cerrado_en && !!cer7.json.cerrado_por && vo7.cierre_motivo === 'El proveedor no tiene más esta temporada' && vo7.lineas[0].recibida === 6 && vo7.recepciones.length === 1
        && !!vo7.recepciones[0].recibido_por, JSON.stringify(vo7).slice(0, 200));
      const vp7 = (await MP(PV.frasco, 'GET', `/${c1.id}`)).json;
      afirmar('7D.1: el proveedor ve lo recibido y el cierre, pero no quién recibió, la nota ni el motivo', vp7.estado === 'recibida' && !!vp7.cerrado_en && vp7.lineas[0].recibida === 6
        && vp7.recepciones.length === 1 && !('recibido_por' in vp7.recepciones[0]) && !('nota' in vp7.recepciones[0]) && !JSON.stringify(vp7).includes('temporada'), JSON.stringify(vp7).slice(0, 200));
      afirmar('7D.1: la auditoría dice «Cerró un pedido con faltantes»', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'orden_cerrada' AND "AudEntId" = $1`, [c1.id])).rowCount === 1);
      afirmar('7D.1: la base no deja cambiar ni borrar una entrega, ni recibir 0 y 0', !(await comoApp(cfg.negocio, cfg.negocio.database, 'UPDATE "RecepcionDetalle" SET "RecDetCan" = 1')).ok
        && !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "Recepcion"')).ok
        && !(await comoApp(cfg.negocio, cfg.negocio.database, `INSERT INTO "RecepcionDetalle" ("RecDetRecId", "RecDetPedDetId", "RecDetCan", "RecDetMal") SELECT "RecId", (SELECT "PedDetId" FROM "PedidoDetalle" WHERE "PedDetPedId" = ${u2.id}), 0, 0 FROM "Recepcion" LIMIT 1`)).ok);

      // ── 7D.2: Costo final ── | EN: ── 7D.2: Final cost ──
      console.log('\n── 7D.2: Costo final ──');
      const pc8 = require('../shared/prices');
      const CF8 = (o, metodo = 'GET', ruta = '', body, frasco = G2.frasco) => pedir(frasco, `/api/ordenes/${o.id}/costo-final${ruta}`, { method: metodo, body });
      const prod8 = async () => (await ngDb.query('SELECT "ProPreBas" AS b, "ProCosTra" AS t, "ProPctGan" AS g, "ProPctIva" AS i, "ProPreVen" AS v FROM "Producto" WHERE "ProId" = $1', [prod.id])).rows[0];
      const antes8 = await prod8();
      const art8 = (await ngDb.query('SELECT "PedDetPrvArtId" AS id FROM "PedidoDetalle" WHERE "PedDetPedId" = $1', [c2.id])).rows[0].id;
      const cat8 = async () => (await ngDb.query('SELECT "PrvArtPreUni" AS p FROM "ProveedorArticulo" WHERE "PrvArtId" = $1', [art8])).rows[0]?.p;
      const catAntes8 = await cat8();
      const hist8 = (await ngDb.query('SELECT COALESCE(max("PrvArtPreId"), 0) AS m FROM "ProveedorArticuloPrecio"')).rows[0].m;
      try {
        afirmar('7D.2: el costo final no lo ven el empleado ni el proveedor (403); un pedido sin recibir no tiene costo final (409)', (await CF8(c2, 'GET', '', undefined, E.frasco)).status === 403
          && (await CF8(c2, 'GET', '', undefined, PV.frasco)).status === 403 && (await CF8(u2)).status === 409);
        const f8 = await CF8(c2);
        afirmar('7D.2: el formulario trae lo que llegó, con el precio pactado', f8.status === 200 && f8.json.lineas.length === 1 && f8.json.lineas[0].recibida === 9 && f8.json.lineas[0].precio === 3900,
          JSON.stringify(f8.json));
        const camp8 = async (frasco = G2.frasco) => (await pedir(frasco, '/api/notificaciones')).json?.items || [];
        const cg8 = await camp8();
        const orden8 = cg8.every((x, i) => i === 0 || x.prioridad > cg8[i - 1].prioridad
          || (x.prioridad === cg8[i - 1].prioridad && (!x.fecha || !cg8[i - 1].fecha || x.fecha >= cg8[i - 1].fecha)));
        afirmar('7D.2: la campana avisa «Falta el costo final» como urgente al gerente, pero no al empleado', cg8.some(x => x.id === `costo_final:${c2.id}` && x.prioridad === 1)
          && cg8.some(x => x.id === `costo_final:${c1.id}`) && !(await camp8(E.frasco)).some(x => x.tipo === 'costo_final'), JSON.stringify(cg8.map(x => [x.id, x.prioridad])));
        afirmar('7D.2: la campana va por prioridad y, dentro de cada una, de lo más antiguo a lo más nuevo', orden8, JSON.stringify(cg8.map(x => [x.id, x.prioridad, x.fecha])));
        const SIM8 = body => CF8(c2, 'POST', '/simular', body);
        afirmar('7D.2: la vista previa revisa el precio final, el descuento (menor que el total) y que estén todos los productos (400)',
          (await SIM8({ lineas: [{ producto_id: prod.id, precio_final: 0 }] })).json?.campo === `final-${prod.id}`
          && (await SIM8({ lineas: [{ producto_id: prod.id, precio_final: 4000 }], descuento: 36000 })).json?.campo === 'descuento'
          && (await SIM8({ lineas: [] })).status === 400 && (await SIM8({ lineas: [{ producto_id: prod.id, precio_final: 4000 }], flete: -5 })).json?.campo === 'flete');
        // 9 unidades a $4.000 = $36.000; descuento $3.000 y flete $1.800. | EN: Prorated discount and freight.
        const s8 = await SIM8({ lineas: [{ producto_id: prod.id, precio_final: 4000 }], descuento: 3000, flete: 1800 });
        const l8 = s8.json?.lineas?.[0];
        afirmar('7D.2: la vista previa reparte el descuento y el flete por unidad y no guarda nada', s8.status === 200 && s8.json.total === 36000 && s8.json.neto === 34800
          && l8.costo_unitario === 3666.67 && l8.flete_unitario === 200 && l8.precio_base === 3667 && l8.transporte_sugerido === 200 && l8.catalogo?.despues === 4000
          && (await prod8()).b === antes8.b, JSON.stringify(s8.json).slice(0, 300));
        const CON8 = (o, body) => CF8(o, 'POST', '', body);
        const lin8 = x => ({ lineas: [{ producto_id: prod.id, precio_final: 4000, costo_transporte: 150, pct_ganancia: 20, precio_venta: 5000, ...x }], descuento: 3000, flete: 1800 });
        afirmar('7D.2: confirmar pide transporte, ganancia y precio de venta, como el formulario del producto (400)',
          (await CON8(c2, { lineas: [{ producto_id: prod.id, precio_final: 4000 }], descuento: 3000, flete: 1800 })).json?.campo === `transporte-${prod.id}`
          && (await CON8(c2, lin8({ pct_ganancia: 1500 }))).json?.campo === `ganancia-${prod.id}`
          && (await CON8(c2, lin8({ precio_venta: undefined }))).json?.campo === `venta-${prod.id}`);
        afirmar('7D.2: no deja un precio de venta que no cubre el costo con IVA (400)', /no cubre el costo con IVA/.test((await CON8(c2, lin8({ precio_venta: 3000 }))).json?.error || ''));
        // Transporte exacto ($150 y no el flete repartido) y ganancia recortada: el precio de $5.000 manda.
        // EN: Exact transport and a cut margin: the typed price rules.
        const k8 = await CON8(c2, { ...lin8({}), nota: 'Factura 77; pronto pago' });
        const d8 = await prod8();
        afirmar('7D.2: al confirmar: el costo es el último (con descuento), el transporte el escrito y la ganancia sale del precio de venta',
          k8.status === 200 && d8.b === 3667 && d8.t === 150 && d8.v === 5000 && Number(d8.g) === pc8.gananciaDesdePrecio(5000, 3817, Number(d8.i)), JSON.stringify({ d8, antes8 }));
        afirmar('7D.2: el pedido guarda quién, cuándo, el descuento, el flete y el costo de cada producto', !!k8.json.costo_en && !!k8.json.costo_por && k8.json.descuento === 3000
          && k8.json.flete === 1800 && k8.json.costo_nota === 'Factura 77; pronto pago' && k8.json.lineas[0].precio_final === 4000 && k8.json.lineas[0].costo_unitario === 3666.67
          && k8.json.lineas[0].flete_unitario === 200, JSON.stringify(k8.json).slice(0, 300));
        const h8 = (await ngDb.query('SELECT "PrvArtPreAnt" AS a, "PrvArtPreNue" AS n FROM "ProveedorArticuloPrecio" WHERE "PrvArtPrePrvArtId" = $1 AND "PrvArtPreId" > $2', [art8, hist8])).rows;
        afirmar('7D.2: el precio final distinto actualiza el catálogo del proveedor y queda en su historial', Number(await cat8()) === 4000 && h8.length === 1 && h8[0].a === catAntes8 && Number(h8[0].n) === 4000,
          JSON.stringify(h8));
        afirmar('7D.2: el costo final se confirma una sola vez (409)', (await CON8(c2, lin8({}))).status === 409 && (await CF8(c2)).status === 409);
        const audC0 = (await ngDb.query(`SELECT "AudDet" AS d FROM "Auditoria" WHERE "AudAcc" = 'orden_costo_final' AND "AudEntId" = $1`, [c2.id])).rows[0]?.d;
        const audC = typeof audC0 === 'string' ? JSON.parse(audC0) : audC0;
        afirmar('7D.2: la auditoría guarda el descuento, el flete y los cambios de costo, transporte, ganancia, precio de venta y catálogo', !!audC && audC.descuento === '$3.000'
          && audC.flete === '$1.800' && audC.costo?.length === 1 && audC.transporte?.length === 1 && audC.ganancia?.length === 1 && /\$5\.000/.test(audC.precio_venta?.[0])
          && audC.catalogo?.length === 1, JSON.stringify(audC));
        afirmar('7D.2: con el costo final confirmado, la campana deja de avisarlo', !(await camp8()).some(x => x.id === `costo_final:${c2.id}`));
        const vp8 = JSON.stringify((await MP(PV.frasco, 'GET', `/${c2.id}`)).json);
        afirmar('7D.2: el proveedor no ve el costo final ni el descuento', !/precio_final|costo_unitario|descuento|Factura 77/.test(vp8), vp8.slice(0, 200));
        // Cerrado con faltantes, sin flete, con el sugerido de una ganancia nueva. | EN: Closed order, no freight.
        const s8b = await CF8(c1, 'POST', '/simular', { lineas: [{ producto_id: prod.id, precio_final: 3800 }] });
        afirmar('7D.2: en un pedido cerrado con faltantes cuenta lo que llegó; sin flete se propone el transporte de hoy', s8b.status === 200 && s8b.json.total === 6 * 3800
          && s8b.json.lineas[0].transporte_sugerido === 150, JSON.stringify(s8b.json).slice(0, 300));
        const sug8 = pc8.precioSugerido(3950, 25, Number(d8.i));
        const k8b = await CON8(c1, { lineas: [{ producto_id: prod.id, precio_final: 3800, costo_transporte: 150, pct_ganancia: 25, precio_venta: sug8 }] });
        const d8b = await prod8();
        afirmar('7D.2: con el precio sugerido de la ganancia escrita, la ganancia queda tal cual', k8b.status === 200 && d8b.b === 3800 && d8b.t === 150 && d8b.v === sug8
          && Number(d8b.g) === 25, JSON.stringify(d8b));
        afirmar('7D.2: la base no deja un costo final en un pedido sin recibir', !(await comoApp(cfg.negocio, cfg.negocio.database,
          `UPDATE "Pedido" SET "PedCosEn" = now(), "PedCosPor" = "PedCrePor", "PedCosDes" = 0, "PedCosFle" = 0 WHERE "PedId" = ${u2.id}`)).ok);
      } finally {
        // El producto y el catálogo vuelven a como estaban. | EN: Product and catalog back to how they were.
        await ngDb.query('UPDATE "Producto" SET "ProPreBas" = $2, "ProCosTra" = $3, "ProPctGan" = $4, "ProPreVen" = $5 WHERE "ProId" = $1', [prod.id, antes8.b, antes8.t, antes8.g, antes8.v]);
        await ngDb.query('UPDATE "ProveedorArticulo" SET "PrvArtPreUni" = $2 WHERE "PrvArtId" = $1', [art8, catAntes8]);
        await ngDb.query('DELETE FROM "ProveedorArticuloPrecio" WHERE "PrvArtPrePrvArtId" = $1 AND "PrvArtPreId" > $2', [art8, hist8]);
      }
      } finally { await idDb.query('DELETE FROM "ServidorCorreo"'); await srv7.cerrar(); }
    }

    console.log('\n── Resiliencia: si identidad se cae ──');
    hijos[0].kill(); await pausa(800);
    // Se prefiere la seguridad: sin identidad no se puede comprobar la sesión y se pide entrar de nuevo.
    // EN: Security first: without identity the session cannot be checked, so log in again.
    const caida = await pedir(G2.frasco, '/api/productos');
    afirmar('6J: con identidad caída, la sesión no se puede comprobar: 401 y se pide entrar de nuevo', caida.status === 401 && caida.json?.codigo === 'IDENTIDAD_NO_DISPONIBLE', JSON.stringify(caida.json));
    afirmar('...pero iniciar sesión da un 502 claro, sin colgarse', (await pedir(null, '/api/auth/login', { method: 'POST', body: { email: 'a@b.co', password: 'x' } })).status === 502);
  } catch (e) { console.error('\nNo se pudo ejecutar la prueba:', e.message); fallos++; }
  finally {
    try {   // Limpieza de lo que crearon las pruebas. | EN: Clean up what the tests created.
      if (idDb && ngDb) {
        const ids = (await idDb.query(`SELECT "CueId" FROM "Cuenta" WHERE "CueEma" LIKE 'test-%@vivero.test'`)).rows.map(r => r.id);
        await idDb.query(`DELETE FROM "BitacoraSeguridad" WHERE "BitSegCreEn" >= $1 AND ("BitSegTip" IN ('login_fallido','bloqueo') OR "BitSegEmaInt" LIKE 'test-%@vivero.test')`, [inicio]);
        await idDb.query('DELETE FROM "Sesion" WHERE "SesCueId" = ANY($1)', [ids]);
        // Solicitudes de permisos de las cuentas de prueba. | EN: Permission requests of test accounts.
        await idDb.query('DELETE FROM "SolicitudPermiso" WHERE "SolPrmCrePor" = ANY($1) OR "SolPrmResPor" = ANY($1)', [ids]);
        await idDb.query('DELETE FROM "Cuenta" WHERE "CueId" = ANY($1)', [ids]);
        // Cuentas de empresa de prueba. | EN: Test company accounts.
        await ngDb.query('UPDATE "Proveedor" SET "PrvCueId" = NULL WHERE "PrvCueId" = ANY($1)', [ids]);
        // Titulares de prueba. | EN: Test titulars.
        await ngDb.query('UPDATE "Proveedor" SET "PrvTitCueId" = NULL WHERE "PrvTitCueId" = ANY($1)', [ids]);
        // Historial de contacto (lo anotado y los WhatsApp de las pruebas).
        // EN: Contact history (test entries and WhatsApp records).
        await ngDb.query('DELETE FROM "ContactoProveedor" WHERE "ConPrvCreEn" >= $1 OR "ConPrvNot" LIKE $2', [inicio, 'Prueba%']);
        await ngDb.query('DELETE FROM "ProveedorContacto" WHERE "PrvConCueId" = ANY($1)', [ids]);
        // Lo que hizo un Titular de prueba. | EN: What a test Titular did.
        await ngDb.query('DELETE FROM "Auditoria" WHERE "AudCueId" = ANY($1)', [ids]);
        // Un perfil que dejó su huella en otros datos (p. ej. editó un producto de la semilla) no se puede borrar: se
        // deja y la limpieza sigue (las bases de prueba se crean de nuevo en cada corrida).
        // EN: A profile referenced by other data cannot be deleted: keep it and go on (test DBs are rebuilt each run).
        await ngDb.query('DELETE FROM "Perfil" WHERE "PerCueId" = ANY($1)', [ids]).catch(() => {});
        await ngDb.query(`DELETE FROM "Auditoria" WHERE "AudAcc" = 'prueba'`);
        await ngDb.query(`DELETE FROM "ProductoCaracteristica" WHERE "ProCarProId" IN (SELECT "ProId" FROM "Producto" WHERE "ProNom" LIKE 'Prueba %') OR "ProCarCarId" IN (SELECT "CarId" FROM "Caracteristica" WHERE "CarNom" LIKE 'Prueba %')`);
        await ngDb.query('DELETE FROM "UsuarioDocumento" WHERE "UsuDocCreEn" >= $1', [inicio]);
        await ngDb.query('DELETE FROM "ProductoFoto" WHERE "ProFotCreEn" >= $1', [inicio]);
        await ngDb.query('DELETE FROM "ContactoProveedor" WHERE "ConPrvPedId" IS NOT NULL');
        await ngDb.query('DELETE FROM "RecepcionDetalle"'); await ngDb.query('DELETE FROM "Recepcion"');
        await ngDb.query('DELETE FROM "PedidoNegociacion"'); await ngDb.query('DELETE FROM "PedidoDetalle"'); await ngDb.query('DELETE FROM "Pedido"');
        await ngDb.query(`DELETE FROM "Abastecimiento" WHERE "AbaProId" IN (SELECT "ProId" FROM "Producto" WHERE "ProNom" LIKE 'Prueba %')`);
        await ngDb.query(`DELETE FROM "Producto" WHERE "ProNom" LIKE 'Prueba %'`);
        await ngDb.query(`DELETE FROM "ProveedorArticuloPrecio" WHERE "PrvArtPrePrvArtId" IN (SELECT "PrvArtId" FROM "ProveedorArticulo" WHERE "PrvArtNom" LIKE 'Prueba %')`);
        await ngDb.query(`DELETE FROM "ProveedorArticulo" WHERE "PrvArtNom" LIKE 'Prueba %'`);
        await ngDb.query(`DELETE FROM "Caracteristica" WHERE "CarNom" LIKE 'Prueba %'`);
        await ngDb.query(`DELETE FROM "PlantillaMensaje" WHERE "PlaMenNom" LIKE 'Prueba %'`);
        await ngDb.query(`DELETE FROM "Categoria" WHERE "CatNom" LIKE 'Prueba %'`);
        await ngDb.query(`DELETE FROM "Auditoria" WHERE "AudEnt" = 'producto' AND "AudCreEn" >= $1`, [inicio]);
        await ngDb.query('UPDATE "Proveedor" SET "PrvAct" = true WHERE NOT "PrvAct"');
        const subidos = (await ngDb.query('SELECT "ArcRut" FROM "Archivo" WHERE "ArcCreEn" >= $1', [inicio])).rows;
        await ngDb.query('UPDATE "Perfil" SET "PerFotId" = NULL WHERE "PerFotId" IN (SELECT "ArcId" FROM "Archivo" WHERE "ArcCreEn" >= $1)', [inicio]);
        await ngDb.query('UPDATE "Proveedor" SET "PrvLogArc" = NULL'); await ngDb.query('UPDATE "Categoria" SET "CatImaArc" = NULL');
        await ngDb.query('DELETE FROM "NotificacionQuitada"');
        // Logo, fondo y banner. | EN: Logo, background and banner.
        await ngDb.query(`UPDATE "Parametro" SET "ParVal" = '' WHERE "ParTip" = 'imagen'`);
        await ngDb.query('DELETE FROM "Archivo" WHERE "ArcCreEn" >= $1', [inicio]);
        for (const f of subidos) fs.rmSync(path.join(ALMACEN, f.ruta), { force: true });
        for (const d of new Set(subidos.filter(f => /^imagenes\//.test(f.ruta)).map(f => path.join(ALMACEN, path.dirname(f.ruta)))))
          try { fs.rmdirSync(d); } catch {   /* No estaba vacía. | EN: It was not empty. */ }
      }
    } catch (e) { console.error('Limpieza:', e.message); }
    await idDb?.end().catch(() => {}); await ngDb?.end().catch(() => {});
    hijos.forEach(h => h.kill());
  }
  console.log(fallos ? `\n${fallos} prueba(s) fallaron` : '\nTodo correcto');
  process.exit(fallos ? 1 : 0);
})();
