// Redes sociales que el sistema conoce. El administrador elige cuáles usa (Parámetros → Redes sociales); cada una tiene
// su ícono (public/js/ui.js), su página principal y los dominios que acepta como enlace. Agregar una red: una entrada
// aquí, su ícono en ui.js y su código en el CHECK de «RedSocial» (migración nueva).
const REDES = {
  instagram: { nombre: 'Instagram', base: 'https://www.instagram.com/', dominios: ['instagram.com'] },
  facebook: { nombre: 'Facebook', base: 'https://www.facebook.com/', dominios: ['facebook.com', 'fb.com'] },
  tiktok: { nombre: 'TikTok', base: 'https://www.tiktok.com/', dominios: ['tiktok.com'] },
  youtube: { nombre: 'YouTube', base: 'https://www.youtube.com/', dominios: ['youtube.com', 'youtu.be'] },
  x: { nombre: 'X (Twitter)', base: 'https://x.com/', dominios: ['x.com', 'twitter.com'] },
  linkedin: { nombre: 'LinkedIn', base: 'https://www.linkedin.com/', dominios: ['linkedin.com'] },
  pinterest: { nombre: 'Pinterest', base: 'https://www.pinterest.com/', dominios: ['pinterest.com'] },
  threads: { nombre: 'Threads', base: 'https://www.threads.net/', dominios: ['threads.net', 'threads.com'] },
};
const MAX_VISIBLES = 3;   // En el catálogo se ven a lo sumo tres íconos. | EN: The catalog shows three icons at most.

// Solo enlaces https de la propia red (el catálogo no lleva a sitios ajenos).
// EN: Only https links of the network itself (the catalog never links elsewhere).
function enlaceValido(red, v) {
  let u; try { u = new URL(v); } catch { return false; }
  const host = u.hostname.replace(/^(www|m)\./, '');
  return u.protocol === 'https:' && !u.username && !u.password && v.length <= 120 && /^https:\/\/[^\s<>"]+$/.test(v) && REDES[red].dominios.includes(host);
}

// Revisa la lista completa que envía la pantalla; devuelve { error } o { filas } listas para guardar.
// EN: Checks the full list sent by the screen; returns { error } or { filas } ready to save.
function revisar(lista) {
  if (!Array.isArray(lista) || lista.length > Object.keys(REDES).length) return { error: 'Lista de redes no válida' };
  const vistas = new Set(), filas = [];
  for (const x of lista) {
    if (!x || typeof x !== 'object' || !REDES[x.red]) return { error: 'Esa red social no existe' };
    if (vistas.has(x.red)) return { error: `${REDES[x.red].nombre} está dos veces` };
    vistas.add(x.red);
    if (x.url != null && typeof x.url !== 'string') return { error: 'Enlace no válido' };
    let url = (x.url || '').trim();
    // «instagram.com/tuempresa» también sirve. | EN: «instagram.com/tuempresa» works too.
    if (url && !/^[a-z]+:\/\//i.test(url)) url = `https://${url}`;
    if (url && !enlaceValido(x.red, url)) return { error: `Pega el enlace completo de ${REDES[x.red].nombre} (ej. ${REDES[x.red].base}tuempresa) o déjalo vacío`, red: x.red };
    filas.push({ red: x.red, url: url || null, visible: x.visible === true });
  }
  if (filas.filter(f => f.visible).length > MAX_VISIBLES) return { error: `En el catálogo se muestran máximo ${MAX_VISIBLES} redes` };
  return { filas };
}

const catalogo = () => Object.entries(REDES).map(([red, r]) => ({ red, nombre: r.nombre, base: r.base }));
// Las que ve el cliente: visibles, en orden, máximo tres; sin enlace propio, la página de la red.
// EN: What customers see: visible, in order, three max; no own link, the network's home page.
async function publicas(negocio) {
  const filas = await negocio.all(`SELECT "RedTip", "RedUrl" FROM "RedSocial" WHERE "RedVis" ORDER BY "RedOrd" LIMIT ${MAX_VISIBLES}`);
  return filas.filter(f => REDES[f.red]).map(f => ({ red: f.red, nombre: REDES[f.red].nombre, url: f.url || REDES[f.red].base }));
}

module.exports = { REDES, MAX_VISIBLES, revisar, catalogo, publicas };
