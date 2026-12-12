// Cifrado de secretos guardados en la base (hoy, la clave del servidor de correo) con AES-256-GCM.
// La llave vive en un archivo aparte (keys/correo.key, fuera de git): quien copie la base sola no puede leer la clave.
// Si el archivo no existe, se crea la primera vez. Si se pierde, la clave guardada ya no se puede leer y hay que
// escribirla de nuevo en la pantalla Correo.
// EN: Encrypts secrets stored in the database (today, the mail server password) with AES-256-GCM. The key lives in a
// separate file (keys/correo.key, outside git); a copy of the database alone cannot read the secret.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { ruta } = require('../../shared/jwt');

const VERSION = 'v1';
let llave = null;

function cargarLlave() {
  if (llave) return llave;
  const f = ruta(process.env.CORREO_KEY_FILE, 'keys/correo.key');
  if (!fs.existsSync(f)) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    // wx: si otro proceso la creó al mismo tiempo, no se sobrescribe. | EN: wx: never overwrite a concurrent one.
    try { fs.writeFileSync(f, crypto.randomBytes(32).toString('base64') + '\n', { flag: 'wx', mode: 0o600 }); }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  const k = Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'base64');
  if (k.length !== 32) throw new Error(`La llave de cifrado ${f} no es válida (debe tener 32 bytes en base64)`);
  llave = k;
  return llave;
}

// «v1:iv:etiqueta:datos», todo en base64. | EN: «v1:iv:tag:data», all base64.
function cifrar(texto) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', cargarLlave(), iv);
  const datos = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return [VERSION, iv.toString('base64'), c.getAuthTag().toString('base64'), datos.toString('base64')].join(':');
}

// Devuelve el texto, o null si no se puede leer (otra llave o dato alterado).
// EN: Returns the text, or null if unreadable (another key or tampered data).
function descifrar(guardado) {
  const [v, iv, tag, datos] = String(guardado || '').split(':');
  if (v !== VERSION || !iv || !tag || datos === undefined) return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', cargarLlave(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(datos, 'base64')), d.final()]).toString('utf8');
  } catch { return null; }
}

module.exports = { cifrar, descifrar };
