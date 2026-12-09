// Envío de correos por SMTP, sin librerías externas (solo net/tls de Node). Sirve para Gmail u otro servidor:
//   SMTP_HOST=smtp.gmail.com  SMTP_PUERTO=465 (TLS directo) o 587 (STARTTLS)
//   SMTP_USUARIO=cuenta  SMTP_CLAVE=clave de aplicación
//   SMTP_REMITENTE="Mi Empresa <cuenta@gmail.com>"
// Si no está configurado, no falla: devuelve { estado: 'no_configurado' } y el sistema sigue (el administrador ve la
// clave).
const net = require('net'), tls = require('tls'), crypto = require('crypto');

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;
const b64 = s => Buffer.from(s, 'utf8').toString('base64');
const encabezado = s => `=?UTF-8?B?${b64(s)}?=`;   // Asuntos con tildes y ñ. | EN: Subjects with accents and ñ.

// Gmail muestra la clave de aplicación en grupos, pero no lleva espacios: se quitan.
// EN: Gmail shows the app password in groups, but it has no spaces: strip them.
const claveSmtp = () => { const c = process.env.SMTP_CLAVE || ''; return /gmail\.com$/i.test(process.env.SMTP_HOST || '') ? c.replace(/\s+/g, '') : c; };

// Remitente: acepta «Nombre <correo>», «Nombre correo» o «correo»; sale como «Nombre <correo>».
// EN: Sender: accepts «Name <mail>», «Name mail» or «mail»; always sent as «Name <mail>».
function armarRemitente() {
  const crudo = (process.env.SMTP_REMITENTE || process.env.SMTP_USUARIO || '').trim();
  const deCorreo = (/<([^<>\s]+@[^<>\s]+)>/.exec(crudo) || /([^<>\s"]+@[^<>\s"]+)/.exec(crudo) || [])[1] || '';
  if (!EMAIL.test(deCorreo)) return { remitente: '', deCorreo: '' };
  const nombre = crudo.replace(/<[^>]*>/, '').replace(deCorreo, '').replace(/["<>]/g, '').trim();
  return { remitente: nombre ? `${encabezado(nombre)} <${deCorreo}>` : deCorreo, deCorreo, nombre };
}

function configurado() {
  const { SMTP_HOST: host, SMTP_USUARIO: usuario, SMTP_CLAVE: clave } = process.env;
  return !!(host && usuario && clave);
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
// Es un aviso automático: los encabezados piden que no se respondan ni se generen respuestas automáticas.
const bloque64 = buf => buf.toString('base64').replace(/.{1,76}/g, '$&\r\n');
function armarMensaje({ remitente, deCorreo, para, asunto, texto, html, enLinea = [] }) {
  const id = () => `=_srm_${crypto.randomBytes(12).toString('hex')}`;
  const parte = (tipo, contenido, extra = []) => [`Content-Type: ${tipo}`, 'Content-Transfer-Encoding: base64', ...extra, '', bloque64(contenido)].join('\r\n');
  const multiparte = (subtipo, partes) => { const b = id(); return [`Content-Type: multipart/${subtipo}; boundary="${b}"`, '', ...partes.map(p => `--${b}\r\n${p}`), `--${b}--`, ''].join('\r\n'); };
  let cuerpo = parte('text/plain; charset=utf-8', Buffer.from(texto, 'utf8'));
  if (html) {
    cuerpo = multiparte('alternative', [cuerpo, parte('text/html; charset=utf-8', Buffer.from(html, 'utf8'))]);
    if (enLinea.length) cuerpo = multiparte('related', [cuerpo, ...enLinea.map(a =>
      parte(`${a.tipo}; name="${a.nombre}"`, a.contenido, [`Content-ID: <${a.cid}>`, `Content-Disposition: inline; filename="${a.nombre}"`]))]);
  }
  return [`From: ${remitente}`, `To: <${para}>`, `Subject: ${encabezado(asunto)}`, `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${deCorreo.split('@')[1]}>`, 'MIME-Version: 1.0',
    'Auto-Submitted: auto-generated', 'X-Auto-Response-Suppress: All', cuerpo].join('\r\n');
}

async function enviarCorreo({ para, asunto, texto, html, enLinea }) {
  if (!configurado()) return { estado: 'no_configurado' };
  if (!EMAIL.test(para || '')) return { estado: 'fallo', detalle: 'correo de destino no válido' };
  const host = process.env.SMTP_HOST, puerto = Number(process.env.SMTP_PUERTO || 465);
  const usuario = process.env.SMTP_USUARIO, clave = claveSmtp();
  const { remitente, deCorreo } = armarRemitente();
  if (!deCorreo) return { estado: 'fallo', detalle: 'remitente no válido' };
  if (/[\r\n]/.test(asunto + remitente)) return { estado: 'fallo', detalle: 'encabezado no válido' };
  let socket;
  try {
    socket = await new Promise((ok, mal) => {
      const s = puerto === 465 ? tls.connect({ host, port: puerto, servername: host }, () => ok(s)) : net.connect({ host, port: puerto }, () => ok(s));
      s.setTimeout(15000, () => s.destroy(new Error('tiempo de espera agotado')));
      s.once('error', mal);
    });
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
    await sm.enviar(b64(usuario), [334]);
    await sm.enviar(b64(clave), [235]);
    await sm.enviar(`MAIL FROM:<${deCorreo}>`, [250]);
    await sm.enviar(`RCPT TO:<${para}>`, [250, 251]);
    await sm.enviar('DATA', [354]);
    await sm.enviar(`${armarMensaje({ remitente, deCorreo, para, asunto, texto, html, enLinea })}\r\n.`, [250]);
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
const resumen = () => ({
  configurado: configurado(), servidor: process.env.SMTP_HOST || '', puerto: Number(process.env.SMTP_PUERTO || 465),
  usuario: process.env.SMTP_USUARIO || '', remitente: (({ nombre, deCorreo }) => (nombre ? `${nombre} <${deCorreo}>` : deCorreo))(armarRemitente()),
});

// Traduce el error técnico del envío a algo que el administrador pueda corregir.
// EN: Turns the technical send error into something the administrator can fix.
function explicar({ estado, detalle = '' }) {
  if (estado === 'enviado') return 'Correo enviado. Revisa la bandeja de entrada (y la de spam).';
  if (estado === 'no_configurado') return 'El correo no está configurado: faltan SMTP_HOST, SMTP_USUARIO o SMTP_CLAVE en el archivo .env del servidor.';
  if (/\b53[45]\b|Username and Password|BadCredentials|authentication/i.test(detalle)) return 'El servidor de correo rechazó el usuario o la clave. En Gmail, SMTP_CLAVE debe ser una contraseña de aplicación (16 letras, sin espacios), no la clave de la cuenta.';
  if (/ENOTFOUND|EAI_AGAIN/.test(detalle)) return 'No se encontró el servidor de correo: revisa SMTP_HOST (en Gmail, smtp.gmail.com) y la conexión a internet.';
  if (/ECONNREFUSED|ECONNRESET|ETIMEDOUT|tiempo de espera/i.test(detalle)) return 'El servidor de correo no respondió: revisa SMTP_HOST, SMTP_PUERTO (465 o 587) y que el servidor tenga salida a internet.';
  if (/certificate|SSL|TLS|wrong version/i.test(detalle)) return 'Falló la conexión segura con el servidor de correo: revisa SMTP_PUERTO (465 o 587).';
  if (/remitente/.test(detalle)) return 'SMTP_REMITENTE no es válido: usa el formato Mi Empresa <cuenta@gmail.com>.';
  if (/destino/.test(detalle)) return 'El correo de destino no es válido.';
  return `No se pudo enviar el correo (${detalle || 'error desconocido'}).`;
}

module.exports = { enviarCorreo, configurado, resumen, explicar, armarMensaje };
