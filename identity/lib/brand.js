// Nombre y logo de la empresa para los correos. Ninguno está escrito en el código: salen de Parámetros → «Datos de la
// empresa», que vive en el servicio de negocio. Identidad no lee esa base: los pide a la parte pública del negocio
// (/api/catalogo/info y /api/catalogo/logo) y los guarda 5 minutos. Si el negocio no responde, usa lo último que obtuvo
// o, si nunca lo obtuvo, un nombre neutro y el logo de instalación.
const fs = require('fs'), path = require('path');

const NEUTRO = 'Sistema de gestión';
const DURA = 5 * 60 * 1000;
const base = () => `http://127.0.0.1:${process.env.APP_PORT || 3000}`;
let guardada = null, leida = 0, logoLocal;

const deInstalacion = () => {
  if (logoLocal === undefined) { try { logoLocal = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'img', 'identidad', 'logo.png')); } catch { logoLocal = null; } }
  return logoLocal ? { contenido: logoLocal, tipo: 'image/png' } : null;
};
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

async function marca() {
  if (guardada && Date.now() - leida < DURA) return guardada;
  try {
    const senal = AbortSignal.timeout(3000);
    const r = await fetch(`${base()}/api/catalogo/info`, { signal: senal });
    if (!r.ok) throw new Error(`info ${r.status}`);
    const info = await r.json();
    let logo = null;
    const l = await fetch(`${base()}/api/catalogo/logo`, { signal: senal });
    const tipo = String(l.headers.get('content-type') || '').split(';')[0];
    if (l.ok && EXT[tipo]) logo = { contenido: Buffer.from(await l.arrayBuffer()), tipo };
    guardada = { nombre: String(info.nombre || '').trim() || NEUTRO, logo: logo || deInstalacion() };
    leida = Date.now();
  } catch {
    // Sin guardar: se reintenta en el próximo correo. | EN: Nothing cached: retry on the next email.
    if (!guardada) return { nombre: NEUTRO, logo: deInstalacion() };
  }
  return guardada;
}
// Imagen en línea del correo (cid), en el formato que espera shared/mail.js.
// EN: Inline email image (cid), in the format shared/mail.js expects.
const adjuntoLogo = logo => (logo ? [{ cid: 'logo@empresa', nombre: `logo.${EXT[logo.tipo]}`, tipo: logo.tipo, contenido: logo.contenido }] : []);
const olvidar = () => { guardada = null; };

module.exports = { marca, adjuntoLogo, olvidar, NEUTRO };
