// Repositorios de archivos (tabla Repositorio): ubicación (raíz), carpeta, tamaño máximo y tipos permitidos de cada
// clase de archivo. Lo que suben los usuarios se valida contra esta configuración (la maneja el administrador en
// «Repositorios»). También hace el BORRADO REAL de lo que se quita y el TRASLADO de archivos cuando cambia la ubicación
// o la carpeta.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const almacen = require('./storage');

// Catálogo de tipos que el sistema sabe verificar por su contenido. Los formatos viejos de Office (doc, xls) y los que
// admiten macros (docm, xlsm) no se aceptan: pueden traer código.
const FORMATOS = {
  pdf: { mime: 'application/pdf', texto: 'PDF' },
  jpg: { mime: 'image/jpeg', texto: 'JPG' }, jpeg: { mime: 'image/jpeg', texto: 'JPEG' },
  png: { mime: 'image/png', texto: 'PNG' }, webp: { mime: 'image/webp', texto: 'WebP' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', texto: 'Word (docx)' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', texto: 'Excel (xlsx)' },
};
const NO_ACEPTADOS = { doc: 'Word antiguo (doc)', xls: 'Excel antiguo (xls)', docm: 'Word con macros', xlsm: 'Excel con macros', exe: 'programas', svg: 'SVG (puede llevar código)' };
// Límite duro de lectura del cuerpo; el de cada repositorio es menor o igual.
// EN: Hard body read limit; each repository's limit is lower or equal.
const TECHO = 20 * 1024 * 1024;
let cache = null, leido = 0;

