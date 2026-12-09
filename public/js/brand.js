// Nombre y logo de la empresa: salen de Parámetros → «Datos de la empresa», nunca del código.
// Los elementos con data-marca-nombre reciben el nombre y las imágenes con data-marca-logo, el logo.
// Se recuerda en la pestaña para que el nombre aparezca al instante al cambiar de página.
import { api } from './api.js';

const CLAVE = 'marca-empresa';
const NEUTRO = { nombre: '', logo: '/api/catalogo/logo' };
// pantalla: lo que va antes del nombre en la pestaña («Parámetros · Empresa»).
// EN: pantalla: what goes before the name in the tab («Parámetros · Empresa»).
let pedido = null, pantalla = null;

const leer = () => { try { return JSON.parse(sessionStorage.getItem(CLAVE)) || null; } catch { return null; } };
/* Sin almacenamiento: solo dura la visita. | EN: No storage: lasts only for the visit. */
const guardar = m => { try { sessionStorage.setItem(CLAVE, JSON.stringify(m)); } catch { } };

// Datos públicos de la empresa (/api/catalogo/info): una sola consulta por página; «recargar» la repite
// (el servidor la marca para revalidar siempre, así un cambio en Parámetros se ve enseguida)
export function infoEmpresa(recargar = false) {
  if (!pedido || recargar) pedido = api('/catalogo/info').catch(() => ({}));
  return pedido;
}

function pintar(m) {
  document.querySelectorAll('[data-marca-nombre]').forEach(e => { e.textContent = m.nombre; });
  document.querySelectorAll('img[data-marca-logo]').forEach(i => { if (i.getAttribute('src') !== m.logo) i.src = m.logo; });
  document.querySelectorAll('link[rel=icon]').forEach(l => { l.href = m.logo; });
  if (pantalla !== null) document.title = [pantalla, m.nombre].filter(Boolean).join(' · ');
}

// Pinta lo recordado al instante y lo actualiza con lo de Parámetros. Devuelve { nombre, logo }.
//   sufijo: nombre de la pantalla para la pestaña; sin él se conserva el de la pantalla actual
export async function aplicarMarca(sufijo, recargar = false) {
  if (sufijo !== undefined) pantalla = sufijo;
  pintar(leer() || NEUTRO);
  const info = await infoEmpresa(recargar);
  const m = { nombre: info.nombre || '', logo: info.logo || NEUTRO.logo };
  guardar(m); pintar(m);
  return m;
}
