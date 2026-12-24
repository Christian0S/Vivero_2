// Envío de correos por SMTP, sin librerías externas (solo net/tls de Node). Sirve para Gmail u otro servidor.
// La configuración llega como objeto (cfg), desde la base de identidad (ver identity/lib/mail-settings.js):
//   { servidor: 'smtp.gmail.com', puerto: 465 (TLS directo) o 587 (STARTTLS), usuario, clave, remitente }
//   remitente: «Mi Empresa <cuenta@gmail.com>»; vacío = la cuenta.
// Si no está configurado, no falla: devuelve { estado: 'no_configurado' } y el sistema sigue (el administrador ve la
// clave).
const net = require('net'), tls = require('tls'), crypto = require('crypto');

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;
const b64 = s => Buffer.from(s, 'utf8').toString('base64');
const encabezado = s => `=?UTF-8?B?${b64(s)}?=`;   // Asuntos con tildes y ñ. | EN: Subjects with accents and ñ.

// Gmail muestra la clave de aplicación en grupos, pero no lleva espacios: se quitan.
// EN: Gmail shows the app password in groups, but it has no spaces: strip them.
const claveSmtp = cfg => { const c = cfg.clave || ''; return /gmail\.com$/i.test(cfg.servidor || '') ? c.replace(/\s+/g, '') : c; };

