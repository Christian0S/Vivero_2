// Almacén de los archivos que suben los usuarios. La base guarda los datos (tabla Archivo); aquí vive el archivo.
// DÓNDE se guarda lo decide SIEMPRE el repositorio (tabla Repositorio: ubicación + carpeta, ver src/repositories.js).
// Aquí no hay ninguna ruta por defecto: cada función exige la raíz del repositorio.
//
// INTERFAZ: el resto del sistema solo usa guardar, enviar, borrar y borrarFisico (más rutaAbs para el traslado entre
// carpetas). Hoy es el disco local; para pasar a la nube (S3 u otro) se reemplazan estas funciones y las rutas y
// pantallas no cambian.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

// Se confía en los BYTES del archivo, no en su nombre ni en lo que diga el navegador.
// EN: Trust the file's BYTES, not its name or what the browser says.
function detectarImagen(b) {
  if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  // SVG y demás quedan fuera: un SVG puede llevar código. | EN: SVG and others are excluded: an SVG may carry code.
  return null;
}
// PDF: completo y sin código activo (JavaScript, acciones automáticas, archivos incrustados); si lo trae, peligroso.
// EN: PDF: complete and without active content; otherwise flagged as dangerous.
const PDF_PELIGROSO = /\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction|AA|RichMedia|XFA)\b/;
function detectarPdf(b) {
  if (b.length < 64 || b.toString('latin1', 0, 5) !== '%PDF-') return null;
  // Recortado o mal formado. | EN: Truncated or malformed.
  if (!b.toString('latin1', Math.max(0, b.length - 1024)).includes('%%EOF')) return null;
  return PDF_PELIGROSO.test(b.toString('latin1')) ? { peligroso: true } : { mime: 'application/pdf', ext: 'pdf' };
}
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
// «producto_20261113-051530_a1b2c3d4»: parte común del nombre (la comparten la foto y su miniatura).
// EN: «producto_20261113-051530_a1b2c3d4»: shared part of the name (photo and thumbnail).
function nombreBase(que) {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${que}_${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}_${crypto.randomBytes(4).toString('hex')}`;
}
const nombreArchivo = (que, ext) => `${nombreBase(que)}.${ext}`;
// «Matas y Árboles» -> «matas-y-arboles» (solo letras, números y guiones: seguro como carpeta).
// EN: «Matas y Árboles» -> «matas-y-arboles» (letters, digits and dashes only: safe as a folder).
const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'sin-categoria';

// Revisa un WebP trozo por trozo y lo devuelve LIMPIO: sin EXIF ni XMP (pueden traer la ubicación GPS de quien
// tomó la foto, el modelo del teléfono o la fecha). Rechaza animaciones y archivos mal formados.
// Devuelve { buf, ancho, alto, quitados } o null.
const CONSERVAR = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ICCP']);
function limpiarWebp(b) {
  if (!Buffer.isBuffer(b) || b.length < 20 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null;
  // El tamaño declarado debe ser el real. | EN: The declared size must be the real one.
  if (b.readUInt32LE(4) + 8 !== b.length) return null;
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
      if (n < 10 || (d[0] & 0x02)) return null;   // 0x02 = animación. | EN: 0x02 = animation.
      ancho = 1 + d.readUIntLE(4, 3); alto = 1 + d.readUIntLE(7, 3);
      // Apaga las marcas de EXIF (0x08) y XMP (0x04). | EN: Clears the EXIF (0x08) and XMP (0x04) flags.
      trozo = Buffer.from(trozo); trozo[8] &= ~0x0c;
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
// raiz = ubicación del repositorio (obligatoria)
function rutaAbs(rel, raiz) {
  if (!raiz) throw new Error('Falta la ubicación del repositorio');
  const r = path.resolve(raiz), abs = path.resolve(r, rel);
  if (!abs.startsWith(r + path.sep)) throw new Error('Ruta fuera del almacén');
  return abs;
}
// ── Interfaz del almacén ──
// guardar: nunca sobrescribe (si el nombre ya existe, falla)
// crea todas las carpetas internas que falten; si el disco no deja escribir, responde «no se pudo guardar» (503)
function guardar(rel, buf, raiz) {
  const abs = rutaAbs(rel, raiz);
  try { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, buf, { flag: 'wx' }); }
  catch (e) { throw Object.assign(new Error(`No se pudo guardar el archivo en el repositorio (${e.code || e.message}). Revisa que el disco o volumen esté disponible.`), { servicio: true, status: 503 }); }
}
// enviar: entrega el archivo en la respuesta HTTP (la ruta pone las cabeceras de caché y seguridad).
// EN: enviar: sends the file in the HTTP response (the route sets cache and security headers).
function enviar(res, rel, raiz) { res.sendFile(rutaAbs(rel, raiz), { cacheControl: false, etag: false, lastModified: false }); }
// borrar: true si lo borró, false si ya no estaba; cualquier otro problema se informa.
// EN: borrar: true if deleted, false if already gone; any other problem is reported.
function borrar(rel, raiz) {
  try { fs.unlinkSync(rutaAbs(rel, raiz)); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
}
// borrarFisico: deshace un guardado cuando la base falla (sin errores: es limpieza).
// borrarFisico: undoes a save when the DB fails (no errors: it is cleanup).
/* Se reporta como huérfano en purge-files. | EN: Reported as an orphan by purge-files. */
function borrarFisico(rel, raiz) { try { borrar(rel, raiz); } catch { } }

// Carpeta de un usuario: «usuarios/miguel-angel-ray-soto_b2177e8d» (nombre legible + inicio de su id, para que sea
// única). Se decide UNA vez: si ya tiene archivos se reutiliza su carpeta, aunque después cambie su nombre (nada queda
// repartido).
// base = carpeta del repositorio. | EN: base = repository folder.
async function carpetaUsuario(db, id, base = 'usuarios') {
  const previa = await db.get(`SELECT "ArcRut" FROM "Archivo" WHERE "ArcEnt" IN ('perfil', 'usuario_doc') AND "ArcEntId" = $1 AND "ArcRut" LIKE $2 ORDER BY "ArcCreEn" LIMIT 1`, [id, `${base}/%`]);
  if (previa) return previa.ruta.split('/').slice(0, base.split('/').length + 1).join('/');
  const p = await db.get('SELECT "PerNom", "PerApe" FROM "Perfil" WHERE "PerCueId" = $1', [id]);
  const nombre = slug(`${p?.nombre || ''} ${p?.apellidos || ''}`);
  return `${base}/${nombre === 'sin-categoria' ? 'usuario' : nombre}_${String(id).replace(/-/g, '').slice(0, 8)}`;
}
module.exports = { carpetaUsuario, detectarImagen, detectarPdf, sha256, nombreBase, nombreArchivo, slug, limpiarWebp, rutaAbs, guardar, enviar, borrar, borrarFisico };
