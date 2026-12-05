// Imágenes que cambian poco y son la cara de la empresa (pasos 5B.1, 5B.2 y 5B.6). NO van a un repositorio:
// se guardan en la carpeta del proyecto, por tipo:
//   public/img/identidad/subidas/    logo, fondo del ingreso y banner (Parámetros; valor = ruta relativa a public/img)
//   public/img/categorias/subidas/   imagen de cada categoría (Categoria.CatImaArc)
//   public/img/proveedores/subidas/  logo de cada empresa proveedora (Proveedor.PrvLogArc)
// Cada subida lleva un nombre nuevo (…-1a2b3c4d.webp): la dirección cambia con la imagen y el navegador no muestra la vieja.
// Al reemplazar o quitar una imagen, la anterior se borra del disco. Las subidas no van al repositorio de git (.gitignore).
// Al ENTREGAR una imagen se busca en este orden: la subida → la de instalación (public/img/identidad o categorias) → la genérica.
// Nube: public/img/*/subidas debe quedar en un volumen persistente (en algunos hostings la carpeta del proyecto se reinicia).
const express = require('express');
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const almacen = require('./almacen');

const MAX_BYTES = 2 * 1024 * 1024;   // el navegador ya las reduce; esto es solo el techo
const MIMES = ['image/webp', 'image/png', 'image/jpeg'];
const cuerpo = express.raw({ type: MIMES, limit: MAX_BYTES });
const IMG = path.join(__dirname, '..', 'public', 'img');
const MIME_EXT = { '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml' };
// Una subida válida: dentro de su carpeta «subidas» y con un nombre seguro (nada de .. ni rutas absolutas)
const SUBIDA = /^(identidad|categorias|proveedores|articulos)\/subidas\/[a-z0-9_-]+\.(png|webp|jpe?g)$/;
const esSubida = rel => SUBIDA.test(rel || '');
// En pruebas (IMAGENES_SUBIDAS_DIR) las subidas van a una carpeta temporal: nunca se ensucia el proyecto
const RAIZ_SUBIDAS = process.env.IMAGENES_SUBIDAS_DIR || IMG;
const absoluta = rel => path.join(RAIZ_SUBIDAS, ...rel.split('/'));
const borrar = rel => { if (esSubida(rel)) fs.rm(absoluta(rel), { force: true }, () => {}); };
// Versión para la dirección (?v=): los 8 caracteres al azar del nombre; sin subida, «base»
const version = rel => (esSubida(rel) && rel.match(/-([0-9a-f]{8})\.\w+$/)?.[1]) || 'base';

// destino = { tipo: carpeta en public/img, nombre: comienzo del archivo,
//             actual: t => ruta vigente (bloqueando la fila), fijar: (t, ruta | null) => guarda la nueva }
// Devuelve { id: ruta } o { status, error }
async function guardar(negocio, req, destino) {
  const buf = req.body, mime = String(req.get('content-type') || '').split(';')[0];
  if (!Buffer.isBuffer(buf) || !buf.length) return { status: 415, error: 'Envía una imagen PNG, JPG o WebP' };
  if (buf.length > MAX_BYTES) return { status: 413, error: 'La imagen pesa más de 2 MB' };
  const tipo = almacen.detectarImagen(buf);
  if (!tipo || tipo.mime !== mime || !MIMES.includes(tipo.mime)) return { status: 400, error: 'El archivo no es una imagen válida' };
  const rel = `${destino.tipo}/subidas/${almacen.slug(destino.nombre) || 'imagen'}-${crypto.randomBytes(4).toString('hex')}.${tipo.ext}`;
  if (!esSubida(rel)) return { status: 400, error: 'Nombre de imagen no válido' };
  fs.mkdirSync(path.dirname(absoluta(rel)), { recursive: true });
  fs.writeFileSync(absoluta(rel), buf);
  let vieja = null;
  try {
    await negocio.tx(async t => { vieja = await destino.actual(t); await destino.fijar(t, rel); });
  } catch (e) { borrar(rel); throw e; }   // si la base falla no queda un archivo huérfano
  if (vieja !== rel) borrar(vieja);
  return { id: rel };
}

async function quitar(negocio, req, destino) {
  let vieja = null;
  await negocio.tx(async t => { vieja = await destino.actual(t); await destino.fijar(t, null); });
  borrar(vieja);
  return { quitado: !!vieja };
}

// Entrega una imagen pública. fuente = { subida: 'tipo/subidas/…' | null, instalacion: '/img/…' | null, generica: 'archivo.svg' }
// base = true: ignora la subida (para mostrar «la de instalación» como vista previa al quitarla)
function enviar(req, res, fuente, base = false) {
  // solo archivos dentro de public/img (las rutas vienen de la base: no se confía a ciegas)
  const archivo = [!base && esSubida(fuente.subida) ? absoluta(fuente.subida) : null,
    ...[fuente.instalacion, fuente.generica && `/img/genericas/${fuente.generica}`]
      .map(rel => rel && /^\/img\/[\w\-/]+\.(png|webp|jpe?g|svg)$/i.test(rel) && !rel.includes('..') ? path.join(IMG, rel.slice('/img/'.length)) : null)]
    .find(f => f && fs.existsSync(f));
  if (!archivo) return res.status(404).json({ error: 'Imagen no encontrada' });
  const st = fs.statSync(archivo);
  const etag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
  // no-cache: el navegador revalida (con el ETag) y un cambio se ve al momento; sandbox: un SVG no puede ejecutar nada
  res.set({ 'Content-Type': MIME_EXT[path.extname(archivo).toLowerCase()], ETag: etag, 'Cache-Control': 'public, no-cache', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'Content-Disposition': 'inline' });
  if (req.get('if-none-match') === etag) return res.status(304).end();
  res.sendFile(archivo, { cacheControl: false, etag: false, lastModified: false });
}

