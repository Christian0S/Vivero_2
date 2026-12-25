// «Mis pedidos» del proveedor: las cotizaciones y pedidos que le enviaron. Responde la cotización (cuántas puede
// entregar de cada producto, incluso más de lo pedido, a qué precio y desde cuándo) o dice que no puede cotizar, y
// confirma el pedido (fecha de entrega y faltantes). Puede corregir la respuesta mientras siga en Cotización; si la
// empresa pide cambios, responde de nuevo. Primero lo que tiene por hacer. Permisos: pedidos.ver y pedidos.responder.
// EN: The supplier's orders: answer quotations and confirm orders.
import { api } from '../api.js';
import { esc, norm, conPausa, dialogo, mostrarAviso, botonIcono, moneda, fechaDia, fechaHora, fechaCorta, plural, icon } from '../ui.js';
import { campoNumero, leerNumero, ponerNumero } from '../numbers.js';
import { conectarVisor, cotizacionVigente, entregasHtml, estadoProveedor, historialHtml, nombreCotizacion, recibidoHtml } from '../order-status.js';
import { tablaCotizacion, conectarCotizacion } from '../quote-form.js';
export const titulo = 'Mis pedidos';

const codigoHtml = c => esc(c).replace(/-/g, '-<wbr>');
const hoy = () => new Date().toLocaleDateString('en-CA');
const fechaLarga = f => (f ? new Date(`${f}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }) : '—');
const unidades = (n, u) => `${n.toLocaleString('es-CO')} <span class="muted">${esc(u)}</span>`;
const FILTROS = { todos: 'Todos', pendientes: 'Por hacer', curso: 'En curso' };
const EN_CURSO = ['cotizacion', 'pedido', 'recibida_parcial'];

export async function mostrar(root, { usuario, parametros, vivo }) {
  const responde = usuario.permisos.includes('pedidos.responder');
  let datos = await api('/mis-pedidos');
  if (!vivo()) return;
  let q = '';
  root.innerHTML = `<div class="page-head"><div><h1>Mis pedidos</h1>
      <p>Las cotizaciones y los pedidos que te enviamos. Responde las cotizaciones con tus precios y confirma los pedidos con la fecha de entrega.</p></div></div>
    <div class="toolbar">
      <input class="input" id="q" type="search" placeholder="Buscar por código o nota…" aria-label="Buscar pedidos">
      <div class="filtro"><label for="f-estado">Mostrar</label><select class="input" id="f-estado">
        ${Object.entries(FILTROS).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></div>
    </div>
    <div class="card"><div class="table-wrap"><table class="pedidos-tabla"><thead><tr><th>Pedido</th><th>Estado</th><th>Llegó</th><th>Entrega</th>
      <th class="num">Productos</th><th class="acts-col"><span class="sr-only">Acciones</span></th></tr></thead><tbody id="filas"></tbody></table></div></div>`;
  const cuerpo = root.querySelector('#filas'), fEstado = root.querySelector('#f-estado');
  fEstado.value = 'todos';
  // Primero lo que falta hacer; después, lo más reciente. | EN: Pending first, then the newest.
  const llegada = o => (o.pedido_en && o.tipo !== 'urgente' ? o.pedido_en : o.enviado_en);
  const ordenar = () => datos.pedidos.sort((a, b) => (!!b.pendiente - !!a.pendiente) || String(llegada(b)).localeCompare(String(llegada(a))));
  ordenar();

  const coincide = o => {
    const f = fEstado.value;
    if (f === 'pendientes' ? !o.pendiente : f === 'curso' && !EN_CURSO.includes(o.estado)) return false;
    const t = norm(q);
    return !t || norm(`${o.codigo} ${o.nota || ''}`).includes(t);
  };
  const entrega = o => (o.fecha_entrega ? esc(fechaCorta(o.fecha_entrega)) : o.respuesta_entrega ? `<span class="muted">Podrías: ${esc(fechaCorta(o.respuesta_entrega))}</span>` : '<span class="muted">—</span>');
  const repintar = () => {
    const filas = datos.pedidos.filter(coincide);
    cuerpo.innerHTML = filas.map(o => `<tr data-id="${o.id}">
        <td><strong class="pedido-codigo">${codigoHtml(o.codigo)}</strong></td>
        <td>${estadoProveedor(o)}</td>
        <td class="nowrap">${esc(fechaDia(llegada(o)))}</td>
        <td class="nowrap">${entrega(o)}</td>
        <td class="num">${o.productos.toLocaleString('es-CO')}</td>
        <td class="acts-col"><div class="acts">${botonIcono('eye', 'Ver', 'data-acc="ver"', `Ver ${o.codigo}`)}
          ${responde && o.estado === 'cotizacion' ? botonIcono('edit', o.respondido_en ? 'Corregir respuesta' : 'Responder', 'data-acc="responder"', `Responder ${o.codigo}`) : ''}
          ${responde && o.estado === 'cotizacion' && !o.rechazado_en ? botonIcono('cerrar', 'No puedo cotizar', 'data-acc="rechazar" data-peligro', `No puedo cotizar ${o.codigo}`) : ''}
          ${responde && o.estado === 'pedido' ? botonIcono('check', o.confirmado_en ? 'Cambiar confirmación' : 'Confirmar', 'data-acc="confirmar"', `Confirmar ${o.codigo}`) : ''}</div></td></tr>`).join('')
      || `<tr><td colspan="6"><div class="empty"><h2>${datos.pedidos.length ? 'Nada por aquí' : 'Aún no te han enviado pedidos'}</h2>
        <p>${datos.pedidos.length ? (fEstado.value === 'pendientes' ? 'No tienes cotizaciones por responder ni pedidos por confirmar.' : 'Prueba con «Todos» o con otra búsqueda.')
          : 'Cuando te pidamos una cotización o te hagamos un pedido, aparecerá aquí y te llegará un aviso en la campana.'}</p></div></td></tr>`;
  };
  const poner = o => { datos.pedidos = datos.pedidos.map(x => (x.id === o.id ? { ...x, ...o } : x)); ordenar(); repintar(); };
  // Lo último que pidió cambiar la empresa (si la cotización volvió a «por responder»). | EN: Latest change request.
  const cambiosPedidos = o => (o.estado === 'cotizacion' && o.ronda > 1 && !o.respondido_en && !o.rechazado_en ? [...(o.negociacion || [])].reverse().find(n => n.tipo === 'cambios') : null);
  const avisoCambios = o => { const c = cambiosPedidos(o); return c ? `<div class="notice warn" style="margin-bottom:1rem"><strong>La empresa te pide cambios:</strong> ${esc(c.nota)}</div>` : ''; };

  // ── Detalle ── | EN: ── Detail ──
  async function ver(id) {
    const o = await api(`/mis-pedidos/${id}`);
    const acordado = o.pedido_en !== null;
    const d = dialogo(`<h2 class="pedido-titulo">${codigoHtml(o.codigo)} ${estadoProveedor(o)}</h2>
      <p class="muted" style="margin:.3rem 0 1rem">${o.tipo === 'urgente' ? 'Pedido urgente' : 'Solicitud de cotización'} del ${esc(fechaHora(o.enviado_en))}
        ${o.pedido_en && o.tipo !== 'urgente' ? ` · pasó a pedido el ${esc(fechaHora(o.pedido_en))}` : ''}</p>
      ${o.estado === 'anulada' ? '<div class="notice warn" style="margin-bottom:1rem">Este pedido fue anulado: ya no hay que entregarlo.</div>' : ''}
      ${avisoCambios(o)}
      ${o.rechazado_en ? `<div class="notice warn" style="margin-bottom:1rem">Dijiste que no puedes cotizar: ${esc(o.rechazo_motivo)}. Si cambias de idea, aún puedes responder.</div>` : ''}
      ${o.lugar_entrega ? `<p style="margin:0 0 1rem"><strong>Lugar de entrega:</strong> ${esc(o.lugar_entrega)}</p>` : ''}
      ${o.respondido_en ? `<p class="pedido-enviado">${icon('chat')}<span>${o.respuesta_medio === 'app' ? 'Respondiste' : 'La empresa registró tu respuesta'} el ${esc(fechaHora(o.respondido_en))}${o.respondido_por ? ` (${esc(o.respondido_por)})` : ''}: podrías entregar el ${esc(fechaLarga(o.respuesta_entrega))}.${o.respuesta_nota ? ` Nota: ${esc(o.respuesta_nota)}` : ''}</span></p>` : ''}
      ${historialHtml(o, { base: '/api/mis-pedidos', paraProveedor: true })}
      ${o.confirmado_en ? `<p class="pedido-enviado">${icon('check')}<span>Confirmaste el ${esc(fechaHora(o.confirmado_en))}${o.confirmado_por ? ` (${esc(o.confirmado_por)})` : ''}: entregas el <strong>${esc(fechaLarga(o.fecha_entrega))}</strong>.${o.confirmacion_nota ? ` Nota: ${esc(o.confirmacion_nota)}` : ''}</span></p>` : ''}
      <div class="table-wrap"><table class="pedido-lineas"><thead><tr><th>Producto</th><th class="num">Cantidad</th>
        ${o.respondido_en ? '<th class="num">Cotizaste</th>' : ''}${acordado ? '<th class="num">Precio acordado</th>' : ''}${o.confirmado_en ? '<th class="num">Entregas</th>' : ''}${o.recepciones?.length ? '<th class="num">Recibimos</th>' : ''}</tr></thead>
        <tbody>${o.lineas.map(l => `<tr><td><strong>${esc(l.nombre)}</strong></td><td class="num">${unidades(l.cantidad, l.unidad)}</td>
          ${o.respondido_en ? `<td class="num nowrap">${l.cantidad_cotizada === 0 ? '<span class="badge danger">No disponible</span>' : l.cantidad_cotizada === null ? '—'
            : `${l.cantidad_cotizada !== l.cantidad ? `${l.cantidad_cotizada.toLocaleString('es-CO')} a ` : ''}${moneda(l.precio_cotizado)}`}</td>` : ''}
          ${acordado ? `<td class="num nowrap">${moneda(l.precio)}</td>` : ''}
          ${o.confirmado_en ? `<td class="num nowrap">${l.cantidad_confirmada < l.cantidad ? `<span class="badge warn">${l.cantidad_confirmada.toLocaleString('es-CO')} de ${l.cantidad.toLocaleString('es-CO')}</span>` : 'Completo'}</td>` : ''}${o.recepciones?.length ? `<td class="num nowrap">${recibidoHtml(l)}</td>` : ''}</tr>`).join('')}</tbody></table></div>
      ${acordado && o.total !== null ? `<dl class="pedido-totales"><dt>Total acordado</dt><dd><strong>${moneda(o.total)}</strong></dd></dl>` : ''}
      ${o.nota ? `<p style="margin-top:1rem"><strong>Nota:</strong> ${esc(o.nota)}</p>` : ''}
      ${entregasHtml(o)}
      <div class="dlg-actions">${o.estado !== 'anulada' ? `<a class="btn" href="/api/mis-pedidos/${o.id}/pdf" data-visor="Solicitud de pedido" data-sub="${esc(o.codigo)}" data-nombre="${esc(o.codigo)}.pdf" data-pdf>${icon('eye')}<span>Solicitud de pedido</span></a>` : ''}
        ${cotizacionVigente(o) ? `<a class="btn" href="/api/mis-pedidos/${o.id}/cotizacion/${cotizacionVigente(o).id}/pdf" data-visor="Tu cotización" data-sub="${esc(o.codigo)} · ronda ${o.ronda}" data-nombre="${esc(nombreCotizacion(o.codigo, o.ronda))}" data-cotizacion>${icon('eye')}<span>Ver mi cotización</span></a>` : ''}
        ${responde && o.estado === 'cotizacion' && !o.rechazado_en ? `<button class="btn" type="button" data-rechazar>${icon('cerrar')}<span>No puedo cotizar</span></button>` : ''}
        ${responde && o.estado === 'cotizacion' ? `<button class="btn" type="button" data-responder>${icon('edit')}<span>${o.respondido_en ? 'Corregir respuesta' : 'Responder'}</span></button>` : ''}
        ${responde && o.estado === 'pedido' ? `<button class="btn" type="button" data-confirmar>${icon('check')}<span>${o.confirmado_en ? 'Cambiar confirmación' : 'Confirmar'}</span></button>` : ''}
        <button class="btn primary" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide pedido-dlg' });
    d.querySelector('[data-cerrar]').onclick = () => d.close();
    conectarVisor(d);
    d.querySelector('[data-responder]')?.addEventListener('click', () => { d.close(); dialogoResponder(o); });
    d.querySelector('[data-rechazar]')?.addEventListener('click', () => { d.close(); dialogoRechazar(o); });
    d.querySelector('[data-confirmar]')?.addEventListener('click', () => { d.close(); dialogoConfirmar(o); });
  }

  // Fecha, nota y error del formulario, comunes a los dos diálogos. | EN: Date, note and error shared by both dialogs.
  const camposFinales = (prefijo, etiqueta, fecha, nota, ayuda) => `<div class="form-grid" style="margin-top:1rem">
      <div class="field"><label for="${prefijo}-fec">${etiqueta}</label><input class="input" id="${prefijo}-fec" type="date" min="${hoy()}" value="${esc(fecha || '')}">
        <span class="field-error" data-err="fecha_entrega" hidden></span></div>
      <div class="field"><label for="${prefijo}-not">Nota <span class="muted">(opcional)</span></label>
        <textarea class="input" id="${prefijo}-not" rows="2" maxlength="500" placeholder="${esc(ayuda)}">${esc(nota || '')}</textarea></div></div>`;
  // Al corregir la fecha se quita su aviso. | EN: Fixing the date clears its error.
  const limpiarFecha = d => d.querySelector('[type=date]').addEventListener('input', () => { d.querySelector('[data-err=fecha_entrega]').hidden = true; });
  const mostrarError = (d, err, ex) => {
    const caja = ex.datos?.campo && d.querySelector(`[data-err="${ex.datos.campo}"]`);
    if (caja) { caja.textContent = ex.message; caja.hidden = false; } else { err.textContent = ex.message; err.hidden = false; }
  };

  // ── Responder la cotización ── | EN: ── Answer the quotation ──
  // Por producto: cuántas puede entregar (más de lo pedido, si tiene) o «No disponible», y el precio por unidad;
  // arranca con su precio de catálogo. | EN: Per product: quantity (may exceed), or unavailable, and the unit price.
  function dialogoResponder(o) {
    const d = dialogo(`<h2>${o.respondido_en ? 'Corregir la respuesta de' : 'Responder'} ${codigoHtml(o.codigo)}</h2>
      <p class="muted" style="margin:.2rem 0 .8rem">Escribe cuántas puedes entregar de cada producto y tu precio por unidad (neto, con impuestos incluidos).
        Si tienes más de lo que pedimos, escríbelo: nosotros decidimos cuántas pedir.
        ${o.lineas.some(l => l.precio_catalogo !== null) ? 'El precio empieza con el de «Mis artículos»; cambiarlo aquí no cambia tu catálogo.' : ''} Puedes corregirla mientras no pase a pedido.</p>
      ${avisoCambios(o)}
      <form novalidate><div class="form-error" role="alert" hidden></div>
        ${tablaCotizacion(o.lineas, { prefijo: 'rc' })}
        ${camposFinales('rc', 'Fecha en que podrías entregar', o.respuesta_entrega, o.respuesta_nota, 'Ej. Precios válidos por 15 días')}
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${icon('send')}<span>Enviar respuesta</span></button></div>
      </form>`, { clase: 'wide pedido-dlg' });
    const $ = x => d.querySelector(x), err = $('.form-error');
    d.querySelector('[data-cancel]').onclick = () => d.close(); limpiarFecha(d);
    const tabla = conectarCotizacion(d, o.lineas, { prefijo: 'rc', alCambiar: () => { err.hidden = true; } });
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true; d.querySelectorAll('.field-error').forEach(x => { x.hidden = true; });
      const r = tabla.leer();
      if (r.error) { err.textContent = r.error; err.hidden = false; return $(r.foco).focus(); }
      const fecha = $('#rc-fec').value;
      if (!fecha) { const x = $('[data-err=fecha_entrega]'); x.textContent = 'Escribe la fecha en que podrías entregar'; x.hidden = false; return $('#rc-fec').focus(); }
      const boton = e.submitter || $('[type=submit]'); boton.disabled = true;
      try {
        const x = await api(`/mis-pedidos/${o.id}/responder`, { method: 'POST', body: { lineas: r.lineas, fecha_entrega: fecha, nota: $('#rc-not').value } });
        d.close(true); poner(x); mostrarAviso(x.resultado.corrige ? `Corregiste la respuesta de ${x.codigo}` : `Respondiste la cotización ${x.codigo}. Te avisaremos si pasa a pedido.`);
      } catch (ex) { mostrarError(d, err, ex); boton.disabled = false; }
    });
    $('[data-can]')?.focus();
  }

  // ── No puedo cotizar ── | EN: ── Cannot quote ──
  function dialogoRechazar(o) {
    const d = dialogo(`<h2>No puedo cotizar ${codigoHtml(o.codigo)}</h2>
      <p class="muted" style="margin:.3rem 0 1rem">Cuéntanos por qué. La empresa lo verá y puede pedirte cambios (por ejemplo, otras cantidades) o anular el pedido.${o.respondido_en ? ' Tu respuesta anterior queda sin efecto.' : ''}</p>
      <form class="form-grid" novalidate><div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="nc-mot">Motivo</label><textarea class="input" id="nc-mot" rows="3" maxlength="300" placeholder="Ej. Ya no tenemos ese producto esta temporada"></textarea></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn danger-solid" type="submit">No puedo cotizar</button></div></form>`);
    const err = d.querySelector('.form-error'), mot = d.querySelector('#nc-mot');
    d.querySelector('[data-cancel]').onclick = () => d.close();
    mot.addEventListener('input', () => { err.hidden = true; });
    d.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      if (mot.value.trim().length < 5) { err.textContent = 'Escribe el motivo (al menos 5 caracteres)'; err.hidden = false; mot.focus(); return; }
      const boton = e.submitter || d.querySelector('[type=submit]'); boton.disabled = true;
      try { const x = await api(`/mis-pedidos/${o.id}/rechazar`, { method: 'POST', body: { motivo: mot.value } }); d.close(true); poner(x); mostrarAviso(`Le avisamos a la empresa que no puedes cotizar ${x.codigo}`); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
    });
    mot.focus();
  }

  // ── Confirmar el pedido ── | EN: ── Confirm the order ──
  // Fecha de entrega y, si falta algo, cuántas entrega de ese producto (la cantidad pedida no cambia).
  // EN: Delivery date and, for shortages, how many will be delivered.
  function dialogoConfirmar(o) {
    const sugerida = o.fecha_entrega || (o.respuesta_entrega && o.respuesta_entrega >= hoy() ? o.respuesta_entrega : '');
    const d = dialogo(`<h2>${o.confirmado_en ? 'Cambiar la confirmación de' : 'Confirmar'} ${codigoHtml(o.codigo)}</h2>
      <p class="muted" style="margin:.2rem 0 .8rem">${o.tipo === 'urgente' ? `Pedido urgente para entregar en <strong>${esc(o.lugar_entrega)}</strong>. ` : ''}Dinos cuándo lo entregas.
        Si te falta algo, escribe cuántas entregas de ese producto.</p>
      <form novalidate><div class="form-error" role="alert" hidden></div>
        <div class="table-wrap"><table class="pedido-editor-tabla"><thead><tr><th>Producto</th><th class="num">Te pedimos</th><th>Entregas</th></tr></thead>
          <tbody>${o.lineas.map(l => `<tr data-p="${l.producto_id}"><td><strong>${esc(l.nombre)}</strong></td><td class="num">${unidades(l.cantidad, l.unidad)}</td>
            <td><label class="sr-only" for="cf-can-${l.producto_id}">Cuántas entregas de ${esc(l.nombre)}</label><input class="input pd-num" id="cf-can-${l.producto_id}" data-can maxlength="7">
              <small class="pd-cat" data-falta></small></td></tr>`).join('')}</tbody></table></div>
        <p class="pedido-resumen" id="cf-resumen" role="status"></p>
        ${camposFinales('cf', 'Fecha de entrega', sugerida, o.confirmacion_nota, 'Ej. Llegamos en la mañana')}
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${icon('check')}<span>Confirmar pedido</span></button></div>
      </form>`, { clase: 'wide pedido-dlg' });
    const $ = x => d.querySelector(x), err = $('.form-error');
    d.querySelector('[data-cancel]').onclick = () => d.close(); limpiarFecha(d);
    const entrega = new Map(o.lineas.map(l => [l.producto_id, l.cantidad_confirmada ?? l.cantidad]));
    const pintar = () => {
      let faltan = 0;
      d.querySelectorAll('tr[data-p]').forEach(tr => {
        const l = o.lineas.find(x => x.producto_id === Number(tr.dataset.p)), n = entrega.get(l.producto_id);
        const falta = Number.isInteger(n) && n < l.cantidad;
        if (falta) faltan++;
        tr.querySelector('[data-falta]').textContent = falta ? `faltan ${(l.cantidad - n).toLocaleString('es-CO')}` : '';
      });
      $('#cf-resumen').innerHTML = faltan ? `<span class="badge warn">${plural(faltan, 'producto con faltantes', 'productos con faltantes')}</span>` : '<span class="badge ok">Entregas todo lo pedido</span>';
    };
    d.querySelectorAll('tr[data-p]').forEach(tr => ponerNumero(campoNumero(tr.querySelector('[data-can]')), entrega.get(Number(tr.dataset.p))));
    d.querySelector('tbody').addEventListener('input', e => {
      const tr = e.target.closest('tr[data-p]'); if (!tr) return;
      const n = leerNumero(e.target.value); entrega.set(Number(tr.dataset.p), Number.isInteger(n) ? n : null); err.hidden = true; pintar();
    });
    pintar();
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true; d.querySelectorAll('.field-error').forEach(x => { x.hidden = true; });
      const faltantes = [];
      for (const l of o.lineas) {
        const n = entrega.get(l.producto_id);
        if (!(Number.isInteger(n) && n >= 0 && n <= l.cantidad)) {
          err.textContent = `En «${l.nombre}» escribe cuántas entregas, de 0 a ${l.cantidad.toLocaleString('es-CO')}`; err.hidden = false; return $(`#cf-can-${l.producto_id}`).focus();
        }
        if (n < l.cantidad) faltantes.push({ producto_id: l.producto_id, cantidad: n });
      }
      const fecha = $('#cf-fec').value;
      if (!fecha) { const x = $('[data-err=fecha_entrega]'); x.textContent = 'Escribe la fecha de entrega'; x.hidden = false; return $('#cf-fec').focus(); }
      const boton = e.submitter || $('[type=submit]'); boton.disabled = true;
      try {
        const r = await api(`/mis-pedidos/${o.id}/confirmar`, { method: 'POST', body: { fecha_entrega: fecha, faltantes, nota: $('#cf-not').value } });
        d.close(true); poner(r);
        mostrarAviso(`${r.resultado.corrige ? 'Cambiaste la confirmación de' : 'Confirmaste'} ${r.codigo}: entregas el ${fechaLarga(r.fecha_entrega)}${r.resultado.faltantes ? `, con ${plural(r.resultado.faltantes, 'faltante', 'faltantes')}` : ''}`);
      } catch (ex) { mostrarError(d, err, ex); boton.disabled = false; }
    });
    $('#cf-fec').focus();
  }

  const abrir = (id, fn) => api(`/mis-pedidos/${id}`).then(fn).catch(ex => mostrarAviso(ex.message, 'error'));
  cuerpo.addEventListener('click', e => {
    const b = e.target.closest('[data-acc]'); if (!b) return;
    const id = Number(b.closest('tr').dataset.id);
    if (b.dataset.acc === 'ver') ver(id).catch(ex => mostrarAviso(ex.message, 'error'));
    else if (b.dataset.acc === 'responder') abrir(id, dialogoResponder);
    else if (b.dataset.acc === 'confirmar') abrir(id, dialogoConfirmar);
    else if (b.dataset.acc === 'rechazar') abrir(id, dialogoRechazar);
  });
  root.querySelector('#q').addEventListener('input', conPausa(e => { q = e.target.value; repintar(); }));
  fEstado.addEventListener('change', repintar);
  repintar();
  // Desde la campana o el Inicio: #/pedidos?id=N abre su detalle. | EN: From the bell or home: opens its detail.
  const pedidoId = Number(parametros?.get('id'));
  if (Number.isInteger(pedidoId) && pedidoId > 0) ver(pedidoId).catch(ex => mostrarAviso(ex.message, 'error'));
}
