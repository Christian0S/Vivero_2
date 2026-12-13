// Menú configurable (6E): lee lo guardado (MenuGrupo y MenuPantalla), lo junta con las pantallas del código
// (shared/screens.js), valida lo que manda la pantalla Menú y describe los cambios para la auditoría.
// EN: Configurable menu (6E): reads the stored layout, merges it with the screens defined in code, validates what the
// Menu screen sends and describes the changes for the audit log.
const crypto = require('crypto');
const { PANTALLAS, POR_RUTA, GRUPOS_INICIALES } = require('../shared/screens');

const MAX_GRUPOS = 30;
const ORDEN = new Map(PANTALLAS.map((p, i) => [p.ruta, i]));

// Lo guardado; null si las tablas aún no existen (migración 024 sin aplicar). | EN: Stored rows; null without tables.
async function leer(t) {
  try {
    const grupos = await t.all('SELECT "MenGruId", "MenGruCla", "MenGruNom", "MenGruOrd", "MenGruAct" FROM "MenuGrupo" ORDER BY "MenGruOrd", "MenGruId"');
    const filas = await t.all('SELECT "MenPanRut", "MenPanGruId", "MenPanOrd" FROM "MenuPantalla" ORDER BY "MenPanRut"');
    return { grupos, filas };
  } catch (e) { if (e.code === '42P01') return null; throw e; }
}

// Huella de lo guardado: si cambió mientras alguien editaba, su «Guardar» no pisa lo nuevo.
// EN: Fingerprint of the stored layout: a stale «Save» never overwrites newer changes.
const version = datos => crypto.createHash('sha256').update(JSON.stringify(datos)).digest('hex').slice(0, 16);

// Junta lo guardado con el código: { arriba: [ruta], grupos: [{ id, clave, nombre, activo, pantallas: [ruta] }] }.
// Una pantalla que no está guardada (o cuyo grupo quedó inactivo) va al final de su grupo inicial, o arriba.
// EN: Merges stored rows with code: unstored screens go to the end of their initial group (or the top).
function componer(datos) {
  const grupos = datos
    ? datos.grupos.map(g => ({ id: g.id, clave: g.clave, nombre: g.nombre, activo: g.activo, pantallas: [] }))
    : GRUPOS_INICIALES.map(g => ({ id: g.clave, clave: g.clave, nombre: g.nombre, activo: true, pantallas: [] }));
  const porId = new Map(grupos.map(g => [String(g.id), g])), porClave = new Map(grupos.filter(g => g.clave).map(g => [g.clave, g]));
  const filas = new Map((datos?.filas || []).map(f => [f.ruta, f]));
  const arriba = [], lugar = new Map();
  for (const p of PANTALLAS) {
    const f = filas.get(p.ruta);
    let g = f ? (f.grupo_id ? porId.get(String(f.grupo_id)) : null) : porClave.get(p.grupo) || null;
    if (f && f.grupo_id && !g?.activo) g = porClave.get(p.grupo) || null;
    if (g && !g.activo) g = null;
    (g ? g.pantallas : arriba).push(p.ruta);
    lugar.set(p.ruta, f && (!f.grupo_id || porId.get(String(f.grupo_id))?.activo) ? f.orden : Infinity);
  }
  const ordenar = l => l.sort((a, b) => (lugar.get(a) - lugar.get(b)) || (ORDEN.get(a) - ORDEN.get(b)));
  ordenar(arriba); grupos.forEach(g => ordenar(g.pantallas));
  return { arriba, grupos };
}

async function configuracion(t) {
  const datos = await leer(t);
  return { version: version(datos), ...componer(datos), tablas: !!datos };
}

