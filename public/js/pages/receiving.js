// Recepción de pedidos: lo que espera mercancía y lo ya recibido. Por cada entrega se anota, producto por producto,
// cuántas llegaron buenas y cuántas en mal estado (solo las buenas suman al stock); el pedido queda «Recibido en
// parte» o «Recibido». Si lo que falta ya no va a llegar, se cierra con faltantes. Aquí no se ven precios; el
// proveedor solo lo ve quien ve las órdenes de compra. Permisos: recepcion.ver y recepcion.cerrar.
// EN: Order receiving: deliveries per product (good and damaged), partly received or received, close with shortages.
import { api } from '../api.js';
import { esc, norm, conPausa, dialogo, mostrarAviso, botonIcono, fechaDia, fechaHora, fechaCorta, plural, icon } from '../ui.js';
import { campoNumero, leerNumero, ponerNumero } from '../numbers.js';
import { entregasHtml } from '../order-status.js';
export const titulo = 'Recepción de pedidos';

const codigoHtml = c => esc(c).replace(/-/g, '-<wbr>');
const n = x => x.toLocaleString('es-CO');
const FILTROS = { espera: 'Por recibir', recibidos: 'Recibidos', todos: 'Todos' };
const ESPERA = ['pedido', 'recibida_parcial'];
// Estado en palabras de quien recibe. | EN: State as the receiver sees it.
const estadoHtml = o => {
  const [t, c] = o.estado === 'pedido' ? ['Por recibir', 'info'] : o.estado === 'recibida_parcial' ? ['Recibido en parte', 'warn']
    : o.cerrado_en ? ['Recibido con faltantes', 'warn'] : ['Recibido', 'ok'];
  return `<span class="badge ${c}">${t}</span>${o.tipo === 'urgente' && o.estado !== 'recibida' ? ' <span class="badge warn">Urgente</span>' : ''}`;
};