// Remitente: acepta «Nombre <correo>», «Nombre correo» o «correo»; sale como «Nombre <correo>».
// EN: Sender: accepts «Name <mail>», «Name mail» or «mail»; always sent as «Name <mail>».
function armarRemitente(cfg) {
  const crudo = String(cfg.remitente || cfg.usuario || '').trim();
  const deCorreo = (/<([^<>\s]+@[^<>\s]+)>/.exec(crudo) || /([^<>\s"]+@[^<>\s"]+)/.exec(crudo) || [])[1] || '';
  if (!EMAIL.test(deCorreo)) return { remitente: '', deCorreo: '' };
  const nombre = crudo.replace(/<[^>]*>/, '').replace(deCorreo, '').replace(/["<>]/g, '').trim();
  return { remitente: nombre ? `${encabezado(nombre)} <${deCorreo}>` : deCorreo, deCorreo, nombre };
}

const configurado = (cfg = {}) => !!(cfg.servidor && cfg.usuario && cfg.clave);

// Abre la conexión, saluda, pasa a TLS si hace falta y entra con la cuenta. Devuelve { socket, sm }.
// EN: Opens the connection, greets, upgrades to TLS if needed and logs in. Returns { socket, sm }.
async function conectar(cfg) {
  const host = cfg.servidor, puerto = Number(cfg.puerto || 465);
  let socket = await new Promise((ok, mal) => {
    const s = puerto === 465 ? tls.connect({ host, port: puerto, servername: host }, () => ok(s)) : net.connect({ host, port: puerto }, () => ok(s));
    s.setTimeout(15000, () => s.destroy(new Error('tiempo de espera agotado')));
    s.once('error', mal);
  });
  try {
    let sm = sesion(socket);
    await sm.enviar(null, [220]);
    await sm.enviar(`EHLO ${host}`, [250]);
    // 587: pasa a TLS antes de enviar la clave. | EN: 587: upgrade to TLS before sending the password.
    if (puerto !== 465) {
      await sm.enviar('STARTTLS', [220]);
      socket = await new Promise((ok, mal) => { const s = tls.connect({ socket, servername: host }, () => ok(s)); s.once('error', mal); });
      sm = sesion(socket);
      await sm.enviar(`EHLO ${host}`, [250]);
    }
    await sm.enviar('AUTH LOGIN', [334]);
    await sm.enviar(b64(cfg.usuario), [334]);
    await sm.enviar(b64(claveSmtp(cfg)), [235]);
    return { socket, sm };
  } catch (e) { socket.destroy(); throw e; }
}

// Prueba la conexión y la clave sin enviar ningún correo (se usa antes de guardar una configuración nueva).
// EN: Tests the connection and password without sending any email (used before saving new settings).
async function probarConexion(cfg) {
  if (!configurado(cfg)) return { estado: 'no_configurado' };
  if (!armarRemitente(cfg).deCorreo) return { estado: 'fallo', detalle: 'remitente no válido' };
  let socket;
  try {
    const c = await conectar(cfg); socket = c.socket;
    await c.sm.enviar('QUIT', [221]).catch(() => {});
    return { estado: 'conectado' };
  } catch (e) { return { estado: 'fallo', detalle: e.message }; }
  finally { socket?.destroy(); }
}

// Conversación SMTP mínima; «250-…» sigue y «250 …» termina la respuesta.
// EN: Minimal SMTP dialog; «250-…» continues and «250 …» ends the reply.
function sesion(socket) {
  let buf = '', espera = null;
  const leer = () => new Promise((ok, mal) => { espera = { ok, mal }; revisar(); });
  const revisar = () => {
    const lineas = buf.split('\r\n'), fin = lineas.findIndex(l => /^\d{3} /.test(l));
    if (fin < 0 || !espera) return;
    const resp = lineas.slice(0, fin + 1).join('\n'); buf = lineas.slice(fin + 1).join('\r\n');
    const e = espera; espera = null; e.ok({ codigo: Number(lineas[fin].slice(0, 3)), texto: resp });
  };
  const conectar = s => { s.setEncoding('utf8'); s.on('data', d => { buf += d; revisar(); }); s.on('error', e => espera?.mal(e)); };
  conectar(socket);
  const enviar = async (cmd, esperado) => {
    if (cmd !== null) socket.write(cmd + '\r\n');
    const r = await leer();
    if (!esperado.includes(r.codigo)) throw new Error(`SMTP respondió ${r.texto.split('\n').pop()}`);
    return r;
  };
  return { enviar, conectar };
}

// Arma el mensaje MIME. Con html: texto y HTML como alternativas (cada programa de correo muestra el que pueda);
// con imágenes en línea (logo): van dentro del correo y el HTML las nombra con cid:, así se ven sin depender de un
// servidor.
// Sin responderA es un aviso automático: los encabezados piden que no se responda ni se generen respuestas solas.
const bloque64 = buf => buf.toString('base64').replace(/.{1,76}/g, '$&\r\n');
// adjuntos: [{ nombre, tipo, contenido }] como archivos; responderA: a dónde van las respuestas (un pedido sí se
// responde: entonces no se marca como aviso automático).
// EN: adjuntos: file attachments; responderA: Reply-To (orders are answered, so no auto-generated headers).
function armarMensaje({ remitente, deCorreo, para, asunto, texto, html, enLinea = [], adjuntos = [], responderA = null }) {
  const id = () => `=_srm_${crypto.randomBytes(12).toString('hex')}`;
  const parte = (tipo, contenido, extra = []) => [`Content-Type: ${tipo}`, 'Content-Transfer-Encoding: base64', ...extra, '', bloque64(contenido)].join('\r\n');
  const multiparte = (subtipo, partes) => { const b = id(); return [`Content-Type: multipart/${subtipo}; boundary="${b}"`, '', ...partes.map(p => `--${b}\r\n${p}`), `--${b}--`, ''].join('\r\n'); };
  let cuerpo = parte('text/plain; charset=utf-8', Buffer.from(texto, 'utf8'));
  if (html) {
    cuerpo = multiparte('alternative', [cuerpo, parte('text/html; charset=utf-8', Buffer.from(html, 'utf8'))]);
    if (enLinea.length) cuerpo = multiparte('related', [cuerpo, ...enLinea.map(a =>
      parte(`${a.tipo}; name="${a.nombre}"`, a.contenido, [`Content-ID: <${a.cid}>`, `Content-Disposition: inline; filename="${a.nombre}"`]))]);
  }
  if (adjuntos.length) cuerpo = multiparte('mixed', [cuerpo, ...adjuntos.map(a =>
    parte(`${a.tipo}; name="${a.nombre}"`, a.contenido, [`Content-Disposition: attachment; filename="${a.nombre}"`]))]);
  return [`From: ${remitente}`, `To: <${para}>`, `Subject: ${encabezado(asunto)}`, `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${deCorreo.split('@')[1]}>`, 'MIME-Version: 1.0',
    ...(responderA ? [`Reply-To: <${responderA}>`] : ['Auto-Submitted: auto-generated', 'X-Auto-Response-Suppress: All']), cuerpo].join('\r\n');
}

// copiasOcultas: reciben el correo sin salir en los encabezados (el proveedor no las ve).
// EN: copiasOcultas: blind copies, never written in the headers.
async function enviarCorreo(cfg, { para, asunto, texto, html, enLinea, adjuntos, responderA, copiasOcultas = [] }) {
  if (!configurado(cfg)) return { estado: 'no_configurado' };
  if (!EMAIL.test(para || '')) return { estado: 'fallo', detalle: 'correo de destino no válido' };
  const { remitente, deCorreo } = armarRemitente(cfg);
  if (!deCorreo) return { estado: 'fallo', detalle: 'remitente no válido' };
  if (/[\r\n]/.test(asunto + remitente)) return { estado: 'fallo', detalle: 'encabezado no válido' };
  if (responderA && !EMAIL.test(responderA)) return { estado: 'fallo', detalle: 'correo de respuesta no válido' };
  const ocultas = [...new Set(copiasOcultas.map(c => String(c).toLowerCase()))].filter(c => c !== para.toLowerCase());
  if (ocultas.length > 20 || ocultas.some(c => !EMAIL.test(c))) return { estado: 'fallo', detalle: 'copia no válida' };
  if ((adjuntos || []).some(a => !/^[\w.-]{1,80}$/.test(a.nombre) || !/^[\w.+-]+\/[\w.+-]+$/.test(a.tipo))) return { estado: 'fallo', detalle: 'adjunto no válido' };
  let socket;
  try {
    const c = await conectar(cfg); socket = c.socket;
    const { sm } = c;
    await sm.enviar(`MAIL FROM:<${deCorreo}>`, [250]);
    await sm.enviar(`RCPT TO:<${para}>`, [250, 251]);
    for (const c of ocultas) await sm.enviar(`RCPT TO:<${c}>`, [250, 251]);
    await sm.enviar('DATA', [354]);
    await sm.enviar(`${armarMensaje({ remitente, deCorreo, para, asunto, texto, html, enLinea, adjuntos, responderA })}\r\n.`, [250]);
    await sm.enviar('QUIT', [221]).catch(() => {});
    return { estado: 'enviado' };
  } catch (e) {
    // Nunca se registra la clave ni el contenido. | EN: Never log the password or the content.
    console.error('No se pudo enviar el correo:', e.message);
    return { estado: 'fallo', detalle: e.message };
  } finally { socket?.destroy(); }
}

// Lo que ve el administrador de la configuración (nunca la clave).
// EN: What the administrator sees of the settings (never the password).
const resumen = (cfg = {}) => ({
  configurado: configurado(cfg), servidor: cfg.servidor || '', puerto: Number(cfg.puerto || 465), usuario: cfg.usuario || '',
  remitente: (({ nombre, deCorreo }) => (nombre ? `${nombre} <${deCorreo}>` : deCorreo))(armarRemitente(cfg)), claveGuardada: !!cfg.clave,
});

// Traduce el error técnico a algo que el administrador pueda corregir en la pantalla Correo.
// EN: Turns the technical error into something the administrator can fix on the Mail screen.
function explicar({ estado, detalle = '' }) {
  if (estado === 'enviado') return 'Correo enviado. Revisa la bandeja de entrada (y la de spam).';
  if (estado === 'conectado') return 'El servidor de correo aceptó la conexión y la clave.';
  if (estado === 'no_configurado') return 'El correo no está configurado: escribe el servidor, la cuenta y la clave en la pantalla Correo.';
  if (/\b53[45]\b|Username and Password|BadCredentials|authentication/i.test(detalle)) return 'El servidor de correo rechazó la cuenta o la clave. En Gmail, la clave debe ser una contraseña de aplicación (16 letras), no la clave de la cuenta.';
  if (/ENOTFOUND|EAI_AGAIN/.test(detalle)) return 'No se encontró el servidor de correo: revisa el servidor (en Gmail, smtp.gmail.com) y la conexión a internet.';
  if (/ECONNREFUSED|ECONNRESET|ETIMEDOUT|tiempo de espera/i.test(detalle)) return 'El servidor de correo no respondió: revisa el servidor, el puerto (465 o 587) y que el equipo tenga salida a internet.';
  if (/certificate|SSL|TLS|wrong version/i.test(detalle)) return 'Falló la conexión segura con el servidor de correo: revisa el puerto (465 o 587).';
  if (/remitente/.test(detalle)) return 'El remitente no es válido: usa el formato Mi Empresa <cuenta@gmail.com>.';
  if (/destino/.test(detalle)) return 'El correo de destino no es válido.';
  return `No se pudo conectar con el servidor de correo (${detalle || 'error desconocido'}).`;
}

module.exports = { enviarCorreo, probarConexion, configurado, resumen, explicar, armarMensaje, armarRemitente };
