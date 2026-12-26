// Ventana «Costo final» de un pedido recibido; la usan Órdenes de compra y Recepción de pedidos (solo quien tiene
// ordenes.costo). Por cada producto que llegó: el precio final por unidad y, como en el formulario del producto, el
// transporte por unidad, la ganancia y el precio de venta. Cambiar la ganancia propone el precio sugerido; escribir
// el precio recalcula la ganancia (para recortarla sin pasarle todo el costo al cliente). El descuento y el flete se
// reparten en el servidor, que hace la vista previa.
// EN: «Final cost» dialog for a received order, shared by Purchase orders and Receiving.
import { api } from './api.js';
import { esc, conPausa, dialogo, mostrarAviso, moneda, icon } from './ui.js';
import { campoNumero, leerNumero, ponerNumero } from './numbers.js';
import { precioSugerido, gananciaDesdePrecio } from './prices.js';

const n = x => Number(x).toLocaleString('es-CO');
const pct = x => `${Number(x).toLocaleString('es-CO', { maximumFractionDigits: 2 })} %`;
const codigoHtml = c => esc(c).replace(/-/g, '-<wbr>');

// o: { id, codigo, proveedor? }. alGuardar(pedido): con el detalle del pedido ya confirmado.
// EN: o: the order; alGuardar receives the confirmed order detail.
export async function dialogoCosto(o, { alGuardar = () => {} } = {}) {
  const f = await api(`/ordenes/${o.id}/costo-final`);
  const d = dialogo(`<h2>Costo final de ${codigoHtml(o.codigo)}</h2>
    <p class="muted" style="margin:.2rem 0 .8rem">${o.proveedor?.nombre ? `${esc(o.proveedor.nombre)} · ` : ''}Escribe lo que cobró el proveedor: el precio final por unidad, el descuento sobre el total
      y el flete, si los hubo. El descuento y el flete se reparten entre los productos según su valor. Por cada producto quedan también el transporte,
      la ganancia y el precio de venta, como en el Inventario. Se confirma una sola vez.</p>
    <form novalidate><div class="form-error" role="alert" hidden></div>
      <div class="table-wrap"><table class="pedido-editor-tabla costo-tabla"><thead><tr><th>Producto</th><th>Precio final</th><th class="num">Costo nuevo</th>
        <th>Transporte</th><th>Ganancia %</th><th>Precio de venta</th></tr></thead><tbody>${f.lineas.map(l => `<tr data-p="${l.producto_id}">
        <td><strong>${esc(l.producto)}</strong><small class="muted" style="display:block">Llegaron ${n(l.recibida)} · pactado ${moneda(l.precio)}</small>
          <small class="muted" data-cat style="display:block" hidden></small></td>
        <td data-label="Precio final"><label class="sr-only" for="cf-${l.producto_id}">Precio final de ${esc(l.producto)}</label><input class="input pd-num" id="cf-${l.producto_id}" data-final maxlength="11">
          <span class="field-error" data-err="final-${l.producto_id}" hidden></span></td>
        <td class="num nowrap" data-costo data-label="Costo nuevo">—</td>
        <td data-label="Transporte por unidad"><label class="sr-only" for="ct-${l.producto_id}">Transporte por unidad de ${esc(l.producto)}</label><input class="input pd-num" id="ct-${l.producto_id}" data-transporte maxlength="11">
          <small class="muted" data-tra style="display:block"></small><span class="field-error" data-err="transporte-${l.producto_id}" hidden></span></td>
        <td data-label="Ganancia %"><label class="sr-only" for="cg-${l.producto_id}">Ganancia de ${esc(l.producto)}</label><input class="input pd-num" id="cg-${l.producto_id}" data-ganancia maxlength="8">
          <span class="field-error" data-err="ganancia-${l.producto_id}" hidden></span></td>
        <td data-label="Precio de venta"><label class="sr-only" for="cv-${l.producto_id}">Precio de venta de ${esc(l.producto)}</label><input class="input pd-num" id="cv-${l.producto_id}" data-venta maxlength="13">
          <small class="muted" data-sug style="display:block"></small><span class="field-error" data-err="venta-${l.producto_id}" hidden></span></td></tr>`).join('')}</tbody></table></div>
      <div class="form-grid" style="margin-top:1rem">
        <div class="field"><label for="cf-des">Descuento sobre el total <span class="muted">(opcional)</span></label><input class="input" id="cf-des" maxlength="15">
          <span class="field-error" data-err="descuento" hidden></span></div>
        <div class="field"><label for="cf-fle">Flete <span class="muted">(opcional)</span></label><input class="input" id="cf-fle" maxlength="15">
          <span class="hint">Se reparte en el transporte de cada producto; luego puedes ajustar cada uno.</span><span class="field-error" data-err="flete" hidden></span></div>
      </div>
      <p class="hint" id="cf-resumen" style="margin-top:.6rem"></p>
      <div class="field" style="margin-top:1rem"><label for="cf-not">Nota <span class="muted">(opcional)</span></label>
        <textarea class="input" id="cf-not" rows="2" maxlength="500" placeholder="Ej. Factura 1234; descuento por pronto pago"></textarea></div>
      <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${icon('check')}<span>Confirmar costo final</span></button></div>
    </form>`, { clase: 'wide pedido-dlg' });
  const $ = x => d.querySelector(x), err = $('.form-error');
  d.querySelector('[data-cancel]').onclick = () => d.close();
  const filas = [...d.querySelectorAll('tr[data-p]')];
  const de = (tr, x) => tr.querySelector(x);
  for (const tr of filas) {
    ponerNumero(campoNumero(de(tr, '[data-final]')), f.lineas.find(l => l.producto_id === Number(tr.dataset.p)).precio);
    campoNumero(de(tr, '[data-transporte]')); campoNumero(de(tr, '[data-ganancia]'), { decimales: 2 }); campoNumero(de(tr, '[data-venta]'));
  }
  campoNumero($('#cf-des')); campoNumero($('#cf-fle'));
  // Lo que la persona escribió a mano no lo cambia la vista previa. | EN: Hand-typed values are kept.
  const tocado = { transporte: new Set(), ganancia: new Set(), venta: new Set() };
  let vista = null, turno = 0;
  const linea = tr => vista?.lineas.find(x => x.producto_id === Number(tr.dataset.p));
  const leer = (tr, x) => leerNumero(de(tr, x).value);
  const limpiarErrores = () => { err.hidden = true; d.querySelectorAll('[data-err]').forEach(x => { x.hidden = true; }); };
  const mostrarError = ex => {
    const caja = ex.datos?.campo && d.querySelector(`[data-err="${ex.datos.campo}"]`);
    if (caja) { caja.textContent = ex.message; caja.hidden = false; } else { err.textContent = ex.message; err.hidden = false; }
  };
  // Costo total por unidad (costo + transporte) con lo escrito. | EN: Total unit cost with what is typed.
  const costoTotal = tr => { const l = linea(tr), t = leer(tr, '[data-transporte]'); return l && Number.isFinite(t) ? l.precio_base + t : null; };
  // La ganancia de referencia: la escrita a mano o la que tenía el producto. | EN: Reference margin.
  const gananciaBase = tr => { const g = leer(tr, '[data-ganancia]'); return tocado.ganancia.has(tr.dataset.p) && Number.isFinite(g) ? g : linea(tr).antes.pct_ganancia; };
  // El sugerido y la nota bajo el precio. | EN: The suggested price and the note under the price.
  function pintarVenta(tr) {
    const l = linea(tr), c = costoTotal(tr), v = leer(tr, '[data-venta]'), nota = de(tr, '[data-sug]');
    if (!l || c === null) { nota.textContent = ''; return; }
    const gb = gananciaBase(tr), sug = precioSugerido(c, gb, l.pct_iva);
    const minimo = Math.ceil(c * (1 + l.pct_iva / 100) - 1e-6);
    nota.innerHTML = `${Number.isFinite(v) && v < minimo ? `<span class="badge danger">No cubre el costo con IVA (mínimo ${moneda(minimo)})</span> ` : ''}Con ${pct(gb)}: ${moneda(sug)}
      ${Number.isFinite(v) && v === sug ? '' : `<button type="button" class="btn sm" data-usar>Usar</button>`} · antes ${moneda(l.antes.precio_venta)}`;
  }
  // Escribir la ganancia propone el sugerido; escribir el precio recalcula la ganancia. | EN: Margin <-> price.
  function desdeGanancia(tr) {
    tocado.ganancia.add(tr.dataset.p);
    const l = linea(tr), c = costoTotal(tr), g = leer(tr, '[data-ganancia]');
    if (l && c !== null && Number.isFinite(g)) { ponerNumero(de(tr, '[data-venta]'), precioSugerido(c, g, l.pct_iva)); tocado.venta.add(tr.dataset.p); }
    pintarVenta(tr);
  }
  const gananciaDelPrecio = tr => {
    const l = linea(tr), c = costoTotal(tr), v = leer(tr, '[data-venta]');
    const g = l && c > 0 && Number.isFinite(v) ? gananciaDesdePrecio(v, c, l.pct_iva) : null;
    if (g !== null) ponerNumero(de(tr, '[data-ganancia]'), Math.max(g, 0), 2);
  };
  // Cambió el costo: manda lo último que se escribió (la ganancia o el precio). | EN: Cost changed: last typed wins.
  const recalcular = tr => {
    const l = linea(tr), c = costoTotal(tr), g = leer(tr, '[data-ganancia]');
    if (tocado.ganancia.has(tr.dataset.p) && l && c !== null && Number.isFinite(g)) ponerNumero(de(tr, '[data-venta]'), precioSugerido(c, g, l.pct_iva));
    else gananciaDelPrecio(tr);
  };
  function desdePrecio(tr) { tocado.venta.add(tr.dataset.p); tocado.ganancia.delete(tr.dataset.p); gananciaDelPrecio(tr); pintarVenta(tr); }
  const simular = conPausa(async () => {
    limpiarErrores();
    // Solo cuenta la última respuesta. | EN: Only the latest answer counts.
    const mio = ++turno;
    const cuerpo = { lineas: filas.map(tr => ({ producto_id: Number(tr.dataset.p), precio_final: leer(tr, '[data-final]') })),
      descuento: leerNumero($('#cf-des').value), flete: leerNumero($('#cf-fle').value) };
    try { const r = await api(`/ordenes/${o.id}/costo-final/simular`, { method: 'POST', body: cuerpo }); if (mio !== turno) return; vista = r; }
    catch (ex) { if (mio !== turno) return; vista = null; mostrarError(ex); $('#cf-resumen').textContent = ''; filas.forEach(tr => { de(tr, '[data-costo]').textContent = '—'; }); return; }
    for (const tr of filas) {
      const l = linea(tr), p = tr.dataset.p;
      de(tr, '[data-costo]').innerHTML = `${l.precio_base !== l.antes.precio_base ? `<span class="muted">${moneda(l.antes.precio_base)} →</span> ` : ''}<strong>${moneda(l.precio_base)}</strong>`;
      const cat = de(tr, '[data-cat]');
      cat.hidden = !l.catalogo; cat.textContent = l.catalogo ? `Su catálogo pasa de ${moneda(l.catalogo.antes)} a ${moneda(l.catalogo.despues)}` : '';
      if (!tocado.transporte.has(p)) ponerNumero(de(tr, '[data-transporte]'), l.transporte_sugerido);
      de(tr, '[data-tra]').textContent = `Antes ${moneda(l.antes.costo_transporte)}${vista.flete ? ` · flete ${moneda(l.flete_unitario)}` : ''}`;
      // Al empezar: el precio de venta de hoy (si aún cubre el costo) con su ganancia nueva; si no, el sugerido.
      // EN: At first: today's price (if it still covers the cost) with its new margin; otherwise the suggested one.
      if (tocado.venta.has(p)) recalcular(tr);
      else {
        const c = costoTotal(tr), g = gananciaDesdePrecio(l.antes.precio_venta, c, l.pct_iva);
        if (g === null || g >= 0) { ponerNumero(de(tr, '[data-venta]'), l.antes.precio_venta); ponerNumero(de(tr, '[data-ganancia]'), g ?? l.antes.pct_ganancia, 2); }
        else { ponerNumero(de(tr, '[data-ganancia]'), l.antes.pct_ganancia, 2); ponerNumero(de(tr, '[data-venta]'), precioSugerido(c, l.antes.pct_ganancia, l.pct_iva)); }
      }
      pintarVenta(tr);
    }
    $('#cf-resumen').textContent = `Total de lo que llegó: ${moneda(vista.total)}${vista.descuento ? ` − descuento ${moneda(vista.descuento)}` : ''}${vista.flete ? ` + flete ${moneda(vista.flete)}` : ''}`
      + `${vista.descuento || vista.flete ? ` = ${moneda(vista.neto)}` : ''}.`;
  }, 300);
  d.querySelector('tbody').addEventListener('input', e => {
    const tr = e.target.closest('tr[data-p]'); if (!tr) return;
    if (e.target.matches('[data-final]')) simular();
    else if (e.target.matches('[data-transporte]')) { tocado.transporte.add(tr.dataset.p); recalcular(tr); pintarVenta(tr); }
    else if (e.target.matches('[data-ganancia]')) desdeGanancia(tr);
    else if (e.target.matches('[data-venta]')) desdePrecio(tr);
  });
  d.querySelector('tbody').addEventListener('click', e => {
    const b = e.target.closest('[data-usar]'); if (!b) return;
    const tr = b.closest('tr[data-p]'), l = linea(tr), c = costoTotal(tr);
    if (!l || c === null) return;
    const gan = gananciaBase(tr);
    ponerNumero(de(tr, '[data-ganancia]'), gan, 2); ponerNumero(de(tr, '[data-venta]'), precioSugerido(c, gan, l.pct_iva));
    tocado.venta.add(tr.dataset.p); tocado.ganancia.add(tr.dataset.p); pintarVenta(tr);
  });
  $('#cf-des').addEventListener('input', simular); $('#cf-fle').addEventListener('input', () => { tocado.transporte.clear(); simular(); });
  simular();
  $('form').addEventListener('submit', async e => {
    e.preventDefault(); limpiarErrores();
    const boton = e.submitter || $('[type=submit]'); boton.disabled = true;
    const cuerpo = { lineas: filas.map(tr => ({ producto_id: Number(tr.dataset.p), precio_final: leer(tr, '[data-final]'), costo_transporte: leer(tr, '[data-transporte]'),
      pct_ganancia: leer(tr, '[data-ganancia]'), precio_venta: leer(tr, '[data-venta]') })), descuento: leerNumero($('#cf-des').value), flete: leerNumero($('#cf-fle').value),
      nota: $('#cf-not').value };
    try {
      const r = await api(`/ordenes/${o.id}/costo-final`, { method: 'POST', body: cuerpo });
      d.close(true); alGuardar(r); mostrarAviso(`Confirmaste el costo final de ${r.codigo}: el Inventario quedó con los costos y precios nuevos`);
    } catch (ex) { mostrarError(ex); boton.disabled = false; }
  });
  filas[0]?.querySelector('[data-final]').focus();
}