export async function mostrar(root, { usuario, parametros, vivo }) {
  const cierra = usuario.permisos.includes('recepcion.cerrar');
  let lista = await api('/recepcion');
  if (!vivo()) return;
  const conProveedor = lista.some(o => o.proveedor) || usuario.permisos.includes('ordenes.ver');
  let q = '';
  root.innerHTML = `<div class="page-head"><div><h1>Recepción de pedidos</h1>
      <p>Lo que esperamos de los proveedores. Cuando llegue, anota cuántas llegaron de cada producto: las buenas suman al inventario.</p></div></div>
    <div class="toolbar">
      <input class="input" id="q" type="search" placeholder="Buscar por código${conProveedor ? ' o proveedor' : ''}…" aria-label="Buscar pedidos">
      <div class="filtro"><label for="f-estado">Mostrar</label><select class="input" id="f-estado">
        ${Object.entries(FILTROS).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></div>
    </div>
    <div class="card"><div class="table-wrap"><table class="pedidos-tabla"><thead><tr><th>Pedido</th>${conProveedor ? '<th>Proveedor</th>' : ''}<th>Estado</th>
      <th>Entrega</th><th class="num">Llegaron</th><th class="acts-col"><span class="sr-only">Acciones</span></th></tr></thead><tbody id="filas"></tbody></table></div></div>`;
  const cuerpo = root.querySelector('#filas'), fEstado = root.querySelector('#f-estado');
  const columnas = conProveedor ? 6 : 5;

  const coincide = o => {
    const f = fEstado.value;
    if (f === 'espera' ? !ESPERA.includes(o.estado) : f === 'recibidos' && o.estado !== 'recibida') return false;
    const t = norm(q);
    return !t || norm(`${o.codigo} ${o.proveedor?.nombre || ''}`).includes(t);
  };
  const repintar = () => {
    const filas = lista.filter(coincide);
    cuerpo.innerHTML = filas.map(o => `<tr data-id="${o.id}">
        <td><strong class="pedido-codigo">${codigoHtml(o.codigo)}</strong></td>
        ${conProveedor ? `<td>${esc(o.proveedor?.nombre || '—')}</td>` : ''}
        <td>${estadoHtml(o)}</td>
        <td class="nowrap">${o.fecha_entrega ? esc(fechaCorta(o.fecha_entrega)) : '<span class="muted">Sin fecha</span>'}</td>
        <td class="num nowrap">${n(o.recibidas)} de ${n(o.pedidas)}</td>
        <td class="acts-col"><div class="acts">${botonIcono('eye', 'Ver', 'data-acc="ver"', `Ver ${o.codigo}`)}
          ${ESPERA.includes(o.estado) ? botonIcono('box', 'Recibir', 'data-acc="recibir"', `Recibir ${o.codigo}`) : ''}
          ${cierra && o.estado === 'recibida_parcial' ? botonIcono('cerrar', 'Cerrar con faltantes', 'data-acc="cerrar" data-peligro', `Cerrar ${o.codigo} con faltantes`) : ''}</div></td></tr>`).join('')
      || `<tr><td colspan="${columnas}"><div class="empty"><h2>${lista.length ? 'Nada por aquí' : 'Aún no hay pedidos por recibir'}</h2>
        <p>${lista.length ? (fEstado.value === 'espera' ? 'No hay pedidos esperando mercancía.' : 'Prueba con «Todos» o con otra búsqueda.')
          : 'Cuando un pedido se le haga al proveedor, aparecerá aquí para recibirlo.'}</p></div></td></tr>`;
  };
  const poner = o => { const { lineas, recepciones, aviso, ...fila } = o; lista = lista.map(x => (x.id === o.id ? { ...x, ...fila } : x)); repintar(); };

  // ── Detalle ── | EN: ── Detail ──
  const tablaLineas = o => `<div class="table-wrap"><table class="pedido-lineas"><thead><tr><th>Producto</th><th class="num">Pedidas</th>
      <th class="num">Llegaron</th><th class="num">En mal estado</th><th class="num">Faltan</th></tr></thead><tbody>${o.lineas.map(l => `<tr>
      <td><strong>${esc(l.producto)}</strong>${l.alias ? `<small class="muted" style="display:block">${esc(l.alias)}</small>` : ''}</td>
      <td class="num nowrap">${n(l.cantidad)} <span class="muted">${esc(l.unidad)}</span></td>
      <td class="num">${n(l.recibida)}${l.recibida > l.cantidad ? ` <span class="badge info">${n(l.recibida - l.cantidad)} de más</span>` : ''}</td>
      <td class="num">${l.mal_estado ? `<span class="badge warn">${n(l.mal_estado)}</span>` : '<span class="muted">—</span>'}</td>
      <td class="num">${l.faltan ? `<strong>${n(l.faltan)}</strong>` : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody></table></div>`;

  async function ver(id) {
    const o = await api(`/recepcion/${id}`);
    const d = dialogo(`<h2 class="pedido-titulo"><span class="pedido-codigo">${codigoHtml(o.codigo)}</span> ${estadoHtml(o)}</h2>
      <p class="muted" style="margin:.3rem 0 1rem">${o.proveedor ? `${esc(o.proveedor.nombre)} · ` : ''}${o.fecha_entrega ? `entrega el ${esc(fechaDia(o.fecha_entrega))}` : 'sin fecha de entrega'}</p>
      ${o.lugar_entrega ? `<p style="margin:0 0 1rem"><strong>Lugar de entrega:</strong> ${esc(o.lugar_entrega)}</p>` : ''}
      ${o.cerrado_en ? `<div class="notice warn" style="margin-bottom:1rem">Cerrado con faltantes el ${esc(fechaDia(o.cerrado_en))}${o.cerrado_por ? ` por ${esc(o.cerrado_por)}` : ''}: ${esc(o.cierre_motivo)}</div>` : ''}
      ${tablaLineas(o)}${entregasHtml(o)}
      <div class="dlg-actions">${ESPERA.includes(o.estado) ? `<button class="btn" type="button" data-recibir>${icon('box')}<span>Recibir</span></button>` : ''}
        ${cierra && o.estado === 'recibida_parcial' ? `<button class="btn" type="button" data-cerrar-faltantes>${icon('cerrar')}<span>Cerrar con faltantes</span></button>` : ''}
        <button class="btn primary" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide pedido-dlg' });
    d.querySelector('[data-cerrar]').onclick = () => d.close();
    d.querySelector('[data-recibir]')?.addEventListener('click', () => { d.close(); dialogoRecibir(o); });
    d.querySelector('[data-cerrar-faltantes]')?.addEventListener('click', () => { d.close(); dialogoCerrar(o); });
  }

  // ── Recibir ── | EN: ── Receive ──
  // Empieza con lo que falta de cada producto como buenas y 0 en mal estado; se corrige lo que no llegó.
  // EN: Starts with what is missing as good units and 0 damaged; the receiver fixes what did not arrive.
  function dialogoRecibir(o) {
    const d = dialogo(`<h2>Recibir ${codigoHtml(o.codigo)}</h2>
      <p class="muted" style="margin:.2rem 0 .8rem">Anota cuántas llegaron de cada producto. Las buenas suman al inventario; las que llegaron en mal estado quedan anotadas
        (no suman). Si un producto no llegó, déjalo en 0.</p>
      <form novalidate><div class="form-error" role="alert" hidden></div>
        <div class="table-wrap"><table class="pedido-editor-tabla"><thead><tr><th>Producto</th><th class="num">Pedidas</th><th class="num">Ya llegaron</th>
          <th>Llegaron buenas</th><th>En mal estado</th></tr></thead><tbody>${o.lineas.map(l => `<tr data-p="${l.producto_id}">
          <td><strong>${esc(l.producto)}</strong><small class="muted" style="display:block">En inventario: ${n(l.stock)}</small></td>
          <td class="num nowrap">${n(l.cantidad)} <span class="muted">${esc(l.unidad)}</span></td>
          <td class="num">${n(l.recibida)}</td>
          <td><label class="sr-only" for="rb-${l.producto_id}">Llegaron buenas de ${esc(l.producto)}</label><input class="input pd-num" id="rb-${l.producto_id}" data-buenas maxlength="7">
            <small class="muted" data-mas style="display:block" hidden></small><span class="field-error" data-err="linea-${l.producto_id}" hidden></span></td>
          <td><label class="sr-only" for="rm-${l.producto_id}">En mal estado de ${esc(l.producto)}</label><input class="input pd-num" id="rm-${l.producto_id}" data-mal maxlength="7"></td></tr>`).join('')}</tbody></table></div>
        <p class="hint" id="rc-resumen" style="margin-top:.6rem"></p>
        <div class="field" style="margin-top:1rem"><label for="rc-not">Nota <span class="muted">(opcional)</span></label>
          <textarea class="input" id="rc-not" rows="2" maxlength="500" placeholder="Ej. Llegaron dos cajas golpeadas; el resto bien"></textarea></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${icon('check')}<span>Registrar entrega</span></button></div>
      </form>`, { clase: 'wide pedido-dlg' });
    const $ = x => d.querySelector(x), err = $('.form-error');
    d.querySelector('[data-cancel]').onclick = () => d.close();
    const valor = i => { const x = leerNumero(i.value); return x === null ? 0 : x; };
    d.querySelectorAll('tr[data-p]').forEach(tr => {
      const l = o.lineas.find(x => x.producto_id === Number(tr.dataset.p));
      ponerNumero(campoNumero(tr.querySelector('[data-buenas]')), l.faltan);
      ponerNumero(campoNumero(tr.querySelector('[data-mal]')), 0);
    });
    // Cuántas quedan y en qué estado quedará el pedido. | EN: What remains and the resulting state.
    const resumen = () => {
      let faltan = 0;
      d.querySelectorAll('tr[data-p]').forEach(tr => {
        const l = o.lineas.find(x => x.producto_id === Number(tr.dataset.p)), b = valor(tr.querySelector('[data-buenas]'));
        const mas = tr.querySelector('[data-mas]'), sobran = Number.isInteger(b) ? b - l.faltan : 0;
        mas.hidden = !(sobran > 0); mas.textContent = sobran > 0 ? `${n(sobran)} más de lo que faltaba` : '';
        if (Number.isInteger(b)) faltan += Math.max(l.faltan - b, 0);
      });
      $('#rc-resumen').textContent = faltan ? `Quedará «Recibido en parte»: faltarán ${plural(faltan, 'unidad', 'unidades')}.` : 'Quedará «Recibido»: llega todo lo pedido.';
    };
    d.querySelector('tbody').addEventListener('input', () => { err.hidden = true; d.querySelectorAll('[data-err^=linea-]').forEach(x => { x.hidden = true; }); resumen(); });
    resumen();
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      const lineas = [];
      for (const tr of d.querySelectorAll('tr[data-p]')) {
        const buenas = valor(tr.querySelector('[data-buenas]')), mal = valor(tr.querySelector('[data-mal]'));
        if (!Number.isInteger(buenas) || !Number.isInteger(mal)) { const x = tr.querySelector('[data-err^=linea-]'); x.textContent = 'Escribe un número entero'; x.hidden = false; return tr.querySelector('[data-buenas]').focus(); }
        if (buenas + mal > 0) lineas.push({ producto_id: Number(tr.dataset.p), buenas, mal_estado: mal });
      }
      if (!lineas.length) { err.textContent = 'Escribe cuántas llegaron de al menos un producto'; err.hidden = false; return; }
      const boton = e.submitter || $('[type=submit]'); boton.disabled = true;
      try {
        const x = await api(`/recepcion/${o.id}/recibir`, { method: 'POST', body: { lineas, nota: $('#rc-not').value } });
        d.close(true); poner(x);
        mostrarAviso(`Registraste la entrega de ${x.codigo}: ${x.estado === 'recibida' ? 'quedó recibido' : `quedó recibido en parte (faltan ${plural(x.faltan, 'unidad', 'unidades')})`}${x.aviso ? '; el proveedor recibió el aviso por correo' : ''}`);
      } catch (ex) {
        const caja = ex.datos?.campo && d.querySelector(`[data-err="${ex.datos.campo}"]`);
        if (caja) { caja.textContent = ex.message; caja.hidden = false; } else { err.textContent = ex.message; err.hidden = false; }
        boton.disabled = false;
      }
    });
    d.querySelector('[data-buenas]')?.focus();
  }

  // ── Cerrar con faltantes ── | EN: ── Close with shortages ──
  function dialogoCerrar(o) {
    const d = dialogo(`<h2>Cerrar ${codigoHtml(o.codigo)} con faltantes</h2>
      <p class="muted" style="margin:.3rem 0 1rem">Faltan ${plural(o.faltan, 'unidad', 'unidades')}. Al cerrarlo, el pedido queda «Recibido con faltantes» y ya no se espera lo que falta.
        Si después llega, se pide de nuevo.</p>
      <form class="form-grid" novalidate><div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="cc-mot">Motivo</label><textarea class="input" id="cc-mot" rows="3" maxlength="300" placeholder="Ej. El proveedor no tiene más esta temporada"></textarea></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn danger-solid" type="submit">Cerrar con faltantes</button></div></form>`);
    const err = d.querySelector('.form-error'), mot = d.querySelector('#cc-mot');
    d.querySelector('[data-cancel]').onclick = () => d.close();
    mot.addEventListener('input', () => { err.hidden = true; });
    d.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      if (mot.value.trim().length < 5) { err.textContent = 'Escribe el motivo (al menos 5 caracteres)'; err.hidden = false; mot.focus(); return; }
      const boton = e.submitter || d.querySelector('[type=submit]'); boton.disabled = true;
      try { const x = await api(`/recepcion/${o.id}/cerrar`, { method: 'POST', body: { motivo: mot.value } }); d.close(true); poner(x); mostrarAviso(`Cerraste ${x.codigo} con faltantes`); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
    });
    mot.focus();
  }

  const abrir = (id, fn) => api(`/recepcion/${id}`).then(fn).catch(ex => mostrarAviso(ex.message, 'error'));
  cuerpo.addEventListener('click', e => {
    const b = e.target.closest('[data-acc]'); if (!b) return;
    const id = Number(b.closest('tr').dataset.id);
    if (b.dataset.acc === 'ver') ver(id).catch(ex => mostrarAviso(ex.message, 'error'));
    else if (b.dataset.acc === 'recibir') abrir(id, dialogoRecibir);
    else if (b.dataset.acc === 'cerrar') abrir(id, dialogoCerrar);
  });
  root.querySelector('#q').addEventListener('input', conPausa(e => { q = e.target.value; repintar(); }));
  fEstado.addEventListener('change', repintar);
  repintar();
  // #/recepcion?id=N abre su detalle. | EN: Opens its detail.
  const pedidoId = Number(parametros?.get('id'));
  if (Number.isInteger(pedidoId) && pedidoId > 0) ver(pedidoId).catch(ex => mostrarAviso(ex.message, 'error'));
}