// ── Imágenes de la empresa (Parámetros) ──
//   nombre: el que va en la dirección (/api/catalogo/imagen/<nombre>) y en la ruta de Parámetros (/parametros/imagen/<nombre>)
const EMPRESA = {
  logo:   { clave: 'empresa.logo',  instalacion: '/img/identidad/logo.png',    generica: 'logo.svg' },
  login:  { clave: 'imagen.login',  instalacion: '/img/identidad/login.webp',  generica: 'login.svg' },
  banner: { clave: 'imagen.banner', instalacion: '/img/identidad/banner.webp', generica: 'banner.svg' },
};
const valorDe = async (q, clave, bloquear = false) => {
  const v = (await q.get(`SELECT "ParVal" FROM "Parametro" WHERE "ParCla" = $1${bloquear ? ' FOR UPDATE' : ''}`, [clave]))?.valor;
  return esSubida(v) ? v : null;
};
const deEmpresa = nombre => {
  const e = EMPRESA[nombre];
  return { tipo: 'identidad', nombre,
    actual: t => valorDe(t, e.clave, true),
    fijar: (t, rel) => t.run(`UPDATE "Parametro" SET "ParVal" = $1, "ParActEn" = now() WHERE "ParCla" = $2`, [rel || '', e.clave]) };
};
const empresa = deEmpresa('logo');
// Público: el logo va en el catálogo, el ingreso y los correos; el fondo en el ingreso; el banner en el catálogo e Inicio
async function enviarEmpresa(negocio, req, res, nombre = 'logo') {
  const e = EMPRESA[nombre];
  if (!e) return res.status(404).json({ error: 'Imagen no encontrada' });
  return enviar(req, res, { ...e, subida: await valorDe(negocio, e.clave) }, req.query.base === '1');
}

// ── Logo de un proveedor: se ve en el sistema por su dirección directa (/img/proveedores/subidas/…) ──
const proveedor = (id, nombre) => ({
  tipo: 'proveedores', nombre: `${almacen.slug(nombre)}_${id}`,
  actual: async t => (await t.get('SELECT "PrvLogArc" FROM "Proveedor" WHERE "PrvId" = $1 FOR UPDATE', [id]))?.logo_archivo || null,
  fijar: (t, rel) => t.run('UPDATE "Proveedor" SET "PrvLogArc" = $1, "PrvActEn" = now() WHERE "PrvId" = $2', [rel, id]),
});
// 5B.14: foto de un artículo del catálogo de un proveedor (misma forma que el logo)
const articulo = (id, nombre) => ({
  tipo: 'articulos', nombre: `${almacen.slug(nombre)}_${id}`,
  actual: async t => (await t.get('SELECT "PrvArtImaArc" FROM "ProveedorArticulo" WHERE "PrvArtId" = $1 FOR UPDATE', [id]))?.imagen_archivo || null,
  fijar: (t, rel) => t.run('UPDATE "ProveedorArticulo" SET "PrvArtImaArc" = $1, "PrvArtActEn" = now() WHERE "PrvArtId" = $2', [rel, id]),
});
const urlProveedor = rel => (esSubida(rel) ? `/img/${rel}` : null);

// ── Imagen de una categoría ──
const categoria = (id, nombre) => ({
  tipo: 'categorias', nombre: `${almacen.slug(nombre)}_${id}`,
  actual: async t => (await t.get('SELECT "CatImaArc" FROM "Categoria" WHERE "CatId" = $1 FOR UPDATE', [id]))?.imagen_archivo || null,
  fijar: (t, rel) => t.run('UPDATE "Categoria" SET "CatImaArc" = $1, "CatActEn" = now() WHERE "CatId" = $2', [rel, id]),
});
// Dirección pública y fija de la imagen de una categoría (la usan también los productos sin foto propia)
const urlCategoria = id => `/api/catalogo/categorias/${id}/imagen`;
async function enviarCategoria(negocio, req, res, id) {
  const c = await negocio.get('SELECT "CatImaUrl", "CatImaArc" FROM "Categoria" WHERE "CatId" = $1', [id]);
  if (!c) return res.status(404).json({ error: 'Imagen no encontrada' });
  return enviar(req, res, { subida: c.imagen_archivo, instalacion: c.imagen_url, generica: 'categoria.svg' }, req.query.base === '1');
}

module.exports = { RAIZ_SUBIDAS, cuerpo, guardar, quitar, EMPRESA, deEmpresa, empresa, enviarEmpresa, proveedor, articulo, urlProveedor, categoria, urlCategoria, enviarCategoria, version, esSubida };