// Valida lo que manda la pantalla Menú. Devuelve { error } o { arriba, grupos }.
// EN: Validates what the Menu screen sends. Returns { error } or { arriba, grupos }.
function validar(b, existentes) {
  if (!b || typeof b !== 'object' || !Array.isArray(b.arriba) || !Array.isArray(b.grupos)) return { error: 'Falta el menú (arriba y grupos)' };
  if (!b.grupos.length || b.grupos.length > MAX_GRUPOS) return { error: `El menú lleva entre 1 y ${MAX_GRUPOS} grupos` };
  const vistas = new Set(), nombres = new Set(), ids = new Set();
  const revisarPantallas = lista => {
    if (!Array.isArray(lista)) return 'Las pantallas de cada grupo van en una lista';
    for (const r of lista) {
      if (typeof r !== 'string' || !POR_RUTA.has(r)) return `La pantalla «${String(r).slice(0, 40)}» no existe`;
      if (vistas.has(r)) return `«${POR_RUTA.get(r).titulo}» está dos veces en el menú`;
      vistas.add(r);
    }
    return null;
  };
  let e = revisarPantallas(b.arriba);
  if (e) return { error: e };
  const grupos = [];
  for (const g of b.grupos) {
    if (!g || typeof g !== 'object') return { error: 'Cada grupo lleva su nombre y sus pantallas' };
    const nombre = typeof g.nombre === 'string' ? g.nombre.trim().replace(/\s+/g, ' ') : '';
    if (nombre.length < 2 || nombre.length > 40) return { error: 'El nombre de cada grupo lleva entre 2 y 40 caracteres', grupo: g.id ?? null };
    if (/[<>]/.test(nombre)) return { error: 'No uses los signos < ni > en el nombre de un grupo', grupo: g.id ?? null };
    if (nombres.has(nombre.toLowerCase())) return { error: `Hay dos grupos llamados «${nombre}»`, grupo: g.id ?? null };
    nombres.add(nombre.toLowerCase());
    let id = null;
    if (g.id !== undefined && g.id !== null) {
      id = Number(g.id);
      if (!Number.isInteger(id) || !existentes.has(id)) return { error: `El grupo «${nombre}» no existe` };
      if (ids.has(id)) return { error: `El grupo «${nombre}» está dos veces` };
      ids.add(id);
    }
    const activo = g.activo === undefined ? true : g.activo;
    if (typeof activo !== 'boolean') return { error: 'Activo es sí o no' };
    e = revisarPantallas(g.pantallas);
    if (e) return { error: e };
    if (!activo && g.pantallas.length) return { error: `Para desactivar «${nombre}», primero saca sus pantallas`, grupo: g.id ?? null };
    grupos.push({ id, nombre, activo, pantallas: g.pantallas });
  }
  for (const [id, n] of existentes) if (!ids.has(id)) return { error: `Falta el grupo «${n}» (los grupos no se borran: se desactivan)` };
  const falta = PANTALLAS.find(p => !vistas.has(p.ruta));
  if (falta) return { error: `Falta la pantalla «${falta.titulo}»` };
  return { arriba: b.arriba, grupos };
}

// Cambios en palabras para la auditoría; null si no cambió nada. | EN: Changes in words for the audit; null if none.
function diferencias(antes, despues) {
  const d = {}, nombreDe = new Map(antes.grupos.map(g => [String(g.id), g.nombre]));
  const titulo = r => POR_RUTA.get(r).titulo;
  const creados = despues.grupos.filter(g => !nombreDe.has(String(g.id))).map(g => g.nombre);
  if (creados.length) d.grupos_creados = creados;
  const renombrados = despues.grupos.filter(g => nombreDe.has(String(g.id)) && nombreDe.get(String(g.id)) !== g.nombre).map(g => `${nombreDe.get(String(g.id))} → ${g.nombre}`);
  if (renombrados.length) d.grupos_renombrados = renombrados;
  const activoAntes = new Map(antes.grupos.map(g => [String(g.id), g.activo]));
  const desactivados = despues.grupos.filter(g => activoAntes.get(String(g.id)) === true && !g.activo).map(g => g.nombre);
  const activados = despues.grupos.filter(g => activoAntes.get(String(g.id)) === false && g.activo).map(g => g.nombre);
  if (desactivados.length) d.grupos_desactivados = desactivados;
  if (activados.length) d.grupos_activados = activados;
  const ordenGrupos = l => l.grupos.filter(g => g.activo).map(g => g.nombre).join(' · ');
  const ordenAntes = antes.grupos.filter(g => g.activo && despues.grupos.some(x => String(x.id) === String(g.id) && x.activo)).map(g => nombreDe.get(String(g.id)));
  const ordenDespues = despues.grupos.filter(g => g.activo && antes.grupos.some(x => String(x.id) === String(g.id) && x.activo)).map(g => nombreDe.get(String(g.id)));
  if (ordenAntes.join('|') !== ordenDespues.join('|')) d.orden_grupos = [ordenGrupos(antes), ordenGrupos(despues)];
  // Dónde estaba cada pantalla. | EN: Where each screen was.
  const donde = l => { const m = new Map(l.arriba.map(r => [r, null])); l.grupos.forEach(g => g.pantallas.forEach(r => m.set(r, g))); return m; };
  const da = donde(antes), dd = donde(despues);
  const movidas = PANTALLAS.map(p => p.ruta).filter(r => String(da.get(r)?.id ?? '') !== String(dd.get(r)?.id ?? ''))
    .map(r => `${titulo(r)}: ${da.get(r)?.nombre ?? 'Arriba'} → ${dd.get(r)?.nombre ?? 'Arriba'}`);
  if (movidas.length) d.pantallas_movidas = movidas;
  // Grupos cuyas pantallas (las que siguen ahí) cambiaron de orden. | EN: Groups whose remaining screens were reordered.
  const listas = l => [['', null, l.arriba], ...l.grupos.map(g => [String(g.id), g, g.pantallas])];
  const previas = new Map(listas(antes).map(([k, , p]) => [k, p]));
  const reordenados = listas(despues).filter(([k, , p]) => {
    const prev = (previas.get(k) || []).filter(r => p.includes(r)), ahora = p.filter(r => prev.includes(r));
    return prev.join('|') !== ahora.join('|');
  }).map(([, g]) => g ? g.nombre : 'Arriba');
  if (reordenados.length) d.grupos_reordenados = reordenados;
  return Object.keys(d).length ? d : null;
}

module.exports = { leer, version, componer, configuracion, validar, diferencias, MAX_GRUPOS };
