// Almacén de archivos en disco. La base guarda los datos (tabla archivo); aquí vive el archivo.
// Estructura: almacenamiento/usuarios/{id}/foto_20261113-051530_a1b2c3d4.webp  (qué es, fecha-hora UTC, sufijo aleatorio)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const BASE = path.resolve(__dirname, '..', process.env.ALMACEN_DIR || 'almacenamiento');

// Se confía en los BYTES del archivo, no en su nombre ni en lo que diga el navegador
function detectarImagen(b) {
  if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;                                   // SVG y demás quedan fuera: un SVG puede llevar código
}
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
// "producto_20261113-051530_a1b2c3d4": la parte común del nombre (la foto grande y su miniatura la comparten)
function nombreBase(que) {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${que}_${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}_${crypto.randomBytes(4).toString('hex')}`;
}
const nombreArchivo = (que, ext) => `${nombreBase(que)}.${ext}`;
// "Matas y Árboles" -> "matas-y-arboles" (solo letras, números y guiones: seguro como nombre de carpeta)
const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'sin-categoria';

// Revisa un WebP trozo por trozo y lo devuelve LIMPIO: sin EXIF ni XMP (pueden traer la ubicación GPS de quien
// tomó la foto, el modelo del teléfono o la fecha). Rechaza animaciones y archivos mal formados.
// Devuelve { buf, ancho, alto, quitados } o null.
const CONSERVAR = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ICCP']);
function limpiarWebp(b) {
  if (!Buffer.isBuffer(b) || b.length < 20 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null;
  if (b.readUInt32LE(4) + 8 !== b.length) return null;                 // el tamaño declarado debe ser el real
  const partes = []; const quitados = [];
  let pos = 12, ancho, alto, imagen = false;
  while (pos < b.length) {
    if (pos + 8 > b.length) return null;
    const id = b.toString('ascii', pos, pos + 4), n = b.readUInt32LE(pos + 4), fin = pos + 8 + n + (n & 1);
    if (fin > b.length) return null;
    const d = b.subarray(pos + 8, pos + 8 + n);
    let trozo = b.subarray(pos, fin);
    if (id === 'ANIM' || id === 'ANMF') return null;
    if (id === 'VP8X') {
      if (n < 10 || (d[0] & 0x02)) return null;                        // 0x02 = animación
      ancho = 1 + d.readUIntLE(4, 3); alto = 1 + d.readUIntLE(7, 3);
      trozo = Buffer.from(trozo); trozo[8] &= ~0x0c;                   // apaga las marcas de EXIF (0x08) y XMP (0x04)
    } else if (id === 'VP8 ') {
      if (n < 10 || d[3] !== 0x9d || d[4] !== 0x01 || d[5] !== 0x2a) return null;
      ancho ??= d.readUInt16LE(6) & 0x3fff; alto ??= d.readUInt16LE(8) & 0x3fff; imagen = true;
    } else if (id === 'VP8L') {
      if (n < 5 || d[0] !== 0x2f) return null;
      const v = d.readUInt32LE(1); ancho ??= (v & 0x3fff) + 1; alto ??= ((v >>> 14) & 0x3fff) + 1; imagen = true;
    }
    if (CONSERVAR.has(id)) partes.push(trozo); else quitados.push(id.trim());
    pos = fin;
  }
  if (!imagen || !ancho || !alto) return null;
  const cuerpo = Buffer.concat(partes), cab = Buffer.alloc(12);
  cab.write('RIFF', 0, 'ascii'); cab.writeUInt32LE(cuerpo.length + 4, 4); cab.write('WEBP', 8, 'ascii');
  return { buf: Buffer.concat([cab, cuerpo]), ancho, alto, quitados };
}
// Nunca se arma una ruta con texto del usuario; aun así se verifica que quede dentro del almacén
function rutaAbs(rel) {
  const abs = path.resolve(BASE, rel);
  if (!abs.startsWith(BASE + path.sep)) throw new Error('Ruta fuera del almacén');
  return abs;
}
function guardar(rel, buf) { const abs = rutaAbs(rel); fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, buf, { flag: 'wx' }); }
function borrarFisico(rel) { try { fs.unlinkSync(rutaAbs(rel)); } catch { /* ya no estaba */ } }

// Carpeta de un usuario: "usuarios/miguel-angel-ray-soto_b2177e8d" (nombre legible + inicio de su id, para que sea única).
// Se decide UNA vez: si ya tiene archivos se reutiliza su carpeta, aunque después cambie su nombre (nada queda repartido).
async function carpetaUsuario(db, id) {
  const previa = await db.get(`SELECT ruta FROM archivo WHERE entidad IN ('perfil', 'usuario_doc') AND entidad_id = $1 AND ruta LIKE 'usuarios/%' ORDER BY creado_en LIMIT 1`, [id]);
  if (previa) return previa.ruta.split('/').slice(0, 2).join('/');
  const p = await db.get('SELECT nombre, apellidos FROM perfil WHERE cuenta_id = $1', [id]);
  const nombre = slug(`${p?.nombre || ''} ${p?.apellidos || ''}`);
  return `usuarios/${nombre === 'sin-categoria' ? 'usuario' : nombre}_${String(id).replace(/-/g, '').slice(0, 8)}`;
}
module.exports = { BASE, carpetaUsuario, detectarImagen, sha256, nombreBase, nombreArchivo, slug, limpiarWebp, rutaAbs, guardar, borrarFisico };
