// 5B.14: «Mis artículos»: el catálogo de la empresa proveedora (lo que nos ofrece, con su precio por unidad).
// Es aparte del Inventario. Las categorías son las del sistema; si elige una nueva, se agrega a su empresa.
import { api } from '../api.js';
import { listaArticulos } from '../catalogo-proveedor.js';
export const title = 'Mis artículos';

export async function render(root, { alive }) {
  let datos = await api('/mi-catalogo');
  if (!alive()) return;
  root.innerHTML = `<div class="page-head"><div><h1>Mis artículos</h1>
      <p>Lo que tu empresa nos ofrece, con el precio por unidad al que lo vendes. Mantenlo al día: así te tienen en cuenta para los pedidos.</p></div></div>
    <section class="card card-pad" id="mis-articulos"></section>`;
  const l = listaArticulos(root.querySelector('#mis-articulos'), {
    base: '/mi-catalogo', editable: true, propio: true,
    cargar: async () => { datos = await api('/mi-catalogo'); return datos.articulos; },
    opciones: async () => ({ categorias: datos.categorias, unidades: datos.unidades, misCategorias: datos.mis_categorias }),
  });
  l.cargarInicial(datos.articulos);
}
