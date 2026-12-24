// Órdenes de compra: la lista de pedidos con filtros, su detalle y el armado de borradores. Un pedido es para un solo
// proveedor: si se eligen productos de varios, al guardar se crea un pedido por cada uno. El precio viene del catálogo
// del proveedor y se puede cambiar en el borrador (queda marcado). Permisos: ordenes.ver, ordenes.crear y
// ordenes.anular.
// EN: Purchase orders: list, detail and drafts. One supplier per order; mixed carts become one order per supplier.
import { api } from '../api.js';
import { esc, norm, conPausa, dialogo, mostrarAviso, botonIcono, moneda, fechaDia, fechaCorta, plural } from '../ui.js';
import { campoNumero, leerNumero, ponerNumero } from '../numbers.js';
export const titulo = 'Órdenes de compra';

const ESTADO = {
  borrador: ['Borrador', ''], enviada: ['Enviada', 'info'], confirmada: ['Confirmada', 'info'],
  recibida_parcial: ['Recibida en parte', 'warn'], recibida: ['Recibida', 'ok'], anulada: ['Anulada', 'danger'],
};
const ABIERTOS = ['borrador', 'enviada', 'confirmada', 'recibida_parcial'];
const etiqueta = e => `<span class="badge ${ESTADO[e]?.[1] || ''}">${esc(ESTADO[e]?.[0] || e)}</span>`;
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
const ivaDe = (cantidad, precio, pct) => Math.round(cantidad * precio * pct / 100);
const pct = n => `${Number(n).toLocaleString('es-CO', { maximumFractionDigits: 2 })} %`;
const recordar = (k, v) => { try { sessionStorage.setItem(`ordenes:${k}`, v); } catch { /* Sin almacenamiento. | EN: No storage. */ } };
const recordado = k => { try { return sessionStorage.getItem(`ordenes:${k}`); } catch { return null; } };

