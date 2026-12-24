// «Mis artículos»: el catálogo de la empresa proveedora (lo que nos ofrece, con su precio por unidad).
// Es aparte del Inventario. Usa solo las categorías de su empresa; si necesita otra, la pide y la empresa compradora la responde.
import { api } from '../api.js';
import { esc, dialogo, mostrarAviso, fechaHora } from '../ui.js';
import { listaArticulos } from '../supplier-catalog.js';
export const titulo = 'Mis artículos';

const ESTADO = { pendiente: ['En revisión', 'warn'], aprobada: ['Aprobada', 'ok'], rechazada: ['No aprobada', 'danger'] };

export async function mostrar(root, { vivo }) {
  let datos = await api('/mi-catalogo');
  if (!vivo()) return;
  root.innerHTML = `<div class="page-head"><div><h1>Mis artículos</h1>
      <p>Lo que tu empresa nos ofrece, con el precio por unidad al que lo vendes. Mantenlo al día: así te tienen en cuenta para los pedidos.</p></div></div>
    <section class="card card-pad" id="mis-categorias"></section>
    <section class="card card-pad" id="mis-articulos" style="margin-top:1rem"></section>`;
  const caja = root.querySelector('#mis-categorias');
  // Categorías de la empresa y lo pedido (pendiente o respondido hace poco).
  // EN: The company's categories and its requests (pending or recently answered).
  const pintarCategorias = () => {
    const mias = datos.categorias.filter(c => datos.mis_categorias.includes(c.id));
    caja.innerHTML = `<div class="toolbar" style="justify-content:space-between;align-items:flex-start">
        <div><h2 style="margin:0 0 .3rem">Categorías de tu empresa</h2>
          <p class="muted" style="margin:0">${mias.length ? mias.map(c => `<span class="badge">${esc(c.nombre)}</span>`).join(' ') : 'Tu empresa aún no tiene categorías.'}</p></div>
        <button class="btn sm" type="button" data-pedir>Pedir otra categoría</button></div>
      ${datos.solicitudes.length ? `<div class="table-wrap" style="margin-top:.8rem"><table><thead><tr><th>Categoría pedida</th><th>Fecha</th><th>Estado</th></tr></thead><tbody>
        ${datos.solicitudes.map(s => `<tr data-solicitud="${s.id}"><td><strong>${esc(s.categoria)}</strong>${s.nota ? `<small class="muted" style="display:block">${esc(s.nota)}</small>` : ''}</td>
          <td class="nowrap">${esc(fechaHora(s.creada_en))}</td>
          <td><span class="badge ${ESTADO[s.estado][1]}">${ESTADO[s.estado][0]}</span>${s.motivo ? `<small class="muted" style="display:block">Motivo: ${esc(s.motivo)}</small>` : ''}</td></tr>`).join('')}
        </tbody></table></div>` : ''}`;
    caja.querySelector('[data-pedir]').onclick = pedir;
  };
  const recargar = async () => { datos = await api('/mi-catalogo'); pintarCategorias(); return datos.articulos; };
  const pedir = () => {
    const pedidas = new Set(datos.solicitudes.filter(s => s.estado === 'pendiente').map(s => s.categoria_id));
    const libres = datos.categorias.filter(c => !datos.mis_categorias.includes(c.id) && !pedidas.has(c.id));
    if (!libres.length) return mostrarAviso('No hay más categorías para pedir: ya tienes o pediste todas.');
    const d = dialogo(`<h2>Pedir otra categoría</h2>
      <p class="muted" style="margin:.3rem 0 1rem">La revisamos y, cuando la aprobemos, la puedes usar en tus artículos y te llega un aviso.</p>
      <form class="form-grid" novalidate>
        <div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="sc-cat">Categoría</label><select class="input" id="sc-cat"><option value="">Elige una…</option>
          ${libres.map(c => `<option value="${c.id}">${esc(c.nombre)}</option>`).join('')}</select></div>
        <div class="field"><label for="sc-not">Nota <span class="muted">(opcional)</span></label>
          <textarea class="input" id="sc-not" rows="2" maxlength="300" placeholder="Qué piensas ofrecer en esa categoría"></textarea></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">Enviar solicitud</button></div>
      </form>`);
    const $ = s => d.querySelector(s), err = $('.form-error');
    $('[data-cancel]').onclick = () => d.close();
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      const categoria = Number($('#sc-cat').value);
      if (!categoria) { err.textContent = 'Elige la categoría que necesitas.'; err.hidden = false; return $('#sc-cat').focus(); }
      const boton = e.submitter; boton.disabled = true;
      try {
        const s = await api('/mi-catalogo/categorias', { method: 'POST', body: { categoria_id: categoria, nota: $('#sc-not').value } });
        d.close(true); mostrarAviso(`Pediste «${s.categoria}». Te avisamos cuando la revisen.`); await recargar();
      } catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
    });
    $('#sc-cat').focus();
  };
  pintarCategorias();
  const l = listaArticulos(root.querySelector('#mis-articulos'), {
    base: '/mi-catalogo', editable: true, propio: true,
    cargar: recargar,
    opciones: async () => ({ categorias: datos.categorias, unidades: datos.unidades, misCategorias: datos.mis_categorias }),
  });
  l.cargarInicial(datos.articulos);
}