// cache.activos: repositorio ACTIVO de cada código (recibe lo nuevo); cache.todos: todos por secuencia.
// EN: cache.activos: ACTIVE repository per code (gets new files); cache.todos: all, by sequence.
async function cargar(db) {
  if (!cache || Date.now() - leido > 30000) {
    const filas = await db.all('SELECT * FROM "Repositorio" ORDER BY "RepSec"');
    cache = { activos: new Map(filas.filter(r => !r.eliminado_en).map(r => [r.codigo, r])), todos: new Map(filas.map(r => [r.secuencia, r])) };
    leido = Date.now();
  }
  return cache;
}
const todos = async db => (await cargar(db)).activos;
const olvidar = () => { cache = null; };
// Sin escapes: un archivo solo se guarda, lee o borra si su repositorio EXISTE, TIENE ubicación y esa carpeta ESTÁ
// disponible. No hay almacén por defecto ni ruta escrita en el código; si falta algo, no se toca el disco y el error
// dice qué configurar.
const noDisponible = mensaje => Object.assign(new Error(mensaje), { servicio: true, status: 503 });
async function obtener(db, codigo) {
  const r = (await todos(db)).get(codigo);
  if (!r) throw noDisponible(`No hay un repositorio activo con el código ${codigo}. El administrador debe crearlo en Repositorios.`);
  return r;
}
// Sistema operativo del servidor que guarda los archivos (Windows o Linux). NO limita lo que se escribe en el
// repositorio: solo se usa al crear o usar las carpetas, para adaptar el separador y no tocar el disco con una ruta de
// otro sistema.
const WINDOWS = process.platform === 'win32';
// El ejemplo no usa letras de unidad: en un hosting se usa una carpeta de red o un volumen montado.
// EN: The example uses no drive letters: hosting uses a network folder or a mounted volume.
const SERVIDOR = WINDOWS ? { so: 'Windows', ejemplo: '\\\\servidor\\empresa\\archivos' } : { so: 'Linux', ejemplo: '/srv/empresa/archivos' };
// Formato según el inicio: unidad (D:\ o D:/) o red (\\servidor\carpeta) = Windows; / = Linux.
// EN: Format by prefix: drive (D:\ or D:/) or network (\\server\share) = Windows; / = Linux.
function formatoDe(u) {
  u = String(u || '').trim();
  if (/^[A-Za-z]:[\\/]/.test(u) || /^[\\/]{2}[^\\/]+[\\/][^\\/]+/.test(u)) return 'Windows';
  if (u.startsWith('/')) return 'Linux';
  return null;
}
const modulo = so => (so === 'Windows' ? path.win32 : path.posix);
// Escribe la ruta con el separador de su propio sistema (sin importar cómo la escribió el usuario).
// EN: Writes the path with its own system's separator (whatever the user typed).
const normalizar = (u, so) => modulo(so).resolve(so === 'Windows' ? u.replace(/\//g, '\\') : u.replace(/\\/g, '/'));
// Ruta lista para el disco de ESTE servidor; error si es de otro sistema.
// EN: Path ready for THIS server's disk; error if it belongs to another OS.
function rutaServidor(u) {
  const f = formatoDe(u);
  if (!f) throw new Error('la ubicación no es una ruta completa');
  if (f !== SERVIDOR.so) throw new Error(`la ubicación es de ${f} y el servidor es ${SERVIDOR.so}`);
  return normalizar(String(u).trim(), f);
}
const sinUbicacion = repo => { if (!repo.ubicacion) throw noDisponible(`El repositorio «${repo.nombre}» no tiene ubicación. El administrador debe definirla en Repositorios.`); };
// Para GUARDAR: el sistema crea la ubicación y todas sus carpetas si no existen (nadie las crea a mano).
// Los únicos errores posibles: que no haya repositorio (o ubicación) y que no se pueda guardar.
function raiz(repo) {
  sinUbicacion(repo);
  try {
    const r = rutaServidor(repo.ubicacion);
    fs.mkdirSync(r, { recursive: true }); if (!fs.statSync(r).isDirectory()) throw new Error('no es una carpeta');
    return r;
  } catch (e) { throw noDisponible(`No se pudo guardar: no se pudo crear o usar la ubicación del repositorio «${repo.nombre}» (${e.code || e.message}). Revisa que el disco o volumen esté disponible.`); }
}
// Para LEER o BORRAR: no crea nada; si el archivo no está, la descarga responde 404.
// Se lee del repositorio donde QUEDÓ guardado el archivo (su secuencia), aunque ese repositorio ya esté eliminado.
async function raizDe(db, secuencia) {
  const repo = (await cargar(db)).todos.get(Number(secuencia));
  if (!repo) throw noDisponible('No existe el repositorio donde se guardó este archivo.');
  sinUbicacion(repo);
  try { return rutaServidor(repo.ubicacion); } catch (e) { throw noDisponible(`No se puede leer el repositorio «${repo.nombre}»: ${e.message}`); }
}
// Para listar, sin tocar el disco: «ok» si la carpeta existe o se puede crear.
// EN: For listing, without touching the disk: «ok» if the folder exists or can be created.
function estadoUbicacion(repo) {
  if (!repo.ubicacion) return 'sin_ubicacion';
  if (formatoDe(repo.ubicacion) !== SERVIDOR.so) return 'otro_sistema';
  let d = rutaServidor(repo.ubicacion);
  for (;;) {
    try { return fs.statSync(d).isDirectory() ? 'ok' : 'no_disponible'; }
    catch (e) { if (e.code !== 'ENOENT') return 'no_disponible'; }
    const padre = path.dirname(d);
    if (padre === d) return 'no_disponible';   // Ni la unidad existe. | EN: Not even the drive exists.
    d = padre;
  }
}

const tamano = n => (n >= 1048576 ? `${(n / 1048576).toLocaleString('es-CO', { maximumFractionDigits: 1 })} MB` : `${Math.round(n / 1024)} KB`);
const tiposTexto = tipos => tipos.map(t => FORMATOS[t]?.texto || t).join(', ');
const mimesDe = tipos => [...new Set(tipos.map(t => FORMATOS[t]?.mime).filter(Boolean))];
const extensionDe = mime => Object.keys(FORMATOS).find(k => FORMATOS[k].mime === mime && k !== 'jpeg');

// Devuelve { status, error } si el archivo no cumple el repositorio, o null si está bien.
// EN: Returns { status, error } if the file breaks the repository rules, or null if fine.
function comprobar(repo, bytes, mime) {
  if (!mimesDe(repo.tipos).includes(mime)) return { status: 415, error: `Este tipo de archivo no se acepta aquí. Permitidos: ${tiposTexto(repo.tipos)}` };
  if (bytes > repo.max_bytes) return { status: 413, error: `El archivo pesa más de lo permitido (${tamano(repo.max_bytes)})` };
  return null;
}

// Word y Excel modernos son un ZIP conocido; si traen macros (vbaProject.bin) se rechazan.
// EN: Modern Word and Excel files are a known ZIP; with macros (vbaProject.bin) they are rejected.
function detectarOffice(b, mime) {
  if (b.length < 30 || b.readUInt32LE(0) !== 0x04034b50) return null;
  const txt = b.toString('latin1');
  if (!txt.includes('[Content_Types].xml')) return null;
  if (/vbaProject\.bin/i.test(txt)) return { peligroso: true };
  if (mime === FORMATOS.docx.mime && txt.includes('word/')) return { mime, ext: 'docx' };
  if (mime === FORMATOS.xlsx.mime && txt.includes('xl/')) return { mime, ext: 'xlsx' };
  return null;
}

// Borra del disco lo ya marcado como quitado y anota cuándo; se llama DESPUÉS de la transacción.
// EN: Deletes from disk what was marked removed and records when; call AFTER the transaction.
async function purgar(db, ids) {
  const lista = (ids || []).filter(Boolean);
  if (!lista.length) return 0;
  const filas = await db.all('SELECT "ArcId", "ArcRut", "ArcRepSec" FROM "Archivo" WHERE "ArcId" = ANY($1::uuid[]) AND "ArcEliEn" IS NOT NULL AND "ArcBorEn" IS NULL', [lista]);
  for (const a of filas) {
    try { almacen.borrar(a.ruta, await raizDe(db, a.repositorio_sec)); } catch (e) { console.error('No se pudo borrar', a.ruta, e.message); continue; }
    await db.run('UPDATE "Archivo" SET "ArcBorEn" = now() WHERE "ArcId" = $1', [a.id]);
  }
  return filas.length;
}

// ── Administración ──
// Valida un repositorio. Devuelve { error } o { datos } (solo los campos recibidos).
//   antes = null -> repositorio NUEVO: se exigen todos los datos, incluido el código (que después ya no se cambia).
const OBLIGATORIOS_NUEVO = ['codigo', 'nombre', 'ubicacion', 'carpeta', 'max_kb', 'tipos'];
function validar(b, antes) {
  const nuevo = !antes;
  const permitidos = ['nombre', 'ubicacion', 'carpeta', 'max_kb', 'tipos', 'descripcion', ...(nuevo ? ['codigo'] : [])];
  const extra = Object.keys(b).filter(k => !permitidos.includes(k));
  if (extra.length) return { error: extra.includes('codigo') ? 'El código no se cambia: es la clase de archivo con la que el sistema encuentra su repositorio' : `Campo no permitido: ${extra.join(', ')}` };
  if (nuevo) {
    const falta = OBLIGATORIOS_NUEVO.find(k => b[k] === undefined || b[k] === null || String(b[k]).trim() === '');
    if (falta) return { error: `Falta ${{ codigo: 'el código', nombre: 'el nombre', ubicacion: 'la ubicación', carpeta: 'la carpeta', max_kb: 'el tamaño máximo', tipos: 'los tipos permitidos' }[falta]}` };
    // Un repositorio nuevo puede admitir cualquier tipo verificable.
    // EN: A new repository may accept any verifiable type.
    antes = { tipos_posibles: Object.keys(FORMATOS) };
  }
  const d = {};
  if (nuevo) {
    const c = String(b.codigo).trim().toUpperCase();
    if (!/^[A-Z]{2,6}$/.test(c)) return { error: 'El código lleva de 2 a 6 letras, sin números ni espacios (ej. FACPRV)' };
    d.codigo = c; d.tipos_posibles = antes.tipos_posibles;
  }
  if ('nombre' in b) { const n = typeof b.nombre === 'string' ? b.nombre.trim() : ''; if (n.length < 3 || n.length > 60) return { error: 'El nombre debe tener entre 3 y 60 caracteres' }; d.nombre = n; }
  if ('descripcion' in b) { const t = typeof b.descripcion === 'string' ? b.descripcion.trim() : ''; if (t.length > 200) return { error: 'La descripción admite hasta 200 caracteres' }; d.descripcion = t || null; }
  if ('carpeta' in b) {
    const c = String(b.carpeta || '').trim().toLowerCase().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!/^[a-z0-9_-]+(\/[a-z0-9_-]+)*$/.test(c) || c.length > 80) return { error: 'La carpeta solo admite minúsculas, números, guion y guion bajo, separadas por / (ej. documentos o empresa/documentos)' };
    d.carpeta = c;
  }
  if ('ubicacion' in b) {
    // Obligatoria (no hay ubicación por defecto). Ruta completa, fuera del programa y que no sea la raíz de un disco.
    // Se acepta una ruta de Windows o de Linux (el servidor puede cambiar); el sistema del servidor solo se mira al
    // crear las carpetas. Se guarda con el separador de su propio sistema, sin importar cómo la escriba el usuario.
    const u = String(b.ubicacion || '').trim();
    if (!u) return { error: 'La ubicación es obligatoria: escribe la carpeta del servidor donde se guardan estos archivos' };
    const so = formatoDe(u);
    if (!so || u.length > 260 || /[<>"|?*]/.test(u.replace(/^[A-Za-z]:/, ''))) return { error: 'La ubicación debe ser una ruta completa, por ejemplo D:\\ArchivosEmpresa (Windows) o /srv/empresa/archivos (Linux)' };
    const abs = normalizar(u, so), p = modulo(so);
    if (abs === p.parse(abs).root || (so === 'Windows' && /^\\\\[^\\]+\\?$/.test(abs))) return { error: 'La ubicación no puede ser la raíz de un disco: usa una carpeta propia' };
    // La carpeta del programa solo existe en este servidor. | EN: The program folder only exists on this server.
    if (so === SERVIDOR.so) {
      const proyecto = path.resolve(__dirname, '..');
      if (abs === proyecto || abs.startsWith(proyecto + path.sep) || proyecto.startsWith(abs + path.sep)) return { error: 'La ubicación no puede estar dentro de la carpeta del programa ni contenerla' };
    }
    d.ubicacion = abs;
  }
  if ('max_kb' in b) { if (!Number.isInteger(b.max_kb) || b.max_kb < 10 || b.max_kb > 20480) return { error: 'El tamaño máximo debe estar entre 10 KB y 20.480 KB (20 MB)' }; d.max_bytes = b.max_kb * 1024; }
  if ('tipos' in b) {
    const lista = [...new Set(String(b.tipos || '').toLowerCase().split(/[\s,;]+/).map(x => x.replace(/^\./, '')).filter(Boolean))];
    if (!lista.length) return { error: 'Escribe al menos un tipo, separados por coma (ej. pdf, jpg, png)' };
    const prohibido = lista.find(x => NO_ACEPTADOS[x]);
    if (prohibido) return { error: `«${prohibido}» no se acepta por seguridad: ${NO_ACEPTADOS[prohibido]} puede traer macros o código. Usa ${prohibido.startsWith('x') ? 'xlsx' : 'docx o pdf'}.` };
    const desconocido = lista.find(x => !FORMATOS[x]);
    if (desconocido) return { error: `«${desconocido}» no es un tipo que el sistema sepa verificar. Disponibles: ${Object.keys(FORMATOS).join(', ')}` };
    const fuera = lista.find(x => !antes.tipos_posibles.includes(x));
    if (fuera) return { error: `«${fuera}» no aplica a este repositorio. Aquí se admiten: ${antes.tipos_posibles.join(', ')}` };
    d.tipos = lista;
  }
  return { datos: d };
}

// Mueve un archivo (renombra; si es otro disco, copia, verifica la huella y borra el original).
// EN: Moves a file (rename; on another disk, copy, verify the hash and delete the original).
function moverArchivo(origen, destino, sha) {
  if (fs.existsSync(destino)) throw new Error(`Ya existe un archivo en el destino: ${destino}`);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  try { fs.renameSync(origen, destino); }
  catch (e) {
    if (e.code !== 'EXDEV') throw e;
    fs.copyFileSync(origen, destino);
    if (sha && crypto.createHash('sha256').update(fs.readFileSync(destino)).digest('hex') !== sha) { fs.unlinkSync(destino); throw new Error(`La copia no coincide: ${origen}`); }
    fs.unlinkSync(origen);
  }
}

// Si cambia la ubicación o la carpeta, traslada los archivos vigentes del repositorio y devuelve [{ id, ruta }] con sus
// rutas nuevas; si algo falla, deshace lo movido. La base se actualiza después, en una transacción (ver la ruta).
// La carpeta de una ubicación debe existir (o poder crearse) y aceptar escritura. Se usa al crear o cambiar un
// repositorio.
function prepararUbicacion(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const prueba = path.join(dir, `.prueba-${crypto.randomBytes(4).toString('hex')}`);
  fs.writeFileSync(prueba, 'ok'); fs.unlinkSync(prueba);
}
// Prueba real de disponibilidad del servidor donde vive la ubicación (puede ser otro equipo o volumen, distinto al del
// programa): crea una carpeta de prueba, escribe, lee y borra un archivo, y deja todo como estaba (quita lo que no
// existía antes). Nunca lanza errores: devuelve { ok, mensaje, pasos, ms }.
function probarUbicacion(ubicacion) {
  const inicio = Date.now(), pasos = [];
  const fin = (ok, mensaje) => ({ ok, mensaje, pasos, ms: Date.now() - inicio, servidor: SERVIDOR.so });
  let raizU;
  try { raizU = rutaServidor(ubicacion); } catch (e) { return fin(false, `No se puede usar en este servidor: ${e.message}.`); }
  // Carpetas que habrá que crear (de la más alta a la más profunda), para quitarlas después.
  // EN: Folders to create (top to deepest), to remove them afterwards.
  const nuevas = [];
  for (let d = raizU; !fs.existsSync(d); d = path.dirname(d)) { nuevas.unshift(d); if (path.dirname(d) === d) return fin(false, 'La unidad o el servidor de esa ruta no está disponible.'); }
  const carpeta = path.join(raizU, `.prueba-srm-${crypto.randomBytes(4).toString('hex')}`), archivo = path.join(carpeta, 'prueba.txt');
  const contenido = `prueba ${new Date().toISOString()}`;
  try {
    fs.mkdirSync(carpeta, { recursive: true }); pasos.push(nuevas.length ? `Se creó la ubicación (${nuevas.length} ${nuevas.length === 1 ? 'carpeta nueva' : 'carpetas nuevas'})` : 'La ubicación ya existía', 'Se creó una carpeta de prueba');
    fs.writeFileSync(archivo, contenido); pasos.push('Se escribió un archivo');
    if (fs.readFileSync(archivo, 'utf8') !== contenido) throw new Error('lo leído no coincide con lo escrito');
    pasos.push('Se leyó el archivo y coincide');
    return fin(true, 'La ubicación está disponible: se pueden crear carpetas, escribir y leer.');
  } catch (e) {
    return fin(false, `No está disponible (${e.code || e.message}). Revisa la ruta, el permiso de escritura y que el servidor o disco esté conectado.`);
  } finally {
    try { fs.rmSync(carpeta, { recursive: true, force: true }); } catch {   /* Limpieza. | EN: Cleanup. */ }
    // Deja el disco como estaba. | EN: Leaves the disk as it was.
    for (const d of [...nuevas].reverse()) try { fs.rmdirSync(d); } catch { break; }
    if (pasos.length > 1) pasos.push('Se borró la prueba y el disco quedó como estaba');
  }
}
// Quita las carpetas que quedaron vacías al mover, de la más profunda hacia arriba, sin tocar la ubicación raíz.
// Una carpeta con algo dentro no se borra (rmdir falla y se deja).
function quitarVacias(carpetas, raizVieja) {
  const dentro = d => { const r = path.relative(raizVieja, d); return r && !r.startsWith('..') && !path.isAbsolute(r); };
  for (const inicio of [...new Set(carpetas)]) {
    for (let d = inicio; dentro(d); d = path.dirname(d)) { try { fs.rmdirSync(d); } catch { break; } }
  }
}
async function trasladar(db, antes, despues) {
  const cambiaCarpeta = despues.carpeta !== antes.carpeta, nada = { movidos: [], deshacer: () => {}, limpiar: () => {} };
  if (antes.ubicacion === despues.ubicacion && !cambiaCarpeta) return nada;
  const filas = await db.all('SELECT "ArcId", "ArcRut", "ArcSha" FROM "Archivo" WHERE "ArcRepSec" = $1 AND "ArcBorEn" IS NULL', [antes.secuencia]);
  // Sin archivos no hay nada que mover: se guarda la configuración (las carpetas se crean al primer archivo).
  // No files, nothing to move: just save the settings (folders are created with the first file).
  /* Otro sistema o aún no disponible. | EN: Another OS, or not available yet. */
  if (!filas.length) { try { prepararUbicacion(rutaServidor(despues.ubicacion)); } catch { } return nada; }
  let rOld = null, rNew;
  try { rOld = antes.ubicacion ? rutaServidor(antes.ubicacion) : null; rNew = rutaServidor(despues.ubicacion); }
  catch (e) { throw Object.assign(new Error(`No se ${filas.length === 1 ? 'puede trasladar el archivo' : `pueden trasladar los ${filas.length} archivos`}: ${e.message}.`), { servicio: true, status: 409 }); }
  prepararUbicacion(rNew);
  // Sin ubicación anterior no puede haber archivos; si los hubiera, no se adivina dónde están.
  // EN: Without a previous location there can be no files; if any, their place is not guessed.
  if (!rOld && filas.length) throw Object.assign(new Error('Hay archivos registrados en este repositorio pero no se sabe dónde están. Revísalo antes de cambiar la ubicación.'), { servicio: true, status: 409 });
  const hechos = [];
  const deshacer = () => { for (const h of [...hechos].reverse()) if (!h.falta) try { moverArchivo(h.destino, h.origen, h.sha); } catch (e) { console.error('No se pudo devolver', h.destino, e.message); } };
  try {
    for (const a of filas) {
      const ruta = cambiaCarpeta && a.ruta.startsWith(`${antes.carpeta}/`) ? `${despues.carpeta}/${a.ruta.slice(antes.carpeta.length + 1)}` : a.ruta;
      const origen = almacen.rutaAbs(a.ruta, rOld), destino = almacen.rutaAbs(ruta, rNew);
      // Ya no estaba: solo se corrige la ruta. | EN: Already gone: only the path is fixed.
      if (!fs.existsSync(origen)) { hechos.push({ id: a.id, ruta, origen, destino, sha: a.sha256, falta: true }); continue; }
      moverArchivo(origen, destino, a.sha256);
      hechos.push({ id: a.id, ruta, origen, destino, sha: a.sha256 });
    }
  } catch (e) { deshacer(); throw Object.assign(new Error(`No se pudieron mover los archivos; no se cambió nada. ${e.message}`), { servicio: true, status: 409 }); }
  // limpiar: después de guardar en la base, las carpetas viejas que quedaron vacías se quitan.
  // EN: limpiar: after the database commit, old folders left empty are removed.
  const limpiar = () => quitarVacias(hechos.filter(h => !h.falta).map(h => path.dirname(h.origen)), rOld);
  return { movidos: hechos.map(h => ({ id: h.id, ruta: h.ruta })), deshacer, limpiar };
}

// Códigos que la aplicación usa para guardar archivos. Los demás (LOGOS e IMAGEN) quedaron retirados: las imágenes
// de la empresa van a la carpeta del proyecto (src/logos.js), así que su falta no impide guardar nada.
const EN_USO = ['FOTPER', 'DOCUSU', 'FOTPRO', 'DOCPED'];

module.exports = { EN_USO, SERVIDOR, rutaServidor, probarUbicacion, TECHO, FORMATOS, todos, obtener, olvidar, raiz, raizDe, estadoUbicacion, prepararUbicacion, comprobar, detectarOffice, extensionDe, purgar, validar, trasladar };