export async function mostrar(root, { usuario, vivo }) {
  const puede = p => usuario.permisos.includes(p);
  const crear = puede('ordenes.crear'), anular = puede('ordenes.anular');
  let lista = await api('/ordenes');
  if (!vivo()) return;
  let q = '';
  root.innerHTML = `<div class="page-head"><div><h1>Órdenes de compra</h1>
      <p>Los pedidos a los proveedores. Cada pedido es para un solo proveedor; nace en borrador y se puede anular con un motivo.</p></div>
      ${crear ? '<button class="btn primary" id="nuevo" type="button">Nuevo pedido</button>' : ''}</div>
    <div class="toolbar">
      <input class="input" id="q" type="search" placeholder="Buscar por número, proveedor o producto…" aria-label="Buscar pedidos">
      <div class="filtro"><label for="f-estado">Estado</label><select class="input" id="f-estado">
        <option value="abiertos">Abiertos</option>${Object.entries(ESTADO).map(([k, [t]]) => `<option value="${k}">${esc(t)}</option>`).join('')}<option value="todos">Todos</option></select></div>
      <div class="filtro"><label for="f-prov">Proveedor</label><select class="input" id="f-prov"></select></div>
    </div>
    <div class="card"><div class="table-wrap"><table class="pedidos-tabla"><thead><tr><th>Pedido</th><th>Proveedor</th><th>Estado</th><th>Entrega deseada</th>
      <th class="num">Productos</th><th class="num">Total</th><th class="acts-col"><span class="sr-only">Acciones</span></th></tr></thead><tbody id="filas"></tbody></table></div></div>`;
  const cuerpo = root.querySelector('#filas'), fEstado = root.querySelector('#f-estado'), fProv = root.querySelector('#f-prov');
  fEstado.value = recordado('estado') || 'abiertos';

  const pintarProveedores = () => {
    const previo = fProv.value || recordado('proveedor') || '';
    const provs = [...new Map(lista.map(o => [o.proveedor.id, o.proveedor.nombre])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
    fProv.innerHTML = `<option value="">Todos</option>${provs.map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('')}`;
    fProv.value = provs.some(([id]) => String(id) === previo) ? previo : '';
  };
  const coincide = o => {
    const e = fEstado.value;
    if (e === 'abiertos' ? !ABIERTOS.includes(o.estado) : e !== 'todos' && o.estado !== e) return false;
    if (fProv.value && String(o.proveedor.id) !== fProv.value) return false;
    const t = norm(q);
    return !t || norm(`${o.codigo} ${o.proveedor.nombre} ${(o.nombres || []).join(' ')}`).includes(t);
  };
  const repintar = () => {
    const filas = lista.filter(coincide);
    cuerpo.innerHTML = filas.map(o => `<tr data-id="${o.id}">
        <td><strong>${esc(o.codigo)}</strong><small class="muted" style="display:block">${esc(fechaDia(o.creado_en))}${o.creado_por ? ` · ${esc(o.creado_por)}` : ''}</small></td>
        <td>${esc(o.proveedor.nombre)}${o.proveedor.activo ? '' : ' <span class="badge warn">Inactivo</span>'}</td>
        <td>${etiqueta(o.estado)}</td><td>${o.fecha_entrega ? esc(fechaCorta(o.fecha_entrega)) : '<span class="muted">Sin fecha</span>'}</td>
        <td class="num">${o.productos.toLocaleString('es-CO')}</td><td class="num nowrap"><strong>${moneda(o.total)}</strong></td>
        <td class="acts-col"><div class="acts">${botonIcono('eye', 'Ver', 'data-acc="ver"', `Ver el pedido ${o.codigo}`)}
          ${crear && o.estado === 'borrador' ? botonIcono('edit', 'Editar', 'data-acc="editar"', `Editar el pedido ${o.codigo}`) : ''}
          ${anular && !['anulada', 'recibida', 'recibida_parcial'].includes(o.estado) ? botonIcono('cerrar', 'Anular', 'data-acc="anular" data-peligro', `Anular el pedido ${o.codigo}`) : ''}</div></td></tr>`).join('')
      || `<tr><td colspan="7"><div class="empty"><h2>${lista.length ? 'Sin resultados' : 'Aún no hay pedidos'}</h2><p>${lista.length ? 'Prueba con otro estado, proveedor o búsqueda.'
        : crear ? 'Usa «Nuevo pedido» para armar el primero: los productos bajo su mínimo aparecen primero.' : 'Cuando se creen pedidos, aparecerán aquí.'}</p></div></td></tr>`;
  };
  const poner = o => { lista = lista.some(x => x.id === o.id) ? lista.map(x => (x.id === o.id ? o : x)) : [o, ...lista]; pintarProveedores(); repintar(); };

  // ── Detalle ── | EN: ── Detail ──
  const tablaLineas = o => `<div class="table-wrap"><table class="pedido-lineas"><thead><tr><th>Producto</th><th class="num">Cantidad</th><th class="num">Precio unitario</th>
      <th class="num">IVA</th><th class="num">Subtotal</th></tr></thead><tbody>${o.lineas.map(l => `<tr>
      <td><strong>${esc(l.producto)}</strong>${l.articulo && l.articulo !== l.producto ? `<small class="muted" style="display:block">En su catálogo: ${esc(l.articulo)}</small>` : ''}</td>
      <td class="num">${l.cantidad.toLocaleString('es-CO')}${l.unidad ? ` <span class="muted">${esc(l.unidad)}</span>` : ''}</td>
      <td class="num nowrap">${moneda(l.precio)}${l.precio_cambiado ? `<small style="display:block"><span class="badge warn">Precio cambiado</span> catálogo ${moneda(l.precio_catalogo)}</small>` : ''}</td>
      <td class="num nowrap">${pct(l.pct_iva)}<small class="muted" style="display:block">${moneda(l.iva)}</small></td><td class="num nowrap">${moneda(l.subtotal)}</td></tr>`).join('')}</tbody></table></div>`;
  const totales = (sub, iva) => `<dl class="pedido-totales"><dt>Subtotal</dt><dd>${moneda(sub)}</dd><dt>IVA</dt><dd>${moneda(iva)}</dd><dt>Total</dt><dd><strong>${moneda(sub + iva)}</strong></dd></dl>`;

  async function ver(id) {
    const o = await api(`/ordenes/${id}`);
    const d = dialogo(`<h2>Pedido ${esc(o.codigo)} ${etiqueta(o.estado)}</h2>
      <p class="muted" style="margin:.3rem 0 1rem">${esc(o.proveedor.nombre)} · creado el ${esc(fechaDia(o.creado_en))}${o.creado_por ? ` por ${esc(o.creado_por)}` : ''}
        · entrega deseada: ${o.fecha_entrega ? esc(fechaCorta(o.fecha_entrega)) : 'sin fecha'}</p>
      ${o.estado === 'anulada' ? `<div class="notice warn" style="margin-bottom:1rem">Anulado el ${esc(fechaDia(o.anulado_en))}${o.anulado_por ? ` por ${esc(o.anulado_por)}` : ''}: ${esc(o.anulado_motivo)}</div>` : ''}
      ${tablaLineas(o)}${totales(o.subtotal, o.iva)}
      ${o.nota ? `<p style="margin-top:1rem"><strong>Nota para el proveedor:</strong> ${esc(o.nota)}</p>` : ''}
      <div class="dlg-actions">${crear && o.estado === 'borrador' ? '<button class="btn" type="button" data-editar>Editar</button>' : ''}
        <button class="btn primary" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide pedido-dlg' });
    d.querySelector('[data-cerrar]').onclick = () => d.close();
    d.querySelector('[data-editar]')?.addEventListener('click', () => { d.close(); editor(o); });
  }

  // ── Anular con motivo ── | EN: ── Cancel with a reason ──
  function dialogoAnular(o) {
    const d = dialogo(`<h2>Anular el pedido ${esc(o.codigo)}</h2>
      <p class="muted" style="margin:.3rem 0 1rem">${esc(o.proveedor.nombre)} · ${moneda(o.total)}. No se borra: queda anulado con el motivo, a la vista en la lista y en la auditoría.</p>
      <form class="form-grid" novalidate><div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="an-mot">Motivo</label><textarea class="input" id="an-mot" rows="3" maxlength="300" required placeholder="Ej. El proveedor ya no tiene el producto"></textarea></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn danger-solid" type="submit">Anular el pedido</button></div></form>`);
    const err = d.querySelector('.form-error'), mot = d.querySelector('#an-mot');
    d.querySelector('[data-cancel]').onclick = () => d.close();
    d.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      if (mot.value.trim().length < 5) { err.textContent = 'Escribe el motivo (al menos 5 caracteres)'; err.hidden = false; mot.focus(); return; }
      const boton = e.submitter || d.querySelector('[type=submit]'); boton.disabled = true;
      try { const r = await api(`/ordenes/${o.id}/anular`, { method: 'POST', body: { motivo: mot.value } }); d.close(true); poner(r); mostrarAviso(`Pedido ${r.codigo} anulado`); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
    });
    mot.focus();
  }

  // ── Armar o editar un borrador ── | EN: ── Build or edit a draft ──
  let opcionesCache = null;
  async function editor(o = null) {
    const opciones = opcionesCache || (opcionesCache = await api('/ordenes/opciones'));
    const fijo = o ? o.proveedor.id : null;
    // Al editar solo se ofrece lo que suministra su proveedor. | EN: When editing, only what its supplier supplies.
    const ofrecidos = fijo ? opciones.filter(p => p.proveedores.some(v => v.id === fijo)) : opciones;
    const porId = new Map(opciones.map(p => [p.id, p]));
    const fuenteDe = (p, vid) => p?.proveedores.find(v => v.id === vid) || null;
    const precioBase = (p, v) => (v?.precio ? Math.round(v.precio) : p?.costo > 0 ? p.costo : null);
    // El proveedor por defecto: el de menor precio de catálogo; si ninguno tiene precio, el primero.
    // EN: Default supplier: the lowest catalog price; otherwise the first.
    const mejor = p => [...p.proveedores].sort((a, b) => (a.precio ?? Infinity) - (b.precio ?? Infinity))[0];
    const sugerida = p => Math.max(p.stock_minimo - p.stock - p.en_pedidos, 1);
    let lineas = o ? o.lineas.map(l => ({ producto: porId.get(l.producto_id) || { id: l.producto_id, nombre: l.producto, proveedores: [], stock: l.stock, stock_minimo: l.stock_minimo, en_pedidos: 0, pct_iva: l.pct_iva },
      proveedor_id: fijo, cantidad: l.cantidad, precio: l.precio, catalogo: l.precio_catalogo === null ? null : Math.round(l.precio_catalogo), pct_iva: l.pct_iva })) : [];
    const lineaDe = p => { const v = fijo ? fuenteDe(p, fijo) : mejor(p); return { producto: p, proveedor_id: v.id, cantidad: sugerida(p), precio: precioBase(p, v), catalogo: v.precio ? Math.round(v.precio) : null, pct_iva: p.pct_iva }; };

    const d = dialogo(`<h2>${o ? `Editar el pedido ${esc(o.codigo)}` : 'Nuevo pedido'}</h2>
      <p class="muted" style="margin:.3rem 0 1rem">${o ? `Borrador para ${esc(o.proveedor.nombre)}. Solo se agregan productos que este proveedor suministra.`
        : 'Agrega productos y elige el proveedor de cada uno. Se crea un pedido por proveedor, en borrador.'}</p>
      <form novalidate><div class="form-error" role="alert" hidden></div>
        <div class="pedido-buscar"><label for="pd-q">Agregar productos</label>
          <input class="input" id="pd-q" type="search" placeholder="Buscar en el inventario por nombre, alias o categoría…" autocomplete="off" data-sin-aviso>
          <div id="pd-res" class="pedido-resultados" role="list"></div></div>
        <div class="table-wrap"><table class="pedido-editor-tabla"><thead><tr><th>Producto</th>${fijo ? '' : '<th>Proveedor</th>'}<th>Cantidad</th><th>Precio unitario</th><th class="num">IVA</th>
          <th class="num">Subtotal</th><th class="acts-col"><span class="sr-only">Quitar</span></th></tr></thead><tbody id="pd-lineas"></tbody></table></div>
        <div class="form-2" style="margin-top:1rem">
          <div class="field"><label for="pd-fecha">Entrega deseada <span class="muted">(opcional)</span></label><input class="input" id="pd-fecha" type="date" min="${hoy()}" value="${esc(o?.fecha_entrega || '')}">
            <span class="field-error" data-err="fecha_entrega" hidden></span></div>
          <div class="field"><label for="pd-nota">Nota para el proveedor <span class="muted">(opcional)</span></label><textarea class="input" id="pd-nota" rows="2" maxlength="500">${esc(o?.nota || '')}</textarea>
            <span class="field-error" data-err="nota" hidden></span></div>
        </div>
        <div id="pd-resumen" class="pedido-resumen" role="status"></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit"></button></div>
      </form>`, { clase: 'wide pedido-dlg' });
    const $ = s => d.querySelector(s), err = $('.form-error'), cuerpoL = $('#pd-lineas'), res = $('#pd-res'), buscar = $('#pd-q');
    d.querySelector('[data-cancel]').onclick = () => d.close();

    const fila = (l, i) => {
      const p = l.producto, v = fuenteDe(p, l.proveedor_id), cambiado = l.catalogo !== null && l.precio !== l.catalogo;
      return `<tr data-i="${i}"><td><strong>${esc(p.nombre)}</strong><small class="muted" style="display:block">Hay ${p.stock.toLocaleString('es-CO')} · mínimo ${p.stock_minimo.toLocaleString('es-CO')}${p.en_pedidos ? ` · ya pedidas ${p.en_pedidos.toLocaleString('es-CO')}` : ''}</small>
          ${!p.proveedores.some(x => x.id === l.proveedor_id) ? '<small><span class="badge danger">Ya no se puede pedir a este proveedor: quítalo</span></small>' : ''}</td>
        ${fijo ? '' : `<td><label class="sr-only" for="pd-prv-${i}">Proveedor de ${esc(p.nombre)}</label><select class="input" id="pd-prv-${i}" data-prv>${p.proveedores.map(x =>
          `<option value="${x.id}" ${x.id === l.proveedor_id ? 'selected' : ''}>${esc(x.nombre)} · ${x.precio ? moneda(x.precio) : 'sin precio de catálogo'}</option>`).join('')}</select></td>`}
        <td><label class="sr-only" for="pd-can-${i}">Cantidad de ${esc(p.nombre)}</label><input class="input pd-num" id="pd-can-${i}" data-can maxlength="7">${v?.unidad ? `<small class="muted">${esc(v.unidad)}</small>` : ''}</td>
        <td><label class="sr-only" for="pd-pre-${i}">Precio unitario de ${esc(p.nombre)}</label><input class="input pd-num" id="pd-pre-${i}" data-pre maxlength="12">
          <small class="pd-cat" data-cat>${l.catalogo !== null ? `${cambiado ? '<span class="badge warn">Precio cambiado</span> ' : ''}catálogo ${moneda(l.catalogo)}` : '<span class="muted">Sin precio de catálogo: costo del inventario</span>'}</small></td>
        <td class="num nowrap">${pct(l.pct_iva)}</td><td class="num nowrap" data-sub></td>
        <td class="acts-col">${botonIcono('trash', 'Quitar', 'data-quitar', `Quitar ${p.nombre} del pedido`)}</td></tr>`;
    };
    const pintarLineas = () => {
      cuerpoL.innerHTML = lineas.map(fila).join('') || `<tr><td colspan="${fijo ? 6 : 7}" class="muted">Aún no hay productos: búscalos arriba${fijo ? '' : ' o agrega los sugeridos'}.</td></tr>`;
      cuerpoL.querySelectorAll('tr[data-i]').forEach(tr => {
        const l = lineas[Number(tr.dataset.i)];
        ponerNumero(campoNumero(tr.querySelector('[data-can]')), l.cantidad); ponerNumero(campoNumero(tr.querySelector('[data-pre]')), l.precio);
      });
      resumir(); pintarResultados();
    };
    // Totales por proveedor: cada uno será un pedido. | EN: Totals per supplier: each becomes an order.
    const resumir = () => {
      cuerpoL.querySelectorAll('tr[data-i]').forEach(tr => {
        const l = lineas[Number(tr.dataset.i)], ok = l.cantidad > 0 && l.precio > 0;
        tr.querySelector('[data-sub]').innerHTML = ok ? `${moneda(l.cantidad * l.precio)}<small class="muted" style="display:block">IVA ${moneda(ivaDe(l.cantidad, l.precio, l.pct_iva))}</small>` : '<span class="muted">—</span>';
        const cat = tr.querySelector('[data-cat]');
        if (l.catalogo !== null) cat.innerHTML = `${l.precio !== l.catalogo ? '<span class="badge warn">Precio cambiado</span> ' : ''}catálogo ${moneda(l.catalogo)}`;
      });
      const grupos = new Map();
      for (const l of lineas) {
        const v = fuenteDe(l.producto, l.proveedor_id), g = grupos.get(l.proveedor_id) || { nombre: v?.nombre || o?.proveedor.nombre || '', n: 0, sub: 0, iva: 0 };
        g.n++; if (l.cantidad > 0 && l.precio > 0) { g.sub += l.cantidad * l.precio; g.iva += ivaDe(l.cantidad, l.precio, l.pct_iva); }
        grupos.set(l.proveedor_id, g);
      }
      const gs = [...grupos.values()];
      $('#pd-resumen').innerHTML = gs.length ? `<h3>${o ? 'Total del pedido' : gs.length === 1 ? 'Se creará 1 pedido en borrador' : `Se crearán ${gs.length} pedidos en borrador, uno por proveedor`}</h3>
        <ul>${gs.map(g => `<li><strong>${esc(g.nombre)}</strong> · ${plural(g.n, 'producto', 'productos')} · subtotal ${moneda(g.sub)} · IVA ${moneda(g.iva)} · <strong>total ${moneda(g.sub + g.iva)}</strong></li>`).join('')}</ul>` : '';
      const b = $('[type=submit]');
      b.textContent = o ? 'Guardar borrador' : gs.length > 1 ? `Crear ${gs.length} pedidos` : 'Crear pedido';
      b.disabled = !lineas.length;
    };
    // Resultados de la búsqueda; sin búsqueda, los bajo su mínimo que aún no están en el pedido.
    // EN: Search results; without a search, the below-minimum ones not yet in the order.
    const pintarResultados = () => {
      const t = norm(buscar.value.trim()), ya = new Set(lineas.map(l => l.producto.id));
      const lista = ofrecidos.filter(p => !ya.has(p.id) && (t ? norm(`${p.nombre} ${p.alias || ''} ${p.categoria || ''}`).includes(t) : p.bajo_minimo)).slice(0, 8);
      res.innerHTML = (lista.length ? `${t ? '' : '<p class="muted pedido-sugeridos">Sugeridos: están por debajo de su mínimo</p>'}${lista.map(p => `<div class="pedido-opcion" role="listitem">
          <span><strong>${esc(p.nombre)}</strong> ${p.bajo_minimo ? '<span class="badge warn">Bajo mínimo</span>' : ''}<small class="muted" style="display:block">Hay ${p.stock.toLocaleString('es-CO')} · mínimo ${p.stock_minimo.toLocaleString('es-CO')}${p.en_pedidos ? ` · ya pedidas ${p.en_pedidos.toLocaleString('es-CO')}` : ''}${p.categoria ? ` · ${esc(p.categoria)}` : ''}</small></span>
          ${p.proveedores.length ? `<button class="btn sm" type="button" data-agregar="${p.id}" aria-label="Agregar ${esc(p.nombre)}">Agregar</button>` : '<span class="muted">Sin proveedor activo</span>'}</div>`).join('')}`
        : t ? '<p class="muted">No hay productos con esa búsqueda que se puedan agregar.</p>' : '');
    };
    pintarLineas();

    buscar.addEventListener('input', conPausa(pintarResultados));
    res.addEventListener('click', e => {
      const b = e.target.closest('[data-agregar]'); if (!b) return;
      lineas.push(lineaDe(porId.get(Number(b.dataset.agregar)))); d.marcarCambios(); pintarLineas();
      cuerpoL.querySelector(`tr[data-i="${lineas.length - 1}"] [data-can]`)?.focus();
    });
    cuerpoL.addEventListener('input', e => {
      const tr = e.target.closest('tr[data-i]'); if (!tr) return;
      const l = lineas[Number(tr.dataset.i)], n = leerNumero(e.target.value);
      if (e.target.matches('[data-can]')) l.cantidad = Number.isInteger(n) ? n : 0;
      if (e.target.matches('[data-pre]')) l.precio = Number.isInteger(n) ? n : 0;
      err.hidden = true; resumir();
    });
    cuerpoL.addEventListener('change', e => {
      if (!e.target.matches('[data-prv]')) return;
      const i = Number(e.target.closest('tr').dataset.i), l = lineas[i], v = fuenteDe(l.producto, Number(e.target.value));
      // Otro proveedor, otro precio de catálogo. | EN: Another supplier, another catalog price.
      Object.assign(l, { proveedor_id: v.id, precio: precioBase(l.producto, v), catalogo: v.precio ? Math.round(v.precio) : null });
      pintarLineas(); cuerpoL.querySelector(`#pd-prv-${i}`)?.focus();
    });
    cuerpoL.addEventListener('click', e => {
      const b = e.target.closest('[data-quitar]'); if (!b) return;
      lineas.splice(Number(b.closest('tr').dataset.i), 1); d.marcarCambios(); pintarLineas(); buscar.focus();
    });

    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true; d.querySelectorAll('[data-err]').forEach(x => { x.hidden = true; });
      const mala = lineas.findIndex(l => !(l.cantidad > 0) || !(l.precio > 0));
      if (mala >= 0) {
        const l = lineas[mala];
        err.textContent = `Escribe la cantidad y el precio de «${l.producto.nombre}»`; err.hidden = false;
        cuerpoL.querySelector(`tr[data-i="${mala}"] ${l.cantidad > 0 ? '[data-pre]' : '[data-can]'}`)?.focus(); return;
      }
      const boton = e.submitter || $('[type=submit]'); boton.disabled = true;
      const cuerpo = { fecha_entrega: $('#pd-fecha').value, nota: $('#pd-nota').value,
        lineas: lineas.map(l => ({ producto_id: l.producto.id, ...(fijo ? {} : { proveedor_id: l.proveedor_id }), cantidad: l.cantidad, precio: l.precio })) };
      try {
        if (o) { const r = await api(`/ordenes/${o.id}`, { method: 'PUT', body: cuerpo }); d.close(true); poner(r); mostrarAviso(`Pedido ${r.codigo} guardado`); }
        else {
          const r = await api('/ordenes', { method: 'POST', body: cuerpo });
          d.close(true); for (const x of [...r.pedidos].reverse()) poner(x);
          // Los borradores nuevos deben verse en la lista. | EN: New drafts must show in the list.
          if (!['abiertos', 'todos', 'borrador'].includes(fEstado.value)) { fEstado.value = 'abiertos'; recordar('estado', 'abiertos'); repintar(); }
          mostrarAviso(r.pedidos.length === 1 ? `Pedido ${r.pedidos[0].codigo} creado en borrador` : `Se crearon ${r.pedidos.length} pedidos en borrador: ${r.pedidos.map(x => x.codigo).join(', ')}`);
        }
        opcionesCache = null;
      } catch (ex) {
        const caja = ex.datos?.campo && d.querySelector(`[data-err="${ex.datos.campo}"]`);
        if (caja) { caja.textContent = ex.message; caja.hidden = false; } else { err.textContent = ex.message; err.hidden = false; }
        boton.disabled = false;
      }
    });
    buscar.focus();
  }

  cuerpo.addEventListener('click', e => {
    const b = e.target.closest('[data-acc]'); if (!b) return;
    const o = lista.find(x => x.id === Number(b.closest('tr').dataset.id));
    if (b.dataset.acc === 'ver') ver(o.id);
    else if (b.dataset.acc === 'editar') api(`/ordenes/${o.id}`).then(editor).catch(ex => mostrarAviso(ex.message, 'error'));
    else if (b.dataset.acc === 'anular') dialogoAnular(o);
  });
  if (crear) root.querySelector('#nuevo').onclick = () => editor().catch(ex => mostrarAviso(ex.message, 'error'));
  root.querySelector('#q').addEventListener('input', conPausa(e => { q = e.target.value; repintar(); }));
  fEstado.addEventListener('change', () => { recordar('estado', fEstado.value); repintar(); });
  fProv.addEventListener('change', () => { recordar('proveedor', fProv.value); repintar(); });
  pintarProveedores(); repintar();
}
