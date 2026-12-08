// Pruebas de humo de TODO el sistema: API, tokens, permisos, administración y separación de bases.
// Requiere la base ya cargada (npm run db:reset).   Uso: npm test
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs'), path = require('path');
const { Client } = require('pg');
const { envPara, RAIZ } = require('../scripts/lib-env');
const cfg = require('../src/config');
const { primerApellido } = require('../src/nombres');
const { normalizar, puedeWhatsapp } = require('../compartido/telefonos');
const { pathToFileURL } = require('url');

// Seguro: las pruebas crean, cambian y borran datos. Solo corren sobre las bases de prueba (las prepara npm test).
if (![cfg.identidad.database, cfg.negocio.database].every(d => d?.endsWith('_test'))) {
  console.error('Las pruebas solo corren en las bases de prueba (_test). Usa: npm test');
  process.exit(1);
}
const ALMACEN = process.env.ARCHIVOS_PRUEBAS_DIR;
const IMGP = process.env.IMAGENES_SUBIDAS_DIR;   // 5B.6: imágenes de la empresa, categorías y proveedores en pruebas (fuera del proyecto)   // ubicación de los repositorios de prueba (la define npm test y la asigna el seed)
const ID_PORT = 3098, NG_PORT = 3099, NG = `http://localhost:${NG_PORT}`, CLAVE = 'Vivero2026!';
const envId = envPara('identidad', { PORT: ID_PORT, APP_PORT: NG_PORT });
const envNg = envPara('negocio', { PORT: NG_PORT, IDENTIDAD_URL: `http://127.0.0.1:${ID_PORT}` });
const hijos = [
  spawn(process.execPath, [path.join(RAIZ, 'identidad', 'server.js')], { cwd: RAIZ, env: envId, stdio: 'inherit' }),
  spawn(process.execPath, [path.join(RAIZ, 'src', 'server.js')], { cwd: RAIZ, env: envNg, stdio: 'inherit' }),
];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fallos = 0;
const check = (nombre, cond, extra = '') => { console.log(cond ? 'OK  ' : 'FAIL', nombre, extra); if (!cond) fallos++; };
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const deb64 = s => JSON.parse(Buffer.from(s, 'base64url').toString());

// Frasco de cookies mínimo (como un navegador)
class Jar {
  constructor() { this.c = new Map(); }
  guardar(res) {
    for (const sc of res.headers.getSetCookie()) {
      const [par] = sc.split(';'), i = par.indexOf('='), k = par.slice(0, i), v = par.slice(i + 1);
      if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(sc)) this.c.delete(k); else this.c.set(k, v);
    }
  }
  get header() { return [...this.c].map(([k, v]) => `${k}=${v}`).join('; '); }
}
async function pedir(jar, ruta, { method = 'GET', body, raw, tipo, cookie, headers = {} } = {}) {
  const c = cookie ?? jar?.header;
  const res = await fetch(NG + ruta, {
    method, redirect: 'manual',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(raw ? { 'Content-Type': tipo } : {}), ...(c ? { Cookie: c } : {}), ...headers },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  jar?.guardar(res);
  return { status: res.status, json: await res.json().catch(() => null), res };
}
const entrar = async (email, password = CLAVE) => { const jar = new Jar(); const r = await pedir(jar, '/api/auth/login', { method: 'POST', body: { email, password } }); return { jar, ...r }; };

// Las filas se devuelven con los nombres de la API (como en src/db.js): "ProPreBas" -> precio_base
const { traductor } = require('../compartido/columnas');
const baseDe = db => (db === cfg.identidad.database ? 'identidad' : 'negocio');
const conNombresApi = (c, db) => { const q = c.query.bind(c), api = traductor(baseDe(db)); c.query = async (...a) => { const r = await q(...a); if (r.rows) r.rows = r.rows.map(api); return r; }; return c; };
const admin = async db => { const c = new Client({ ...cfg.pg, user: cfg.admin.user, password: cfg.admin.password, database: db }); await c.connect(); return conNombresApi(c, db); };
async function comoApp(c, db, sql) {
  const cl = new Client({ ...cfg.pg, user: c.user, password: c.password, database: db });
  try { await cl.connect(); return { ok: true, rows: (await conNombresApi(cl, db).query(sql)).rows }; }
  catch (e) {
    // Una prueba que espera un rechazo no debe "pasar" porque la tabla o la columna no existe: eso es un error de la prueba
    if (e.code === '42P01' || e.code === '42703') throw new Error(`La prueba usa un nombre que no existe: ${e.message}\n${sql}`);
    return { ok: false, msg: e.message };
  }
  finally { await cl.end().catch(() => {}); }
}

(async () => {
  const inicio = new Date(Date.now() - 2000);
  const sufijo = Date.now();
  const emailPrueba = `test-${sufijo}@vivero.test`, emailBloqueo = `test-bloq-${sufijo}@vivero.test`;
  let idDb, ngDb;
  try {
    for (let t = 0; ; t++) {   // esperar a que ambos servicios respondan
      if (hijos.some(h => h.exitCode !== null)) throw new Error('Un servicio se cerró al arrancar (revisa el mensaje de arriba)');
      try { await fetch(`${NG}/api/catalogo`); await fetch(`http://127.0.0.1:${ID_PORT}/api/auth/refresh`, { method: 'POST' }); break; }
      catch { if (t > 100) throw new Error('Los servicios no respondieron en 30 segundos'); await sleep(300); }
    }
    idDb = await admin(cfg.identidad.database); ngDb = await admin(cfg.negocio.database);
    const jose = await import('jose');

    console.log('\n── Autenticación y cookies ──');
    check('sin sesión /api/me da 401', (await pedir(null, '/api/me')).status === 401);
    check('clave incorrecta da 401', (await entrar('gerente@vivero.com', 'x')).status === 401);
    const noExiste = await entrar('nadie@x.com');
    check('correo inexistente da el mismo mensaje (no revela cuentas)', noExiste.status === 401 && noExiste.json?.error === 'Correo o contraseña incorrectos');
    const G = await entrar('gerente@vivero.com');
    const sc = G.res.headers.getSetCookie(), acc = sc.find(x => x.startsWith('access=')), ref = sc.find(x => x.startsWith('refresh='));
    check('login gerente 200', G.status === 200);
    check('access y refresh son HttpOnly', /HttpOnly/i.test(acc) && /HttpOnly/i.test(ref));
    check('refresh solo viaja a /api/auth y es SameSite=Strict', /Path=\/api\/auth/i.test(ref) && /SameSite=Strict/i.test(ref));
    check('el token de acceso está firmado con EdDSA', deb64(G.jar.c.get('access').split('.')[0]).alg === 'EdDSA');
    const yo = await pedir(G.jar, '/api/me');
    check('/api/me trae rol, permisos y nombre corto', yo.json?.rol === 'gerente' && yo.json.permisos.includes('inventario.ver') && yo.json.nombreCorto === 'Miguel Ray', yo.json?.nombreCorto);
    check('las respuestas no incluyen contraseñas', !/password|hash/i.test(JSON.stringify(yo.json)));

    console.log('\n── Ataques contra el token ──');
    const [h, p, s] = G.jar.c.get('access').split('.'), carga = deb64(p);
    const tok = c => pedir(null, '/api/me', { cookie: `access=${c}` });
    check('payload alterado (rol=administrador) sin re-firmar -> rechazado', (await tok([h, b64({ ...carga, rol: 'administrador', perm: ['usuarios.admin'] }), s].join('.'))).json?.codigo === 'TOKEN_INVALIDO');
    const { privateKey: otra } = crypto.generateKeyPairSync('ed25519');
    const conOtraLlave = await new jose.SignJWT({ ...carga }).setProtectedHeader({ alg: 'EdDSA' }).sign(await jose.importPKCS8(otra.export({ type: 'pkcs8', format: 'pem' }), 'EdDSA'));
    check('token firmado con OTRA llave -> rechazado', (await tok(conOtraLlave)).status === 401);
    check('token con alg "none" -> rechazado', (await tok(`${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...carga, rol: 'administrador' })}.`)).status === 401);
    const pubPem = fs.readFileSync(path.join(RAIZ, 'keys/jwt-public.pem'));
    const confusion = await new jose.SignJWT({ ...carga, rol: 'administrador' }).setProtectedHeader({ alg: 'HS256' }).sign(pubPem);
    check('ataque de confusión HS256 (firmar con la llave pública) -> rechazado', (await tok(confusion)).status === 401);
    const privReal = await jose.importPKCS8(fs.readFileSync(path.join(RAIZ, 'keys/jwt-private.pem'), 'utf8'), 'EdDSA');
    const base = () => new jose.SignJWT({ ...carga }).setProtectedHeader({ alg: 'EdDSA' }).setSubject(carga.sub).setIssuer('srm-identidad');
    check('token vencido -> 401 TOKEN_EXPIRADO', (await tok(await base().setAudience('srm-vivero').setExpirationTime(Math.floor(Date.now() / 1000) - 60).sign(privReal))).json?.codigo === 'TOKEN_EXPIRADO');
    check('token válido pero para otra aplicación -> rechazado', (await tok(await base().setAudience('otra-app').setExpirationTime('5m').sign(privReal))).status === 401);
    check('token basura -> 401', (await tok('abc.def.ghi')).status === 401);

    console.log('\n── Renovación rotativa de sesión ──');
    const refViejo = G.jar.c.get('refresh'), accViejo = G.jar.c.get('access');
    const R1 = await pedir(G.jar, '/api/auth/refresh', { method: 'POST' });
    check('refresh da 200 y entrega cookies nuevas', R1.status === 200 && G.jar.c.get('refresh') !== refViejo && G.jar.c.get('access') !== accViejo);
    check('con el token nuevo /api/me sigue funcionando', (await pedir(G.jar, '/api/me')).status === 200);
    const gracia = await pedir(null, '/api/auth/refresh', { method: 'POST', cookie: `refresh=${refViejo}` });
    check('repetir el refresh de inmediato (dos pestañas) -> 409, no es un ataque', gracia.status === 409 && gracia.json?.codigo === 'REFRESH_EN_CURSO');
    const huella = crypto.createHash('sha256').update(refViejo).digest('hex');
    await idDb.query(`UPDATE "Sesion" SET "SesRotEn" = now() - interval '1 minute' WHERE "SesRefHue" = $1`, [huella]);   // simula que pasó la gracia
    const robo = await pedir(null, '/api/auth/refresh', { method: 'POST', cookie: `refresh=${refViejo}` });
    check('reutilizar un refresh ya usado (robo) -> 401', robo.status === 401);
    check('...y se revoca TODA la cadena: el refresh legítimo también cae', (await pedir(G.jar, '/api/auth/refresh', { method: 'POST' })).status === 401);
    check('...y queda registrado como evento de seguridad', (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'refresh_reutilizado' AND "BitSegCreEn" >= $1`, [inicio])).rowCount >= 1);
    const L = await entrar('gerente@vivero.com'), refL = L.jar.c.get('refresh');
    await pedir(L.jar, '/api/auth/logout', { method: 'POST' });
    check('después de cerrar sesión el refresh ya no sirve', (await pedir(null, '/api/auth/refresh', { method: 'POST', cookie: `refresh=${refL}` })).status === 401);

    console.log('\n── Permisos por rol ──');
    const G2 = await entrar('gerente@vivero.com'), E = await entrar('empleado@vivero.com'), P = await entrar('proveedor@vivero.com'), A = await entrar('admin@vivero.com');
    check('gerente ve inventario y proveedores', (await pedir(G2.jar, '/api/productos')).status === 200 && (await pedir(G2.jar, '/api/proveedores')).status === 200);
    check('gerente NO administra usuarios (403)', (await pedir(G2.jar, '/api/admin/usuarios')).status === 403);
    check('empleado ve inventario', (await pedir(E.jar, '/api/productos')).status === 200);
    check('proveedor NO ve inventario ni proveedores (403)', (await pedir(P.jar, '/api/productos')).status === 403 && (await pedir(P.jar, '/api/proveedores')).status === 403);
    const dp = await pedir(P.jar, '/api/dashboard');
    check('dashboard del proveedor: solo lo suyo', dp.status === 200 && dp.json.rol === 'proveedor' && !!dp.json.proveedor, dp.json?.proveedor);
    check('el proveedor NO recibe calificaciones ni promedios', !/promedio|calificacion|puntaje/i.test(JSON.stringify(dp.json)));
    const dg = await pedir(G2.jar, '/api/dashboard');
    check('dashboard del gerente trae KPIs', dg.json?.kpis?.productos === 100 && dg.json.kpis.bajoStock === 23, JSON.stringify(dg.json?.kpis));

    console.log('\n── Administración de usuarios ──');
    const lista = await pedir(A.jar, '/api/admin/usuarios');
    check('administrador lista las cuentas con su nombre', lista.status === 200 && lista.json.length >= 4 && lista.json.some(u => u.nombreCorto === 'Juan Vargas'));
    const miId = (await pedir(A.jar, '/api/me')).json.id;
    check('crear usuario sin nombre/apellido -> 400', (await pedir(A.jar, '/api/admin/usuarios', { method: 'POST', body: { email: emailPrueba, rol: 'proveedor' } })).status === 400);
    check('crear usuario con correo inválido -> 400', (await pedir(A.jar, '/api/admin/usuarios', { method: 'POST', body: { email: 'no-es-correo', rol: 'proveedor', nombre: 'A', apellidos: 'B' } })).status === 400);
    check('crear usuario con rol inexistente -> 400', (await pedir(A.jar, '/api/admin/usuarios', { method: 'POST', body: { email: emailPrueba, rol: 'superheroe', nombre: 'A', apellidos: 'B' } })).status === 400);
    const nuevo = await pedir(A.jar, '/api/admin/usuarios', { method: 'POST', body: { email: emailPrueba, rol: 'proveedor', nombre: 'Prueba', apellidos: 'De la Cruz Test' } });
    check('crear usuario -> 201 con clave temporal', nuevo.status === 201 && nuevo.json.claveTemporal?.length === 14);
    check('correo repetido -> 409', (await pedir(A.jar, '/api/admin/usuarios', { method: 'POST', body: { email: emailPrueba.toUpperCase(), rol: 'proveedor', nombre: 'A', apellidos: 'B' } })).status === 409);
    check('gerente NO puede crear usuarios (403)', (await pedir(G2.jar, '/api/admin/usuarios', { method: 'POST', body: { email: 'x@y.co', rol: 'gerente', nombre: 'A', apellidos: 'B' } })).status === 403);
    const U = await entrar(emailPrueba, nuevo.json.claveTemporal), uMe = await pedir(U.jar, '/api/me');
    check('el usuario nuevo entra con la clave temporal y debe cambiarla', U.status === 200 && uMe.json?.debeCambiarClave === true && uMe.json.nombreCorto === 'Prueba De la Cruz', uMe.json?.nombreCorto);
    const nueva = 'Mi-Clave-Segura-2026';
    check('cambiar clave: la actual incorrecta -> 400', (await pedir(U.jar, '/api/auth/cambiar-clave', { method: 'POST', body: { actual: 'mala', nueva } })).status === 400);
    check('cambiar clave: contraseña débil (corta) -> 400', (await pedir(U.jar, '/api/auth/cambiar-clave', { method: 'POST', body: { actual: nuevo.json.claveTemporal, nueva: 'corta1' } })).status === 400);
    check('cambiar clave: contiene el correo -> 400', (await pedir(U.jar, '/api/auth/cambiar-clave', { method: 'POST', body: { actual: nuevo.json.claveTemporal, nueva: `${emailPrueba.split('@')[0]}123456` } })).status === 400);
    const cc = await pedir(U.jar, '/api/auth/cambiar-clave', { method: 'POST', body: { actual: nuevo.json.claveTemporal, nueva } });
    check('cambiar clave: la respuesta informa el aviso por correo (sin configurar en pruebas)', cc.json?.correo === 'no_configurado');
    check('cambiar clave válida -> 200 y ya no debe cambiarla', cc.status === 200 && (await pedir(U.jar, '/api/me')).json?.debeCambiarClave === false);
    check('la clave temporal ya no sirve; la nueva sí', (await entrar(emailPrueba, nuevo.json.claveTemporal)).status === 401 && (await entrar(emailPrueba, nueva)).status === 200);
    // 5B.5: aviso de seguridad en la campana
    const avisoClave = (await pedir(U.jar, '/api/notificaciones')).json?.items?.find(i => i.tipo === 'clave_cambiada');
    check('5B.5: tras cambiar la contraseña, la campana trae «Tu contraseña se cambió» (primero, descartable, con fecha y equipo)',
      !!avisoClave && avisoClave.descartable === true && avisoClave.titulo === 'Tu contraseña se cambió' && avisoClave.enlace === '#/perfil'
      && /^El \d+ de \S+.* desde .+\. Si no fuiste tú, avísale de inmediato al administrador\.$/.test(avisoClave.detalle) && /^clave_cambiada:\d{4}-/.test(avisoClave.id), avisoClave?.detalle);
    check('...otra cuenta no recibe ese aviso', !(await pedir(G2.jar, '/api/notificaciones')).json.items.some(i => i.tipo === 'clave_cambiada'));
    // 5B.8: quitarlo se guarda en la base (vale en cualquier equipo); el cambio de contraseña sigue en la bitácora
    check('5B.8: solo se pueden quitar los avisos descartables (otro -> 400)', (await pedir(U.jar, '/api/notificaciones/quitar', { method: 'POST', body: { id: 'stock_bajo' } })).status === 400
      && (await pedir(U.jar, '/api/notificaciones/quitar', { method: 'POST', body: { id: "clave_cambiada:x'; DROP TABLE x" } })).status === 400);
    const quita = await pedir(U.jar, '/api/notificaciones/quitar', { method: 'POST', body: { id: avisoClave?.id } });
    check('5B.8: la persona quita el aviso y ya no le sale (aunque entre desde otro equipo)', quita.status === 200
      && !(await pedir(U.jar, '/api/notificaciones')).json.items.some(i => i.tipo === 'clave_cambiada'));
    check('5B.8: quitarlo dos veces no falla', (await pedir(U.jar, '/api/notificaciones/quitar', { method: 'POST', body: { id: avisoClave?.id } })).status === 200);
    check('5B.8: queda la traza de quién lo quitó y el cambio sigue en la bitácora de seguridad',
      (await ngDb.query('SELECT 1 FROM "NotificacionQuitada" WHERE "NotQuiAvi" = $1 AND "NotQuiEn" IS NOT NULL', [avisoClave?.id])).rowCount === 1
      && (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'clave_cambiada' AND "BitSegCueId" = $1`, [nuevo.json.id])).rowCount >= 1);
    check('5B.8: la traza no se puede borrar ni cambiar desde la app', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "NotificacionQuitada"')).ok
      && !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "NotificacionQuitada" SET "NotQuiAvi" = 'x'`)).ok);
    {
      const { equipo } = require('../identidad/lib/equipo');
      check('...el equipo se nombra en palabras sencillas', equipo('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36') === 'Chrome en Windows'
        && equipo('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0') === 'Edge en Windows'
        && equipo('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36') === 'Chrome en Android'
        && equipo('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1') === 'Safari en iPhone o iPad'
        && equipo('') === 'un equipo desconocido');
    }

    check('el administrador no puede cambiar su propio rol (anti-bloqueo)', (await pedir(A.jar, `/api/admin/usuarios/${miId}`, { method: 'PATCH', body: { rol: 'gerente' } })).status === 400);
    check('el administrador no puede desactivarse a sí mismo', (await pedir(A.jar, `/api/admin/usuarios/${miId}`, { method: 'PATCH', body: { activo: false } })).status === 400);
    const U2 = await entrar(emailPrueba, nueva);
    const cambioRol = await pedir(A.jar, `/api/admin/usuarios/${nuevo.json.id}`, { method: 'PATCH', body: { rol: 'empleado' } });
    check('cambiar el rol cierra sus sesiones abiertas', cambioRol.status === 200 && (await pedir(U2.jar, '/api/auth/refresh', { method: 'POST' })).status === 401);
    const U3 = await entrar(emailPrueba, nueva);
    check('con el rol nuevo obtiene los permisos nuevos (empleado ve inventario)', (await pedir(U3.jar, '/api/productos')).status === 200);
    const reset = await pedir(A.jar, `/api/admin/usuarios/${nuevo.json.id}/reset-clave`, { method: 'POST' });
    check('restablecer: el administrador ve la clave y el estado del aviso por correo (sin configurar en pruebas)', reset.status === 200 && reset.json.claveTemporal?.length === 14 && reset.json.correo === 'no_configurado' && reset.json.email === emailPrueba, JSON.stringify({ ...reset.json, claveTemporal: '…' }));
    const U4 = await entrar(emailPrueba, reset.json?.claveTemporal || 'x');
    check('restablecer clave: entra con la temporal y debe cambiarla', reset.status === 200 && U4.status === 200 && (await pedir(U4.jar, '/api/me')).json?.debeCambiarClave === true);
    check('...y las sesiones anteriores quedaron cerradas', (await pedir(U3.jar, '/api/auth/refresh', { method: 'POST' })).status === 401);
    await pedir(A.jar, `/api/admin/usuarios/${nuevo.json.id}`, { method: 'PATCH', body: { activo: false } });
    check('usuario desactivado no puede entrar', (await entrar(emailPrueba, reset.json.claveTemporal)).status === 401);
    const desact = (await pedir(A.jar, '/api/admin/usuarios')).json.find(u => u.id === nuevo.json.id);
    check('5B.7: desactivar no borra la cuenta: sigue en la lista, marcada como inactiva y con sus datos', desact?.activo === false && desact.email === emailPrueba && desact.nombreCorto === 'Prueba De la Cruz');
    check('5B.7: al activarla de nuevo entra con su clave', (await pedir(A.jar, `/api/admin/usuarios/${nuevo.json.id}`, { method: 'PATCH', body: { activo: true } })).status === 200
      && (await entrar(emailPrueba, reset.json.claveTemporal)).status === 200);
    await pedir(A.jar, `/api/admin/usuarios/${nuevo.json.id}`, { method: 'PATCH', body: { activo: false } });

    console.log('\n── Matriz de permisos ──');
    const mat = await pedir(A.jar, '/api/admin/permisos');
    check('el administrador ve roles, permisos y asignaciones', mat.status === 200 && mat.json.roles.length === 4 && mat.json.permisos.length >= 5);
    check('gerente NO cambia permisos (403)', (await pedir(G2.jar, '/api/admin/permisos', { method: 'PUT', body: { rol: 'proveedor', permiso: 'inventario.ver', otorgado: true } })).status === 403);
    check('al administrador no se le pueden quitar permisos', (await pedir(A.jar, '/api/admin/permisos', { method: 'PUT', body: { rol: 'administrador', permiso: 'usuarios.admin', otorgado: false } })).status === 400);
    check('otorgar un permiso -> 200', (await pedir(A.jar, '/api/admin/permisos', { method: 'PUT', body: { rol: 'proveedor', permiso: 'inventario.ver', otorgado: true } })).status === 200);
    const P2 = await entrar('proveedor@vivero.com');
    check('...y rige para el siguiente login (proveedor ahora ve inventario)', (await pedir(P2.jar, '/api/productos')).status === 200);
    await pedir(A.jar, '/api/admin/permisos', { method: 'PUT', body: { rol: 'proveedor', permiso: 'inventario.ver', otorgado: false } });
    check('...y al quitarlo vuelve el 403', (await pedir((await entrar('proveedor@vivero.com')).jar, '/api/productos')).status === 403);
    // 5B.11: regla fija: el proveedor nunca crea ni modifica productos ni categorías
    for (const permiso of ['inventario.editar', 'categorias.admin', 'proveedores.editar']) {
      const r = await pedir(A.jar, '/api/admin/permisos', { method: 'PUT', body: { rol: 'proveedor', permiso, otorgado: true } });
      check(`5B.11: Permisos no deja otorgar ${permiso} al rol Proveedor (400, con la razón)`, r.status === 400 && /todos los proveedores/.test(r.json?.error), r.json?.error);
    }
    check('5B.11: la matriz de permisos dice cuáles nunca son para el proveedor', JSON.stringify((await pedir(A.jar, '/api/admin/permisos')).json.prohibidosProveedor) === JSON.stringify(['inventario.editar', 'categorias.admin', 'proveedores.editar']));
    // aunque la base los tuviera (por ejemplo, otorgados antes de esta regla), el proveedor no los recibe ni le sirven
    await idDb.query(`INSERT INTO "RolPermiso"("RolPrmRolNom", "RolPrmPrmCod") VALUES ('proveedor', 'inventario.ver'), ('proveedor', 'inventario.editar'), ('proveedor', 'categorias.admin'), ('proveedor', 'proveedores.editar') ON CONFLICT DO NOTHING`);
    const P3 = await entrar('proveedor@vivero.com');
    const permP3 = (await pedir(P3.jar, '/api/me')).json?.permisos || [];
    check('5B.11: aunque estén en la base, la sesión del proveedor no lleva permisos de productos ni categorías', permP3.includes('inventario.ver') && !permP3.some(p => ['inventario.editar', 'categorias.admin', 'proveedores.editar'].includes(p)), JSON.stringify(permP3));
    const unaCatP = (await pedir(A.jar, '/api/categorias')).json[0].id;
    const unPrvP = (await pedir(A.jar, '/api/proveedores')).json[0].id;
    check('5B.11: el proveedor no crea productos (403), ni siquiera de otra categoría', (await pedir(P3.jar, '/api/productos', { method: 'POST', body: { nombre: 'Producto del proveedor', categoria_id: unaCatP, proveedores: [{ proveedor_id: unPrvP }], precio_base: 1000, pct_ganancia: 20, pct_iva: 19, stock: 1, stock_minimo: 1 } })).status === 403);
    check('5B.11: ...no crea categorías (403) ni cambia las categorías de un proveedor (403)', (await pedir(P3.jar, '/api/categorias', { method: 'POST', body: { nombre: 'Categoría del proveedor' } })).status === 403
      && (await pedir(P3.jar, `/api/proveedores/${unPrvP}`, { method: 'PUT', body: { categorias: [unaCatP] } })).status === 403);
    const miCat = await pedir(P3.jar, '/api/mi-proveedor', { method: 'PUT', body: { categorias: [unaCatP] } });
    check('5B.11: ...y desde «Mi empresa» tampoco cambia sus categorías (400)', miCat.status === 400 && /categorias/.test(miCat.json?.error), miCat.json?.error);
    await idDb.query(`DELETE FROM "RolPermiso" WHERE "RolPrmRolNom" = 'proveedor' AND "RolPrmPrmCod" IN ('inventario.ver', 'inventario.editar', 'categorias.admin', 'proveedores.editar')`);   // limpieza de la prueba

    console.log('\n── Gestión de productos ──');
    const P_ = (jar, metodo, ruta, body) => pedir(jar, `/api/productos${ruta}`, { method: metodo, body });
    check('sin sesión no se crean productos (401)', (await P_(null, 'POST', '', {})).status === 401);
    check('empleado NO crea, edita, ni activa productos (403)', (await P_(E.jar, 'POST', '', {})).status === 403 && (await P_(E.jar, 'PUT', '/1', {})).status === 403 && (await P_(E.jar, 'PATCH', '/1/activo', { activo: false })).status === 403);
    check('empleado NO ve las opciones del formulario (403)', (await P_(E.jar, 'GET', '/opciones')).status === 403);
    check('proveedor NO toca el inventario (403)', (await P_(P.jar, 'POST', '', {})).status === 403);
    const op = (await P_(G2.jar, 'GET', '/opciones')).json;
    check('el gerente recibe categorías, proveedores activos y los valores por defecto de Parámetros', op.categorias.length === 6 && op.proveedores.length === 20 && op.defaults.iva === 19 && op.defaults.stock_minimo === 5, JSON.stringify(op.defaults));
    const vistaE = (await P_(E.jar, 'GET', '')).json[0], vistaG = (await P_(G2.jar, 'GET', '')).json[0];
    check('quien solo consulta NO ve costos ni márgenes; quien edita sí', !('precio_base' in vistaE) && !('pct_ganancia' in vistaE) && 'precio_base' in vistaG && 'activo' in vistaG);

    const prov0 = op.proveedores[0];
    const prodBase = { nombre: 'Prueba Helecho', descripcion: 'Planta de sombra', categoria_id: prov0.categoria_id, proveedores: [{ proveedor_id: prov0.id }], precio_base: 10000, pct_ganancia: 30, pct_iva: 19, stock: 3, stock_minimo: 5 };
    const malo = async (cambios, etiqueta) => check(`validación: ${etiqueta} -> 400`, (await P_(G2.jar, 'POST', '', { ...prodBase, ...cambios })).status === 400);
    await malo({ nombre: '' }, 'nombre vacío'); await malo({ nombre: 'A' }, 'nombre de 1 letra'); await malo({ nombre: 'x'.repeat(121) }, 'nombre de 121 letras');
    await malo({ descripcion: 'x'.repeat(501) }, 'descripción de 501 letras');
    await malo({ categoria_id: 9999 }, 'categoría inexistente'); await malo({ proveedores: [{ proveedor_id: 9999 }] }, 'proveedor inexistente');
    await malo({ proveedor_id: prov0.id }, '5B.15: el campo viejo proveedor_id ya no se acepta'); await malo({ proveedores: [{ proveedor_id: prov0.id }, { proveedor_id: prov0.id }] }, '5B.15: proveedor repetido');
    await malo({ proveedores: { proveedor_id: prov0.id } }, '5B.15: proveedores que no son una lista'); await malo({ proveedores: [{ proveedor_id: prov0.id, precio: 5 }] }, '5B.15: campo desconocido en un proveedor');
    await malo({ precio_base: -1 }, 'costo negativo'); await malo({ precio_base: 10.5 }, 'costo con decimales'); await malo({ precio_base: '10000' }, 'costo como texto'); await malo({ precio_base: 100000001 }, 'costo desmedido');
    await malo({ pct_ganancia: 1001 }, 'ganancia sobre 1000'); await malo({ pct_ganancia: -5 }, 'ganancia negativa'); await malo({ pct_ganancia: 10.123 }, 'ganancia con 3 decimales');
    await malo({ pct_iva: 101 }, 'IVA sobre 100'); await malo({ stock: -1 }, 'stock negativo'); await malo({ stock: 1.5 }, 'stock decimal'); await malo({ stock_minimo: -2 }, 'stock mínimo negativo');
    await malo({ precio_venta: 15000.5 }, 'precio de venta con decimales'); await malo({ precio_venta: 0 }, 'precio de venta en 0'); await malo({ precio_venta: '15000' }, 'precio de venta como texto');
    const bajoCosto = await P_(G2.jar, 'POST', '', { ...prodBase, precio_venta: 11000 });
    check('validación: un precio que no cubre el costo con IVA (10.000 + 19 % = 11.900) -> 400', bajoCosto.status === 400 && /11\.900/.test(bajoCosto.json?.error || ''), bajoCosto.json?.error);
    check('validación: campos desconocidos se rechazan', (await P_(G2.jar, 'POST', '', { ...prodBase, activo: false })).status === 400);
    const faltante = { ...prodBase }; delete faltante.stock;
    check('validación: faltar un campo obligatorio -> 400', (await P_(G2.jar, 'POST', '', faltante)).status === 400);
    const provId = prov0.id;
    await ngDb.query('UPDATE "Proveedor" SET "PrvAct" = false WHERE "PrvId" = $1', [provId]);
    const conInactivo = await P_(G2.jar, 'POST', '', { ...prodBase, nombre: 'Prueba Con Inactivo' });
    await ngDb.query('UPDATE "Proveedor" SET "PrvAct" = true WHERE "PrvId" = $1', [provId]);
    check('5B.12: un proveedor inactivo sí se puede elegir en el inventario (solo no recibe pedidos)', conInactivo.status === 201, conInactivo.json?.error);
    if (conInactivo.json?.id) {   // no debe contar en las pruebas de catálogo y alertas que siguen
      await ngDb.query('DELETE FROM "Abastecimiento" WHERE "AbaProId" = $1', [conInactivo.json.id]);
      await ngDb.query('DELETE FROM "Producto" WHERE "ProId" = $1', [conInactivo.json.id]);
    }

    const bajosAntes = (await pedir(G2.jar, '/api/dashboard')).json.kpis.bajoStock;
    const nuevoP = await P_(G2.jar, 'POST', '', prodBase);
    check('crear sin precio -> 201 con el SUGERIDO del servidor (10.000 × 1,30 × 1,19 = 15.470 -> al mil: 15.000)', nuevoP.status === 201 && nuevoP.json.precio_venta === 15000 && nuevoP.json.pct_ganancia === 30, nuevoP.json?.precio_venta);
    const pid = nuevoP.json?.id;
    check('un producto nuevo recibe la imagen de su categoría (por su dirección fija; para el catálogo, mientras no tenga foto)', nuevoP.json?.imagen_url === `/api/catalogo/categorias/${prodBase.categoria_id}/imagen`, nuevoP.json?.imagen_url);
    check('el producto nuevo aparece en el inventario y en el catálogo público como "pocas unidades"', (await P_(G2.jar, 'GET', '')).json.some(p => p.id === pid) && (await pedir(null, '/api/catalogo')).json.some(p => p.nombre === 'Prueba Helecho' && p.disponibilidad === 'pocas'));
    check('la alerta de stock bajo lo cuenta (+1)', (await pedir(G2.jar, '/api/dashboard')).json.kpis.bajoStock === bajosAntes + 1);
    check('queda registrado quién lo creó y la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'producto_creado' AND "AudEntId" = $1`, [pid])).rowCount === 1);

    // Alias y transporte: el precio sugerido se calcula sobre el costo total (unitario + transporte)
    const conTransp = await P_(G2.jar, 'POST', '', { ...prodBase, nombre: 'Prueba Transporte', alias: 'Prueba 1A', precio_base: 9000, costo_transporte: 1000 });
    check('alias y transporte: (9.000 + 1.000) × 1,30 × 1,19 = 15.470 -> sugerido 15.000', conTransp.status === 201 && conTransp.json.precio_venta === 15000 && conTransp.json.costo_transporte === 1000 && conTransp.json.alias === 'Prueba 1A', JSON.stringify(conTransp.json?.precio_venta));
    check('precio a mano: la ganancia se calcula sobre el costo total (18.000 / (10.000 × 1,19) = 51,26 %)', (await P_(G2.jar, 'PUT', `/${conTransp.json.id}`, { ...prodBase, nombre: 'Prueba Transporte', alias: 'Prueba 1A', precio_base: 9000, costo_transporte: 1000, precio_venta: 18000 })).json?.pct_ganancia === 51.26);
    check('transporte negativo -> 400; alias de 1 letra -> 400', (await P_(G2.jar, 'POST', '', { ...prodBase, costo_transporte: -5 })).status === 400 && (await P_(G2.jar, 'POST', '', { ...prodBase, alias: 'X' })).status === 400);
    await P_(G2.jar, 'PATCH', `/${conTransp.json.id}/activo`, { activo: false });
    check('nueva categoría Soportes con sus características (material, forma, medida, color)', (await pedir(E.jar, '/api/categorias')).json.some(c => c.nombre === 'Soportes' && c.caracteristicas.length === 4 && c.imagen_url));
    const edit = await P_(G2.jar, 'PUT', `/${pid}`, { ...prodBase, precio_base: 20000, stock: 50 });
    check('editar: el sugerido se recalcula (20.000 × 1,30 × 1,19 = 30.940 -> 31.000)', edit.status === 200 && edit.json.precio_venta === 31000 && edit.json.stock === 50);
    const aud = (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'producto_modificado' AND "AudEntId" = $1`, [pid])).rows;
    check('la auditoría guarda cada campo cambiado como [antes, después]', aud.length === 1 && JSON.parse(aud[0].detalle).precio_base[0] === 10000 && JSON.parse(aud[0].detalle).precio_base[1] === 20000 && JSON.parse(aud[0].detalle).stock[1] === 50);
    await P_(G2.jar, 'PUT', `/${pid}`, { ...prodBase, precio_base: 20000, stock: 50 });
    check('guardar sin cambios NO ensucia la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'producto_modificado' AND "AudEntId" = $1`, [pid])).rowCount === 1);
    check('la alerta baja cuando se repone el stock (stock 50 > mínimo 5)', (await pedir(G2.jar, '/api/dashboard')).json.kpis.bajoStock === bajosAntes);
    const aMano = await P_(G2.jar, 'PUT', `/${pid}`, { ...prodBase, precio_base: 20000, stock: 50, precio_venta: 36000 });
    check('precio elegido a mano: se respeta y la ganancia se recalcula (36.000 / (20.000 × 1,19) = 51,26 %)', aMano.status === 200 && aMano.json.precio_venta === 36000 && aMano.json.pct_ganancia === 51.26, `${aMano.json?.precio_venta} ${aMano.json?.pct_ganancia}`);
    const chico = await P_(G2.jar, 'PUT', `/${pid}`, { ...prodBase, precio_base: 5000, stock: 50 });
    check('menos de $10.000 se redondea a la centena (5.000 × 1,30 × 1,19 = 7.735 -> 7.700)', chico.status === 200 && chico.json.precio_venta === 7700);
    await P_(G2.jar, 'PUT', `/${pid}`, { ...prodBase, precio_base: 20000, stock: 50 });
    check('editar un producto que no existe -> 404', (await P_(G2.jar, 'PUT', '/999999', prodBase)).status === 404 && (await P_(G2.jar, 'PUT', '/abc', prodBase)).status === 404);

    const off = await P_(G2.jar, 'PATCH', `/${pid}/activo`, { activo: false });
    check('desactivar: deja de verse en el catálogo y en el inventario normal', off.status === 200 && off.json.activo === false
      && !(await pedir(null, '/api/catalogo')).json.some(p => p.nombre === 'Prueba Helecho') && !(await P_(G2.jar, 'GET', '')).json.some(p => p.id === pid));
    check('...pero quien edita lo ve con "mostrar inactivos"; quien consulta, no', (await P_(G2.jar, 'GET', '?inactivos=1')).json.some(p => p.id === pid && p.activo === false) && !(await P_(E.jar, 'GET', '?inactivos=1')).json.some(p => p.id === pid));
    check('activar de nuevo lo devuelve al catálogo', (await P_(G2.jar, 'PATCH', `/${pid}/activo`, { activo: true })).status === 200 && (await pedir(null, '/api/catalogo')).json.some(p => p.nombre === 'Prueba Helecho'));
    await P_(G2.jar, 'PATCH', `/${pid}/activo`, { activo: false });   // el producto de prueba no debe contar en lo que sigue
    check('activar sin indicar el estado -> 400', (await P_(G2.jar, 'PATCH', `/${pid}/activo`, {})).status === 400);
    check('la base rechaza un IVA o una ganancia fuera de rango aunque se salte la API',
      !(await comoApp(cfg.negocio, cfg.negocio.database, `INSERT INTO "Producto"("ProNom", "ProPreBas", "ProPreVen", "ProPctIva") VALUES ('x', 1, 1, 150)`)).ok
      && !(await comoApp(cfg.negocio, cfg.negocio.database, `INSERT INTO "Producto"("ProNom", "ProPreBas", "ProPreVen", "ProPctGan") VALUES ('x', 1, 1, 5000)`)).ok);
    const pf = await import(pathToFileURL(path.join(RAIZ, 'public/js/precios.js')).href), pb = require('../compartido/precios');
    let iguales = true; for (let i = 0; i < 500; i++) { const a = Math.floor(Math.random() * 5e6), g = Math.round(Math.random() * 100000) / 100, v = Math.round(Math.random() * 10000) / 100, pv = 1 + Math.floor(Math.random() * 5e7);
      if (pf.calcularPrecioVenta(a, g, v) !== pb.calcularPrecioVenta(a, g, v) || pf.precioSugerido(a, g, v) !== pb.precioSugerido(a, g, v) || pf.gananciaDesdePrecio(pv, a, v) !== pb.gananciaDesdePrecio(pv, a, v)) iguales = false; }
    check('las fórmulas del formulario (navegador) y del servidor dan siempre lo mismo (500 casos)', iguales);
    const R = pb.redondearPrecio;
    check('redondeo: 9.949 -> 9.900, 9.950 -> 10.000, 10.499 -> 10.000, 10.500 -> 11.000, 30 -> 100, 0 -> 0', R(9949) === 9900 && R(9950) === 10000 && R(10499) === 10000 && R(10500) === 11000 && R(30) === 100 && R(0) === 0);

    console.log('\n── Categorías y características (4C) ──');
    const C_ = (jar, metodo, ruta, body) => pedir(jar, `/api/categorias${ruta}`, { method: metodo, body });
    const catsE = await C_(E.jar, 'GET', '');
    const catPub = await pedir(null, '/api/catalogo/categorias');
    check('el catálogo público lista las categorías activas, incluida Canastas aunque aún no tenga productos', catPub.status === 200 && catPub.json.some(c => c.nombre === 'Canastas' && c.productos === 0 && c.imagen_url) && !catPub.json.some(c => 'id' in c));
    check('quien ve el inventario lista las categorías, incluida Canastas aunque no tenga productos', catsE.status === 200 && catsE.json.some(c => c.nombre === 'Canastas' && c.productos === 0 && c.caracteristicas.length === 6));
    check('empleado y proveedor NO crean categorías (403)', (await C_(E.jar, 'POST', '', { nombre: 'Prueba X' })).status === 403 && (await C_(P.jar, 'GET', '')).status === 403);
    const nc = await C_(G2.jar, 'POST', '', { nombre: 'Prueba Semillas', descripcion: 'Sobres de semillas' });
    check('el gerente crea una categoría -> 201 y queda en la auditoría', nc.status === 201 && nc.json.activo && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'categoria_creada' AND "AudEntId" = $1`, [nc.json.id])).rowCount === 1);
    check('no se repite el nombre de una categoría (409, sin importar mayúsculas)', (await C_(G2.jar, 'POST', '', { nombre: 'PRUEBA semillas' })).status === 409);
    check('característica de lista con una sola opción -> 400; tipo inválido -> 400', (await C_(G2.jar, 'POST', `/${nc.json.id}/caracteristicas`, { nombre: 'Prueba Color', tipo: 'opciones', opciones: ['Rojo'] })).status === 400
      && (await C_(G2.jar, 'POST', `/${nc.json.id}/caracteristicas`, { nombre: 'Prueba Raro', tipo: 'fecha' })).status === 400);
    const catProd = (await ngDb.query('SELECT "ProCatId" FROM "Producto" WHERE "ProId" = $1', [pid])).rows[0].categoria_id;
    const ka = await C_(G2.jar, 'POST', `/${catProd}/caracteristicas`, { nombre: 'Prueba Altura', tipo: 'numero', unidad: 'cm' });
    const kb = await C_(G2.jar, 'POST', `/${catProd}/caracteristicas`, { nombre: 'Prueba Luz', tipo: 'opciones', opciones: ['Sol', 'Sombra'], publico: false });
    const kAlt = ka.json?.caracteristicas.find(k => k.nombre === 'Prueba Altura'), kLuz = kb.json?.caracteristicas.find(k => k.nombre === 'Prueba Luz');
    check('agregar características (número con unidad y lista interna) -> 201', ka.status === 201 && kb.status === 201 && kAlt?.unidad === 'cm' && kLuz?.publico === false);
    const conCar = body => P_(G2.jar, 'PUT', `/${pid}`, { ...prodBase, precio_base: 20000, stock: 50, ...body });
    check('valor inválido en una característica -> 400 (opción que no existe, número negativo, característica de otra categoría)',
      (await conCar({ caracteristicas: { [kLuz.id]: 'Lluvia' } })).status === 400 && (await conCar({ caracteristicas: { [kAlt.id]: -3 } })).status === 400
      && (await conCar({ caracteristicas: { 999999: 'x' } })).status === 400);
    const gc = await conCar({ caracteristicas: { [kAlt.id]: 45.5, [kLuz.id]: 'Sombra' } });
    const leidas = (await P_(E.jar, 'GET', `/${pid}/caracteristicas`)).json;
    check('guardar el producto con sus características -> 200; se leen con su valor', gc.status === 200 && leidas.find(k => k.id === kAlt.id)?.valor === '45.5' && leidas.find(k => k.id === kLuz.id)?.valor === 'Sombra', JSON.stringify(leidas));
    check('la auditoría del producto registra las características [antes, después]', (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'producto_modificado' AND "AudEntId" = $1 ORDER BY "AudId" DESC LIMIT 1`, [pid])).rows[0]?.detalle.includes('"Prueba Altura":[null,"45.5"]'));
    check('no se cambia el tipo de una característica con valores (409) ni se quita una opción en uso (409)',
      (await C_(G2.jar, 'PUT', `/caracteristicas/${kAlt.id}`, { tipo: 'texto' })).status === 409 && (await C_(G2.jar, 'PUT', `/caracteristicas/${kLuz.id}`, { opciones: ['Sol', 'Media sombra'] })).status === 409);
    await P_(G2.jar, 'PATCH', `/${pid}/activo`, { activo: true });
    const pubCar = (await pedir(null, `/api/catalogo/${pid}`)).json?.caracteristicas || [];
    check('el catálogo público muestra solo las características públicas', pubCar.some(k => k.nombre === 'Prueba Altura') && !pubCar.some(k => k.nombre === 'Prueba Luz'));
    await P_(G2.jar, 'PATCH', `/${pid}/activo`, { activo: false });
    check('quitar el valor (vacío) lo borra', (await conCar({ caracteristicas: { [kAlt.id]: null } })).status === 200 && !(await P_(G2.jar, 'GET', `/${pid}/caracteristicas`)).json.some(k => k.id === kAlt.id));
    const catCanastas = catsE.json.find(c => c.nombre === 'Canastas');
    check('no se desactiva una categoría con productos o proveedores activos (409)', (await C_(G2.jar, 'PUT', `/${catProd}`, { activo: false })).status === 409);
    check('desactivar una categoría vacía -> 200; ya no sale en la lista normal', (await C_(G2.jar, 'PUT', `/${nc.json.id}`, { activo: false })).json?.activo === false
      && !(await C_(G2.jar, 'GET', '')).json.some(c => c.id === nc.json.id) && (await C_(G2.jar, 'GET', '?todas=1')).json.some(c => c.id === nc.json.id));
    check('no se crea un producto en una categoría inactiva (400)', (await P_(G2.jar, 'POST', '', { ...prodBase, nombre: 'Prueba Inactiva', categoria_id: nc.json.id })).status === 400 && !!catCanastas);
    console.log('\n── Código del navegador ──');
    // Revisa la sintaxis de cada archivo de public/js COMO MÓDULO (así lo carga el navegador). node --check a secas no lo detecta.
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
    check('todos los archivos del navegador tienen sintaxis válida como módulo', !conError.length, conError.join(' | '));
    const scriptsMal = archivosJs(path.join(RAIZ, 'scripts')).map(s => [s, spawnSync(process.execPath, ['--check', s], { encoding: 'utf8' })]).filter(([, r]) => r.status !== 0).map(([s]) => path.relative(RAIZ, s));
    check('todos los scripts de mantenimiento tienen sintaxis válida', !scriptsMal.length, scriptsMal.join(' | '));
    // Las revisiones de arriba bloquean el proceso varios segundos: el servidor alcanza a cerrar las conexiones inactivas.
    // Una pausa corta deja que se registren como cerradas, para no reutilizar una ya cortada (ECONNRESET en equipos lentos).
    await sleep(200);
    console.log('\n── Fuerza bruta (límite guardado en la base de datos) ──');
    await pedir(A.jar, '/api/admin/usuarios', { method: 'POST', body: { email: emailBloqueo, rol: 'proveedor', nombre: 'Bloqueo', apellidos: 'Prueba' } });
    const codigos = []; for (let i = 0; i < 6; i++) codigos.push((await entrar(emailBloqueo, 'mala-clave')).status);
    check('el 6.º intento fallido queda bloqueado (429)', codigos.join() === '401,401,401,401,401,429', codigos.join());
    check('el bloqueo queda registrado en la base de datos', (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'bloqueo' AND lower("BitSegEmaInt") = $1`, [emailBloqueo])).rowCount >= 1);
    {   // 5A.6: desbloqueo por el administrador (sin esperar los 15 minutos y sin borrar el historial)
      const cuentaB = async () => (await pedir(A.jar, '/api/admin/usuarios')).json.find(u => u.email === emailBloqueo);
      const ub = await cuentaB(), hasta = ub && new Date(ub.bloqueadaHasta).getTime();
      check('la lista de usuarios muestra la cuenta bloqueada y hasta cuándo (~15 min)', hasta > Date.now() + 14 * 60e3 && hasta <= Date.now() + 15 * 60e3 + 5e3, ub?.bloqueadaHasta);
      check('las cuentas sin fallos no aparecen bloqueadas', (await pedir(A.jar, '/api/admin/usuarios')).json.filter(u => u.bloqueadaHasta).length === 1);
      check('el gerente NO desbloquea (403)', (await pedir(G2.jar, `/api/admin/usuarios/${ub.id}/desbloquear`, { method: 'POST' })).status === 403);
      const fallosAntes = (await idDb.query(`SELECT count(*)::int n FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'login_fallido' AND lower("BitSegEmaInt") = $1`, [emailBloqueo])).rows[0].n;
      const des = await pedir(A.jar, `/api/admin/usuarios/${ub.id}/desbloquear`, { method: 'POST' });
      check('el administrador desbloquea -> 200 y la cuenta ya no figura bloqueada', des.status === 200 && !(await cuentaB()).bloqueadaHasta, JSON.stringify(des.json));
      check('desbloquear una cuenta que no está bloqueada -> 409', (await pedir(A.jar, `/api/admin/usuarios/${ub.id}/desbloquear`, { method: 'POST' })).status === 409);
      check('...después del desbloqueo vuelve a poder intentar (401, no 429)', (await entrar(emailBloqueo, 'mala-clave')).status === 401);
      check('el desbloqueo no borra los fallos y queda en la bitácora con quién lo hizo',
        (await idDb.query(`SELECT count(*)::int n FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'login_fallido' AND lower("BitSegEmaInt") = $1`, [emailBloqueo])).rows[0].n === fallosAntes + 1
        && (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'desbloqueo' AND lower("BitSegEmaInt") = $1 AND "BitSegActCueId" IS NOT NULL`, [emailBloqueo])).rowCount === 1);
      check('...y en la auditoría del negocio', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'cuenta_desbloqueada' AND "AudDet" = $1`, [emailBloqueo])).rowCount === 1);
      for (let i = 0; i < 4; i++) await entrar(emailBloqueo, 'mala-clave');
      check('tras el desbloqueo, 5 fallos nuevos lo bloquean otra vez', (await entrar(emailBloqueo, 'mala-clave')).status === 429);
      check('desbloquear un id inválido -> 400 / inexistente -> 404',
        (await pedir(A.jar, '/api/admin/usuarios/no-es-id/desbloquear', { method: 'POST' })).status === 400
        && (await pedir(A.jar, '/api/admin/usuarios/00000000-0000-4000-8000-000000000000/desbloquear', { method: 'POST' })).status === 404);
    }
    {   // 5A.6: correo de avisos desde Parámetros (en pruebas nunca está configurado: no se envía nada real)
      const c = await pedir(A.jar, '/api/admin/correo');
      check('el administrador ve el estado del correo, nunca la clave', c.status === 200 && c.json.configurado === false && !('clave' in c.json) && !JSON.stringify(c.json).includes('SMTP_CLAVE'), JSON.stringify(c.json));
      check('el gerente NO ve ni prueba el correo (403)', (await pedir(G2.jar, '/api/admin/correo')).status === 403 && (await pedir(G2.jar, '/api/admin/correo/prueba', { method: 'POST', body: {} })).status === 403);
      check('prueba con destino inválido -> 400', (await pedir(A.jar, '/api/admin/correo/prueba', { method: 'POST', body: { para: 'no-es-correo' } })).status === 400);
      const p = await pedir(A.jar, '/api/admin/correo/prueba', { method: 'POST', body: {} });
      check('prueba sin configurar: explica qué falta en el .env', p.status === 200 && p.json.estado === 'no_configurado' && /SMTP_HOST/.test(p.json.mensaje) && p.json.para === 'admin@vivero.com', JSON.stringify(p.json));
      check('una segunda prueba enseguida -> 429 (evita envíos repetidos)', (await pedir(A.jar, '/api/admin/correo/prueba', { method: 'POST', body: {} })).status === 429);
      check('la prueba queda en la bitácora de seguridad', (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'correo_prueba' AND "BitSegDet" = 'no_configurado'`)).rowCount >= 1);
      {   // 5A.6: diseño de los correos (HTML con logo + texto plano), sin enviar nada
        const modCorreo = require('../compartido/correo'), original = modCorreo.enviarCorreo, origConf = modCorreo.configurado, enviados = [];
        modCorreo.enviarCorreo = async m => { enviados.push(m); return { estado: 'enviado' }; };
        modCorreo.configurado = () => true;
        const appPort = process.env.APP_PORT; process.env.APP_PORT = String(NG_PORT);   // el nombre y el logo los pide al negocio de las pruebas
        for (const m of ['avisos', 'marca']) delete require.cache[require.resolve(`../identidad/lib/${m}`)];
        const av = require('../identidad/lib/avisos');
        try {
          await av.claveTemporal('a<b>@x.co', 'Clave"<i>', true); await av.claveCambiada('persona@x.co'); await av.prueba('persona@x.co');
        } finally {
          modCorreo.enviarCorreo = original; modCorreo.configurado = origConf;
          if (appPort === undefined) delete process.env.APP_PORT; else process.env.APP_PORT = appPort;
          for (const m of ['avisos', 'marca']) delete require.cache[require.resolve(`../identidad/lib/${m}`)];
        }
        check('los 3 avisos salen en HTML y en texto plano, con el logo dentro del correo', enviados.length === 3
          && enviados.every(m => m.html.includes('cid:logo@empresa') && m.enLinea?.[0]?.contenido?.length > 1000 && m.texto.length > 100));
        // 5B.1: el nombre de la empresa sale de Parámetros (no de una variable ni del código)
        const nombreEmp = (await ngDb.query(`SELECT "ParVal" AS v FROM "Parametro" WHERE "ParCla" = 'empresa.nombre'`)).rows[0].v;
        check('el asunto, el encabezado y el pie llevan el nombre de la empresa de Parámetros', !!nombreEmp
          && enviados.every(m => m.asunto.startsWith(`${nombreEmp}:`) && m.texto.includes(`© ${new Date().getFullYear()} ${nombreEmp}`)), enviados[0]?.asunto);
        check('todos dicen que es automático y que no se responda (en HTML y en texto)', enviados.every(m => /no lo respondas/.test(m.html) && /no lo respondas/.test(m.texto)));
        check('los avisos no nombran un tipo de negocio fijo («del vivero»): solo «el administrador»',
          enviados.every(m => !/del vivero|el vivero/i.test(m.texto + m.html)) && !/el vivero/i.test(fs.readFileSync(path.join(RAIZ, 'public/js/pages/usuarios.js'), 'utf8')));
        check('el enlace «Si el botón no funciona» solo va en los correos que tienen botón',
          enviados[0].html.includes('Si el botón no funciona') && !enviados[2].html.includes('Si el botón no funciona'));
        check('los datos variables se escapan en el HTML (sin etiquetas inyectadas)', !enviados[0].html.includes('<b>@x.co') && !enviados[0].html.includes('<i>') && enviados[0].html.includes('Clave&quot;&lt;i&gt;'));
        const mime = modCorreo.armarMensaje({ remitente: 'V <v@x.co>', deCorreo: 'v@x.co', para: 'a@x.co', asunto: 'Prueba ñ', texto: enviados[1].texto, html: enviados[1].html, enLinea: enviados[1].enLinea });
        check('el mensaje MIME: related > alternative (texto + HTML) + logo, marcado como automático',
          /multipart\/related[\s\S]*multipart\/alternative[\s\S]*text\/plain[\s\S]*text\/html[\s\S]*image\/png/.test(mime) && /Content-ID: <logo@empresa>/.test(mime)
          && /^Auto-Submitted: auto-generated$/m.test(mime) && !/^\./m.test(mime) && mime.split('\r\n').every(l => l.length <= 998));
      }
      const { explicar } = require('../compartido/correo');
      check('los errores del servidor de correo se explican en palabras sencillas',
        /contraseña de aplicación/.test(explicar({ estado: 'fallo', detalle: 'SMTP respondió 535-5.7.8 Username and Password not accepted' }))
        && /smtp\.gmail\.com/.test(explicar({ estado: 'fallo', detalle: 'getaddrinfo ENOTFOUND smtp.gmal.com' }))
        && /no respondió/.test(explicar({ estado: 'fallo', detalle: 'tiempo de espera agotado' })));
    }
    check('Origin ajeno en un POST -> 403 (anti-CSRF)', (await pedir(null, '/api/auth/login', { method: 'POST', body: { email: 'x@y.co', password: 'z' }, headers: { Origin: 'http://sitio-malo.example' } })).status === 403);
    check('Origin propio -> permitido', (await pedir(null, '/api/auth/login', { method: 'POST', body: { email: 'x@y.co', password: 'z' }, headers: { Origin: NG } })).status === 401);

    console.log('\n── Público, front y cabeceras ──');
    const cat = await pedir(null, '/api/catalogo');
    check('catálogo público sin sesión (100 productos)', cat.status === 200 && cat.json.length === 100);
    const claves = Object.keys(cat.json[0]);
    check('catálogo NO expone proveedor, stock ni costos', !['proveedor', 'proveedor_id', 'stock', 'stock_minimo', 'precio_base'].some(k => claves.includes(k)), claves.join(','));
    check('apellido compuesto "De la Cruz Rojas" -> "De la Cruz"', primerApellido('De la Cruz Rojas') === 'De la Cruz');
    const raiz = await fetch(`${NG}/`), login = await fetch(`${NG}/login.html`);
    check('sirve catálogo (/) y /login.html con cabeceras de seguridad', raiz.status === 200 && login.status === 200 && raiz.headers.get('x-frame-options') === 'DENY');
    check('ruta de API inexistente da 404', (await pedir(null, '/api/nada')).status === 404);

    console.log('\n── Teléfonos y WhatsApp de proveedores ──');
    const n = v => { const r = normalizar(v); return r.ok ? r.e164 : null; };
    check('celular sin indicativo (3101234567) -> +573101234567', n('3101234567') === '+573101234567');
    check('con espacios, guiones o paréntesis -> mismo resultado', ['310 123 4567', '(310) 123-4567', '310-123-4567', '+57 310 123 4567', '573101234567', '0057 310 123 4567'].every(v => n(v) === '+573101234567'));
    check('prefijo incorrecto: "+" sin el 57 (+3101234567) -> se corrige', n('+3101234567') === '+573101234567');
    check('prefijo incorrecto: 57 repetido (+57 57 310…) -> se corrige', n('+57 57 310 123 4567') === '+573101234567');
    check('un fijo (601…) se normaliza pero NO recibe WhatsApp', n('6011234567') === '+576011234567' && !puedeWhatsapp('+576011234567') && puedeWhatsapp('+573101234567'));
    check('número extranjero válido se respeta (+1 555…)', n('+1 555 123 4567') === '+15551234567');
    check('7 dígitos, texto o número corto NO se aceptan (no se inventa nada)', !normalizar('1234567').ok && !normalizar('abc').ok && !normalizar('+57 12').ok);
    check('5B.11: un número largo no se acepta: +57 lleva 10 dígitos; otro país, su indicativo y hasta 10', !normalizar('+57 310 123 45678').ok && /10 dígitos/.test(normalizar('+57 310 123 45678').motivo)
      && !normalizar('+1 555 123 4567 999').ok && n('+44 20 7946 0958') === '+442079460958' && n('+57 601 123 4567') === '+576011234567');
    check('vacío es válido y queda sin teléfono', normalizar('').ok && normalizar('   ').e164 === null && normalizar(null).e164 === null);
    const provs = (await pedir(G2.jar, '/api/proveedores')).json;
    check('los 20 proveedores quedan con teléfono internacional', provs.length === 20 && provs.every(p => /^\+57[36][0-9]{9}$/.test(p.telefono)), provs.find(p => !/^\+57/.test(p.telefono))?.telefono);
    check('...y todos tienen WhatsApp (son celulares), igual al teléfono', provs.every(p => p.whatsapp === p.telefono));
    const insApp = sql => comoApp(cfg.negocio, cfg.negocio.database, sql);
    check('la base rechaza un teléfono sin indicativo en un registro nuevo', !(await insApp(`INSERT INTO "Proveedor"("PrvNom", "PrvTel") VALUES ('Prueba', '3101234567')`)).ok);
    check('la base rechaza un WhatsApp sin formato internacional', !(await insApp(`INSERT INTO "Proveedor"("PrvNom", "PrvWha") VALUES ('Prueba', '3101234567')`)).ok);
    const ui = await import(pathToFileURL(path.join(RAIZ, 'public/js/ui.js')).href);
    check('el enlace de WhatsApp usa solo dígitos (wa.me no admite el "+")', ui.urlWhatsapp('+573101234567', 'Hola mundo') === 'https://wa.me/573101234567?text=Hola%20mundo');
    check('el teléfono se muestra legible (+57 310 123 4567)', ui.fmtTel('+573101234567') === '+57 310 123 4567' && ui.fmtTel('+15551234567') === '+15551234567');

    console.log('\n── Mi perfil ──');
    const mi = (await pedir(G2.jar, '/api/me')).json;
    check('/api/me incluye teléfono y foto (vacíos al inicio)', mi.telefono === '' && mi.fotoUrl === null);
    const tel = await pedir(G2.jar, '/api/me', { method: 'PATCH', body: { telefono: '+57 300 123 4567' } });
    check('actualizar el teléfono propio -> 200 (se guarda en formato internacional)', tel.status === 200 && tel.json.telefono === '+573001234567', tel.json?.telefono);
    check('intentar cambiar el rol desde el perfil -> 400', (await pedir(G2.jar, '/api/me', { method: 'PATCH', body: { rol: 'administrador' } })).status === 400);
    check('intentar cambiar el correo desde el perfil -> 400', (await pedir(G2.jar, '/api/me', { method: 'PATCH', body: { email: 'otro@x.co' } })).status === 400);
    check('teléfono inválido -> 400', (await pedir(G2.jar, '/api/me', { method: 'PATCH', body: { telefono: 'abc' } })).status === 400);
    check('nombre vacío -> 400', (await pedir(G2.jar, '/api/me', { method: 'PATCH', body: { nombre: '   ' } })).status === 400);
    check('sin cambios -> 400', (await pedir(G2.jar, '/api/me', { method: 'PATCH', body: {} })).status === 400);
    check('sin sesión no se edita el perfil (401)', (await pedir(null, '/api/me', { method: 'PATCH', body: { telefono: '3001234567' } })).status === 401);
    await pedir(G2.jar, '/api/me', { method: 'PATCH', body: { telefono: '' } });

    console.log('\n── Foto de perfil y archivos ──');
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const gId = (await pedir(G2.jar, '/api/me')).json.id;
    const up = await pedir(G2.jar, '/api/me/foto', { method: 'PUT', raw: PNG, tipo: 'image/png' });
    check('subir una foto PNG válida -> 200 con su URL', up.status === 200 && /^\/api\/archivos\/[0-9a-f-]{36}$/.test(up.json?.fotoUrl || ''), up.json?.fotoUrl);
    const bajar = (jar, url) => fetch(NG + url, { headers: jar ? { Cookie: jar.header } : {} });
    const f1 = await bajar(G2.jar, up.json.fotoUrl);
    check('el dueño descarga su foto con tipo y cabeceras de seguridad', f1.status === 200 && f1.headers.get('content-type') === 'image/png'
      && f1.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(f1.headers.get('content-security-policy') || '') && Buffer.from(await f1.arrayBuffer()).equals(PNG));
    check('otro empleado NO ve la foto (403)', (await bajar(E.jar, up.json.fotoUrl)).status === 403);
    check('quien administra usuarios sí la ve (200)', (await bajar(A.jar, up.json.fotoUrl)).status === 200);
    check('sin sesión no se descarga (401)', (await bajar(null, up.json.fotoUrl)).status === 401);
    check('un id que no es UUID -> 404 (no hay rutas por nombre de archivo)', (await bajar(G2.jar, '/api/archivos/..%2F..%2F.env')).status === 404);
    const reg = (await ngDb.query('SELECT * FROM "Archivo" WHERE "ArcId" = $1', [up.json.fotoUrl.split('/').pop()])).rows[0];
    const enDisco = path.join(ALMACEN, reg.ruta);
    check('queda registrada con huella SHA-256, en la carpeta del usuario y con nombre ordenado', reg.sha256.length === 64 && new RegExp(`^usuarios/miguel-angel-ray-soto_${gId.replace(/-/g, '').slice(0, 8)}/foto_`).test(reg.ruta) && /foto_\d{8}-\d{6}_[0-9a-f]{8}\.png$/.test(reg.ruta), reg.ruta);
    check('el archivo existe en disco y su huella coincide con la registrada', fs.existsSync(enDisco) && crypto.createHash('sha256').update(fs.readFileSync(enDisco)).digest('hex') === reg.sha256);
    const up2 = await pedir(G2.jar, '/api/me/foto', { method: 'PUT', raw: PNG, tipo: 'image/png' });
    check('subir otra foto reemplaza a la anterior (la vieja deja de servirse)', up2.status === 200 && up2.json.fotoUrl !== up.json.fotoUrl && (await bajar(G2.jar, up.json.fotoUrl)).status === 404 && (await bajar(G2.jar, up2.json.fotoUrl)).status === 200);
    const regViejo = (await ngDb.query('SELECT "ArcEliEn", "ArcBorEn" FROM "Archivo" WHERE "ArcId" = $1', [reg.id])).rows[0];
    check('...y la foto anterior se BORRA del disco (no quedan copias); su registro queda como historial', !!regViejo.eliminado_en && !!regViejo.borrado_en && !fs.existsSync(enDisco));
    check('foto con bytes que no son imagen -> 400', (await pedir(G2.jar, '/api/me/foto', { method: 'PUT', raw: Buffer.from('<html><script>alert(1)</script></html>'), tipo: 'image/png' })).status === 400);
    check('PNG declarado como JPEG -> 400 (no se confía en lo que diga el navegador)', (await pedir(G2.jar, '/api/me/foto', { method: 'PUT', raw: PNG, tipo: 'image/jpeg' })).status === 400);
    check('SVG (puede llevar código) -> 415', (await pedir(G2.jar, '/api/me/foto', { method: 'PUT', raw: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), tipo: 'image/svg+xml' })).status === 415);
    check('foto de más de 600 KB -> 413', (await pedir(G2.jar, '/api/me/foto', { method: 'PUT', raw: Buffer.concat([PNG, Buffer.alloc(700 * 1024)]), tipo: 'image/png' })).status === 413);
    check('sin sesión no se sube foto (401)', (await pedir(null, '/api/me/foto', { method: 'PUT', raw: PNG, tipo: 'image/png' })).status === 401);
    const quitar = await pedir(G2.jar, '/api/me/foto', { method: 'DELETE' });
    check('quitar la foto -> el perfil queda sin foto y el archivo deja de servirse', quitar.status === 200 && quitar.json.fotoUrl === null && (await bajar(G2.jar, up2.json.fotoUrl)).status === 404);
    const lista2 = await pedir(A.jar, '/api/admin/usuarios');
    check('la lista de usuarios del administrador incluye fotoUrl', lista2.json.every(u => 'fotoUrl' in u));

    console.log('\n── Fotos de producto ──');
    // WebP armados a mano: uno real de 1×1 y variantes con metadatos (GPS), animación o medidas falsas
    const almacen = require('../src/almacen');
    const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
    const trozo = (id, d) => Buffer.concat([Buffer.from(id, 'ascii'), u32(d.length), d, Buffer.alloc(d.length & 1)]);
    const riff = (...t) => { const c = Buffer.concat(t); return Buffer.concat([Buffer.from('RIFF'), u32(c.length + 4), Buffer.from('WEBP'), c]); };
    const vp8x = (flags, w, h) => { const d = Buffer.alloc(10); d[0] = flags; d.writeUIntLE(w - 1, 4, 3); d.writeUIntLE(h - 1, 7, 3); return trozo('VP8X', d); };
    const WEBP = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64'), VP8L = WEBP.subarray(12);
    const CON_GPS = riff(vp8x(0x0c, 1, 1), VP8L, trozo('EXIF', Buffer.from('GPS 4.6097,-74.0817 iPhone 15')), trozo('XMP ', Buffer.from('<x:xmpmeta>secreto</x:xmpmeta>')));
    const urlFotos = `/api/productos/${pid}/fotos`;
    const subir = (jar, mini, grande, cab = { 'X-Mini-Bytes': String(mini.length) }, tipo = 'image/webp') =>
      pedir(jar, urlFotos, { method: 'POST', raw: Buffer.concat([mini, grande]), tipo, headers: cab });
    const F_ = (jar, metodo, ruta = '') => pedir(jar, urlFotos + ruta, { method: metodo });
    const Pnuevo = await entrar('proveedor@vivero.com');
    check('sin sesión no se suben fotos (401)', (await subir(null, WEBP, WEBP)).status === 401);
    check('empleado (solo consulta) y proveedor NO suben fotos (403)', (await subir(E.jar, WEBP, WEBP)).status === 403 && (await subir(Pnuevo.jar, WEBP, WEBP)).status === 403);
    check('fotos de un producto que no existe -> 404', (await pedir(G2.jar, '/api/productos/999999/fotos', { method: 'POST', raw: Buffer.concat([WEBP, WEBP]), tipo: 'image/webp', headers: { 'X-Mini-Bytes': String(WEBP.length) } })).status === 404);
    check('solo se acepta WebP: un PNG -> 415', (await subir(G2.jar, PNG, PNG, { 'X-Mini-Bytes': String(PNG.length) }, 'image/png')).status === 415);
    check('bytes PNG declarados como WebP -> 400', (await subir(G2.jar, PNG, PNG, { 'X-Mini-Bytes': String(PNG.length) })).status === 400);
    check('sin indicar dónde termina la miniatura -> 400', (await subir(G2.jar, WEBP, WEBP, {})).status === 400);
    check('WebP animado -> 400', (await subir(G2.jar, WEBP, riff(vp8x(0x02, 1, 1), trozo('ANIM', Buffer.alloc(6)), VP8L))).status === 400);
    check('WebP recortado (tamaño declarado falso) -> 400', (await subir(G2.jar, WEBP, WEBP.subarray(0, WEBP.length - 2))).status === 400);
    check('foto grande de más de 1200 px -> 400', (await subir(G2.jar, WEBP, riff(vp8x(0, 2000, 900), VP8L))).status === 400);
    check('miniatura de más de 400 px -> 400', (await subir(G2.jar, riff(vp8x(0, 500, 500), VP8L), WEBP)).status === 400);
    check('miniatura de más de 80 KB -> 413', (await subir(G2.jar, Buffer.alloc(81 * 1024), WEBP)).status === 413);
    check('envío de más de 480 KB -> 413', (await subir(G2.jar, WEBP, Buffer.alloc(500 * 1024))).status === 413);
    check('ningún intento fallido dejó registros', (await ngDb.query('SELECT count(*)::int n FROM "ProductoFoto" WHERE "ProFotProId" = $1', [pid])).rows[0].n === 0);

    const s1 = await subir(G2.jar, CON_GPS, CON_GPS);
    check('subir una foto válida -> 201; la primera queda como principal', s1.status === 201 && s1.json.length === 1 && s1.json[0].principal === true && s1.json[0].ancho === 1, JSON.stringify(s1.json));
    const fA = s1.json[0], idsF1 = { grande: fA.grandeUrl.split('/').pop(), mini: fA.miniUrl.split('/').pop() };
    const regs = (await ngDb.query('SELECT * FROM "Archivo" WHERE "ArcId" IN ($1, $2)', [idsF1.grande, idsF1.mini])).rows;
    const catSlug = almacen.slug((await ngDb.query('SELECT c."CatNom" FROM "Producto" p JOIN "Categoria" c ON c."CatId" = p."ProCatId" WHERE p."ProId" = $1', [pid])).rows[0].nombre);
    const reGrande = new RegExp(`^imagenes/${catSlug}/${pid}/producto_\\d{8}-\\d{6}_[0-9a-f]{8}_grande\\.webp$`);
    const rg = regs.find(a => a.id === idsF1.grande), rm = regs.find(a => a.id === idsF1.mini);
    check('se guarda en imagenes/{categoría}/{producto}/ con nombre ordenado; grande y miniatura comparten nombre', reGrande.test(rg.ruta) && rm.ruta === rg.ruta.replace('_grande', '_mini'), rg.ruta);
    const enDiscoF = fs.readFileSync(almacen.rutaAbs(rg.ruta, ALMACEN));
    check('el archivo guardado NO lleva EXIF ni XMP (ubicación GPS, teléfono)', !enDiscoF.includes('GPS') && !enDiscoF.includes('xmpmeta') && (enDiscoF[20] & 0x0c) === 0 && enDiscoF.length < CON_GPS.length);
    check('...y sigue siendo un WebP válido, con huella SHA-256 de lo guardado', !!almacen.limpiarWebp(enDiscoF) && rg.sha256 === almacen.sha256(enDiscoF) && rg.tipo === 'foto_producto');
    const audF = (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'foto_producto_agregada' AND "AudEntId" = $1`, [String(pid)])).rows;
    check('la auditoría registra la foto y los metadatos quitados', audF.length === 1 && JSON.stringify(JSON.parse(audF[0].detalle).metadatos_quitados) === '["EXIF","XMP"]', audF[0]?.detalle);

    const s2 = await subir(G2.jar, WEBP, WEBP);
    check('una segunda foto NO quita la principal', s2.status === 201 && s2.json.length === 2 && s2.json[0].id === fA.id && !s2.json[1].principal);
    const fB = s2.json[1];
    check('empleado ve la lista de fotos y las descarga; el proveedor no (403)', (await F_(E.jar, 'GET')).json?.length === 2 && (await bajar(E.jar, fA.miniUrl)).status === 200 && (await bajar(Pnuevo.jar, fA.miniUrl)).status === 403);
    check('el inventario trae la miniatura principal de cada producto', (await P_(G2.jar, 'GET', '?inactivos=1')).json.find(p => p.id === pid)?.foto_mini_url === fA.miniUrl);
    const pub = id => bajar(null, `/api/catalogo/imagenes/${id}`);
    check('producto inactivo: sus fotos NO salen en el catálogo público (404)', (await pub(idsF1.mini)).status === 404);
    check('producto inactivo: su detalle público tampoco (404)', (await pedir(null, `/api/catalogo/${pid}`)).status === 404);
    await P_(G2.jar, 'PATCH', `/${pid}/activo`, { activo: true });
    const rp = await pub(idsF1.mini);
    check('producto activo: la foto sale pública como WebP, con caché y cabeceras de seguridad', rp.status === 200 && rp.headers.get('content-type') === 'image/webp' && /public/.test(rp.headers.get('cache-control')) && /sandbox/.test(rp.headers.get('content-security-policy') || ''));
    const enCat = () => pedir(null, '/api/catalogo').then(r => r.json.find(p => p.id === pid));
    check('el catálogo trae la foto principal (miniatura y grande)', (await enCat())?.foto_mini === `/api/catalogo/imagenes/${idsF1.mini}` && (await enCat()).foto_grande === `/api/catalogo/imagenes/${idsF1.grande}`);
    const det = await pedir(null, `/api/catalogo/${pid}`);
    check('detalle público: las fotos ya no traen créditos (5A.3)', det.json?.fotos?.length > 0 && det.json.fotos.every(f => !('credito' in f) && !('credito_url' in f)));
    check('la base ya no guarda créditos de fotos', (await ngDb.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'ProductoFoto' AND column_name IN ('ProFotCre', 'ProFotCreUrl')`)).rowCount === 0);
    check('detalle público: trae descripción y galería (la principal primero)', det.status === 200 && det.json.descripcion === 'Planta de sombra' && det.json.fotos.length === 2
      && det.json.fotos[0].grande === `/api/catalogo/imagenes/${idsF1.grande}` && (await bajar(null, det.json.fotos[1].mini)).status === 200, JSON.stringify(det.json?.fotos));
    check('detalle público: NO expone costo, margen, proveedor ni unidades exactas', !['precio_base', 'pct_ganancia', 'proveedor', 'proveedor_id', 'stock', 'stock_minimo'].some(k => k in (det.json || {})));
    const sinFotoId = (await pedir(null, '/api/catalogo')).json.find(p => !p.foto_mini).id;
    check('detalle público de un producto SIN fotos: galería vacía (se usa la imagen de su categoría)', (await pedir(null, `/api/catalogo/${sinFotoId}`)).json?.fotos?.length === 0);
    check('detalle público de un producto que no existe o con id inválido -> 404', (await pedir(null, '/api/catalogo/999999')).status === 404 && (await pedir(null, '/api/catalogo/abc')).status === 404);
    check('los productos sin fotos siguen con foto_mini en null (usan la imagen de su categoría)', (await pedir(null, '/api/catalogo')).json.some(p => p.foto_mini === null));
    const fp = await pedir(G2.jar, '/api/me/foto', { method: 'PUT', raw: PNG, tipo: 'image/png' });
    check('una foto de PERFIL nunca sale por la ruta pública (404)', fp.status === 200 && (await pub(fp.json.fotoUrl.split('/').pop())).status === 404);
    await pedir(G2.jar, '/api/me/foto', { method: 'DELETE' });
    check('ruta pública con id que no es UUID -> 404', (await bajar(null, '/api/catalogo/imagenes/..%2F..%2F.env')).status === 404);

    check('empleado NO cambia la principal ni quita fotos (403)', (await F_(E.jar, 'PATCH', `/${fB.id}/principal`)).status === 403 && (await F_(E.jar, 'DELETE', `/${fB.id}`)).status === 403);
    check('foto que no es de ese producto o id inválido -> 404', (await pedir(G2.jar, `/api/productos/1/fotos/${fB.id}/principal`, { method: 'PATCH' })).status === 404 && (await F_(G2.jar, 'PATCH', '/abc/principal')).status === 404);
    const pr = await F_(G2.jar, 'PATCH', `/${fB.id}/principal`);
    check('elegir otra principal: queda una sola y el catálogo la usa', pr.status === 200 && pr.json[0].id === fB.id && pr.json.filter(f => f.principal).length === 1 && (await enCat()).foto_mini === fB.miniUrl.replace('/api/archivos/', '/api/catalogo/imagenes/'));
    check('la base no permite dos fotos principales aunque se salte la API', !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "ProductoFoto" SET "ProFotPri" = true WHERE "ProFotProId" = ${pid}`)).ok);
    check('la app no puede borrar fotos ni cambiar a qué archivo apuntan', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "ProductoFoto"')).ok && !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "ProductoFoto" SET "ProFotGraId" = "ProFotMinId" WHERE "ProFotProId" = ${pid}`)).ok);

    for (let i = 0; i < 4; i++) await subir(G2.jar, WEBP, WEBP);
    const carpeta = path.dirname(almacen.rutaAbs(rg.ruta, ALMACEN)), nArchivos = fs.readdirSync(carpeta).length;
    const septima = await subir(G2.jar, WEBP, WEBP);
    check('máximo 6 fotos por producto: la séptima -> 409 sin dejar archivos sueltos', septima.status === 409 && (await F_(G2.jar, 'GET')).json.length === 6 && fs.readdirSync(carpeta).length === nArchivos, `${septima.status} ${nArchivos}`);
    const q = await F_(G2.jar, 'DELETE', `/${fB.id}`);
    check('quitar la principal: la más antigua de las que quedan pasa a ser la principal', q.status === 200 && q.json.length === 5 && q.json[0].id === fA.id && q.json[0].principal);
    check('la foto quitada deja de servirse (pública e interna)...', (await pub(fB.miniUrl.split('/').pop())).status === 404 && (await bajar(G2.jar, fB.grandeUrl)).status === 404);
    const marcados = (await ngDb.query('SELECT a."ArcRut", a."ArcEliEn", a."ArcBorEn" FROM "Archivo" a JOIN "ProductoFoto" f ON a."ArcId" IN (f."ProFotGraId", f."ProFotMinId") WHERE f."ProFotId" = $1', [fB.id])).rows;
    check('...sus dos archivos se BORRAN del disco y el registro queda como historial', marcados.length === 2 && marcados.every(a => a.eliminado_en && a.borrado_en && !fs.existsSync(almacen.rutaAbs(a.ruta, ALMACEN))));
    check('quitar una foto ya quitada -> 404', (await F_(G2.jar, 'DELETE', `/${fB.id}`)).status === 404);
    const reem = await pedir(G2.jar, `${urlFotos}?reemplazar=1`, { method: 'POST', raw: Buffer.concat([WEBP, WEBP]), tipo: 'image/webp', headers: { 'X-Mini-Bytes': String(WEBP.length) } });
    const viejaA = (await ngDb.query('SELECT f."ProFotEliEn", a."ArcBorEn", a."ArcRut" FROM "ProductoFoto" f JOIN "Archivo" a ON a."ArcId" = f."ProFotGraId" WHERE f."ProFotId" = $1', [fA.id])).rows[0];
    check('cambiar la foto principal: la nueva queda principal y la anterior se quita y se borra del disco',
      reem.status === 201 && reem.json.length === 5 && reem.json[0].principal && reem.json[0].id !== fA.id && !reem.json.some(f => f.id === fA.id) && !!viejaA.eliminado_en && !!viejaA.borrado_en && !fs.existsSync(almacen.rutaAbs(viejaA.ruta, ALMACEN)), `${reem.status} ${reem.json?.length}`);
    // Sesión bien firmada pero de una cuenta que ya no existe (pasa tras npm run db:reset con el navegador abierto)
    const huerfano = await new jose.SignJWT({ ...carga }).setProtectedHeader({ alg: 'EdDSA' }).setSubject(crypto.randomUUID())
      .setIssuer('srm-identidad').setAudience('srm-vivero').setExpirationTime('5m').sign(privReal);
    const nDisco = fs.readdirSync(carpeta).length;
    const sinCuenta = await pedir(null, urlFotos, { method: 'POST', raw: Buffer.concat([WEBP, WEBP]), tipo: 'image/webp', cookie: `access=${huerfano}`, headers: { 'X-Mini-Bytes': String(WEBP.length) } });
    check('sesión de una cuenta que ya no existe -> 401 claro (no 500) y sin archivos sueltos', sinCuenta.status === 401 && sinCuenta.json?.codigo === 'CUENTA_INEXISTENTE' && fs.readdirSync(carpeta).length === nDisco, `${sinCuenta.status} ${sinCuenta.json?.error}`);
    await P_(G2.jar, 'PATCH', `/${pid}/activo`, { activo: false });   // el producto de prueba vuelve a quedar inactivo

    console.log('\n── Documentos de los usuarios (4D) ──');
    const idE = (await pedir(E.jar, '/api/me')).json.id, idG = (await pedir(G2.jar, '/api/me')).json.id;
    const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n' + ' '.repeat(40) + '\n%%EOF\n', 'latin1');
    const PDF_JS = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >> endobj\n%%EOF\n', 'latin1');
    const subirDoc = (jar, cuenta, buf, tipo, q = 'tipo=hoja_vida&titulo=Hoja%20de%20vida') => pedir(jar, `/api/documentos/usuario/${cuenta}?${q}`, { method: 'POST', raw: buf, tipo });
    check('sin sesión no se suben documentos (401)', (await subirDoc(null, idE, PDF, 'application/pdf')).status === 401);
    check('un empleado NO sube ni ve documentos de otra persona (403)', (await subirDoc(E.jar, idG, PDF, 'application/pdf')).status === 403 && (await pedir(E.jar, `/api/documentos/usuario/${idG}`)).status === 403);
    check('validación: sin tipo o con título corto -> 400', (await subirDoc(E.jar, idE, PDF, 'application/pdf', 'titulo=Hoja')).status === 400 && (await subirDoc(E.jar, idE, PDF, 'application/pdf', 'tipo=otro&titulo=x')).status === 400);
    check('un archivo que dice ser PDF pero no lo es -> 400; PNG declarado como PDF -> 400', (await subirDoc(E.jar, idE, Buffer.from('<html>hola</html>'.repeat(10)), 'application/pdf')).status === 400 && (await subirDoc(E.jar, idE, PNG, 'application/pdf')).status === 400);
    check('un PDF con código (JavaScript / acción automática) se rechaza -> 400', (await subirDoc(E.jar, idE, PDF_JS, 'application/pdf')).status === 400);
    check('formato no permitido (Word, HTML) -> 415', (await subirDoc(E.jar, idE, PDF, 'application/msword')).status === 415 && (await subirDoc(E.jar, idE, PDF, 'text/html')).status === 415);
    check('más de 5 MB -> 413', (await subirDoc(E.jar, idE, Buffer.concat([PDF, Buffer.alloc(5.5 * 1024 * 1024)]), 'application/pdf')).status === 413);
    const sd = await subirDoc(E.jar, idE, PDF, 'application/pdf');
    const doc1 = sd.json?.[0];
    check('el empleado sube su hoja de vida (PDF) -> 201', sd.status === 201 && doc1?.titulo === 'Hoja de vida' && doc1.tipoTexto === 'Hoja de vida' && doc1.mime === 'application/pdf');
    const regDoc = (await ngDb.query('SELECT a."ArcRut", a."ArcSha" FROM "Archivo" a WHERE a."ArcId" = $1', [doc1.archivo_id])).rows[0];
    check('se guarda en la carpeta privada del usuario (nombre legible + id), con huella SHA-256', regDoc.ruta.startsWith(`usuarios/juan-vargas_${idE.replace(/-/g, '').slice(0, 8)}/documentos/hoja_vida_`) && regDoc.sha256 === crypto.createHash('sha256').update(PDF).digest('hex'), regDoc.ruta);
    const bajadaPdf = await bajar(E.jar, doc1.url);
    check('el dueño descarga su PDF: se DESCARGA (attachment), con nosniff y sandbox', bajadaPdf.status === 200 && /^attachment; filename="Hoja de vida\.pdf"$/.test(bajadaPdf.headers.get('content-disposition') || '')
      && bajadaPdf.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(bajadaPdf.headers.get('content-security-policy') || ''), bajadaPdf.headers.get('content-disposition'));
    check('otro usuario (gerente) NO descarga el documento (403); el administrador sí (200)', (await bajar(G2.jar, doc1.url)).status === 403 && (await bajar(A.jar, doc1.url)).status === 200);
    check('el administrador ve la lista de documentos del empleado', (await pedir(A.jar, `/api/documentos/usuario/${idE}`)).json?.length === 1);
    const sdA = await subirDoc(A.jar, idE, PNG, 'image/png', 'tipo=identidad&titulo=C%C3%A9dula');
    check('el administrador sube un documento a un empleado (imagen) y queda marcado', sdA.status === 201 && sdA.json.find(d => d.tipo === 'identidad')?.subido_por_admin === true);
    check('la auditoría registra la subida', (await ngDb.query(`SELECT count(*)::int n FROM "Auditoria" WHERE "AudAcc" = 'documento_subido' AND "AudDet" LIKE $1`, [`%${idE}%`])).rows[0].n === 2);
    check('el gerente NO quita documentos de otro (403)', (await pedir(G2.jar, `/api/documentos/${doc1.id}`, { method: 'DELETE' })).status === 403);
    const qd = await pedir(E.jar, `/api/documentos/${doc1.id}`, { method: 'DELETE' });
    check('quitar: deja de listarse y de descargarse, y el archivo se BORRA del disco', qd.status === 200 && !qd.json.some(d => d.id === doc1.id)
      && (await bajar(E.jar, doc1.url)).status === 404 && !fs.existsSync(path.join(ALMACEN, regDoc.ruta)));
    check('...el registro queda como historial (quién lo subió, su huella y cuándo se borró)', !!(await ngDb.query('SELECT "ArcBorEn" FROM "Archivo" WHERE "ArcId" = $1 AND "ArcSha" IS NOT NULL', [doc1.archivo_id])).rows[0]?.borrado_en);
    const cspApp = (await fetch(NG + '/app.html')).headers.get('content-security-policy') || '';
    check('la vista previa (blob:) se permite solo para imágenes y el visor de PDF; los scripts siguen siendo solo propios', /img-src 'self' data: blob:/.test(cspApp) && /frame-src blob:/.test(cspApp) && /object-src 'none'/.test(cspApp) && /script-src 'self';/.test(cspApp) && !/script-src[^;]*blob:/.test(cspApp), cspApp);
    check('la app no puede borrar documentos de la base (solo marcarlos)', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "UsuarioDocumento"')).ok);
    console.log('\n── Subida de archivos solo para el personal ──');
    const idP = (await pedir(P.jar, '/api/me')).json.id;
    check('el proveedor NO sube documentos (403) ni foto de perfil (403)', (await subirDoc(P.jar, idP, PDF, 'application/pdf')).status === 403
      && (await pedir(P.jar, '/api/me/foto', { method: 'PUT', raw: PNG, tipo: 'image/png' })).status === 403);
    check('el administrador tampoco sube documentos a la cuenta de un proveedor (403)', (await subirDoc(A.jar, idP, PDF, 'application/pdf')).status === 403);

    console.log('\n── Repositorios de archivos ──');
    const R_ = (jar, metodo, ruta = '', body) => pedir(jar, `/api/repositorios${ruta}`, { method: metodo, body });
    const repLista = await R_(A.jar, 'GET');
    const repDoc = repLista.json?.repositorios.find(r => r.codigo === 'DOCUSU');
    const secDoc = repDoc?.secuencia, secPro = repLista.json?.repositorios.find(r => r.codigo === 'FOTPRO')?.secuencia;
    check('el administrador ve la grilla de repositorios (secuencia, código, carpeta, máximo, tipos)', repLista.status === 200 && repLista.json.repositorios.length === 3 && repDoc.carpeta === 'usuarios' && repDoc.tipos.includes('pdf'));
    check('el gerente y el empleado NO administran repositorios (403)', (await R_(G2.jar, 'PUT', `/${secDoc}`, { nombre: 'X' })).status === 403 && (await R_(E.jar, 'GET')).status === 403);
    check('tipos «xls» o «doc» se rechazan (pueden traer macros)', /macros/.test((await R_(A.jar, 'PUT', `/${secDoc}`, { tipos: 'pdf, xls' })).json?.error || ''));
    check('un tipo que el sistema no sabe verificar se rechaza', (await R_(A.jar, 'PUT', `/${secDoc}`, { tipos: 'pdf, mp3' })).status === 400);
    check('un tipo que no aplica al repositorio se rechaza (fotos de producto solo WebP)', (await R_(A.jar, 'PUT', `/${secPro}`, { tipos: 'webp, pdf' })).status === 400);
    const conOffice = await R_(A.jar, 'PUT', `/${secDoc}`, { tipos: 'pdf, jpg, png, webp, docx, xlsx' });
    check('los tipos se escriben separados por coma (pdf, jpg, docx, xlsx…)', conOffice.status === 200 && conOffice.json.tipos.join() === 'pdf,jpg,png,webp,docx,xlsx', JSON.stringify(conOffice.json?.tipos));
    const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const zipCon = txt => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(txt.padEnd(200, ' '), 'latin1')]);
    check('se sube un Word (docx) sin macros', (await subirDoc(E.jar, idE, zipCon('[Content_Types].xml word/document.xml'), MIME_DOCX, 'tipo=certificado_laboral&titulo=Certificado')).status === 201);
    check('un Excel con macros (vbaProject.bin) se rechaza', (await subirDoc(E.jar, idE, zipCon('[Content_Types].xml xl/workbook.xml xl/vbaProject.bin'), MIME_XLSX, 'tipo=otro&titulo=Planilla')).status === 400);
    check('un archivo que dice ser Excel pero no lo es se rechaza', (await subirDoc(E.jar, idE, PDF, MIME_XLSX, 'tipo=otro&titulo=Planilla')).status === 400);
    check('quitar un tipo del repositorio lo deja de aceptar (415)', (await R_(A.jar, 'PUT', `/${secDoc}`, { tipos: 'pdf' })).status === 200
      && (await subirDoc(E.jar, idE, PNG, 'image/png', 'tipo=otro&titulo=Foto')).status === 415);
    check('el tamaño máximo del repositorio se aplica (413)', (await R_(A.jar, 'PUT', `/${secDoc}`, { max_kb: 10 })).status === 200
      && (await subirDoc(E.jar, idE, Buffer.concat([PDF, Buffer.alloc(20 * 1024)]), 'application/pdf')).status === 413);
    await R_(A.jar, 'PUT', `/${secDoc}`, { max_kb: 5120, tipos: 'pdf, jpg, png, webp' });
    check('ubicación relativa o dentro del programa -> 400', (await R_(A.jar, 'PUT', `/${secDoc}`, { ubicacion: 'archivos' })).status === 400
      && (await R_(A.jar, 'PUT', `/${secDoc}`, { ubicacion: path.join(RAIZ, 'src') })).status === 400);
    check('carpeta con caracteres no permitidos -> 400', (await R_(A.jar, 'PUT', `/${secDoc}`, { carpeta: '../fuera' })).status === 400);
    // Mover el repositorio a otra ubicación y carpeta: los archivos viajan y se siguen descargando
    const docsAntes = (await pedir(A.jar, `/api/documentos/usuario/${idE}`)).json;
    const otraUbic = fs.mkdtempSync(path.join(require('os').tmpdir(), 'srm-repo-'));
    // el separador se escribe al revés a propósito: el servidor lo adapta a su sistema operativo
    const alReves = process.platform === 'win32' ? otraUbic.replace(/\\/g, '/') : otraUbic;
    const mov = await R_(A.jar, 'PUT', `/${secDoc}`, { ubicacion: alReves, carpeta: 'vivero/documentos' });
    check('la ubicación se guarda con el separador del servidor', mov.json?.ubicacion === path.resolve(otraUbic), mov.json?.ubicacion);
    const rutaMovida = (await ngDb.query('SELECT "ArcRut" FROM "Archivo" WHERE "ArcId" = $1', [docsAntes[0].archivo_id])).rows[0].ruta;
    check('cambiar ubicación y carpeta mueve los archivos y actualiza sus rutas', mov.status === 200 && mov.json.trasladados === docsAntes.length && rutaMovida.startsWith('vivero/documentos/')
      && fs.existsSync(path.join(otraUbic, rutaMovida)), `${mov.status} ${mov.json?.trasladados} ${rutaMovida}`);
    check('...el documento se sigue descargando desde el nuevo lugar', (await bajar(E.jar, docsAntes[0].url)).status === 200);
    check('...y los nuevos se guardan allí', (await subirDoc(E.jar, idE, PDF, 'application/pdf', 'tipo=otro&titulo=Nuevo')).status === 201
      && (await ngDb.query(`SELECT "ArcRut" FROM "Archivo" WHERE "ArcRepCod" = 'DOCUSU' ORDER BY "ArcCreEn" DESC LIMIT 1`)).rows[0].ruta.startsWith('vivero/documentos/'));
    check('el traslado queda en la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'repositorio_modificado' AND "AudDet" LIKE '%archivos_trasladados%'`)).rowCount >= 1);
    // Sin un repositorio disponible NO se guarda nada (no hay almacén por defecto ni escape)
    const cuentaArc = async () => (await ngDb.query('SELECT count(*)::int AS n FROM "Archivo"')).rows[0].n;
    const apartada = otraUbic + '-apartada';
    fs.renameSync(otraUbic, apartada);
    // 1) la carpeta no existe: el sistema la crea con todas sus carpetas internas y guarda
    const creaSola = await subirDoc(E.jar, idE, PDF, 'application/pdf', 'tipo=otro&titulo=Carpeta nueva');
    const rutaNueva = (await ngDb.query(`SELECT "ArcRut" FROM "Archivo" WHERE "ArcRepCod" = 'DOCUSU' ORDER BY "ArcCreEn" DESC LIMIT 1`)).rows[0].ruta;
    check('si la ubicación no existe, el sistema la crea con sus carpetas internas y guarda', creaSola.status === 201 && fs.existsSync(path.join(otraUbic, rutaNueva)), `${creaSola.status} ${creaSola.json?.error}`);
    fs.mkdirSync(path.dirname(path.join(apartada, rutaNueva)), { recursive: true });
    fs.renameSync(path.join(otraUbic, rutaNueva), path.join(apartada, rutaNueva));
    fs.rmSync(otraUbic, { recursive: true, force: true });
    // 2) no se puede crear (en su lugar hay un archivo, como un disco que no responde): no se guarda nada
    fs.writeFileSync(otraUbic, 'no soy una carpeta');
    const arcAntes2 = await cuentaArc();
    const sinDisco = await subirDoc(E.jar, idE, PDF, 'application/pdf', 'tipo=otro&titulo=Sin disco');
    check('si no se puede guardar en la ubicación, la subida falla (503) y no se guarda nada', sinDisco.status === 503 && /No se pudo guardar/.test(sinDisco.json?.error || '') && await cuentaArc() === arcAntes2, `${sinDisco.status} ${sinDisco.json?.error}`);
    check('...y la grilla lo marca como «no disponible»', (await R_(A.jar, 'GET')).json.repositorios.find(r => r.codigo === 'DOCUSU').estado === 'no_disponible');
    fs.rmSync(otraUbic, { force: true });
    fs.renameSync(apartada, otraUbic);
    const RUTA_OTRO_SO = process.platform === 'win32' ? '/srv/vivero/archivos' : 'D:\\ArchivosVivero';
    const aOtroSo = await R_(A.jar, 'PUT', `/${secDoc}`, { ubicacion: RUTA_OTRO_SO });
    check('con archivos, no se cambia a una ruta de otro sistema operativo (no se podrían mover) -> 409', aOtroSo.status === 409 && /servidor es/.test(aOtroSo.json?.error || ''), JSON.stringify(aOtroSo.json));
    check('la grilla informa el sistema del servidor y su ejemplo de ruta', ['Windows', 'Linux'].includes((await R_(A.jar, 'GET')).json.servidor?.so));
    check('la ubicación es obligatoria: vaciarla -> 400', (await R_(A.jar, 'PUT', `/${secDoc}`, { ubicacion: '' })).status === 400);
    check('la raíz de un disco no se acepta como ubicación -> 400', (await R_(A.jar, 'PUT', `/${secDoc}`, { ubicacion: path.parse(otraUbic).root })).status === 400);
    const vuelta = await R_(A.jar, 'PUT', `/${secDoc}`, { ubicacion: ALMACEN, carpeta: 'usuarios' });
    check('volver a la ubicación anterior trae los archivos de regreso', vuelta.status === 200 && path.resolve(vuelta.json.ubicacion) === path.resolve(ALMACEN) && vuelta.json.estado === 'ok'
      && vuelta.json.trasladados >= docsAntes.length && (await bajar(E.jar, docsAntes[0].url)).status === 200, JSON.stringify(vuelta.json));
    fs.rmSync(otraUbic, { recursive: true, force: true });
    // Crear repositorios nuevos (otra tarea u otra ubicación) sin tocar los existentes; el código queda fijo
    const ubiNueva = fs.mkdtempSync(path.join(require('os').tmpdir(), 'srm-repo-nuevo-'));
    const nuevoRep = { codigo: 'prueba', nombre: 'Repositorio de prueba', ubicacion: ubiNueva, carpeta: 'prueba', max_kb: 100, tipos: 'pdf', descripcion: 'Para una tarea futura' };
    const creado = await R_(A.jar, 'POST', '', nuevoRep);
    check('el administrador crea un repositorio nuevo con su código (201, en mayúsculas, ubicación lista)', creado.status === 201 && creado.json.codigo === 'PRUEBA' && creado.json.estado === 'ok'
      && (await R_(A.jar, 'GET')).json.repositorios.length === 4, JSON.stringify(creado.json));
    check('...los repositorios existentes no cambian', (await R_(A.jar, 'GET')).json.repositorios.find(r => r.codigo === 'DOCUSU').carpeta === 'usuarios');
    check('...queda en la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'repositorio_creado' AND "AudDet" LIKE '%PRUEBA%'`)).rowCount === 1);
    check('código repetido -> 409', (await R_(A.jar, 'POST', '', nuevoRep)).status === 409);
    check('código inválido o sin ubicación -> 400', (await R_(A.jar, 'POST', '', { ...nuevoRep, codigo: '1 malo' })).status === 400
      && (await R_(A.jar, 'POST', '', { ...nuevoRep, codigo: 'OTROS', ubicacion: '' })).status === 400);
    check('el código no se puede cambiar después de crearlo -> 400', /código no se cambia/.test((await R_(A.jar, 'PUT', `/${creado.json.secuencia}`, { codigo: 'OTRO' })).json?.error || ''));
    check('el gerente no crea repositorios (403)', (await R_(G2.jar, 'POST', '', { ...nuevoRep, codigo: 'GEREN' })).status === 403);
    check('5B.7: código de más de 6 letras o con números -> 400', (await R_(A.jar, 'POST', '', { ...nuevoRep, codigo: 'SIETELE' })).status === 400
      && (await R_(A.jar, 'POST', '', { ...nuevoRep, codigo: 'ABC1' })).status === 400);
    {   // el disco de DOCUSU «se llenó»: se elimina y se crea otro con el mismo código en otra ubicación
      const docs0 = (await pedir(A.jar, `/api/documentos/usuario/${idE}`)).json;
      check('5B.7: el gerente no elimina repositorios (403)', (await R_(G2.jar, 'DELETE', `/${secDoc}`)).status === 403);
      const elim = await R_(A.jar, 'DELETE', `/${secDoc}`);
      check('5B.7: eliminar un repositorio no borra nada: queda «eliminado» con sus archivos', elim.status === 200 && elim.json.eliminado === true && elim.json.archivos >= 1, JSON.stringify(elim.json));
      check('5B.7: ...sus archivos se siguen consultando', docs0.length > 0 && (await bajar(E.jar, docs0[0].url)).status === 200);
      check('5B.7: ...y sin repositorio activo no se guardan archivos nuevos de esa clase (503 con el motivo)', await (async () => {
        const x = await subirDoc(E.jar, idE, PDF, 'application/pdf');
        return x.status === 503 && /repositorio activo con el código DOCUSU/.test(x.json?.error || ''); })());
      check('5B.7: eliminarlo otra vez -> 409', (await R_(A.jar, 'DELETE', `/${secDoc}`)).status === 409);
      const ubiReemplazo = fs.mkdtempSync(path.join(require('os').tmpdir(), 'srm-repo-reemplazo-'));
      const reemp = await R_(A.jar, 'POST', '', { codigo: 'DOCUSU', nombre: 'Documentos de usuarios (disco 2)', ubicacion: ubiReemplazo, carpeta: 'usuarios', max_kb: 5120, tipos: 'pdf, jpg, png, webp' });
      check('5B.7: se crea el reemplazo con el mismo código', reemp.status === 201 && reemp.json.codigo === 'DOCUSU' && reemp.json.secuencia !== secDoc, JSON.stringify(reemp.json));
      check('5B.7: solo un repositorio activo por código (otro DOCUSU -> 409)', (await R_(A.jar, 'POST', '', { codigo: 'DOCUSU', nombre: 'Otro más', ubicacion: ubiReemplazo, carpeta: 'otro', max_kb: 100, tipos: 'pdf' })).status === 409);
      const nuevoDoc = await subirDoc(E.jar, idE, PDF, 'application/pdf');
      const dondeQuedo = nuevoDoc.status === 201 && (await ngDb.query('SELECT "ArcRepSec" FROM "Archivo" ORDER BY "ArcCreEn" DESC LIMIT 1')).rows[0].repositorio_sec;
      check('5B.7: lo nuevo se guarda en el reemplazo; lo viejo se sigue leyendo del eliminado', dondeQuedo === reemp.json.secuencia
        && (await bajar(E.jar, docs0[0].url)).status === 200, JSON.stringify({ s: nuevoDoc.status, e: nuevoDoc.json?.error, dondeQuedo }));
      check('5B.7: con un activo del mismo código no se restaura el eliminado (409)', (await R_(A.jar, 'POST', `/${secDoc}/restaurar`)).status === 409);
      await pedir(E.jar, `/api/documentos/${nuevoDoc.json?.id}`, { method: 'DELETE' });
      await R_(A.jar, 'DELETE', `/${reemp.json.secuencia}`);
      const rest = await R_(A.jar, 'POST', `/${secDoc}/restaurar`);
      check('5B.7: restaurar el eliminado (sin otro activo) lo vuelve a usar', rest.status === 200 && rest.json.eliminado === false);
      const audRep = (await ngDb.query(`SELECT "AudAcc" FROM "Auditoria" WHERE "AudEnt" = 'repositorio' AND "AudAcc" IN ('repositorio_eliminado', 'repositorio_restaurado')`)).rows.map(x => x.accion);
      check('5B.7: eliminar y restaurar quedan en la auditoría', audRep.filter(a => a === 'repositorio_eliminado').length >= 2 && audRep.includes('repositorio_restaurado'));
      check('5B.7: la lista trae primero los activos y marca los eliminados', (await R_(A.jar, 'GET')).json.repositorios.some(x => x.eliminado && x.codigo === 'DOCUSU'));
      fs.rmSync(ubiReemplazo, { recursive: true, force: true });
    }
    // Prueba real de disponibilidad de una ubicación (puede estar en otro servidor o volumen)
    const dirProbar = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'srm-probar-')), 'nueva', 'interna');
    const prob = await R_(A.jar, 'POST', '/probar', { ubicacion: dirProbar });
    check('probar una ubicación crea, escribe, lee y borra; el disco queda como estaba', prob.status === 200 && prob.json.ok === true && prob.json.pasos.length >= 4
      && !fs.existsSync(path.dirname(dirProbar)), JSON.stringify(prob.json));
    fs.rmSync(path.dirname(path.dirname(dirProbar)), { recursive: true, force: true });
    const probOtro = await R_(A.jar, 'POST', '/probar', { ubicacion: RUTA_OTRO_SO });
    check('probar una ruta de otro sistema operativo informa que no se puede usar aquí', probOtro.status === 200 && probOtro.json.ok === false && /servidor es/.test(probOtro.json.mensaje));
    check('probar sin ubicación -> 400; el gerente no prueba ubicaciones (403)', (await R_(A.jar, 'POST', '/probar', {})).status === 400
      && (await R_(G2.jar, 'POST', '/probar', { ubicacion: dirProbar })).status === 403);
    // El sistema del servidor no limita el registro: sin archivos, se guarda una ruta de otro sistema y la grilla lo advierte
    const otroSo = await R_(A.jar, 'PUT', `/${creado.json.secuencia}`, { ubicacion: RUTA_OTRO_SO });
    check('sin archivos, una ruta de otro sistema operativo se guarda (con su propio separador) y queda como «otro sistema»', otroSo.status === 200 && otroSo.json.estado === 'otro_sistema'
      && otroSo.json.ubicacion === (process.platform === 'win32' ? '/srv/vivero/archivos' : 'D:\\ArchivosVivero'), JSON.stringify(otroSo.json));
    await ngDb.query(`UPDATE "Repositorio" SET "RepUbi" = NULL WHERE "RepCod" = 'PRUEBA'`);
    check('un repositorio sin ubicación aparece como «sin ubicación»', (await R_(A.jar, 'GET')).json.repositorios.find(r => r.codigo === 'PRUEBA').estado === 'sin_ubicacion');
    const avisoRep = (await pedir(A.jar, '/api/notificaciones')).json.items.find(i => i.tipo === 'repositorios');
    check('...y el administrador recibe el aviso para revisarlo', avisoRep && /Repositorio de prueba/.test(avisoRep.detalle) && avisoRep.enlace === '#/repositorios', JSON.stringify(avisoRep));
    check('el gerente no recibe el aviso de repositorios', !(await pedir(G2.jar, '/api/notificaciones')).json.items.some(i => i.tipo === 'repositorios'));
    check('las descripciones no muestran la estructura interna de carpetas', (await R_(A.jar, 'GET')).json.repositorios.every(r => !/[{}/]/.test(r.descripcion || '')));
    fs.rmSync(ubiNueva, { recursive: true, force: true });
    console.log('\n── Parámetros del sistema ──');
    check('gerente NO ve parámetros (403)', (await pedir(G2.jar, '/api/parametros')).status === 403);
    const par = await pedir(A.jar, '/api/parametros');
    check('el administrador ve los parámetros por grupo', par.status === 200 && par.json.length === 19 && par.json.some(p => p.clave === 'empresa.nombre'));
    {   // 5A.5B: la pantalla arma las pestañas con el orden y las ayudas que da la base
      const ords = par.json.map(p => p.orden), grupos = [...new Set(par.json.map(p => p.grupo))];
      check('los parámetros llegan ordenados por su orden', ords.every((o, i) => i === 0 || ords[i - 1] <= o), ords.join(','));
      check('los grupos quedan en el orden previsto', grupos.join('|') === 'Datos de la empresa|Imagen de la empresa|Contacto|Catálogo|Inventario|Pedidos|Alertas', grupos.join('|'));
      check('cada parámetro trae su ayuda (o null) y una etiqueta corta', par.json.every(p => 'ayuda' in p && p.descripcion.length <= 45), par.json.filter(p => p.descripcion.length > 45).map(p => p.clave).join(','));
      check('los grupos de un parámetro quedan juntos (sin saltos)', grupos.length === par.json.filter((p, i, a) => i === 0 || a[i - 1].grupo !== p.grupo).length);
    }
    const put = (clave, valor, jar = A.jar) => pedir(jar, `/api/parametros/${clave}`, { method: 'PUT', body: { valor } });
    check('cambiar un parámetro válido -> 200', (await put('alertas.meses_proveedor_inactivo', '4')).status === 200);
    check('valor no numérico -> 400', (await put('alertas.meses_proveedor_inactivo', 'abc')).status === 400);
    check('por debajo del mínimo (0) -> 400', (await put('alertas.meses_proveedor_inactivo', '0')).status === 400);
    check('por encima del máximo (61) -> 400', (await put('alertas.meses_proveedor_inactivo', '61')).status === 400);
    check('parámetro inexistente -> 404', (await put('no.existe', '1')).status === 404);
    check('gerente NO cambia parámetros (403)', (await put('alertas.meses_proveedor_inactivo', '5', G2.jar)).status === 403);
    check('WhatsApp sin indicativo -> 400', (await put('empresa.whatsapp', '3001234567')).status === 400);
    const wa = await put('empresa.whatsapp', '+57 300 123 4567');
    check('WhatsApp con indicativo se guarda compacto', wa.status === 200 && wa.json.valor === '+573001234567');
    // 5B.3: redes sociales sin lista fija (tabla propia; se guarda la lista completa)
    const redesAntes = await pedir(A.jar, '/api/parametros/redes');
    check('5B.3: las redes de la semilla: Instagram, Facebook y TikTok, visibles y sin enlace propio', redesAntes.status === 200
      && redesAntes.json.redes.map(x => `${x.red}:${x.visible}:${x.url}`).join(',') === 'instagram:true:null,facebook:true:null,tiktok:true:null'
      && redesAntes.json.maximo === 3 && redesAntes.json.catalogo.length >= 8, JSON.stringify(redesAntes.json?.redes));
    check('5B.3: ya no son parámetros (redes.*)', !par.json.some(p => p.clave.startsWith('redes.')));
    const infoBase = await pedir(null, '/api/catalogo/info');
    check('5B.3: sin enlace propio, el catálogo lleva a la página principal de cada red', infoBase.json?.redes?.map(x => x.url).join(',') === 'https://www.instagram.com/,https://www.facebook.com/,https://www.tiktok.com/'
      && infoBase.json.redes[0].nombre === 'Instagram' && !('instagram' in infoBase.json), JSON.stringify(infoBase.json?.redes));
    const putRedes = (redes, jar = A.jar) => pedir(jar, '/api/parametros/redes', { method: 'PUT', body: { redes } });
    const cuatro = [{ red: 'youtube', url: 'youtube.com/@vivero', visible: true }, { red: 'instagram', url: '', visible: true },
      { red: 'x', url: 'https://twitter.com/vivero', visible: true }, { red: 'linkedin', url: null, visible: false }];
    const rgR = await putRedes(cuatro);
    check('5B.3: guardar la lista: orden nuevo, red nueva y enlace sin https que se completa', rgR.status === 200
      && rgR.json.redes.map(x => x.red).join(',') === 'youtube,instagram,x,linkedin' && rgR.json.redes[0].url === 'https://youtube.com/@vivero' && rgR.json.redes[1].url === null, JSON.stringify(rgR.json));
    const infoR = await pedir(null, '/api/catalogo/info');
    check('5B.3: el catálogo muestra solo las visibles, en su orden', infoR.json.redes.map(x => x.red).join(',') === 'youtube,instagram,x'
      && infoR.json.redes[1].url === 'https://www.instagram.com/' && infoR.json.redes[2].url === 'https://twitter.com/vivero', JSON.stringify(infoR.json.redes));
    check('5B.3: más de 3 visibles en el catálogo -> 400', (await putRedes(cuatro.map(x => ({ ...x, visible: true })))).status === 400);
    check('5B.3: un enlace solo vale para su propia red (otro sitio -> 400)', (await putRedes([{ red: 'instagram', url: 'https://sitio-malo.example/vivero', visible: true }])).status === 400);
    check('5B.3: enlaces peligrosos -> 400', (await putRedes([{ red: 'facebook', url: 'javascript:alert(1)', visible: true }])).status === 400
      && (await putRedes([{ red: 'facebook', url: 'http://facebook.com/vivero', visible: true }])).status === 400
      && (await putRedes([{ red: 'facebook', url: 'https://usuario:clave@facebook.com/x', visible: true }])).status === 400);
    check('5B.3: una red que el sistema no conoce o repetida -> 400', (await putRedes([{ red: 'myspace', url: '', visible: true }])).status === 400
      && (await putRedes([{ red: 'tiktok', visible: true }, { red: 'tiktok', visible: false }])).status === 400 && (await putRedes('nada')).status === 400);
    check('5B.3: el gerente no cambia las redes (403)', (await putRedes([], G2.jar)).status === 403 && (await pedir(G2.jar, '/api/parametros/redes')).status === 403);
    const audR = await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'redes_sociales' ORDER BY "AudId" DESC LIMIT 1`);
    check('5B.3: el cambio de redes queda en la auditoría', /youtube \(en el catálogo\) https:\/\/youtube\.com\/@vivero/.test(audR.rows[0]?.detalle || ''), audR.rows[0]?.detalle);
    check('5B.3: sin redes, el catálogo no muestra ninguna', (await putRedes([])).status === 200 && (await pedir(null, '/api/catalogo/info')).json.redes.length === 0);
    await putRedes(redesAntes.json.redes);   // vuelve a las de la semilla
    const info = await pedir(null, '/api/catalogo/info');
    check('el catálogo público muestra solo datos marcados como públicos', info.status === 200 && info.json.nombre === 'Vivero Las Magnolias' && info.json.whatsapp === '+573001234567' && !('nit' in info.json) && 'correo' in info.json, JSON.stringify(info.json));
    check('el catálogo público incluye horario y ciudad para la sección de contacto (5A.3)', 'horario' in info.json && 'ciudad' in info.json);
    // 5A.5: ninguna categoría escrita en el código; la presentación del catálogo es un parámetro
    check('la presentación del catálogo es un parámetro público (5A.5)', /^Empresa familiar/.test(info.json.presentacion || ''), info.json.presentacion);
    check('presentación: más de 300 caracteres o con < > -> 400', (await put('empresa.presentacion', 'x'.repeat(301))).status === 400 && (await put('empresa.presentacion', 'Hola <b>vivero</b>')).status === 400);
    const pres = await put('empresa.presentacion', 'Vivero familiar. Consulta lo que tenemos disponible hoy.');
    check('presentación válida -> 200 y el catálogo la muestra', pres.status === 200 && (await pedir(null, '/api/catalogo/info')).json.presentacion === 'Vivero familiar. Consulta lo que tenemos disponible hoy.');
    const htmlCat = fs.readFileSync(path.join(RAIZ, 'public', 'index.html'), 'utf8') + fs.readFileSync(path.join(RAIZ, 'public', 'js', 'catalogo.js'), 'utf8');
    const nombresCat = (await ngDb.query('SELECT "CatNom" FROM "Categoria"')).rows.map(x => x.nombre ?? x.CatNom);
    check('el catálogo público no tiene categorías escritas en el código', nombresCat.length > 0 && !nombresCat.some(n => new RegExp(n.split('-')[0], 'i').test(htmlCat)), nombresCat.join(', '));
    const avisoContacto = async () => (await pedir(A.jar, '/api/notificaciones')).json.items.find(i => i.tipo === 'contacto_catalogo');
    const av1 = await avisoContacto();
    check('con datos de contacto vacíos, el administrador recibe el aviso con lo que falta', !!av1 && /teléfono/.test(av1.detalle) && /horario/.test(av1.detalle) && /correo/.test(av1.detalle) && !/WhatsApp/.test(av1.detalle) && av1.enlace === '#/parametros', av1?.detalle);
    for (const [k, v] of [['empresa.telefono', '607 123 4567'], ['empresa.direccion', 'Km 2 vía principal'], ['empresa.ciudad', 'Bucaramanga'], ['empresa.horario', 'Lunes a sábado, 7 a. m. a 5 p. m.'], ['empresa.correo', 'contacto@vivero.test']]) await put(k, v);
    check('con todo el contacto lleno, el aviso desaparece', !(await avisoContacto()));
    check('el gerente (sin permiso de parámetros) no recibe ese aviso', !(await pedir(G2.jar, '/api/notificaciones')).json.items.some(i => i.tipo === 'contacto_catalogo'));
    for (const k of ['empresa.telefono', 'empresa.direccion', 'empresa.ciudad', 'empresa.horario', 'empresa.correo']) await put(k, '');
    await put('alertas.meses_proveedor_inactivo', '3'); await put('empresa.whatsapp', '');

    console.log('\n── Notificaciones ──');
    const nG = await pedir(G2.jar, '/api/notificaciones');
    check('el gerente ve la alerta de stock bajo', nG.status === 200 && nG.json.items.some(i => i.tipo === 'stock_bajo' && /23 productos/.test(i.titulo)), nG.json?.items?.[0]?.titulo);
    check('el proveedor no recibe alertas de inventario', (await pedir(P.jar, '/api/notificaciones')).json?.total === 0);
    check('sin sesión no hay notificaciones (401)', (await pedir(null, '/api/notificaciones')).status === 401);

    console.log('\n── Actualización de datos, rol por rol ──');
    {
      const H = (jar, metodo, ruta, body) => pedir(jar, ruta, { method: metodo, body });
      const roles = { admin: A.jar, gerente: G2.jar, empleado: E.jar, proveedor: P.jar };
      const permitido = async (jar, metodo, ruta, body) => { const s = (await H(jar, metodo, ruta, body)).status; return s !== 403 && s !== 401; };
      const matriz = async (etiqueta, metodo, ruta, body, esperado) => {
        const real = {}; for (const [rol, jar] of Object.entries(roles)) real[rol] = await permitido(jar, metodo, ruta, body);
        check(`${etiqueta}: ${JSON.stringify(esperado)}`, Object.entries(esperado).every(([r, v]) => real[r] === v), JSON.stringify(real));
      };
      await matriz('editar productos', 'PUT', '/api/productos/999999', prodBase, { admin: true, gerente: true, empleado: false, proveedor: false });
      await matriz('editar cualquier proveedor', 'PUT', '/api/proveedores/999999', { ciudad: 'X' }, { admin: true, gerente: true, empleado: false, proveedor: false });
      await matriz('editar la empresa propia (Mi empresa)', 'GET', '/api/mi-proveedor', undefined, { admin: true, gerente: false, empleado: false, proveedor: true });
      await matriz('administrar usuarios', 'GET', '/api/admin/usuarios', undefined, { admin: true, gerente: false, empleado: false, proveedor: false });
      await matriz('cambiar parámetros del sistema', 'GET', '/api/parametros', undefined, { admin: true, gerente: false, empleado: false, proveedor: false });
      const propios = {}; for (const [rol, jar] of Object.entries(roles)) propios[rol] = (await H(jar, 'PATCH', '/api/me', { telefono: '3151112233' })).status;
      check('todos los roles actualizan su propio perfil', Object.values(propios).every(s => s === 200), JSON.stringify(propios));
      for (const jar of Object.values(roles)) await H(jar, 'PATCH', '/api/me', { telefono: '' });
      const mePatch = await H(G2.jar, 'PATCH', '/api/me', { ciudad: 'Bucaramanga', direccion: 'Calle 10 # 5-20', telefono: '300 123 4567' });
      check('Mi perfil: ciudad, dirección y teléfono (normalizado) se guardan', mePatch.status === 200 && mePatch.json.ciudad === 'Bucaramanga' && mePatch.json.direccion === 'Calle 10 # 5-20' && mePatch.json.telefono === '+573001234567');
      const noPropio = await H(G2.jar, 'PATCH', '/api/me', { cargo: 'Dueño' });
      check('Mi perfil: el cargo y el documento NO los cambia el usuario (los define el administrador)', noPropio.status === 400 && /administrador/.test(noPropio.json?.error) && (await H(G2.jar, 'PATCH', '/api/me', { numero_doc: '123456' })).status === 400 && (await H(G2.jar, 'PATCH', '/api/me', { tipo_doc: 'NIT' })).status === 400);
      await H(G2.jar, 'PATCH', '/api/me', { ciudad: '', direccion: '', telefono: '' });

      console.log('\n── Proveedores: edición por gerente y administrador ──');
      const lis = id => (jar) => H(jar, 'GET', '/api/proveedores').then(r => r.json.find(p => p.id === id));
      const provs2 = (await H(G2.jar, 'GET', '/api/proveedores')).json;
      const pA = provs2[0], pB = provs2[1];
      const orig = (await ngDb.query('SELECT "PrvId", "PrvTel", "PrvWha", "PrvCor", "PrvCiu", "PrvDir" FROM "Proveedor" WHERE "PrvId" = ANY($1)', [[pA.id, pB.id]])).rows;
      // Crear proveedor y ver sus artículos
      const nuevoProv = { nombre: 'Prueba Canastas Ltda', categorias: [pA.categoria_id], ciudad: 'Tunja', telefono: '3104445566', whatsapp: '3104445566' };
      check('empleado NO crea proveedores (403); sin sesión (401)', (await H(E.jar, 'POST', '/api/proveedores', nuevoProv)).status === 403 && (await H(null, 'POST', '/api/proveedores', nuevoProv)).status === 401);
      check('crear proveedor sin categoría -> 400', (await H(G2.jar, 'POST', '/api/proveedores', { nombre: 'Prueba Sin Cat' })).status === 400);
      const cp = await H(G2.jar, 'POST', '/api/proveedores', nuevoProv);
      check('crear proveedor -> 201, teléfono en formato internacional y auditoría', cp.status === 201 && cp.json.telefono === '+573104445566' && cp.json.activo === true
        && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'proveedor_creado' AND "AudEntId" = $1`, [cp.json.id])).rowCount === 1, JSON.stringify(cp.json));
      check('no se repite un proveedor con el mismo nombre (409, sin importar mayúsculas)', (await H(G2.jar, 'POST', '/api/proveedores', { ...nuevoProv, nombre: 'PRUEBA canastas ltda' })).status === 409);
      check('el proveedor nuevo sale en la lista con 0 artículos', (await lis(cp.json.id)(G2.jar))?.productos === 0);
      const artA = await H(G2.jar, 'GET', `/api/proveedores/${pA.id}/productos`), artE = await H(E.jar, 'GET', `/api/proveedores/${pA.id}/productos`);
      check('artículos de un proveedor: quien edita el inventario ve el costo; quien consulta, no', artA.status === 200 && artA.json.filter(a => a.activo).length === (await lis(pA.id)(G2.jar)).productos
        && artA.json.length > 0 && 'precio_base' in artA.json[0] && artE.status === 200 && !('precio_base' in artE.json[0]), `${artA.json?.length}`);
      check('artículos de un proveedor que no existe -> 404; el proveedor (rol) no consulta esto (403)', (await H(G2.jar, 'GET', '/api/proveedores/999999/productos')).status === 404 && (await H(P.jar, 'GET', `/api/proveedores/${pA.id}/productos`)).status === 403);
      await ngDb.query('DELETE FROM "ProveedorCategoria" WHERE "PrvCatPrvId" = $1', [cp.json.id]);
      await ngDb.query('DELETE FROM "Proveedor" WHERE "PrvId" = $1', [cp.json.id]);
      check('quien solo consulta NO ve documento ni dirección del proveedor; quien edita sí', !('numero_doc' in (await H(E.jar, 'GET', '/api/proveedores')).json[0]) && 'numero_doc' in provs2[0] && 'direccion' in provs2[0]);
      check('las opciones del formulario (categorías y tipos de documento) son solo para quien edita', (await H(E.jar, 'GET', '/api/proveedores/opciones')).status === 403 && (await H(G2.jar, 'GET', '/api/proveedores/opciones')).json.categorias.length === 6);
      check('sin sesión no se edita un proveedor (401)', (await H(null, 'PUT', `/api/proveedores/${pA.id}`, { ciudad: 'X' })).status === 401);
      check('empleado y proveedor NO editan proveedores (403)', (await H(E.jar, 'PUT', `/api/proveedores/${pA.id}`, { ciudad: 'X' })).status === 403 && (await H(P.jar, 'PUT', `/api/proveedores/${pA.id}`, { ciudad: 'X' })).status === 403);
      const nuevosDatos = { telefono: '310 555 0101', whatsapp: '3105550101', correo: 'Contacto@Prueba.CO', ciudad: 'Medellín', direccion: 'Calle 1 # 2-3' };
      const ed = await H(G2.jar, 'PUT', `/api/proveedores/${pA.id}`, nuevosDatos);
      check('el gerente actualiza teléfono, WhatsApp, correo y dirección (todo se normaliza)', ed.status === 200 && ed.json.telefono === '+573105550101' && ed.json.whatsapp === '+573105550101' && ed.json.correo === 'contacto@prueba.co' && ed.json.ciudad === 'Medellín', JSON.stringify([ed.json?.telefono, ed.json?.correo]));
      const audP = (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'proveedor_modificado' AND "AudEntId" = $1 ORDER BY "AudId" DESC LIMIT 1`, [pA.id])).rows[0];
      check('la auditoría guarda cada campo como [antes, después]', audP && JSON.parse(audP.detalle).telefono[1] === '+573105550101' && JSON.parse(audP.detalle).correo[1] === 'contacto@prueba.co');
      const cuenta = (await ngDb.query(`SELECT count(*)::int n FROM "Auditoria" WHERE "AudAcc" = 'proveedor_modificado' AND "AudEntId" = $1`, [pA.id])).rows[0].n;
      await H(G2.jar, 'PUT', `/api/proveedores/${pA.id}`, nuevosDatos);
      check('guardar sin cambios no ensucia la auditoría', (await ngDb.query(`SELECT count(*)::int n FROM "Auditoria" WHERE "AudAcc" = 'proveedor_modificado' AND "AudEntId" = $1`, [pA.id])).rows[0].n === cuenta);
      const malP = async (cambios, etiqueta) => check(`proveedor, validación: ${etiqueta} -> 400`, (await H(G2.jar, 'PUT', `/api/proveedores/${pA.id}`, cambios)).status === 400);
      await malP({ telefono: '123' }, 'teléfono corto'); await malP({ telefono: 'abc' }, 'teléfono con letras'); await malP({ whatsapp: '601 123 4567' }, 'WhatsApp que es un fijo');
      await malP({ correo: 'no-es-correo' }, 'correo inválido'); await malP({ nombre: 'A' }, 'nombre de 1 letra'); await malP({ categorias: [9999] }, 'categoría inexistente'); await malP({ categorias: [] }, 'sin categorías'); await malP({ categoria_id: 1 }, 'campo viejo categoria_id');
      await malP({ tipo_doc: 'Licencia' }, 'tipo de documento inválido'); await malP({ activo: false }, 'campo no permitido'); await malP({}, 'sin cambios');
      const otraCat = (await H(G2.jar, 'GET', '/api/proveedores/opciones')).json.categorias.find(c => c.id !== pA.categoria_id).id;
      const cambioCat = await H(G2.jar, 'PUT', `/api/proveedores/${pA.id}`, { categorias: [otraCat] });
      check('no se quita una categoría de la que el proveedor tiene productos', cambioCat.status === 400 && /producto/.test(cambioCat.json?.error), cambioCat.json?.error);
      // 5A: varias categorías por proveedor
      const dosCat = await H(G2.jar, 'PUT', `/api/proveedores/${pA.id}`, { categorias: [pA.categoria_id, otraCat] });
      check('5A: un proveedor suministra varias categorías; la principal se conserva', dosCat.status === 200 && dosCat.json.categorias.length === 2 && dosCat.json.categoria_id === pA.categoria_id && dosCat.json.categorias[0].id === pA.categoria_id, JSON.stringify(dosCat.json?.categorias ?? dosCat.json));
      check('5A: el cambio de categorías queda en la auditoría', (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'proveedor_modificado' AND "AudEntId" = $1 ORDER BY "AudId" DESC LIMIT 1`, [pA.id])).rows[0].detalle.includes('"categorias"'));
      const prodOtra = await H(G2.jar, 'POST', '/api/productos', { nombre: 'Prueba Multi', categoria_id: otraCat, proveedores: [{ proveedor_id: pA.id }], precio_base: 1000, pct_ganancia: 20, pct_iva: 19, stock: 10, stock_minimo: 1 });
      check('5A: se crea un producto de la segunda categoría con ese proveedor', prodOtra.status === 201, prodOtra.json?.error);
      const sinCat = (await ngDb.query('SELECT v."PrvId" FROM "Proveedor" v WHERE v."PrvAct" AND NOT EXISTS (SELECT 1 FROM "ProveedorCategoria" pc WHERE pc."PrvCatPrvId" = v."PrvId" AND pc."PrvCatCatId" = $1) LIMIT 1', [otraCat])).rows[0].id;
      const ajena = await H(G2.jar, 'POST', '/api/productos', { nombre: 'Prueba Ajena', categoria_id: otraCat, proveedores: [{ proveedor_id: sinCat }], precio_base: 1000, pct_ganancia: 20, pct_iva: 19, stock: 1, stock_minimo: 1 });
      check('5B.15: un proveedor que NO tenía la categoría del producto la recibe al guardarlo (y se avisa)', ajena.status === 201 && ajena.json.categoria_agregada_a?.length === 1
        && (await ngDb.query('SELECT 1 FROM "ProveedorCategoria" WHERE "PrvCatPrvId" = $1 AND "PrvCatCatId" = $2', [sinCat, otraCat])).rowCount === 1, ajena.json?.error);
      check('5A: la segunda categoría no se puede quitar mientras tenga productos', (await H(G2.jar, 'PUT', `/api/proveedores/${pA.id}`, { categorias: [pA.categoria_id] })).status === 400);
      // 5B.11: el selector de categorías sabe cuáles tienen productos (esas no se pueden quitar)
      const opUso = (await H(G2.jar, 'GET', `/api/proveedores/opciones?proveedor=${pA.id}`)).json;
      check('5B.11: las opciones con ?proveedor dicen cuántos productos tiene en cada categoría', opUso.enUso?.[otraCat] >= 1 && opUso.enUso?.[pA.categoria_id] >= 1, JSON.stringify(opUso.enUso));
      check('5B.11: sin ?proveedor (o con uno inválido) no hay categorías en uso', JSON.stringify((await H(G2.jar, 'GET', '/api/proveedores/opciones')).json.enUso) === '{}'
        && JSON.stringify((await H(G2.jar, 'GET', '/api/proveedores/opciones?proveedor=abc')).json.enUso) === '{}');
      check('5A: el formulario de productos sabe todas las categorías de cada proveedor', (await H(G2.jar, 'GET', '/api/productos/opciones')).json.proveedores.find(v => v.id === pA.id)?.categorias.includes(otraCat));
      await ngDb.query('DELETE FROM "Abastecimiento" WHERE "AbaProId" = $1', [prodOtra.json?.id ?? 0]);   // 5B.15
      await ngDb.query('DELETE FROM "Producto" WHERE "ProId" = $1', [prodOtra.json?.id ?? 0]);
      const unaCat = await H(G2.jar, 'PUT', `/api/proveedores/${pA.id}`, { categorias: [pA.categoria_id] });
      check('5A: sin productos de esa categoría, ya se puede quitar', unaCat.status === 200 && unaCat.json.categorias.length === 1);
      check('el administrador también edita proveedores', (await H(A.jar, 'PUT', `/api/proveedores/${pB.id}`, { ciudad: 'Cali' })).status === 200);
      check('proveedor inexistente -> 404', (await H(G2.jar, 'PUT', '/api/proveedores/999999', { ciudad: 'X' })).status === 404);

      console.log('\n── Mi empresa: el proveedor actualiza lo suyo ──');
      const mio = await H(P.jar, 'GET', '/api/mi-proveedor');
      check('el proveedor ve los datos de SU empresa, sin calificaciones', mio.status === 200 && !!mio.json.nombre && !/promedio|calificacion|puntaje/i.test(JSON.stringify(mio.json)), mio.json?.nombre);
      const miosDatos = { telefono: '3201112233', whatsapp: '3201112233', correo: 'Nuevo@Plantas.co', ciudad: 'Cali', direccion: 'Carrera 5 # 6-7' };
      // la empresa del proveedor no siempre está entre las que guardó la sección anterior: se guarda aquí para restaurarla
      if (!orig.some(o => o.id === mio.json.id)) orig.push(...(await ngDb.query('SELECT "PrvId", "PrvTel", "PrvWha", "PrvCor", "PrvCiu", "PrvDir" FROM "Proveedor" WHERE "PrvId" = $1', [mio.json.id])).rows);
      const mput = await H(P.jar, 'PUT', '/api/mi-proveedor', miosDatos);
      check('el proveedor actualiza su teléfono, WhatsApp, correo y dirección sin el administrador', mput.status === 200 && mput.json.telefono === '+573201112233' && mput.json.correo === 'nuevo@plantas.co' && mput.json.direccion === 'Carrera 5 # 6-7');
      const misId = mio.json.id;
      check('el vivero ve el cambio en la ficha del proveedor', (await lis(misId)(G2.jar)).telefono === '+573201112233');
      check('la auditoría registra que lo hizo el propio proveedor', (await ngDb.query(`SELECT 1 FROM "Auditoria" a JOIN "Perfil" p ON p."PerCueId" = a."AudCueId" WHERE a."AudAcc" = 'proveedor_modificado' AND a."AudEntId" = $1 AND p."PerNom" = 'Gustavo'`, [misId])).rowCount >= 1);
      for (const [campo, valor] of [['nombre', 'Otro nombre'], ['categorias', [1]], ['numero_doc', '999999'], ['tipo_doc', 'NIT'], ['pais', 'Chile']])
        check(`el proveedor NO puede cambiar "${campo}" (lo define el vivero)`, (await H(P.jar, 'PUT', '/api/mi-proveedor', { [campo]: valor })).status === 400);
      check('el proveedor tampoco puede editar OTRA empresa (403)', (await H(P.jar, 'PUT', `/api/proveedores/${pA.id}`, { ciudad: 'X' })).status === 403);
      check('gerente y empleado no usan Mi empresa (403); sin sesión (401)', (await H(G2.jar, 'GET', '/api/mi-proveedor')).status === 403 && (await H(E.jar, 'GET', '/api/mi-proveedor')).status === 403 && (await H(null, 'GET', '/api/mi-proveedor')).status === 401);
      check('una cuenta de proveedor sin empresa vinculada recibe un aviso claro (404)', (await H(A.jar, 'GET', '/api/mi-proveedor')).status === 404);
      for (const o of orig) await ngDb.query('UPDATE "Proveedor" SET "PrvTel" = $2, "PrvWha" = $3, "PrvCor" = $4, "PrvCiu" = $5, "PrvDir" = $6 WHERE "PrvId" = $1', [o.id, o.telefono, o.whatsapp, o.correo, o.ciudad, o.direccion]);
      await ngDb.query(`DELETE FROM "Auditoria" WHERE "AudAcc" = 'proveedor_modificado' AND "AudCreEn" >= $1`, [inicio]);

      console.log('\n── Panel de usuarios del administrador: todos los campos ──');
      const emailU = `test-full-${sufijo}@vivero.test`, emailU2 = `test-nuevo-${sufijo}@vivero.test`;
      const antesN = (await H(A.jar, 'GET', '/api/admin/usuarios')).json.length;
      const completo = { email: emailU, rol: 'empleado', nombre: 'Laura', apellidos: 'De la Cruz Pérez', telefono: '300 444 5566', tipo_doc: 'Cédula', numero_doc: '1098765432', cargo: 'Vendedora', ciudad: 'Bucaramanga', direccion: 'Carrera 27 # 10-15' };
      check('crear usuario con teléfono inválido -> 400 y NO queda una cuenta a medias', (await H(A.jar, 'POST', '/api/admin/usuarios', { ...completo, telefono: 'abc' })).status === 400 && (await H(A.jar, 'GET', '/api/admin/usuarios')).json.length === antesN);
      check('crear usuario con tipo de documento inválido -> 400', (await H(A.jar, 'POST', '/api/admin/usuarios', { ...completo, tipo_doc: 'Licencia' })).status === 400);
      check('número de documento sin indicar el tipo -> 400', (await H(A.jar, 'POST', '/api/admin/usuarios', { ...completo, tipo_doc: '' })).status === 400);
      const cre = await H(A.jar, 'POST', '/api/admin/usuarios', completo);
      check('crear usuario con todos los datos -> 201', cre.status === 201 && cre.json.claveTemporal?.length === 14);
      const uu = (await H(A.jar, 'GET', '/api/admin/usuarios')).json.find(u => u.email === emailU);
      check('el panel muestra teléfono (internacional), documento, cargo, ciudad y dirección', uu && uu.telefono === '+573004445566' && uu.tipoDoc === 'Cédula' && uu.numeroDoc === '1098765432' && uu.cargo === 'Vendedora' && uu.ciudad === 'Bucaramanga' && uu.direccion === 'Carrera 27 # 10-15' && !!uu.creadaEn);
      const idU = cre.json.id;
      const p1 = await H(A.jar, 'PATCH', `/api/admin/usuarios/${idU}`, { telefono: '3109998877', cargo: 'Jefa de ventas', ciudad: 'Floridablanca' });
      const uu2 = (await H(A.jar, 'GET', '/api/admin/usuarios')).json.find(u => u.id === idU);
      check('editar teléfono, cargo y ciudad de otro usuario', p1.status === 200 && uu2.telefono === '+573109998877' && uu2.cargo === 'Jefa de ventas' && uu2.ciudad === 'Floridablanca');
      check('vaciar un campo opcional lo deja vacío', (await H(A.jar, 'PATCH', `/api/admin/usuarios/${idU}`, { cargo: '' })).status === 200 && (await H(A.jar, 'GET', '/api/admin/usuarios')).json.find(u => u.id === idU).cargo === '');
      const mixto = await H(A.jar, 'PATCH', `/api/admin/usuarios/${idU}`, { rol: 'gerente', telefono: 'abc' });
      check('si un dato es inválido NO se aplica nada (ni el rol)', mixto.status === 400 && (await H(A.jar, 'GET', '/api/admin/usuarios')).json.find(u => u.id === idU).rol === 'empleado');
      check('campos que no existen o intentan colarse (password) -> 400', (await H(A.jar, 'PATCH', `/api/admin/usuarios/${idU}`, { password: 'x' })).status === 400 && (await H(A.jar, 'PATCH', `/api/admin/usuarios/${idU}`, {})).status === 400);
      const sesionU = await entrar(emailU, cre.json.claveTemporal);
      const cmail = await H(A.jar, 'PATCH', `/api/admin/usuarios/${idU}`, { email: emailU2 });
      check('el administrador cambia el correo de otra cuenta y se cierran sus sesiones', cmail.status === 200 && (await pedir(sesionU.jar, '/api/auth/refresh', { method: 'POST' })).status === 401);
      check('con el correo nuevo entra; con el viejo ya no', (await entrar(emailU2, cre.json.claveTemporal)).status === 200 && (await entrar(emailU, cre.json.claveTemporal)).status === 401);
      check('correo repetido (de otra cuenta) -> 409', (await H(A.jar, 'PATCH', `/api/admin/usuarios/${idU}`, { email: 'gerente@vivero.com' })).status === 409);
      check('correo inválido -> 400', (await H(A.jar, 'PATCH', `/api/admin/usuarios/${idU}`, { email: 'no-es-correo' })).status === 400);
      const miIdA = (await H(A.jar, 'GET', '/api/me')).json.id;
      check('el administrador NO se cambia su propio rol ni su propio correo', (await H(A.jar, 'PATCH', `/api/admin/usuarios/${miIdA}`, { email: 'otro@vivero.com' })).status === 400 && (await H(A.jar, 'PATCH', `/api/admin/usuarios/${miIdA}`, { rol: 'gerente' })).status === 400);
      check('...pero sí sus datos personales (teléfono, cargo)', (await H(A.jar, 'PATCH', `/api/admin/usuarios/${miIdA}`, { cargo: 'Administrador del sistema', telefono: '3001230000' })).status === 200);
      await H(A.jar, 'PATCH', `/api/admin/usuarios/${miIdA}`, { cargo: '', telefono: '' });
      check('el gerente NO edita usuarios (403)', (await H(G2.jar, 'PATCH', `/api/admin/usuarios/${idU}`, { cargo: 'x' })).status === 403);

      console.log('\n── Coherencia de datos y formato en la base ──');
      check('ningún producto tiene un proveedor que no tenga su categoría', (await ngDb.query('SELECT count(*)::int n FROM "Abastecimiento" a JOIN "Producto" p ON p."ProId" = a."AbaProId" WHERE a."AbaAct" AND NOT EXISTS (SELECT 1 FROM "ProveedorCategoria" x WHERE x."PrvCatPrvId" = a."AbaPrvId" AND x."PrvCatCatId" = p."ProCatId")')).rows[0].n === 0);
      const cat2 = (await H(G2.jar, 'GET', '/api/productos/opciones')).json;
      const ajeno = cat2.proveedores.find(x => x.categoria_id !== prov0.categoria_id);
      const mism = await H(G2.jar, 'POST', '/api/productos', { ...prodBase, nombre: 'Prueba Ajeno', proveedores: [{ proveedor_id: ajeno.id }] });
      check('5B.15: con un proveedor de otra categoría, el producto se crea y la categoría se le agrega', mism.status === 201 && mism.json.categoria_agregada_a?.includes(ajeno.nombre), mism.json?.error);
      check('las opciones del formulario traen la categoría de cada proveedor (para filtrar)', cat2.proveedores.every(x => Number.isInteger(x.categoria_id)));
      check('la base rechaza un teléfono de persona sin formato internacional', !(await comoApp(cfg.negocio, cfg.negocio.database, `INSERT INTO "Perfil"("PerCueId", "PerTel") VALUES (gen_random_uuid(), '3101234567')`)).ok);
    }

    console.log('\n── 5B: teléfonos repetidos y cuenta de la empresa proveedora ──');
    {
      const provs = (await pedir(A.jar, '/api/proveedores')).json, miProvId = (await pedir(P.jar, '/api/mi-proveedor')).json?.id;
      const libres = provs.filter(p => p.telefono && p.whatsapp && !p.numero_repetido && p.id !== miProvId);
      const [p1, p2] = libres, repetido = provs.find(p => p.numero_repetido);
      check('la lista marca los proveedores que comparten número con otro (datos viejos)', !!repetido && provs.filter(p => p.numero_repetido).length >= 2);
      const putP = (id, body, jar = A.jar) => pedir(jar, `/api/proveedores/${id}`, { method: 'PUT', body });
      const t1 = await putP(p2.id, { telefono: p1.telefono.replace('+57', '') });
      check('entre proveedores: un teléfono que ya es de otro -> 409 con el nombre del otro', t1.status === 409 && t1.json.error.includes(p1.nombre), JSON.stringify(t1.json));
      check('...también si el WhatsApp es el teléfono de otro', (await putP(p2.id, { whatsapp: p1.telefono })).status === 409);
      check('...y al crear un proveedor nuevo', (await pedir(A.jar, '/api/proveedores', { method: 'POST', body: { nombre: `Prueba Repetido ${sufijo}`, categorias: [p1.categorias[0].id], telefono: p1.whatsapp } })).status === 409);
      check('...pero su propio número sí se guarda (mismo teléfono y WhatsApp)', (await putP(p1.id, { telefono: p1.telefono, whatsapp: p1.telefono })).status === 200 && (await putP(p1.id, { whatsapp: p1.whatsapp })).status === 200);
      const ciudadAntes = repetido.ciudad ?? '';
      check('un repetido que ya existía no impide editar otros datos de ese proveedor', (await putP(repetido.id, { ciudad: 'Ciudad Prueba', telefono: repetido.telefono, whatsapp: repetido.whatsapp })).status === 200);
      await putP(repetido.id, { ciudad: ciudadAntes });
      const mio = await pedir(P.jar, '/api/mi-proveedor', { method: 'PUT', body: { telefono: p1.telefono } });
      check('«Mi empresa»: el proveedor tampoco usa el número de otro, y no se le dice de cuál empresa', mio.status === 409 && !mio.json.error.includes(p1.nombre), JSON.stringify(mio.json));
      // Revisión al salir del campo
      const dup = q => pedir(A.jar, `/api/telefonos/duplicados?${new URLSearchParams(q)}`);
      const d1 = await dup({ numero: p1.telefono.replace('+57', ''), para: 'proveedor' });
      check('al escribir: avisa que el número es de otro proveedor y que no se podrá guardar', d1.status === 200 && d1.json.bloquea && d1.json.proveedores.some(x => x.id === p1.id) && /no se podrá guardar/.test(d1.json.mensaje), JSON.stringify(d1.json));
      check('...editando ese mismo proveedor, su número no cuenta como repetido', !(await dup({ numero: p1.telefono, para: 'proveedor', proveedor: p1.id })).json.bloquea);
      const d3 = await dup({ numero: p1.telefono, para: 'usuario' });
      check('...en un usuario solo avisa (no bloquea)', !d3.json.bloquea && d3.json.mensaje.includes(p1.nombre) && /Revisa/.test(d3.json.mensaje));
      const dRep = await dup({ numero: repetido.telefono, para: 'proveedor', proveedor: repetido.id });
      check('5B.11: el formulario de un proveedor repetido sabe con quién comparte el número (nombre, campo y si está activo)', dRep.json.numero === repetido.telefono
        && dRep.json.proveedores.length > 0 && dRep.json.proveedores.every(x => x.id !== repetido.id && x.nombre && x.campo && 'activo' in x), JSON.stringify(dRep.json));
      check('...un número mal escrito o vacío no da aviso', (await dup({ numero: 'abc', para: 'proveedor' })).json.numero === null);
      const dP = await pedir(P.jar, `/api/telefonos/duplicados?numero=${encodeURIComponent(p1.telefono)}`);
      check('...el proveedor ve que está repetido, pero no de quién', dP.json.bloquea && !dP.json.proveedores.length && !JSON.stringify(dP.json).includes(p1.nombre));
      check('...el empleado no puede consultar números (403)', (await pedir(E.jar, `/api/telefonos/duplicados?numero=${encodeURIComponent(p1.telefono)}`)).status === 403);

      // Cuenta de la empresa proveedora
      const usuarios = async () => (await pedir(A.jar, '/api/admin/usuarios')).json;
      const cuentaPrv = (await usuarios()).find(u => u.email === 'proveedor@vivero.com');
      check('la cuenta del proveedor muestra su empresa', cuentaPrv?.empresa?.id === miProvId, JSON.stringify(cuentaPrv?.empresa));
      const emps = (await pedir(A.jar, '/api/admin/usuarios/empresas')).json;
      check('la lista de empresas dice cuáles ya tienen cuenta', emps.find(x => x.id === miProvId)?.cuentaId === cuentaPrv.id && emps.some(x => !x.cuentaId));
      const nuevoU = body => pedir(A.jar, '/api/admin/usuarios', { method: 'POST', body: { nombre: 'Contacto', apellidos: 'Prueba', ...body } });
      check('una empresa con cuenta no recibe otra (409)', (await nuevoU({ email: `test-emp1-${sufijo}@vivero.test`, rol: 'proveedor', empresa_id: miProvId })).status === 409);
      check('solo una cuenta con rol Proveedor se vincula a una empresa (400)', (await nuevoU({ email: `test-emp2-${sufijo}@vivero.test`, rol: 'empleado', empresa_id: p2.id })).status === 400);
      const emailEmp = `test-emp3-${sufijo}@vivero.test`;
      const cu = await nuevoU({ email: emailEmp, rol: 'proveedor', empresa_id: p2.id, telefono: p2.telefono, cargo: 'Ventas' });
      check('crear la cuenta de una empresa: queda vinculada (y su contacto puede tener el número de la empresa)', cu.status === 201 && (await usuarios()).find(u => u.id === cu.json.id)?.empresa?.id === p2.id, JSON.stringify(cu.json));
      const sesionVieja = await entrar(emailEmp, cu.json.claveTemporal);
      check('el contacto entra y ve «Mi empresa» de su empresa', sesionVieja.status === 200 && (await pedir(sesionVieja.jar, '/api/mi-proveedor')).json?.id === p2.id);
      // Cambio de persona de contacto
      check('cambiar contacto: solo en cuentas de empresa (400) y solo el administrador (403)',
        (await pedir(A.jar, `/api/admin/usuarios/${cuentaPrv.id === cu.json.id ? '' : (await usuarios()).find(u => u.email === 'empleado@vivero.com').id}/cambiar-contacto`, { method: 'POST', body: { nombre: 'A', apellidos: 'B' } })).status === 400
        && (await pedir(G2.jar, `/api/admin/usuarios/${cu.json.id}/cambiar-contacto`, { method: 'POST', body: { nombre: 'A', apellidos: 'B' } })).status === 403);
      check('cambiar contacto sin nombre -> 400', (await pedir(A.jar, `/api/admin/usuarios/${cu.json.id}/cambiar-contacto`, { method: 'POST', body: { nombre: '', apellidos: 'B' } })).status === 400);
      const emailNuevo = `test-emp4-${sufijo}@vivero.test`;
      const cc = await pedir(A.jar, `/api/admin/usuarios/${cu.json.id}/cambiar-contacto`, { method: 'POST', body: { nombre: 'María', apellidos: 'Nueva', telefono: '310 555 0199', email: emailNuevo } });
      check('cambiar contacto -> nueva clave temporal para el nuevo correo', cc.status === 200 && cc.json.claveTemporal?.length === 14 && cc.json.email === emailNuevo && cc.json.empresa?.id === p2.id, JSON.stringify({ ...cc.json, claveTemporal: '…' }));
      check('...quien atendía antes pierde el acceso (sesión cerrada y la clave vieja ya no sirve)',
        (await pedir(sesionVieja.jar, '/api/auth/refresh', { method: 'POST' })).status === 401 && (await entrar(emailEmp, cu.json.claveTemporal)).status === 401);
      const tras = (await usuarios()).find(u => u.id === cu.json.id);
      check('...la cuenta sigue siendo de la empresa, con los datos de la nueva persona',
        tras.empresa?.id === p2.id && tras.nombre === 'María' && tras.telefono === '+573105550199' && !tras.cargo, JSON.stringify(tras));
      const hist0 = (await pedir(A.jar, `/api/proveedores/${p2.id}/contactos`)).json;
      check('5B.4: ...pero los del anterior NO se borran: quedan en el historial, inactivos, con su cargo y su correo',
        hist0.some(h => h.nombre === 'Contacto' && !h.vigente && h.cargo === 'Ventas' && h.email === emailEmp && !!h.hasta) && hist0.some(h => h.nombre === 'María' && h.vigente && h.email === emailNuevo), JSON.stringify(hist0));
      check('...la nueva persona entra con su clave y ve la misma empresa', await (async () => { const s = await entrar(emailNuevo, cc.json.claveTemporal); return s.status === 200 && (await pedir(s.jar, '/api/mi-proveedor')).json?.id === p2.id; })());
      check('...y queda en la auditoría con la persona anterior y la nueva', (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'contacto_cambiado' ORDER BY "AudId" DESC LIMIT 1`)).rows[0]?.detalle?.includes('"antes":"Contacto Prueba"'));
      // Desvincular: deja de ser proveedor o se quita la empresa
      check('al cambiar el rol a uno que no es Proveedor, la cuenta se desvincula de la empresa',
        (await pedir(A.jar, `/api/admin/usuarios/${cu.json.id}`, { method: 'PATCH', body: { rol: 'empleado' } })).status === 200 && !(await usuarios()).find(u => u.id === cu.json.id).empresa
        && (await pedir(A.jar, '/api/admin/usuarios/empresas')).json.find(x => x.id === p2.id).cuentaId === null);

      console.log('\n── 5B.4: cuenta titular de la empresa, cambio de contacto e historial ──');
      const cu2 = await nuevoU({ email: `test-emp5-${sufijo}@vivero.test`, rol: 'proveedor', empresa_id: p2.id, empresa_tipo: 'contacto', nombre: 'Pedro', apellidos: 'Contacto' });
      const emailTit = `test-tit1-${sufijo}@vivero.test`;
      const tit = await nuevoU({ email: emailTit, rol: 'proveedor', empresa_id: p2.id, empresa_tipo: 'titular', nombre: 'Tatiana', apellidos: 'Titular' });
      check('crear la cuenta del titular de una empresa que ya tiene contacto', cu2.status === 201 && tit.status === 201
        && (await usuarios()).find(u => u.id === tit.json.id)?.empresa?.tipo === 'titular', JSON.stringify(tit.json));
      check('...la lista de empresas dice cuál ya tiene titular; una segunda cuenta titular -> 409; tipo inválido -> 400',
        (await pedir(A.jar, '/api/admin/usuarios/empresas')).json.find(x => x.id === p2.id)?.titularId === tit.json.id
        && (await nuevoU({ email: `test-tit2-${sufijo}@vivero.test`, rol: 'proveedor', empresa_id: p2.id, empresa_tipo: 'titular' })).status === 409
        && (await nuevoU({ email: `test-tit3-${sufijo}@vivero.test`, rol: 'proveedor', empresa_id: p2.id, empresa_tipo: 'dueño' })).status === 400);
      const T = await entrar(emailTit, tit.json.claveTemporal), C2 = await entrar(`test-emp5-${sufijo}@vivero.test`, cu2.json.claveTemporal);
      const miT = (await pedir(T.jar, '/api/mi-proveedor')).json;
      check('el titular entra y ve «Mi empresa» de su empresa, con la persona de contacto actual', miT?.id === p2.id && miT.tipo_cuenta === 'titular' && miT.contacto?.nombre === 'Pedro', JSON.stringify(miT));
      check('...su cuenta se reconoce como titular (menú «Titular»)', (await pedir(T.jar, '/api/me')).json?.empresa?.tipo === 'titular');
      check('la cuenta de contacto ve su empresa pero NO cambia el contacto ni ve el historial (403)', (await pedir(C2.jar, '/api/mi-proveedor')).json?.tipo_cuenta === 'contacto'
        && (await pedir(C2.jar, '/api/mi-proveedor/contacto', { method: 'POST', body: { nombre: 'X', apellidos: 'Y' } })).status === 403
        && (await pedir(C2.jar, '/api/mi-proveedor/contactos')).status === 403);
      const directo = (jar, cuenta) => fetch(`http://127.0.0.1:${ID_PORT}/interno/cuentas/${cuenta}/nuevo-contacto`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jar.c.get('access')}` }, body: JSON.stringify({ empresa: 'X', despues: 'Intruso' }) }).then(r => r.status);
      check('identidad confirma con el negocio que quien pide es el titular: el contacto (403) y un titular sobre otra empresa (403) no pueden',
        await directo(C2.jar, cu2.json.id) === 403 && await directo(T.jar, cuentaPrv.id) === 403);
      check('cambiar contacto sin nombre -> 400', (await pedir(T.jar, '/api/mi-proveedor/contacto', { method: 'POST', body: { nombre: '', apellidos: 'B' } })).status === 400);
      const emailNuevo2 = `test-emp6-${sufijo}@vivero.test`;
      const ct = await pedir(T.jar, '/api/mi-proveedor/contacto', { method: 'POST', body: { nombre: 'Laura', apellidos: 'Nueva', telefono: '311 555 0123', email: emailNuevo2 } });
      check('el titular cambia a la persona de contacto (correo nuevo y clave temporal; sin correo configurado, la ve para entregarla)',
        ct.status === 200 && ct.json.email === emailNuevo2 && ct.json.por === 'titular' && ct.json.claveTemporal?.length === 14, JSON.stringify({ ...ct.json, claveTemporal: '…' }));
      check('...quien atendía antes pierde el acceso', (await pedir(C2.jar, '/api/auth/refresh', { method: 'POST' })).status === 401);
      check('...la persona nueva entra a la misma empresa', await (async () => { const s = await entrar(emailNuevo2, ct.json.claveTemporal); return s.status === 200 && (await pedir(s.jar, '/api/mi-proveedor')).json?.id === p2.id; })());
      const histT = (await pedir(T.jar, '/api/mi-proveedor/contactos')).json;
      check('...el historial: Pedro inactivo (con su correo y fecha de salida), Laura y el titular vigentes',
        histT.some(h => h.nombre === 'Pedro' && !h.vigente && h.email === `test-emp5-${sufijo}@vivero.test` && !!h.hasta)
        && histT.filter(h => h.vigente && h.tipo === 'contacto').length === 1 && histT.some(h => h.nombre === 'Laura' && h.vigente) && histT.some(h => h.tipo === 'titular' && h.vigente), JSON.stringify(histT));
      check('...queda en la auditoría (por el titular) y en la bitácora de seguridad',
        JSON.parse((await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'contacto_cambiado' ORDER BY "AudId" DESC LIMIT 1`)).rows[0].detalle).por === 'titular'
        && (await idDb.query(`SELECT 1 FROM "BitacoraSeguridad" WHERE "BitSegTip" = 'contacto_cambiado' AND "BitSegEmaInt" = $1`, [emailNuevo2])).rowCount === 1);
      const avisoG = (await pedir(G2.jar, '/api/notificaciones')).json.items.find(i => i.tipo === 'contacto_cambiado' && i.titulo.includes(p2.nombre) && i.detalle.includes('Laura'));
      check('campana: el gerente y el administrador ven «Cambió el contacto de…», que se puede quitar', !!avisoG?.descartable && /titular/.test(avisoG.detalle)
        && (await pedir(A.jar, '/api/notificaciones')).json.items.some(i => i.id === avisoG.id), JSON.stringify(avisoG));
      check('...el empleado y el titular no lo reciben', !(await pedir(E.jar, '/api/notificaciones')).json.items.some(i => i.tipo === 'contacto_cambiado')
        && !(await pedir(T.jar, '/api/notificaciones')).json.items.some(i => i.tipo === 'contacto_cambiado'));
      check('...el gerente lo quita y deja de verlo; el administrador lo sigue viendo', (await pedir(G2.jar, '/api/notificaciones/quitar', { method: 'POST', body: { id: avisoG.id } })).status === 200
        && !(await pedir(G2.jar, '/api/notificaciones')).json.items.some(i => i.id === avisoG.id) && (await pedir(A.jar, '/api/notificaciones')).json.items.some(i => i.id === avisoG.id));
      check('el administrador no usa «Cambiar persona de contacto» en la cuenta del titular (400)', (await pedir(A.jar, `/api/admin/usuarios/${tit.json.id}/cambiar-contacto`, { method: 'POST', body: { nombre: 'A', apellidos: 'B' } })).status === 400);
      check('el historial lo ven quienes consultan proveedores, no un proveedor (403)', (await pedir(E.jar, `/api/proveedores/${p2.id}/contactos`)).json?.length === histT.length
        && (await pedir(P.jar, `/api/proveedores/${p2.id}/contactos`)).status === 403);
      check('quitar la empresa al titular: queda inactivo en el historial (no se borra)', (await pedir(A.jar, `/api/admin/usuarios/${tit.json.id}`, { method: 'PATCH', body: { empresa_id: null } })).status === 200
        && (await pedir(E.jar, `/api/proveedores/${p2.id}/contactos`)).json.some(h => h.tipo === 'titular' && h.nombre === 'Tatiana' && !h.vigente));
      check('la app no puede borrar el historial de contactos', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "ProveedorContacto" WHERE false')).ok);
      await pedir(A.jar, `/api/admin/usuarios/${cu2.json.id}`, { method: 'PATCH', body: { empresa_id: null } });   // p2 vuelve a quedar sin cuenta

      // Empresa con titular pero SIN persona de contacto: el titular la agrega (se crea su cuenta)
      const tit4 = await nuevoU({ email: `test-tit4-${sufijo}@vivero.test`, rol: 'proveedor', empresa_id: p2.id, empresa_tipo: 'titular', nombre: 'Tomás', apellidos: 'Titular' });
      const T4 = await entrar(`test-tit4-${sufijo}@vivero.test`, tit4.json.claveTemporal);
      check('titular de una empresa sin contacto: ve su empresa sin persona de contacto', (await pedir(T4.jar, '/api/mi-proveedor')).json?.contacto === null);
      const crearDirecto = jar => fetch(`http://127.0.0.1:${ID_PORT}/interno/cuentas/contacto-empresa`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jar.c.get('access')}` }, body: JSON.stringify({ email: `test-intruso-${sufijo}@vivero.test`, despues: 'Intruso' }) }).then(r => r.status);
      check('...sin correo no se agrega (400); identidad no crea la cuenta si quien pide no es titular de una empresa sin contacto (403)',
        (await pedir(T4.jar, '/api/mi-proveedor/contacto', { method: 'POST', body: { nombre: 'Ana', apellidos: 'Primera' } })).status === 400
        && await crearDirecto(P.jar) === 403 && await crearDirecto(E.jar) === 403);
      const emailPrim = `test-emp7-${sufijo}@vivero.test`;
      const ag = await pedir(T4.jar, '/api/mi-proveedor/contacto', { method: 'POST', body: { nombre: 'Ana', apellidos: 'Primera', telefono: '311 555 0456', email: emailPrim } });
      check('el titular agrega la persona de contacto: se crea su cuenta (rol Proveedor) con clave temporal', ag.status === 200 && ag.json.nueva === true && ag.json.email === emailPrim
        && (await usuarios()).find(u => u.email === emailPrim)?.empresa?.tipo === 'contacto' && (await usuarios()).find(u => u.email === emailPrim)?.rol === 'proveedor', JSON.stringify({ ...ag.json, claveTemporal: '…' }));
      check('...la persona entra a su empresa y el titular la ve como contacto, vigente en el historial', await (async () => {
        const s = await entrar(emailPrim, ag.json.claveTemporal); const mi = (await pedir(s.jar, '/api/mi-proveedor')).json;
        return mi?.id === p2.id && mi.tipo_cuenta === 'contacto' && (await pedir(T4.jar, '/api/mi-proveedor')).json.contacto?.nombre === 'Ana'
          && (await pedir(T4.jar, '/api/mi-proveedor/contactos')).json.some(h => h.nombre === 'Ana' && h.vigente && h.email === emailPrim); })());
      const avisoN = (await pedir(G2.jar, '/api/notificaciones')).json.items.find(i => i.tipo === 'contacto_cambiado' && i.detalle.includes('Ana'));
      check('...campana del gerente: «Nuevo personal en…» (5B.10: «Personal»)', avisoN?.titulo === `Nuevo personal en ${p2.nombre}` && /titular/.test(avisoN.detalle), JSON.stringify(avisoN));
      check('...con un correo que ya existe no se crea otra cuenta (409)', await (async () => {
        await pedir(A.jar, `/api/admin/usuarios/${(await usuarios()).find(u => u.email === emailPrim).id}`, { method: 'PATCH', body: { empresa_id: null } });
        const rep = await pedir(T4.jar, '/api/mi-proveedor/contacto', { method: 'POST', body: { nombre: 'B', apellidos: 'C', email: emailPrim } });
        return rep.status === 409; })());

      console.log('\n── 5B.10: «Titular» y «Personal»; el administrador agrega al Personal ──');
      check('Usuarios marca al titular de una empresa sin personal', (await usuarios()).find(u => u.id === tit4.json.id)?.empresa?.sinPersonal === true);
      const urlPer = id => `/api/admin/usuarios/empresas/${id}/personal`, emailAdm = `test-emp8-${sufijo}@vivero.test`;
      check('agregar personal: sin correo (400), el gerente no puede (403), empresa que no existe (404)',
        (await pedir(A.jar, urlPer(p2.id), { method: 'POST', body: { nombre: 'Rosa', apellidos: 'Admin' } })).status === 400
        && (await pedir(G2.jar, urlPer(p2.id), { method: 'POST', body: { nombre: 'Rosa', apellidos: 'Admin', email: emailAdm } })).status === 403
        && (await pedir(A.jar, urlPer(999999), { method: 'POST', body: { nombre: 'Rosa', apellidos: 'Admin', email: emailAdm } })).status === 404);
      const agA = await pedir(A.jar, urlPer(p2.id), { method: 'POST', body: { nombre: 'Rosa', apellidos: 'Admin', telefono: '311 555 0789', email: emailAdm } });
      check('el administrador agrega el personal de la empresa: cuenta nueva (rol Proveedor), vinculada y con clave temporal', agA.status === 201 && agA.json.nueva === true && agA.json.por === 'administrador'
        && agA.json.claveTemporal?.length === 14 && (await usuarios()).find(u => u.email === emailAdm)?.empresa?.tipo === 'contacto', JSON.stringify({ ...agA.json, claveTemporal: '…' }));
      check('...la persona entra a su empresa; el titular ya no sale «sin personal»', await (async () => { const s = await entrar(emailAdm, agA.json.claveTemporal);
        return (await pedir(s.jar, '/api/mi-proveedor')).json?.id === p2.id && (await usuarios()).find(u => u.id === tit4.json.id)?.empresa?.sinPersonal === false; })());
      check('...campana del gerente: «Nuevo personal en…», registrado por el administrador', (await pedir(G2.jar, '/api/notificaciones')).json.items
        .some(i => i.titulo === `Nuevo personal en ${p2.nombre}` && i.detalle.includes('Rosa') && /administrador/.test(i.detalle)));
      const cambioA = await pedir(A.jar, urlPer(p2.id), { method: 'POST', body: { nombre: 'Sara', apellidos: 'Cambio', telefono: '311 555 0790' } });
      check('...con personal ya registrado, la misma ruta lo CAMBIA (detalle del proveedor): misma cuenta, clave nueva, Rosa queda inactiva', cambioA.status === 200 && cambioA.json.nueva === false
        && cambioA.json.email === emailAdm && cambioA.json.por === 'administrador'
        && (await pedir(E.jar, `/api/proveedores/${p2.id}/contactos`)).json.some(h => h.nombre === 'Rosa' && !h.vigente)
        && (await pedir(E.jar, `/api/proveedores/${p2.id}/contactos`)).json.some(h => h.nombre === 'Sara' && h.vigente && h.tipo === 'contacto'), JSON.stringify({ ...cambioA.json, claveTemporal: '…' }));
      await pedir(A.jar, `/api/admin/usuarios/${(await usuarios()).find(u => u.email === emailAdm).id}`, { method: 'PATCH', body: { empresa_id: null } });
      await pedir(A.jar, `/api/admin/usuarios/${tit4.json.id}`, { method: 'PATCH', body: { empresa_id: null } });
    }

    console.log('\n── 5B.1: nombre y logo de la empresa, logo de cada proveedor y textos neutros ──');
    {
      const info0 = (await pedir(null, '/api/catalogo/info')).json;
      check('el catálogo da el nombre (de Parámetros) y la dirección del logo', !!info0.nombre && /^\/api\/catalogo\/logo\?v=/.test(info0.logo), JSON.stringify({ n: info0.nombre, l: info0.logo }));
      const base = await pedir(null, '/api/catalogo/logo');
      check('sin logo propio, el logo de instalación se sirve sin sesión', base.status === 200 && base.res.headers.get('content-type') === 'image/png');
      check('el gerente NO cambia el logo de la empresa (403); el valor tampoco se escribe a mano (400)',
        (await pedir(G2.jar, '/api/parametros/logo', { method: 'PUT', raw: PNG, tipo: 'image/png' })).status === 403
        && (await pedir(A.jar, '/api/parametros/empresa.logo', { method: 'PUT', body: { valor: 'x' } })).status === 400);
      check('logo que no es imagen -> 400; tipo no permitido -> 415', (await pedir(A.jar, '/api/parametros/logo', { method: 'PUT', raw: Buffer.from('<svg onload=alert(1)>'), tipo: 'image/png' })).status === 400
        && (await pedir(A.jar, '/api/parametros/logo', { method: 'PUT', raw: Buffer.from('%PDF-1.4'), tipo: 'application/pdf' })).status === 415);
      const up = await pedir(A.jar, '/api/parametros/logo', { method: 'PUT', raw: PNG, tipo: 'image/png' });
      check('5B.6: el administrador sube el logo de la empresa (carpeta del proyecto: identidad/subidas)', up.status === 200 && /^identidad\/subidas\/logo-[0-9a-f]{8}\.png$/.test(up.json.valor), JSON.stringify(up.json));
      const servido = await pedir(null, '/api/catalogo/logo');
      check('...el catálogo, el ingreso y los correos ya lo usan (público, aislado)', servido.status === 200 && servido.res.headers.get('etag') !== base.res.headers.get('etag')
        && /sandbox/.test(servido.res.headers.get('content-security-policy')) && (await pedir(null, '/api/catalogo/info')).json.logo.endsWith(`?v=${up.json.valor.split('-').pop().slice(0, 8)}`));
      check('5B.6: ...el archivo queda en la carpeta de imágenes (en pruebas, una temporal: el proyecto no se toca) y no en un repositorio', fs.existsSync(path.join(IMGP, up.json.valor))
        && !fs.existsSync(path.join(RAIZ, 'public', 'img', up.json.valor)) && (await ngDb.query(`SELECT 1 FROM "Archivo" WHERE "ArcCreEn" >= $1 AND "ArcTip" LIKE 'logo%'`, [inicio])).rowCount === 0);
      const up2 = await pedir(A.jar, '/api/parametros/logo', { method: 'PUT', raw: PNG, tipo: 'image/png' });
      await sleep(200);
      check('al reemplazarlo, el anterior se borra del disco (no quedan copias)', up2.status === 200 && !fs.existsSync(path.join(IMGP, up.json.valor)) && fs.existsSync(path.join(IMGP, up2.json.valor)));
      check('quitar el logo -> vuelve el de instalación', (await pedir(A.jar, '/api/parametros/logo', { method: 'DELETE' })).json?.valor === ''
        && (await pedir(null, '/api/catalogo/logo')).res.headers.get('etag') === base.res.headers.get('etag'));
      check('el cambio de logo queda en la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'parametro_modificado' AND "AudDet" LIKE 'empresa.logo = %'`)).rowCount >= 3);
      const params = (await pedir(A.jar, '/api/parametros')).json;
      check('Parámetros: «Nombre de la empresa» y «Logo» (en «Imagen de la empresa» desde la 5B.2; ya no «del vivero»)', params.some(p => p.clave === 'empresa.logo' && p.tipo === 'imagen' && p.grupo === 'Imagen de la empresa')
        && params.find(p => p.clave === 'empresa.nombre').descripcion === 'Nombre de la empresa' && !params.some(p => /vivero/i.test(`${p.grupo} ${p.descripcion} ${p.ayuda || ''}`)));

      // Logo de cada empresa proveedora: lo sube ella misma desde «Mi empresa» o el administrador desde Proveedores
      const miProv = (await pedir(P.jar, '/api/mi-proveedor')).json;
      const lp = await pedir(P.jar, '/api/mi-proveedor/logo', { method: 'PUT', raw: WEBP, tipo: 'image/webp' });
      check('«Mi empresa»: el proveedor sube el logo de su empresa', lp.status === 200 && /^\/img\/proveedores\/subidas\/[a-z0-9_-]+\.webp$/.test(lp.json.logo_url) && lp.json.id === miProv.id, JSON.stringify(lp.json));
      check('...su cuenta se ve con ese logo y con su empresa (es la cuenta de la empresa)', await (async () => { const me = (await pedir(P.jar, '/api/me')).json; return me.fotoUrl === lp.json.logo_url && me.empresa?.nombre === miProv.nombre; })());
      check('...quien consulta proveedores lo ve en la lista y puede abrirlo; el proveedor también', (await pedir(E.jar, '/api/proveedores')).json.find(x => x.id === miProv.id)?.logo_url === lp.json.logo_url
        && (await pedir(E.jar, lp.json.logo_url)).status === 200 && (await pedir(P.jar, lp.json.logo_url)).status === 200);
      const otraEmpresa = (await pedir(A.jar, '/api/proveedores')).json.find(x => x.id !== miProv.id);
      const la = await pedir(A.jar, `/api/proveedores/${otraEmpresa.id}/logo`, { method: 'PUT', raw: PNG, tipo: 'image/png' });
      check('el administrador sube el logo de otra empresa desde Proveedores', la.status === 200 && !!la.json.logo_url);
      check('...pero un proveedor NO cambia el logo de otra empresa (403)', (await pedir(P.jar, `/api/proveedores/${otraEmpresa.id}/logo`, { method: 'PUT', raw: PNG, tipo: 'image/png' })).status === 403);
      check('el empleado (solo consulta) NO cambia logos (403)', (await pedir(E.jar, `/api/proveedores/${otraEmpresa.id}/logo`, { method: 'DELETE' })).status === 403);
      check('la cuenta de la empresa se ve con su logo en Usuarios', (await pedir(A.jar, '/api/admin/usuarios')).json.find(u => u.empresa?.id === miProv.id)?.fotoUrl === lp.json.logo_url);
      const quitado = await pedir(P.jar, '/api/mi-proveedor/logo', { method: 'DELETE' });
      check('quitar el logo de la empresa -> sin logo (se ven sus iniciales)', quitado.status === 200 && quitado.json.logo_url === null && (await pedir(P.jar, '/api/me')).json.fotoUrl === null);
      check('cada cambio de logo de proveedor queda en la auditoría', (await ngDb.query(`SELECT count(*)::int n FROM "Auditoria" WHERE "AudAcc" = 'proveedor_logo'`)).rows[0].n >= 3);
      check('el proveedor sigue sin subir fotos de perfil ni documentos (mensaje neutro)', await (async () => { const r = await pedir(P.jar, '/api/me/foto', { method: 'PUT', raw: PNG, tipo: 'image/png' }); return r.status === 403 && !/vivero/i.test(r.json.error) && /Mi empresa/.test(r.json.error); })());

      // Ningún nombre de empresa escrito en lo que ve la gente
      const quemado = ['public/app.html', 'public/login.html', 'public/index.html', 'public/js/app.js', 'public/js/catalogo.js', 'public/js/pages/perfil.js', 'public/js/pages/mi-empresa.js',
        'public/js/pages/proveedores.js', 'public/js/pages/inventario.js', 'public/js/pages/repositorios.js', 'src/repositorios.js', 'src/routes/me.js', 'src/routes/documentos.js',
        'identidad/lib/avisos.js', 'identidad/lib/plantilla-correo.js', 'public/js/catalogo-proveedor.js', 'public/js/pages/mis-articulos.js', 'public/js/filtros.js', 'public/js/whatsapp.js', 'public/js/pages/plantillas.js', 'src/routes/plantillas.js', 'public/js/historial-contacto.js', 'src/routes/contactos-proveedor.js'].filter(f => /Las Magnolias|el vivero|del vivero|\/vivero\//i.test(fs.readFileSync(path.join(RAIZ, f), 'utf8')));
      check('ninguna pantalla ni correo tiene el nombre de la empresa ni «vivero» escrito en el código', quemado.length === 0, quemado.join(', '));
      check('el proveedor ve «Personal» o «Titular» en vez de «Mi perfil» (5B.10), y ya no «Persona de contacto»', /'Personal'/.test(fs.readFileSync(path.join(RAIZ, 'public/js/pages/perfil.js'), 'utf8'))
        && !['public/js/app.js', 'public/js/pages/perfil.js', 'public/js/pages/mi-empresa.js', 'public/js/pages/usuarios.js', 'public/js/pages/proveedores.js', 'public/js/personal.js', 'identidad/lib/avisos.js']
          .some(f => /persona de contacto/i.test(fs.readFileSync(path.join(RAIZ, f), 'utf8').replace(/^\s*\/\/.*$/gm, ''))));
    }

    console.log('\n── 5B.2: imágenes de la empresa y de cada categoría (subida → instalación → genérica) ──');
    {
      const info = (await pedir(null, '/api/catalogo/info')).json;
      check('el catálogo da las direcciones del banner y del fondo del ingreso (no el id del archivo)', info.banner === '/api/catalogo/imagen/banner?v=base' && info.login === '/api/catalogo/imagen/login?v=base' && !('imagen.banner' in info), JSON.stringify({ b: info.banner, l: info.login }));
      const ban0 = await pedir(null, '/api/catalogo/imagen/banner'), log0 = await pedir(null, '/api/catalogo/imagen/login');
      check('sin imagen propia se sirven las de instalación (public/img/identidad), sin sesión', ban0.status === 200 && ban0.res.headers.get('content-type') === 'image/webp' && log0.status === 200 && log0.res.headers.get('content-type') === 'image/webp');
      check('...se revalidan (ETag → 304) y van aisladas', /no-cache/.test(ban0.res.headers.get('cache-control')) && /sandbox/.test(ban0.res.headers.get('content-security-policy'))
        && (await pedir(null, '/api/catalogo/imagen/banner', { headers: { 'if-none-match': ban0.res.headers.get('etag') } })).status === 304);
      check('una imagen de empresa que no existe -> 404', (await pedir(null, '/api/catalogo/imagen/otra')).status === 404 && (await pedir(A.jar, '/api/parametros/imagen/otra', { method: 'PUT', raw: WEBP, tipo: 'image/webp' })).status === 404);
      check('el gerente no cambia las imágenes de la empresa (403)', (await pedir(G2.jar, '/api/parametros/imagen/banner', { method: 'PUT', raw: WEBP, tipo: 'image/webp' })).status === 403);
      const upB = await pedir(A.jar, '/api/parametros/imagen/banner', { method: 'PUT', raw: WEBP, tipo: 'image/webp' });
      check('5B.6: el administrador sube el banner (carpeta del proyecto: identidad/subidas)', upB.status === 200 && /^identidad\/subidas\/banner-[0-9a-f]{8}\.webp$/.test(upB.json.valor)
        && fs.existsSync(path.join(IMGP, upB.json.valor)), JSON.stringify(upB.json));
      const ban1 = await pedir(null, '/api/catalogo/imagen/banner');
      check('...el catálogo y el Inicio ya lo usan; con «base=1» se sigue viendo la de instalación', ban1.res.headers.get('etag') !== ban0.res.headers.get('etag')
        && (await pedir(null, '/api/catalogo/info')).json.banner === `/api/catalogo/imagen/banner?v=${upB.json.valor.split('-').pop().slice(0, 8)}`
        && (await pedir(null, '/api/catalogo/imagen/banner?base=1')).res.headers.get('etag') === ban0.res.headers.get('etag'));
      const quitaB = await pedir(A.jar, '/api/parametros/imagen/banner', { method: 'DELETE' });
      check('quitarlo vuelve a la de instalación, borra el archivo del disco y queda en la auditoría', quitaB.status === 200 && quitaB.json.valor === ''
        && (await pedir(null, '/api/catalogo/imagen/banner')).res.headers.get('etag') === ban0.res.headers.get('etag') && (await sleep(200), !fs.existsSync(path.join(IMGP, upB.json.valor)))
        && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudDet" LIKE 'imagen.banner = %'`)).rowCount === 2);
      const upL = await pedir(A.jar, '/api/parametros/imagen/login', { method: 'PUT', raw: PNG, tipo: 'image/png' });
      check('el fondo del ingreso también se sube (PNG)', upL.status === 200 && (await pedir(null, '/api/catalogo/imagen/login')).res.headers.get('content-type') === 'image/png');
      await pedir(A.jar, '/api/parametros/imagen/login', { method: 'DELETE' });

      const cat1 = (await pedir(A.jar, '/api/categorias?todas=1')).json.find(c => c.nombre === 'Plantas');
      check('cada categoría trae su imagen (dirección fija), la de instalación y si tiene una propia', cat1?.imagen_url === `/api/catalogo/categorias/${cat1?.id}/imagen?v=base`
        && cat1.imagen_base === `/api/catalogo/categorias/${cat1.id}/imagen?base=1` && cat1.imagen_propia === false, JSON.stringify(cat1 && { u: cat1.imagen_url, b: cat1.imagen_base }));
      const c0 = await pedir(null, cat1.imagen_url);
      check('sin imagen propia se ve la de instalación (public/img/categorias), sin sesión', c0.status === 200 && c0.res.headers.get('content-type') === 'image/webp');
      check('el empleado no cambia la imagen de una categoría (403)', (await pedir(E.jar, `/api/categorias/${cat1.id}/imagen`, { method: 'PUT', raw: WEBP, tipo: 'image/webp' })).status === 403);
      const upC = await pedir(G2.jar, `/api/categorias/${cat1.id}/imagen`, { method: 'PUT', raw: WEBP, tipo: 'image/webp' });
      check('el gerente sube la imagen de la categoría', upC.status === 200 && upC.json.imagen_propia === true && upC.json.imagen_url !== cat1.imagen_url, JSON.stringify(upC.json?.imagen_url));
      const prodCat = (await ngDb.query('SELECT "ProImaUrl" AS u FROM "Producto" WHERE "ProCatId" = $1 LIMIT 1', [cat1.id])).rows[0];
      check('...y la ven sus productos sin foto (misma dirección fija)', prodCat?.u === `/api/catalogo/categorias/${cat1.id}/imagen`
        && (await pedir(null, prodCat.u)).res.headers.get('etag') !== c0.res.headers.get('etag'), prodCat?.u);
      check('...y el catálogo público lista la categoría con la imagen nueva', (await pedir(null, '/api/catalogo/categorias')).json.find(c => c.nombre === 'Plantas')?.imagen_url === upC.json.imagen_url);
      const quitaC = await pedir(G2.jar, `/api/categorias/${cat1.id}/imagen`, { method: 'DELETE' });
      check('quitarla vuelve a la de instalación y queda en la auditoría', quitaC.status === 200 && quitaC.json.imagen_propia === false
        && (await pedir(null, cat1.imagen_url)).res.headers.get('etag') === c0.res.headers.get('etag')
        && (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'categoria_imagen' AND "AudEntId"::text = $1`, [String(cat1.id)])).rowCount === 2);
      const nuevaCat = await pedir(G2.jar, '/api/categorias', { method: 'POST', body: { nombre: 'Prueba Sin Imagen' } });
      const gen = await pedir(null, `/api/catalogo/categorias/${nuevaCat.json?.id}/imagen`);
      check('una categoría nueva usa la imagen genérica (SVG aislado)', nuevaCat.status === 201 && gen.status === 200 && gen.res.headers.get('content-type') === 'image/svg+xml' && /sandbox/.test(gen.res.headers.get('content-security-policy')));
      check('una categoría que no existe -> 404', (await pedir(null, '/api/catalogo/categorias/999999/imagen')).status === 404);

      const IMGD = path.join(RAIZ, 'public', 'img');
      check('public/img ordenada por tipo: identidad/, categorias/, genericas/ (y proveedores/ si ya hay logos subidos), nada suelto', fs.readdirSync(IMGD).every(d => ['categorias', 'genericas', 'identidad', 'proveedores'].includes(d))
        && fs.readFileSync(path.join(RAIZ, '.gitignore'), 'utf8').includes('public/img/*/subidas/')
        && ['logo.svg', 'login.svg', 'banner.svg', 'categoria.svg'].every(f => fs.existsSync(path.join(IMGD, 'genericas', f))), fs.readdirSync(IMGD).join(','));
      check('...las genéricas no llevan nombre de empresa ni «vivero»', fs.readdirSync(path.join(IMGD, 'genericas')).every(f => !/vivero|magnolias/i.test(fs.readFileSync(path.join(IMGD, 'genericas', f), 'utf8'))));
      check('ninguna pantalla usa una imagen de la empresa por ruta fija', !['public/index.html', 'public/login.html', 'public/js/pages/dashboard.js'].some(f => /\/img\/(identidad|hero|login|logo)/.test(fs.readFileSync(path.join(RAIZ, f), 'utf8'))));
    }

    console.log('\n── Separación de servicios y bases ──');
    check('la API del negocio NO recibe credenciales de identidad ni la llave privada', !Object.keys(envNg).some(k => /IDENTIDAD_(DB|USER|PASSWORD)|PRIVATE|PG_ADMIN/.test(k)));
    check('el servicio de identidad NO recibe credenciales del negocio', !Object.keys(envId).some(k => /NEGOCIO_|PG_ADMIN/.test(k)));
    check('el correo: identidad recibe su configuración (con npm start) y el negocio nunca la clave',
      ['SMTP_HOST', 'SMTP_PUERTO', 'SMTP_USUARIO', 'SMTP_CLAVE', 'SMTP_REMITENTE'].every(k => k in envId) && !Object.keys(envNg).some(k => /SMTP/.test(k)));
    check('usuario de identidad NO puede entrar a la base del negocio', !(await comoApp(cfg.identidad, cfg.negocio.database, 'SELECT 1')).ok);
    check('usuario del negocio NO puede entrar a la base de identidad', !(await comoApp(cfg.negocio, cfg.identidad.database, 'SELECT 1')).ok);
    check('la app NO puede crear ni borrar tablas', !(await comoApp(cfg.negocio, cfg.negocio.database, 'CREATE TABLE intruso(x int)')).ok && !(await comoApp(cfg.negocio, cfg.negocio.database, 'DROP TABLE "Producto"')).ok);
    const ins = await comoApp(cfg.negocio, cfg.negocio.database, `INSERT INTO "Auditoria"("AudAcc", "AudDet") VALUES ('prueba', 'smoke')`);
    check('la auditoría admite INSERT...', ins.ok, ins.msg);
    check('...pero NO UPDATE, DELETE ni TRUNCATE (inalterable)', !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "Auditoria" SET "AudDet" = 'x'`)).ok
      && !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "Auditoria"')).ok && !(await comoApp(cfg.negocio, cfg.negocio.database, 'TRUNCATE "Auditoria"')).ok);
    check('los eventos de seguridad también son inalterables', !(await comoApp(cfg.identidad, cfg.identidad.database, `UPDATE "BitacoraSeguridad" SET "BitSegTip" = 'login_ok'`)).ok
      && !(await comoApp(cfg.identidad, cfg.identidad.database, 'DELETE FROM "BitacoraSeguridad"')).ok);
    check('los archivos nunca se borran desde la app (sin DELETE ni TRUNCATE)', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "Archivo"')).ok && !(await comoApp(cfg.negocio, cfg.negocio.database, 'TRUNCATE "Archivo"')).ok);
    check('...ni se les puede alterar la huella, solo marcarlos como eliminados', !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "Archivo" SET "ArcSha" = 'x' WHERE false`)).ok && (await comoApp(cfg.negocio, cfg.negocio.database, 'UPDATE "Archivo" SET "ArcEliEn" = "ArcEliEn" WHERE false')).ok);
    check('la app NO ve el control de migraciones', !(await comoApp(cfg.identidad, cfg.identidad.database, 'SELECT * FROM "Migracion"')).ok);
    check('en la base solo hay huellas de los refresh, nunca el token', (await comoApp(cfg.identidad, cfg.identidad.database, `SELECT 1 FROM "Sesion" WHERE "SesRefHue" = '` + G2.jar.c.get('refresh') + "'")).rows.length === 0);

    console.log('\n── 5B.14: catálogo del proveedor ──');
    {
      const PC = await entrar('proveedor@vivero.com');   // sesión nueva: ya trae el permiso proveedor.catalogo
      const MC = (metodo, ruta = '', body) => pedir(PC.jar, `/api/mi-catalogo${ruta}`, { method: metodo, body });
      const cat0 = (await MC('GET')).json;
      check('5B.14: el proveedor abre «Mis artículos»: su empresa, unidades de Parámetros, categorías del vivero y las suyas', cat0.empresa?.id > 0 && cat0.unidades.includes('Bulto')
        && cat0.categorias.length >= 6 && Array.isArray(cat0.mis_categorias) && Array.isArray(cat0.articulos), JSON.stringify(cat0).slice(0, 200));
      check('5B.14: el empleado y el gerente no tienen «Mis artículos» (403)', (await pedir(E.jar, '/api/mi-catalogo')).status === 403 && (await pedir(G2.jar, '/api/mi-catalogo')).status === 403);
      const ajena = cat0.categorias.find(c => !cat0.mis_categorias.includes(c.id));
      const productosAntes = (await ngDb.query('SELECT count(*)::int n FROM "Producto"')).rows[0].n;
      const nuevo = await MC('POST', '', { nombre: '  Bulto de  compost ', categoria_id: ajena.id, unidad: 'Bulto', precio: 25000, descripcion: 'Bulto de 40 kg' });
      check('5B.14: el proveedor crea un artículo de una categoría que NO tenía: se le agrega a su empresa', nuevo.status === 201 && nuevo.json.nombre === 'Bulto de compost' && nuevo.json.precio === 25000
        && nuevo.json.categoria_nueva === true && (await MC('GET')).json.mis_categorias.includes(ajena.id), JSON.stringify(nuevo.json));
      check('5B.14: el precio queda tal cual (sin IVA ni ganancia) y el Inventario del vivero no cambia', (await ngDb.query('SELECT count(*)::int n FROM "Producto"')).rows[0].n === productosAntes);
      const mal = async (body, etiqueta, st = 400) => check(`5B.14: validación: ${etiqueta} -> ${st}`, (await MC('POST', '', { nombre: 'Prueba Mal', categoria_id: ajena.id, unidad: 'Bulto', precio: 1000, ...body })).status === st);
      await mal({ precio: 0 }, 'precio cero'); await mal({ precio: -5 }, 'precio negativo'); await mal({ precio: '1000' }, 'precio como texto'); await mal({ precio: 10.555 }, 'precio con 3 decimales');
      await mal({ unidad: 'Tonelada' }, 'unidad que no está en Parámetros'); await mal({ categoria_id: 999999 }, 'categoría inexistente'); await mal({ nombre: 'A' }, 'nombre de 1 letra');
      await mal({ stock: 5 }, 'campo que no existe (stock)'); await mal({ nombre: 'bulto de COMPOST' }, 'nombre repetido en su catálogo', 409);
      check('5B.14: el proveedor NO crea categorías (no hay ruta para eso: 403)', (await pedir(PC.jar, '/api/categorias', { method: 'POST', body: { nombre: 'Prueba Del Proveedor' } })).status === 403);
      const art = nuevo.json.id;
      const cambio = await MC('PUT', `/${art}`, { precio: 27500 });
      const hist = (await MC('GET', `/${art}/precios`)).json;
      check('5B.14: cambiar el precio deja el historial (antes, después, quién)', cambio.status === 200 && cambio.json.precio === 27500 && hist.length === 2
        && hist[0].antes === 25000 && hist[0].despues === 27500 && hist[1].antes === null && hist[1].despues === 25000 && hist[0].quien.length > 0, JSON.stringify(hist));
      check('5B.14: guardar el mismo precio no agrega historial', (await MC('PUT', `/${art}`, { precio: 27500 })).status === 200 && (await MC('GET', `/${art}/precios`)).json.length === 2);
      const off = await MC('PUT', `/${art}`, { activo: false });
      check('5B.14: desactivar un artículo no lo borra: sigue en su lista como inactivo', off.status === 200 && off.json.activo === false && (await MC('GET')).json.articulos.some(a => a.id === art && !a.activo));
      check('5B.14: la app no puede borrar artículos ni cambiar el historial de precios (permisos de la base)', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "ProveedorArticulo"')).ok
        && !(await comoApp(cfg.negocio, cfg.negocio.database, 'UPDATE "ProveedorArticuloPrecio" SET "PrvArtPreNue" = 1')).ok && !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "ProveedorArticuloPrecio"')).ok);
      await MC('PUT', `/${art}`, { activo: true });
      // otro proveedor: el vivero le registra un artículo; el proveedor de la prueba no lo ve ni lo toca
      const otroPrv = (await pedir(A.jar, '/api/proveedores')).json.find(p => p.id !== cat0.empresa.id);
      const deOtro = await pedir(G2.jar, `/api/proveedores/${otroPrv.id}/articulos`, { method: 'POST', body: { nombre: 'Prueba Matera', categoria_id: otroPrv.categoria_id, unidad: 'Unidad', precio: 8000 } });
      check('5B.14: quien edita proveedores (gerente) registra un artículo en el catálogo de otro proveedor', deOtro.status === 201, deOtro.json?.error);
      check('5B.14: el proveedor no ve ni edita artículos de otro proveedor (404)', !(await MC('GET')).json.articulos.some(a => a.id === deOtro.json.id)
        && (await MC('PUT', `/${deOtro.json.id}`, { precio: 1 })).status === 404 && (await MC('GET', `/${deOtro.json.id}/precios`)).status === 404);
      check('5B.14: el proveedor no usa las rutas del vivero para tocar catálogos (403)', (await pedir(PC.jar, `/api/proveedores/${otroPrv.id}/articulos`, { method: 'POST', body: { nombre: 'Prueba X', categoria_id: 1, unidad: 'Unidad', precio: 1 } })).status === 403);
      const vistos = await pedir(E.jar, `/api/proveedores/${cat0.empresa.id}/articulos`);
      check('5B.14: quien solo ve proveedores (empleado) ve su catálogo, pero no lo edita (403)', vistos.status === 200 && vistos.json.some(a => a.id === art)
        && (await pedir(E.jar, `/api/proveedores/${cat0.empresa.id}/articulos/${art}`, { method: 'PUT', body: { precio: 1 } })).status === 403);
      check('5B.14: el artículo de otro proveedor no se edita por la empresa equivocada (404)', (await pedir(G2.jar, `/api/proveedores/${cat0.empresa.id}/articulos/${deOtro.json.id}`, { method: 'PUT', body: { precio: 1 } })).status === 404);
      // las categorías con artículos activos no se quitan
      const quitar = await pedir(G2.jar, `/api/proveedores/${cat0.empresa.id}`, { method: 'PUT', body: { categorias: cat0.mis_categorias } });
      check('5B.14: no se quita a la empresa la categoría de un artículo activo de su catálogo', quitar.status === 400 && /catálogo/.test(quitar.json?.error), quitar.json?.error);
      check('5B.14: el formulario del proveedor cuenta los artículos activos como «en uso»', (await pedir(G2.jar, `/api/proveedores/opciones?proveedor=${cat0.empresa.id}`)).json.enUso[ajena.id] >= 1);
      // campana: el vivero ve lo que hizo el proveedor (no lo que hizo el propio vivero), y se puede quitar
      const avisos = (await pedir(G2.jar, '/api/notificaciones')).json.items.filter(i => i.tipo === 'catalogo');
      const nuevoAv = avisos.find(i => /^Nuevo artículo de/.test(i.titulo)), precioAv = avisos.find(i => /cambió un precio/.test(i.titulo));
      check('5B.14: campana del gerente: «Nuevo artículo de…» (con precio, unidad y categoría nueva) y «…cambió un precio»', !!nuevoAv && /\$25\.000 por bulto/.test(nuevoAv.detalle) && /categoría nueva/.test(nuevoAv.detalle)
        && !!precioAv && /antes \$25\.000, ahora \$27\.500/.test(precioAv.detalle) && !avisos.some(i => /Prueba Matera/.test(i.detalle)), JSON.stringify(avisos));
      check('5B.14: el empleado no recibe esos avisos', !(await pedir(E.jar, '/api/notificaciones')).json.items.some(i => i.tipo === 'catalogo'));
      const q = await pedir(G2.jar, '/api/notificaciones/quitar', { method: 'POST', body: { id: nuevoAv.id } });
      check('5B.14: el aviso se puede quitar', q.status === 200 && !(await pedir(G2.jar, '/api/notificaciones')).json.items.some(i => i.id === nuevoAv.id));
      check('5B.14: Permisos muestra el permiso nuevo y el rol Proveedor lo tiene', (await pedir(A.jar, '/api/admin/permisos')).json.asignados.some(x => x.rol === 'proveedor' && x.permiso === 'proveedor.catalogo'));
    }

    console.log('\n── 5B.15: un producto, varios proveedores ──');
    {
      const PB = (metodo, ruta = '', body) => pedir(G2.jar, `/api/productos${ruta}`, { method: metodo, body });
      const op = (await PB('GET', '/opciones')).json;
      check('5B.15: los datos de hoy pasaron a Abastecimiento (cada producto con su proveedor de antes)', (await ngDb.query('SELECT count(*)::int n FROM "Producto" p WHERE p."ProPrvId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Abastecimiento" a WHERE a."AbaProId" = p."ProId" AND a."AbaPrvId" = p."ProPrvId")')).rows[0].n === 0);
      check('5B.15: las opciones traen los artículos activos del catálogo de cada proveedor', Array.isArray(op.articulos) && op.articulos.every(a => a.proveedor_id > 0 && typeof a.precio === 'number' && a.unidad));
      // dos proveedores con artículo en su catálogo
      const X = op.proveedores[0], Z = op.proveedores.find(y => !(y.categorias || []).includes(X.categoria_id));   // Z no tiene la categoría: la recibe al guardar
      const artX = await pedir(G2.jar, `/api/proveedores/${X.id}/articulos`, { method: 'POST', body: { nombre: 'Prueba Planta A maceta 14', categoria_id: X.categoria_id, unidad: 'Unidad', precio: 9000 } });
      const artZ = await pedir(G2.jar, `/api/proveedores/${Z.id}/articulos`, { method: 'POST', body: { nombre: 'Prueba Planta A', categoria_id: Z.categoria_id, unidad: 'Unidad', precio: 7500.5 } });
      const base = { nombre: 'Prueba Planta A', categoria_id: X.categoria_id, precio_base: 8000, pct_ganancia: 30, pct_iva: 19, stock: 5, stock_minimo: 2 };
      const sinProv = await PB('POST', '', base);
      check('5B.15: un producto se puede crear sin proveedores', sinProv.status === 201 && sinProv.json.proveedores.length === 0 && sinProv.json.proveedor === null, sinProv.json?.error);
      const pa = await PB('PUT', `/${sinProv.json.id}`, { ...base, proveedores: [{ proveedor_id: X.id, articulo_id: artX.json.id }, { proveedor_id: Z.id, articulo_id: artZ.json.id }] });
      const pv = pa.json.proveedores || [];
      check('5B.15: «Planta A» con dos proveedores, cada uno con el precio de su catálogo (el más barato primero)', pa.status === 200 && pv.length === 2 && pv[0].proveedor_id === Z.id && pv[0].precio === 7500.5
        && pv[1].precio === 9000 && pv[1].articulo === 'Prueba Planta A maceta 14' && pv[0].unidad === 'Unidad', JSON.stringify(pa.json?.proveedores ?? pa.json));
      check('5B.15: el stock es uno solo (no se separa por proveedor)', pa.json.stock === 5);
      check('5B.15: la lista del Inventario muestra los dos nombres', (await PB('GET')).json.find(x => x.id === pa.json.id).proveedor.split(', ').length === 2);
      const vistoE = (await pedir(E.jar, '/api/productos')).json.find(x => x.id === pa.json.id);
      check('5B.15: el empleado ve los nombres de los proveedores, pero no sus precios', !!vistoE?.proveedor && !('proveedores' in vistoE));
      check('5B.15: Z (de otra categoría) recibió la categoría del producto', pa.json.categoria_agregada_a?.includes(Z.nombre), JSON.stringify(pa.json.categoria_agregada_a));
      const detZ = (await pedir(G2.jar, `/api/proveedores/${Z.id}/productos`)).json.find(x => x.id === pa.json.id);
      check('5B.15: el detalle de Z muestra «Planta A» con su artículo y su precio', !!detZ && detZ.articulo === 'Prueba Planta A' && Number(detZ.precio_proveedor) === 7500.5, JSON.stringify(detZ));
      const ajeno = await PB('PUT', `/${pa.json.id}`, { ...base, proveedores: [{ proveedor_id: X.id, articulo_id: artZ.json.id }] });
      check('5B.15: no se enlaza el artículo de OTRO proveedor', ajeno.status === 400 && /no es del catálogo/.test(ajeno.json?.error), ajeno.json?.error);
      const sinZ = await PB('PUT', `/${pa.json.id}`, { ...base, proveedores: [{ proveedor_id: X.id, articulo_id: artX.json.id }] });
      const filaZ = (await ngDb.query('SELECT "AbaAct" FROM "Abastecimiento" WHERE "AbaProId" = $1 AND "AbaPrvId" = $2', [pa.json.id, Z.id])).rows[0];
      check('5B.15: quitar un proveedor lo desactiva en la relación (no se borra)', sinZ.status === 200 && sinZ.json.proveedores.length === 1 && filaZ && filaZ.activo === false);
      check('5B.15: ...y el detalle de Z ya no lo muestra', !(await pedir(G2.jar, `/api/proveedores/${Z.id}/productos`)).json.some(x => x.id === pa.json.id));
      const vuelve = await PB('PUT', `/${pa.json.id}`, { ...base, proveedores: [{ proveedor_id: X.id, articulo_id: artX.json.id }, { proveedor_id: Z.id }] });
      check('5B.15: si vuelve, se activa la misma fila (sin duplicar)', vuelve.status === 200 && (await ngDb.query('SELECT count(*)::int n FROM "Abastecimiento" WHERE "AbaProId" = $1 AND "AbaPrvId" = $2', [pa.json.id, Z.id])).rows[0].n === 1
        && vuelve.json.proveedores.find(x => x.proveedor_id === Z.id).articulo_id === null);
      const aud = (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'producto_modificado' AND "AudEntId" = $1 ORDER BY "AudId" DESC LIMIT 1`, [String(pa.json.id)])).rows[0];
      check('5B.15: el cambio de proveedores queda en la auditoría (antes y después)', !!aud && JSON.parse(aud.detalle).proveedores?.length === 2, aud?.detalle);
      const nada = await PB('PUT', `/${pa.json.id}`, { ...base });
      check('5B.15: sin enviar «proveedores» al editar, se conservan', nada.status === 200 && nada.json.proveedores.length === 2);
      await pedir(G2.jar, `/api/proveedores/${Z.id}/articulos/${artZ.json.id}`, { method: 'PUT', body: { activo: false } });
      const artOff = await PB('PUT', `/${pa.json.id}`, { ...base, proveedores: [{ proveedor_id: X.id, articulo_id: artX.json.id }, { proveedor_id: Z.id, articulo_id: artZ.json.id }] });
      check('5B.15: no se enlaza un artículo inactivo', artOff.status === 400 && /inactivo/.test(artOff.json?.error), artOff.json?.error);
      check('5B.15: la app no puede borrar filas de Abastecimiento (permisos de la base)', !(await comoApp(cfg.negocio, cfg.negocio.database, 'DELETE FROM "Abastecimiento"')).ok
        && !(await comoApp(cfg.negocio, cfg.negocio.database, 'UPDATE "Abastecimiento" SET "AbaProId" = 1')).ok);
      check('5B.15: la base rechaza enlazar el artículo de otro proveedor', !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "Abastecimiento" SET "AbaPrvArtId" = ${artZ.json.id} WHERE "AbaProId" = ${pa.json.id} AND "AbaPrvId" = ${X.id}`)).ok);
      const catsZ = (await ngDb.query('SELECT "PrvCatCatId" FROM "ProveedorCategoria" WHERE "PrvCatPrvId" = $1', [Z.id])).rows.map(x => x.categoria_id).filter(c => c !== X.categoria_id);
      const quitarCat = await pedir(G2.jar, `/api/proveedores/${Z.id}`, { method: 'PUT', body: { categorias: [Z.categoria_id, ...catsZ.filter(c => c !== Z.categoria_id)] } });
      check('5B.15: a Z no se le quita la categoría de un producto que suministra', quitarCat.status === 400 && /producto/.test(quitarCat.json?.error), quitarCat.json?.error);
      await ngDb.query(`DELETE FROM "ProveedorArticuloPrecio" WHERE "PrvArtPrePrvArtId" IN (SELECT "PrvArtId" FROM "ProveedorArticulo" WHERE "PrvArtNom" LIKE 'Prueba %')`);
    }

    console.log('\n── 5B.12: desactivar proveedores ──');
    {
      const PC = await entrar('proveedor@vivero.com');
      const miEmpresa = (await pedir(PC.jar, '/api/mi-catalogo')).json.empresa;
      const PA = (cuerpo, jar = G2.jar, id = miEmpresa.id) => pedir(jar, `/api/proveedores/${id}/activo`, { method: 'PATCH', body: cuerpo });
      check('5B.12: desactivar exige motivo', (await PA({ activo: false })).status === 400 && (await PA({ activo: false, motivo: 'ab' })).status === 400);
      check('5B.12: el empleado y el proveedor no desactivan (403)', (await PA({ activo: false, motivo: 'Ya no trabajamos con él' }, E.jar)).status === 403
        && (await PA({ activo: false, motivo: 'Ya no trabajamos con él' }, PC.jar)).status === 403);
      check('5B.12: campos de más -> 400; proveedor inexistente -> 404', (await PA({ activo: false, motivo: 'Otro motivo', borrar: true })).status === 400
        && (await PA({ activo: false, motivo: 'Otro motivo' }, G2.jar, 999999)).status === 404);
      const off = await PA({ activo: false, motivo: '  Ya no   trabajamos con él ' });
      check('5B.12: el gerente lo desactiva con motivo (queda cuándo y por qué)', off.status === 200 && off.json.activo === false && off.json.inactivo_motivo === 'Ya no trabajamos con él' && !!off.json.inactivo_en, JSON.stringify(off.json));
      check('5B.12: desactivarlo otra vez -> 409', (await PA({ activo: false, motivo: 'Ya no trabajamos con él' })).status === 409);
      const lista = (await pedir(G2.jar, '/api/proveedores')).json.find(x => x.id === miEmpresa.id);
      check('5B.12: sigue en la lista de Proveedores, marcado inactivo, con motivo y quién', lista && lista.activo === false && lista.inactivo_motivo === 'Ya no trabajamos con él' && !!lista.inactivo_quien, JSON.stringify(lista));
      check('5B.12: sus cuentas siguen viendo lo suyo (Mi empresa, Mis artículos)', (await pedir(PC.jar, '/api/mi-proveedor')).status === 200 && (await pedir(PC.jar, '/api/mi-catalogo')).status === 200);
      const PC2 = await entrar('proveedor@vivero.com');
      check('5B.12: ...y siguen pudiendo entrar', (await pedir(PC2.jar, '/api/mi-catalogo')).status === 200);
      check('5B.12: al proveedor no se le dice que está inactivo', !('activo' in ((await pedir(PC.jar, '/api/mi-proveedor')).json || {}))
        && !(await pedir(PC.jar, '/api/notificaciones')).json.items.some(i => i.tipo === 'proveedor_estado'));
      check('5B.12: sigue saliendo para elegir en el inventario', (await pedir(G2.jar, '/api/productos/opciones')).json.proveedores.some(x => x.id === miEmpresa.id && x.activo === false));
      const avA = (await pedir(A.jar, '/api/notificaciones')).json.items.find(i => i.tipo === 'proveedor_estado' && i.titulo.includes(miEmpresa.nombre));
      check('5B.12: el administrador recibe el aviso con el motivo y quién lo hizo; quien lo hizo no', !!avA && /Motivo: Ya no trabajamos con él/.test(avA.detalle) && /Lo hizo/.test(avA.detalle)
        && !(await pedir(G2.jar, '/api/notificaciones')).json.items.some(i => i.tipo === 'proveedor_estado'), JSON.stringify(avA));
      check('5B.12: el aviso se puede quitar', (await pedir(A.jar, '/api/notificaciones/quitar', { method: 'POST', body: { id: avA?.id } })).status === 200
        && !(await pedir(A.jar, '/api/notificaciones')).json.items.some(i => i.id === avA?.id));
      check('5B.12: el empleado no recibe ese aviso', !(await pedir(E.jar, '/api/notificaciones')).json.items.some(i => i.tipo === 'proveedor_estado'));
      check('5B.12: al activar no se indica motivo', (await PA({ activo: true, motivo: 'x' })).status === 400);
      const on = await PA({ activo: true });
      check('5B.12: activarlo de nuevo quita la marca y el motivo', on.status === 200 && on.json.activo === true && on.json.inactivo_motivo === null);
      const aud = (await ngDb.query(`SELECT "AudAcc" FROM "Auditoria" WHERE "AudEnt" = 'proveedor' AND "AudEntId" = $1 AND "AudAcc" IN ('proveedor_desactivado', 'proveedor_activado') ORDER BY "AudId"`, [String(miEmpresa.id)])).rows.map(x => x.accion);
      check('5B.12: la auditoría guarda la desactivación y la activación', aud.join() === 'proveedor_desactivado,proveedor_activado', aud.join());
      const auto = (await pedir(A.jar, '/api/parametros')).json.find(p => p.clave === 'alertas.desactivar_proveedor_automatico');
      check('5B.12: Parámetros tiene «Desactivar proveedores automáticamente» (sí/no), en «No»', auto?.tipo === 'si_no' && auto.valor === 'no');
      const PP = valor => pedir(A.jar, '/api/parametros/alertas.desactivar_proveedor_automatico', { method: 'PUT', body: { valor } });
      check('5B.12: el parámetro sí/no solo acepta «si» o «no»', (await PP('quizas')).status === 400 && (await PP('si')).status === 200);
      await PP('no');
    }

    console.log('\n── 5C: plantillas de mensajes de WhatsApp ──');
    {
      const PC = await entrar('proveedor@vivero.com');
      const PL = (jar, metodo = 'GET', ruta = '', body) => pedir(jar, `/api/plantillas${ruta}`, { method: metodo, body });
      const inicial = (await PL(E.jar)).json;
      check('5C: hay cuatro plantillas iniciales (Saludo, Disponibilidad, Cotización, Seguimiento)', inicial?.plantillas?.length === 4
        && ['Saludo', 'Consulta de disponibilidad', 'Solicitud de cotización', 'Seguimiento de entrega'].every(n => inicial.plantillas.some(p => p.nombre === n)), JSON.stringify(inicial?.plantillas?.map(p => p.nombre)));
      check('5C: la lista trae los datos que se llenan solos ({proveedor}, {contacto}…, y {producto} marcado como de producto)', ['proveedor', 'contacto', 'empresa', 'mi_nombre', 'fecha'].every(k => inicial.variables.some(v => v.clave === k))
        && inicial.variables.find(v => v.clave === 'producto')?.producto === true);
      check('5C: el empleado las ve (las usa) pero el proveedor no (403)', (await PL(E.jar)).status === 200 && (await PL(PC.jar)).status === 403);
      const permisos = async jar => (await pedir(jar, '/api/me')).json.permisos;
      check('5C: el permiso plantillas.admin lo tienen el gerente y el administrador; el empleado no', (await permisos(G2.jar)).includes('plantillas.admin')
        && (await permisos(A.jar)).includes('plantillas.admin') && !(await permisos(E.jar)).includes('plantillas.admin'));
      const nueva = { nombre: 'Prueba Recordatorio', uso: 'otro', texto: 'Hola {contacto}, te recordamos de *{empresa}*\r\nque hoy es {fecha}.' };
      check('5C: el empleado no crea plantillas (403)', (await PL(E.jar, 'POST', '', nueva)).status === 403);
      const mal = async b => (await PL(G2.jar, 'POST', '', { ...nueva, ...b })).status;
      check('5C: nombre corto, uso desconocido, mensaje corto o campo de más -> 400', await mal({ nombre: 'ab' }) === 400 && await mal({ uso: 'pedido' }) === 400
        && await mal({ texto: 'Hola' }) === 400 && await mal({ borrar: true }) === 400);
      const desconocido = await PL(G2.jar, 'POST', '', { ...nueva, texto: 'Hola {nombre}, saludos de {empresa}' });
      check('5C: un dato que no existe ({nombre}) -> 400 y lo nombra', desconocido.status === 400 && /\{nombre\}/.test(desconocido.json?.error), desconocido.json?.error);
      const creada = await PL(G2.jar, 'POST', '', nueva);
      check('5C: el gerente crea una plantilla (saltos de línea normalizados)', creada.status === 201 && creada.json.nombre === 'Prueba Recordatorio' && creada.json.activo === true && !creada.json.texto.includes('\r'), JSON.stringify(creada.json));
      const pid = creada.json?.id;
      check('5C: nombre repetido (sin importar mayúsculas) -> 409', (await PL(A.jar, 'POST', '', { ...nueva, nombre: 'prueba recordatorio' })).status === 409);
      check('5C: queda en la auditoría quién la creó', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'plantilla_creada' AND "AudEntId" = $1`, [pid])).rowCount === 1);
      const editada = await PL(A.jar, 'PUT', `/${pid}`, { texto: 'Hola {contacto}, te escribe {mi_nombre}.' });
      check('5C: el administrador la edita', editada.status === 200 && editada.json.texto === 'Hola {contacto}, te escribe {mi_nombre}.');
      await PL(A.jar, 'PUT', `/${pid}`, { texto: 'Hola {contacto}, te escribe {mi_nombre}.' });
      const audMod = (await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'plantilla_modificada' AND "AudEntId" = $1`, [pid])).rows;
      check('5C: la auditoría guarda [antes, después] y guardar sin cambios no la ensucia', audMod.length === 1 && JSON.parse(audMod[0].detalle).texto[1] === 'Hola {contacto}, te escribe {mi_nombre}.');
      check('5C: editar una que no existe -> 404; con un dato desconocido -> 400', (await PL(G2.jar, 'PUT', '/999999', { activo: false })).status === 404
        && (await PL(G2.jar, 'PUT', `/${pid}`, { texto: 'Hola {proveedr}' })).status === 400);
      check('5C: desactivarla: ya no se ofrece al empleado, pero quien edita la ve con ?todas=1', (await PL(G2.jar, 'PUT', `/${pid}`, { activo: false })).json?.activo === false
        && !(await PL(E.jar)).json.plantillas.some(p => p.id === pid) && (await PL(E.jar, 'GET', '?todas=1')).json.plantillas.every(p => p.activo)
        && (await PL(G2.jar, 'GET', '?todas=1')).json.plantillas.some(p => p.id === pid && p.activo === false));
      check('5C: nada se borra: la app no puede borrar plantillas', !(await comoApp(cfg.negocio, cfg.negocio.database, `DELETE FROM "PlantillaMensaje" WHERE "PlaMenNom" LIKE 'Prueba %'`)).ok);

      // Registro de cada mensaje abierto
      const conWa = (await ngDb.query('SELECT "PrvId", "PrvNom" FROM "Proveedor" WHERE "PrvWha" IS NOT NULL ORDER BY "PrvId" LIMIT 1')).rows[0];
      const sinWa = (await ngDb.query('SELECT "PrvId" FROM "Proveedor" WHERE "PrvWha" IS NULL ORDER BY "PrvId" LIMIT 1')).rows[0];
      const saludo = inicial.plantillas.find(p => p.uso === 'saludo');
      const ENV = (b, jar = E.jar) => PL(jar, 'POST', '/envio', b);
      const env = await ENV({ proveedor_id: conWa.id, plantilla_id: saludo.id, texto: 'Hola Gustavo, te saluda Juan.' });
      check('5C: el empleado abre un mensaje y queda registrado (quién, a qué proveedor, plantilla y texto)', env.status === 201);
      const reg = (await ngDb.query(`SELECT "AudCueId", "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'whatsapp_abierto' AND "AudEnt" = 'proveedor' AND "AudEntId" = $1 ORDER BY "AudId" DESC LIMIT 1`, [conWa.id])).rows[0];
      const det = reg && JSON.parse(reg.detalle);
      check('5C: ...con el texto final y el nombre de la plantilla', det?.texto === 'Hola Gustavo, te saluda Juan.' && det.plantilla === 'Saludo' && det.producto_id === null && !!reg.usuario_id, JSON.stringify(det));
      const prod = (await ngDb.query('SELECT "ProId" FROM "Producto" ORDER BY "ProId" LIMIT 1')).rows[0];
      const envProd = await ENV({ proveedor_id: conWa.id, plantilla_id: null, producto_id: prod.id, texto: 'Hola, ¿tienes disponible?' });
      check('5C: sin plantilla y desde un producto también queda registrado (con el producto)', envProd.status === 201
        && JSON.parse((await ngDb.query(`SELECT "AudDet" FROM "Auditoria" WHERE "AudAcc" = 'whatsapp_abierto' ORDER BY "AudId" DESC LIMIT 1`)).rows[0].detalle).producto_id === prod.id);
      check('5C: proveedor sin WhatsApp -> 409; inexistente -> 404; plantilla o producto inexistente -> 404', (sinWa ? (await ENV({ proveedor_id: sinWa.id, texto: 'Hola' })).status === 409 : true)
        && (await ENV({ proveedor_id: 999999, texto: 'Hola' })).status === 404 && (await ENV({ proveedor_id: conWa.id, plantilla_id: 999999, texto: 'Hola' })).status === 404
        && (await ENV({ proveedor_id: conWa.id, producto_id: 999999, texto: 'Hola' })).status === 404);
      check('5C: mensaje vacío o demasiado largo -> 400; campo de más -> 400', (await ENV({ proveedor_id: conWa.id, texto: '   ' })).status === 400
        && (await ENV({ proveedor_id: conWa.id, texto: 'x'.repeat(2001) })).status === 400 && (await ENV({ proveedor_id: conWa.id, texto: 'Hola', a: 1 })).status === 400);
      check('5C: el proveedor no registra mensajes (403)', (await ENV({ proveedor_id: conWa.id, texto: 'Hola' }, PC.jar)).status === 403);
      const conProv = (await pedir(G2.jar, '/api/productos')).json.find(p => p.proveedores?.length);
      check('5C: el detalle del producto trae el WhatsApp de cada proveedor (para escribirle desde ahí)', !!conProv && conProv.proveedores.every(x => 'whatsapp' in x), JSON.stringify(conProv?.proveedores?.[0]));
    }

    console.log('\n── 5D: ficha del proveedor e historial de contacto ──');
    {
      const PC = await entrar('proveedor@vivero.com');
      const HC = (jar, metodo = 'GET', ruta = '', body) => pedir(jar, `/api/contactos-proveedor${ruta}`, { method: metodo, body });
      const prv = (await ngDb.query('SELECT "PrvId", "PrvNom" FROM "Proveedor" WHERE "PrvWha" IS NOT NULL ORDER BY "PrvId" LIMIT 1')).rows[0];
      const otro = (await ngDb.query('SELECT "PrvId" FROM "Proveedor" WHERE "PrvId" <> $1 ORDER BY "PrvId" LIMIT 1', [prv.id])).rows[0];
      const lista = async (jar = E.jar) => (await HC(jar, 'GET', `?proveedor=${prv.id}`)).json;
      const ini = await lista();
      check('5D: el historial trae los medios para anotar (sin WhatsApp, que entra solo)', ini?.medios?.map(m => m.clave).join() === 'llamada,visita,correo,otro', JSON.stringify(ini?.medios));
      const wa = ini.contactos.find(c => c.medio === 'whatsapp' && c.texto === 'Hola Gustavo, te saluda Juan.');
      check('5D: el WhatsApp abierto (5C) aparece solo en el historial, con plantilla, texto y quién lo abrió', !!wa && wa.plantilla === 'Saludo' && !!wa.quien && wa.puede_anular === false, JSON.stringify(wa));
      check('5D: el que se abrió desde un producto trae el producto', ini.contactos.some(c => c.medio === 'whatsapp' && c.producto && c.texto === 'Hola, ¿tienes disponible?'));
      check('5D: el proveedor no ve ni anota el historial (403): es interno del vivero', (await HC(PC.jar, 'GET', `?proveedor=${prv.id}`)).status === 403
        && (await HC(PC.jar, 'POST', '', { proveedor_id: prv.id, medio: 'llamada', nota: 'Prueba de proveedor' })).status === 403);
      check('5D: proveedor inexistente -> 404', (await HC(E.jar, 'GET', '?proveedor=999999')).status === 404 && (await HC(E.jar, 'GET', '?proveedor=abc')).status === 404);
      const base = { proveedor_id: prv.id, medio: 'llamada', nota: 'Prueba: confirmó la entrega del jueves' };
      const mal = async b => (await HC(E.jar, 'POST', '', { ...base, ...b })).status;
      const dias = n => new Date(Date.now() - n * 864e5).toISOString();
      check('5D: WhatsApp a mano, medio desconocido, nota corta o campo de más -> 400', await mal({ medio: 'whatsapp' }) === 400 && await mal({ medio: 'fax' }) === 400
        && await mal({ nota: 'ok' }) === 400 && await mal({ borrar: 1 }) === 400);
      check('5D: fecha del futuro, de hace más de un año o inválida -> 400', await mal({ fecha: new Date(Date.now() + 864e5).toISOString() }) === 400
        && await mal({ fecha: dias(400) }) === 400 && await mal({ fecha: 'ayer' }) === 400);
      check('5D: una persona de otro proveedor -> 400; proveedor inexistente -> 404', (otro ? await mal({ persona_id: (await ngDb.query('SELECT "PrvConId" FROM "ProveedorContacto" WHERE "PrvConPrvId" <> $1 LIMIT 1', [prv.id])).rows[0]?.id ?? 999999 }) === 400 : true)
        && await mal({ proveedor_id: 999999 }) === 404);
      const n1 = await HC(E.jar, 'POST', '', base);
      check('5D: el empleado anota una llamada (y puede anularla hoy)', n1.status === 201 && n1.json.medio === 'llamada' && n1.json.nota === base.nota && n1.json.puede_anular === true && !!n1.json.quien, JSON.stringify(n1.json));
      const n2 = await HC(G2.jar, 'POST', '', { ...base, medio: 'visita', nota: 'Prueba: visita de ayer a la bodega', fecha: dias(1) });
      check('5D: el gerente anota una visita de ayer (la fecha puede ser de antes)', n2.status === 201 && n2.json.medio === 'visita' && Math.abs(new Date(n2.json.fecha) - new Date(Date.now() - 864e5)) < 60e3);
      const orden = (await lista()).contactos.map(c => c.id);
      check('5D: el historial va del más reciente al más antiguo (por la fecha del contacto)', orden.indexOf(n1.json.id) < orden.indexOf(n2.json.id));
      check('5D: anotar queda en la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'contacto_anotado' AND "AudEntId" = $1 AND "AudDet"::jsonb->>'contacto_id' = $2`, [prv.id, String(n1.json.id)])).rowCount === 1);
      const permisos = async jar => (await pedir(jar, '/api/me')).json.permisos;
      check('5D: el permiso contactos.anular lo tienen el gerente y el administrador; el empleado no', (await permisos(G2.jar)).includes('contactos.anular')
        && (await permisos(A.jar)).includes('contactos.anular') && !(await permisos(E.jar)).includes('contactos.anular'));
      const AN = (jar, id, motivo = 'Prueba: lo anoté mal') => HC(jar, 'PATCH', `/${id}/anular`, { motivo });
      check('5D: el empleado no anula lo que anotó otro (403) y no lo ve como anulable', (await AN(E.jar, n2.json.id)).status === 403
        && (await lista()).contactos.find(c => c.id === n2.json.id)?.puede_anular === false);
      check('5D: anular sin motivo o con campo de más -> 400', (await AN(E.jar, n1.json.id, 'x')).status === 400 && (await HC(E.jar, 'PATCH', `/${n1.json.id}/anular`, { motivo: 'Prueba ok', a: 1 })).status === 400);
      const an = await AN(E.jar, n1.json.id);
      check('5D: quien la anotó la anula el mismo día: sigue en el historial, con quién, cuándo y el motivo', an.status === 200 && !!an.json.anulado_en && an.json.anulado_motivo === 'Prueba: lo anoté mal'
        && !!an.json.anulado_quien && an.json.puede_anular === false && (await lista()).contactos.some(c => c.id === n1.json.id), JSON.stringify(an.json));
      check('5D: anularla otra vez -> 409; un WhatsApp no se anula (409); inexistente -> 404', (await AN(G2.jar, n1.json.id)).status === 409
        && (await AN(G2.jar, wa.id)).status === 409 && (await AN(G2.jar, 999999)).status === 404);
      check('5D: anular queda en la auditoría', (await ngDb.query(`SELECT 1 FROM "Auditoria" WHERE "AudAcc" = 'contacto_anulado' AND "AudDet"::jsonb->>'contacto_id' = $1`, [String(n1.json.id)])).rowCount === 1);
      // Una anotación del empleado de hace dos días: él ya no la anula; el gerente sí (siempre)
      const yo = (await pedir(E.jar, '/api/me')).json.id;
      const vieja = (await ngDb.query(`INSERT INTO "ContactoProveedor" ("ConPrvPrvId", "ConPrvMed", "ConPrvFec", "ConPrvNot", "ConPrvCreEn", "ConPrvCrePor")
        VALUES ($1, 'correo', now() - interval '2 days', 'Prueba: correo viejo', now() - interval '2 days', $2) RETURNING "ConPrvId"`, [prv.id, yo])).rows[0].id;
      check('5D: lo que anotó otro día ya no lo anula quien lo anotó (403); el gerente sí', (await AN(E.jar, vieja)).status === 403 && (await AN(G2.jar, vieja)).status === 200);
      check('5D: el proveedor no anula (403)', (await AN(PC.jar, n2.json.id)).status === 403);
      check('5D: nada se borra: la app no puede borrar anotaciones ni cambiar su nota', !(await comoApp(cfg.negocio, cfg.negocio.database, `DELETE FROM "ContactoProveedor" WHERE "ConPrvId" = ${n2.json.id}`)).ok
        && !(await comoApp(cfg.negocio, cfg.negocio.database, `UPDATE "ContactoProveedor" SET "ConPrvNot" = 'cambiada' WHERE "ConPrvId" = ${n2.json.id}`)).ok);
      check('5D: la base exige el texto en los WhatsApp y la nota en lo anotado a mano', !(await comoApp(cfg.negocio, cfg.negocio.database, `INSERT INTO "ContactoProveedor" ("ConPrvPrvId", "ConPrvMed") VALUES (${prv.id}, 'llamada')`)).ok);
    }

    console.log('\n── Resiliencia: si identidad se cae ──');
    hijos[0].kill(); await sleep(800);
    check('con identidad caída, quien ya tiene sesión sigue trabajando (solo se verifica la firma)', (await pedir(G2.jar, '/api/productos')).status === 200);
    check('...pero iniciar sesión da un 502 claro, sin colgarse', (await pedir(null, '/api/auth/login', { method: 'POST', body: { email: 'a@b.co', password: 'x' } })).status === 502);
  } catch (e) { console.error('\nNo se pudo ejecutar la prueba:', e.message); fallos++; }
  finally {
    try {   // limpieza de lo que crearon las pruebas
      if (idDb && ngDb) {
        const ids = (await idDb.query(`SELECT "CueId" FROM "Cuenta" WHERE "CueEma" LIKE 'test-%@vivero.test'`)).rows.map(r => r.id);
        await idDb.query(`DELETE FROM "BitacoraSeguridad" WHERE "BitSegCreEn" >= $1 AND ("BitSegTip" IN ('login_fallido','bloqueo') OR "BitSegEmaInt" LIKE 'test-%@vivero.test')`, [inicio]);
        await idDb.query('DELETE FROM "Sesion" WHERE "SesCueId" = ANY($1)', [ids]);
        await idDb.query('DELETE FROM "Cuenta" WHERE "CueId" = ANY($1)', [ids]);
        await ngDb.query('UPDATE "Proveedor" SET "PrvCueId" = NULL WHERE "PrvCueId" = ANY($1)', [ids]);   // 5B: cuentas de empresa de prueba
        await ngDb.query('UPDATE "Proveedor" SET "PrvTitCueId" = NULL WHERE "PrvTitCueId" = ANY($1)', [ids]);   // 5B.4: titulares de prueba
        await ngDb.query('DELETE FROM "ContactoProveedor" WHERE "ConPrvCreEn" >= $1 OR "ConPrvNot" LIKE $2', [inicio, 'Prueba%']);   // 5D (lo anotado y los WhatsApp de las pruebas)
        await ngDb.query('DELETE FROM "ProveedorContacto" WHERE "PrvConCueId" = ANY($1)', [ids]);
        await ngDb.query('DELETE FROM "Auditoria" WHERE "AudCueId" = ANY($1)', [ids]);   // 5B.4: lo que hizo un titular de prueba
        await ngDb.query('DELETE FROM "Perfil" WHERE "PerCueId" = ANY($1)', [ids]);
        await ngDb.query(`DELETE FROM "Auditoria" WHERE "AudAcc" = 'prueba'`);
        await ngDb.query(`DELETE FROM "ProductoCaracteristica" WHERE "ProCarProId" IN (SELECT "ProId" FROM "Producto" WHERE "ProNom" LIKE 'Prueba %') OR "ProCarCarId" IN (SELECT "CarId" FROM "Caracteristica" WHERE "CarNom" LIKE 'Prueba %')`);
        await ngDb.query('DELETE FROM "UsuarioDocumento" WHERE "UsuDocCreEn" >= $1', [inicio]);
        await ngDb.query('DELETE FROM "ProductoFoto" WHERE "ProFotCreEn" >= $1', [inicio]);
        await ngDb.query(`DELETE FROM "Abastecimiento" WHERE "AbaProId" IN (SELECT "ProId" FROM "Producto" WHERE "ProNom" LIKE 'Prueba %')`);   // 5B.15
        await ngDb.query(`DELETE FROM "Producto" WHERE "ProNom" LIKE 'Prueba %'`);
        await ngDb.query(`DELETE FROM "ProveedorArticuloPrecio" WHERE "PrvArtPrePrvArtId" IN (SELECT "PrvArtId" FROM "ProveedorArticulo" WHERE "PrvArtNom" LIKE 'Prueba %')`);
        await ngDb.query(`DELETE FROM "ProveedorArticulo" WHERE "PrvArtNom" LIKE 'Prueba %'`);
        await ngDb.query(`DELETE FROM "Caracteristica" WHERE "CarNom" LIKE 'Prueba %'`);
        await ngDb.query(`DELETE FROM "PlantillaMensaje" WHERE "PlaMenNom" LIKE 'Prueba %'`);   // 5C
        await ngDb.query(`DELETE FROM "Categoria" WHERE "CatNom" LIKE 'Prueba %'`);
        await ngDb.query(`DELETE FROM "Auditoria" WHERE "AudEnt" = 'producto' AND "AudCreEn" >= $1`, [inicio]);
        await ngDb.query('UPDATE "Proveedor" SET "PrvAct" = true WHERE NOT "PrvAct"');
        const subidos = (await ngDb.query('SELECT "ArcRut" FROM "Archivo" WHERE "ArcCreEn" >= $1', [inicio])).rows;
        await ngDb.query('UPDATE "Perfil" SET "PerFotId" = NULL WHERE "PerFotId" IN (SELECT "ArcId" FROM "Archivo" WHERE "ArcCreEn" >= $1)', [inicio]);
        await ngDb.query('UPDATE "Proveedor" SET "PrvLogArc" = NULL'); await ngDb.query('UPDATE "Categoria" SET "CatImaArc" = NULL');   // 5B.6
        await ngDb.query('DELETE FROM "NotificacionQuitada"');   // 5B.8
        await ngDb.query(`UPDATE "Parametro" SET "ParVal" = '' WHERE "ParTip" = 'imagen'`);   // logo, fondo y banner
        await ngDb.query('DELETE FROM "Archivo" WHERE "ArcCreEn" >= $1', [inicio]);
        for (const f of subidos) fs.rmSync(path.join(ALMACEN, f.ruta), { force: true });
        for (const d of new Set(subidos.filter(f => /^imagenes\//.test(f.ruta)).map(f => path.join(ALMACEN, path.dirname(f.ruta)))))
          try { fs.rmdirSync(d); } catch { /* no estaba vacía */ }
      }
    } catch (e) { console.error('Limpieza:', e.message); }
    await idDb?.end().catch(() => {}); await ngDb?.end().catch(() => {});
    hijos.forEach(h => h.kill());
  }
  console.log(fallos ? `\n${fallos} prueba(s) fallaron` : '\nTodo correcto');
  process.exit(fallos ? 1 : 0);
})();
