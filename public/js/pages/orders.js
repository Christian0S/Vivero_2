// Órdenes de compra: la lista con filtros, el detalle, el armado de borradores, el envío al proveedor y el paso de una
// cotización a pedido, con su negociación: registrar la respuesta que el proveedor dio por fuera (con su archivo) y
// pedirle cambios. Los pasos: Borrador → Cotización → Pedido (o Pedido urgente de una vez). Un borrador no tiene
// número: el código nace al enviarlo. Un pedido es para un solo proveedor: si se eligen productos de varios, al
// guardar se crea un borrador por cada uno. El precio es el neto del proveedor (sin IVA aparte) y se puede cambiar
// (queda marcado); lo que se envía al proveedor (mensaje y PDF) no lleva precios.
// Permisos: ordenes.ver, ordenes.crear (también enviar y pasar a pedido) y ordenes.anular.
// EN: Purchase orders: list, detail, drafts, sending and quotation to order. One supplier per order.
import { api } from '../api.js';
import { esc, norm, conPausa, dialogo, mostrarAviso, botonIcono, moneda, fechaDia, fechaHora, plural, icon, urlWhatsapp, formatoTel } from '../ui.js';
import { formatoWhatsapp, llenar } from '../whatsapp.js';
import { campoNumero, leerNumero, ponerNumero } from '../numbers.js';
import { conectarVisor, cotizacionVigente, entregasHtml, historialHtml, nombreCotizacion, recibidoHtml } from '../order-status.js';
import { tablaCotizacion, conectarCotizacion } from '../quote-form.js';
export const titulo = 'Órdenes de compra';

const ESTADO = {
  borrador: ['Borrador', ''], cotizacion: ['Cotización', 'info'], pedido: ['Pedido', 'info'],
  recibida_parcial: ['Recibido en parte', 'warn'], recibida: ['Recibido', 'ok'], anulada: ['Anulado', 'danger'],
};
const ABIERTOS = ['borrador', 'cotizacion', 'pedido', 'recibida_parcial'];
const REENVIABLES = ['cotizacion', 'pedido'];
const MEDIO = { whatsapp: 'WhatsApp', correo: 'correo' };
// Qué se le envía al proveedor y cómo se llama. | EN: Kind of send and its name.
const TIPO = { cotizacion: 'Solicitud de cotización', urgente: 'Pedido urgente', pedido: 'Confirmación de pedido' };
const tipoDe = o => (o.tipo === 'urgente' ? 'urgente' : o.estado === 'cotizacion' ? 'cotizacion' : 'pedido');
const etiqueta = e => `<span class="badge ${ESTADO[e]?.[1] || ''}">${esc(ESTADO[e]?.[0] || e)}</span>`;
// Un pedido cerrado con faltantes lo dice. | EN: A pedido closed with shortages says so.
const estadoDe = o => (o.cerrado_en ? '<span class="badge warn">Recibido con faltantes</span>' : etiqueta(o.estado));
const urgente = o => (o.tipo === 'urgente' ? ' <span class="badge warn">Urgente</span>' : '');
// Lo que hizo el proveedor en su portal: respondió la cotización o confirmó el pedido (con o sin faltantes).
// EN: What the supplier did in their portal: answered the quotation or confirmed the order.
const respuesta = o => (o.estado === 'cotizacion' && o.respondido_en ? ' <span class="badge ok">Respondida</span>'
  : o.estado === 'cotizacion' && o.rechazado_en ? ' <span class="badge danger">No puede cotizar</span>'
  : o.estado === 'cotizacion' && o.ronda > 1 ? ' <span class="badge info">Cambios pedidos</span>'
  : o.estado === 'pedido' && o.confirmado_en ? (o.faltantes ? ' <span class="badge warn">Con faltantes</span>' : ' <span class="badge ok">Confirmado</span>') : '');
const cotizadoHtml = l => (l.cantidad_cotizada === null ? '<span class="muted">—</span>' : l.cantidad_cotizada === 0 ? '<span class="badge danger">No disponible</span>'
  : `${l.cantidad_cotizada < l.cantidad ? `<span class="badge warn">${l.cantidad_cotizada.toLocaleString('es-CO')} de ${l.cantidad.toLocaleString('es-CO')}</span> `
    : l.cantidad_cotizada > l.cantidad ? `<span class="badge info">Ofrece ${l.cantidad_cotizada.toLocaleString('es-CO')}</span> ` : ''}${moneda(l.precio_cotizado)}`);
// Mientras es cotización con respuesta, el subtotal es el de lo cotizado. | EN: While quoted, subtotals are quoted.
const conCotizado = o => o.estado === 'cotizacion' && !!o.respondido_en;
const subtotalCotizado = l => (l.cantidad_cotizada ? l.cantidad_cotizada * l.precio_cotizado : null);
const MEDIO_RESPUESTA = { whatsapp: 'WhatsApp', correo: 'Correo', llamada: 'Llamada', presencial: 'En persona' };
const LLEGO_POR = { whatsapp: 'por WhatsApp', correo: 'por correo', llamada: 'por llamada', presencial: 'en persona' };
// El código es largo: puede partirse después de cada guion. | EN: Long code: may break after each hyphen.
const codigoHtml = c => esc(c).replace(/-/g, '-<wbr>');
const nombreHtml = o => (o.codigo ? codigoHtml(o.codigo) : `Borrador <span class="muted">#${o.id}</span>`);
// Sin nota, la línea de la plantilla donde iría se quita. | EN: Without a note, its template line is dropped.
const sinNotaVacia = (texto, datos) => (datos.nota ? texto : texto.split('\n').filter(l => !l.includes('{nota}')).join('\n').replace(/\n{3,}/g, '\n\n'));
const fechaLarga = f => (f ? new Date(`${f}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }) : '—');
const recordar = (k, v) => { try { sessionStorage.setItem(`ordenes:${k}`, v); } catch { /* Sin almacenamiento. | EN: No storage. */ } };
const recordado = k => { try { return sessionStorage.getItem(`ordenes:${k}`); } catch { return null; } };

export async function mostrar(root, { usuario, parametros, vivo }) {
  const puede = p => usuario.permisos.includes(p);
  const crear = puede('ordenes.crear'), anular = puede('ordenes.anular');
  let lista = await api('/ordenes');
  if (!vivo()) return;
  let q = '';
  root.innerHTML = `<div class="page-head"><div><h1>Órdenes de compra</h1>
      <p>Los pedidos a los proveedores, uno por proveedor. Se arman en borrador; al enviarlos nace su número, como solicitud de cotización o como pedido urgente.</p></div>
      ${crear ? '<button class="btn primary" id="nuevo" type="button">Nuevo pedido</button>' : ''}</div>
    <div class="toolbar">
      <input class="input" id="q" type="search" placeholder="Buscar por código, proveedor o producto…" aria-label="Buscar pedidos">
      <div class="filtro"><label for="f-estado">Estado</label><select class="input" id="f-estado">
        <option value="abiertos">Abiertos</option>${Object.entries(ESTADO).map(([k, [t]]) => `<option value="${k}">${esc(t)}</option>`).join('')}<option value="todos">Todos</option></select></div>
      <div class="filtro"><label for="f-prov">Proveedor</label><select class="input" id="f-prov"></select></div>
    </div>
    <div class="card"><div class="table-wrap"><table class="pedidos-tabla"><thead><tr><th>Pedido</th><th>Proveedor</th><th>Estado</th><th>Enviado</th>
      <th class="num">Productos</th><th class="num">Total</th><th class="acts-col"><span class="sr-only">Acciones</span></th></tr></thead><tbody id="filas"></tbody></table></div></div>`;
  const cuerpo = root.querySelector('#filas'), fEstado = root.querySelector('#f-estado'), fProv = root.querySelector('#f-prov');
  fEstado.value = recordado('estado') || 'abiertos';
  if (!fEstado.value) fEstado.value = 'abiertos';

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
    return !t || norm(`${o.referencia} ${o.proveedor.nombre} ${(o.nombres || []).join(' ')}`).includes(t);
  };
  const repintar = () => {
    const filas = lista.filter(coincide);
    cuerpo.innerHTML = filas.map(o => `<tr data-id="${o.id}">
        <td><strong class="pedido-codigo">${nombreHtml(o)}</strong><small class="muted" style="display:block">Creado ${esc(fechaDia(o.creado_en))}${o.creado_por ? ` · ${esc(o.creado_por)}` : ''}</small></td>
        <td>${esc(o.proveedor.nombre)}${o.proveedor.activo ? '' : ' <span class="badge warn">Inactivo</span>'}</td>
        <td>${estadoDe(o)}${urgente(o)}${respuesta(o)}</td>
        <td>${o.enviado_en ? `${esc(fechaHora(o.enviado_en))}<small class="muted" style="display:block">por ${MEDIO[o.medio_envio] || esc(o.medio_envio)}</small>` : '<span class="muted">Sin enviar</span>'}</td>
        <td class="num">${o.productos.toLocaleString('es-CO')}</td><td class="num nowrap"><strong>${moneda(o.total)}</strong></td>
        <td class="acts-col"><div class="acts">${botonIcono('eye', 'Ver', 'data-acc="ver"', `Ver ${o.referencia}`)}
          ${crear && o.estado === 'borrador' ? botonIcono('edit', 'Editar', 'data-acc="editar"', `Editar ${o.referencia}`) : ''}
          ${crear && o.estado === 'borrador' ? botonIcono('send', 'Enviar', 'data-acc="enviar"', `Enviar ${o.referencia} al proveedor`) : ''}
          ${crear && o.estado === 'cotizacion' ? botonIcono('check', 'Pasar a pedido', 'data-acc="pedir"', `Pasar a pedido ${o.referencia}`) : ''}
          ${anular && !['anulada', 'recibida', 'recibida_parcial'].includes(o.estado) ? botonIcono('cerrar', 'Anular', 'data-acc="anular" data-peligro', `Anular ${o.referencia}`) : ''}</div></td></tr>`).join('')
      || `<tr><td colspan="7"><div class="empty"><h2>${lista.length ? 'Sin resultados' : 'Aún no hay pedidos'}</h2><p>${lista.length ? 'Prueba con otro estado, proveedor o búsqueda.'
        : crear ? 'Usa «Nuevo pedido» para armar el primero: los productos bajo su mínimo aparecen primero.' : 'Cuando se creen pedidos, aparecerán aquí.'}</p></div></td></tr>`;
  };
  const poner = o => { lista = lista.some(x => x.id === o.id) ? lista.map(x => (x.id === o.id ? o : x)) : [o, ...lista]; pintarProveedores(); repintar(); };

  // ── Detalle ── | EN: ── Detail ──
  // Con la respuesta del proveedor: lo que cotizó y lo que confirmó que entrega. | EN: With the supplier's answer.
  const tablaLineas = o => `<div class="table-wrap"><table class="pedido-lineas"><thead><tr><th>Producto</th><th class="num">Cantidad</th><th class="num">Precio unitario</th>
      ${o.respondido_en ? '<th class="num">Cotizó</th>' : ''}${o.confirmado_en ? '<th class="num">Entrega</th>' : ''}${o.recepciones?.length ? '<th class="num">Llegaron</th>' : ''}
      <th class="num">Subtotal</th></tr></thead><tbody>${o.lineas.map(l => `<tr>
      <td><strong>${esc(l.producto)}</strong>${l.articulo && l.articulo !== l.producto ? `<small class="muted" style="display:block">En su catálogo: ${esc(l.articulo)}</small>` : ''}</td>
      <td class="num">${l.cantidad.toLocaleString('es-CO')}${l.unidad ? ` <span class="muted">${esc(l.unidad)}</span>` : ''}</td>
      <td class="num nowrap">${moneda(l.precio)}${l.precio_cambiado ? `<small style="display:block"><span class="badge warn">Precio cambiado</span> catálogo ${moneda(l.precio_catalogo)}</small>` : ''}</td>
      ${o.respondido_en ? `<td class="num nowrap">${cotizadoHtml(l)}</td>` : ''}
      ${o.confirmado_en ? `<td class="num nowrap">${l.cantidad_confirmada < l.cantidad ? `<span class="badge warn">${(l.cantidad_confirmada ?? 0).toLocaleString('es-CO')} de ${l.cantidad.toLocaleString('es-CO')}</span>` : 'Completo'}</td>` : ''}
      ${o.recepciones?.length ? `<td class="num nowrap">${recibidoHtml(l)}</td>` : ''}
      <td class="num nowrap">${conCotizado(o) ? (subtotalCotizado(l) === null ? '<span class="muted">—</span>' : moneda(subtotalCotizado(l))) : moneda(l.subtotal)}</td></tr>`).join('')}</tbody></table></div>`;
  // Respuesta y confirmación del proveedor, con su fecha y su nota. | EN: Supplier's answer and confirmation.
  const respuestaHtml = o => `${o.rechazado_en ? `<div class="notice warn" style="margin-bottom:1rem"><strong>${esc(o.proveedor.nombre)} no puede cotizar:</strong> ${esc(o.rechazo_motivo)}.
        ${crear ? 'Puedes pedirle cambios (por ejemplo, otras cantidades) o anular el pedido.' : ''}</div>` : ''}
      ${o.respondido_en ? `<p class="pedido-enviado">${icon('chat')}<span>${esc(o.proveedor.nombre)} respondió la cotización${o.respuesta_medio !== 'app' ? ` (llegó ${esc(LLEGO_POR[o.respuesta_medio] || o.respuesta_medio)}; la registró ${esc(o.respondido_por || 'alguien de la empresa')})` : ''} el ${esc(fechaHora(o.respondido_en))}${o.respondido_por && o.respuesta_medio === 'app' ? ` (${esc(o.respondido_por)})` : ''}: podría entregar el ${esc(fechaLarga(o.respuesta_entrega))}.${o.respuesta_nota ? ` Nota: ${esc(o.respuesta_nota)}` : ''}</span></p>` : ''}
      ${o.confirmado_en ? `<p class="pedido-enviado">${icon('check')}<span>${esc(o.proveedor.nombre)} confirmó el pedido el ${esc(fechaHora(o.confirmado_en))}${o.confirmado_por ? ` (${esc(o.confirmado_por)})` : ''}: entrega el <strong>${esc(fechaLarga(o.fecha_entrega))}</strong>${o.faltantes ? `, con ${plural(o.faltantes, 'faltante', 'faltantes')}` : ''}.${o.confirmacion_nota ? ` Nota: ${esc(o.confirmacion_nota)}` : ''}</span></p>` : ''}`;
  const totalHtml = o => (conCotizado(o) ? `<dl class="pedido-totales"><dt>Total cotizado por el proveedor</dt><dd><strong>${moneda(o.total_cotizado)}</strong></dd>
      <dt class="muted">Con tus precios y cantidades</dt><dd class="muted">${moneda(o.total)}</dd></dl>`
    : `<dl class="pedido-totales"><dt>Total (precio neto del proveedor)</dt><dd><strong>${moneda(o.total)}</strong></dd></dl>`);

  async function ver(id) {
    const o = await api(`/ordenes/${id}`);
    const d = dialogo(`<h2 class="pedido-titulo">${nombreHtml(o)} ${estadoDe(o)}${urgente(o)}${respuesta(o)}</h2>
      <p class="muted" style="margin:.3rem 0 1rem">${esc(o.proveedor.nombre)} · creado el ${esc(fechaDia(o.creado_en))}${o.creado_por ? ` por ${esc(o.creado_por)}` : ''}</p>
      ${o.enviado_en ? `<p class="pedido-enviado">${icon('send')}<span>${o.tipo === 'urgente' ? 'Pedido urgente' : 'Solicitud de cotización'} enviada el ${esc(fechaHora(o.enviado_en))}${o.enviado_por ? ` por ${esc(o.enviado_por)}` : ''} por ${MEDIO[o.medio_envio] || esc(o.medio_envio)}</span></p>` : ''}
      ${o.lugar_entrega ? `<p style="margin:0 0 1rem"><strong>Lugar de entrega:</strong> ${esc(o.lugar_entrega)}</p>` : ''}
      ${o.pedido_en && o.tipo !== 'urgente' ? `<p class="pedido-enviado">${icon('check')}<span>Pasó a pedido el ${esc(fechaHora(o.pedido_en))}${o.pedido_por ? ` por ${esc(o.pedido_por)}` : ''}</span></p>` : ''}
      ${o.estado === 'anulada' ? `<div class="notice warn" style="margin-bottom:1rem">Anulado el ${esc(fechaDia(o.anulado_en))}${o.anulado_por ? ` por ${esc(o.anulado_por)}` : ''}: ${esc(o.anulado_motivo)}</div>` : ''}
      ${respuestaHtml(o)}
      ${historialHtml(o, { base: '/api/ordenes', proveedor: o.proveedor.nombre })}
      ${o.cerrado_en ? `<div class="notice warn" style="margin-bottom:1rem">Cerrado con faltantes el ${esc(fechaDia(o.cerrado_en))}${o.cerrado_por ? ` por ${esc(o.cerrado_por)}` : ''}: ${esc(o.cierre_motivo)}</div>` : ''}
      ${tablaLineas(o)}${totalHtml(o)}${entregasHtml(o)}
      ${o.nota ? `<p style="margin-top:1rem"><strong>Nota para el proveedor:</strong> ${esc(o.nota)}</p>` : ''}
      <div class="dlg-actions">${o.codigo && o.estado !== 'anulada' ? `<a class="btn" href="/api/ordenes/${o.id}/pdf" data-visor="Solicitud de pedido" data-sub="${esc(o.codigo)}" data-nombre="${esc(o.codigo)}.pdf" data-pdf>${icon('eye')}<span>Solicitud de pedido</span></a>` : ''}
        ${cotizacionVigente(o) ? `<a class="btn" href="/api/ordenes/${o.id}/cotizacion/${cotizacionVigente(o).id}/pdf" data-visor="Cotización del proveedor" data-sub="${esc(o.codigo)} · ronda ${o.ronda}" data-nombre="${esc(nombreCotizacion(o.codigo, o.ronda))}" data-cotizacion>${icon('eye')}<span>Ver cotización</span></a>` : ''}
        ${crear && o.estado === 'borrador' ? '<button class="btn" type="button" data-editar>Editar</button>' : ''}
        ${crear && (o.estado === 'borrador' || (REENVIABLES.includes(o.estado) && !(o.estado === 'cotizacion' && (o.respondido_en || o.rechazado_en)))) ? `<button class="btn" type="button" data-enviar>${icon('send')}<span>${o.estado === 'borrador' ? 'Enviar al proveedor' : 'Reenviar'}</span></button>` : ''}
        ${crear && o.estado === 'cotizacion' && !(o.respondido_en && o.respuesta_medio === 'app') ? `<button class="btn" type="button" data-registrar>${icon('chat')}<span>${o.respondido_en ? 'Registrar otra respuesta' : 'Registrar respuesta'}</span></button>` : ''}
        ${crear && o.estado === 'cotizacion' && (o.respondido_en || o.rechazado_en) ? `<button class="btn" type="button" data-cambios>${icon('edit')}<span>Pedir cambios</span></button>` : ''}
        ${crear && o.estado === 'cotizacion' ? `<button class="btn" type="button" data-pedir>${icon('check')}<span>Pasar a pedido</span></button>` : ''}
        <button class="btn primary" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide pedido-dlg' });
    d.querySelector('[data-cerrar]').onclick = () => d.close();
    conectarVisor(d);
    d.querySelector('[data-editar]')?.addEventListener('click', () => { d.close(); editor(o); });
    d.querySelector('[data-enviar]')?.addEventListener('click', () => { d.close(); dialogoEnvio(o).catch(ex => mostrarAviso(ex.message, 'error')); });
    d.querySelector('[data-pedir]')?.addEventListener('click', () => { d.close(); dialogoPedir(o).catch(ex => mostrarAviso(ex.message, 'error')); });
    d.querySelector('[data-registrar]')?.addEventListener('click', () => { d.close(); dialogoRegistrar(o); });
    d.querySelector('[data-cambios]')?.addEventListener('click', () => { d.close(); dialogoCambios(o); });
  }

  // ── Mensaje al proveedor ── | EN: ── Message to the supplier ──
  // Medio, correo de destino, plantilla, texto y vista previa; lo usan «Enviar» y «Pasar a pedido». Ni el mensaje ni
  // el PDF llevan el número ni precios. sinMensaje: ofrece pasar a pedido solo con el aviso del sistema por correo.
  // EN: Medium, recipient, template, text and preview, shared by «Send» and «Pass to order». No number, no prices.
  function htmlMensaje(info, { sinMensaje = false } = {}) {
    const pv = info.proveedor;
    const medios = [sinMensaje && 'ninguno', pv.whatsapp && 'whatsapp', pv.correos.length && 'correo'].filter(Boolean);
    return {
      medios,
      opciones: `<fieldset class="pedido-medios"><legend>${sinMensaje ? 'Avisarle al proveedor' : 'Enviar por'}</legend>
          ${sinMensaje ? '<label class="radio"><input type="radio" name="medio" value="ninguno" checked> Solo el aviso del sistema por correo</label>' : ''}
          ${pv.whatsapp ? `<label class="radio"><input type="radio" name="medio" value="whatsapp" ${medios[0] === 'whatsapp' ? 'checked' : ''}> WhatsApp <span class="muted">${esc(formatoTel(pv.whatsapp))}</span></label>` : ''}
          ${pv.correos.length ? `<label class="radio"><input type="radio" name="medio" value="correo" ${medios[0] === 'correo' ? 'checked' : ''}> Correo con el PDF adjunto</label>` : ''}
        </fieldset>
        ${pv.correos.length ? `<div class="field" id="en-para-campo"><label for="en-para">Correo del proveedor</label><select class="input" id="en-para">${pv.correos.map(c => `<option>${esc(c)}</option>`).join('')}</select></div>` : ''}
        <div class="field" data-con-mensaje><label for="en-pla">Plantilla</label><select class="input" id="en-pla"></select></div>
        <div class="field" data-con-mensaje><label for="en-txt">Mensaje</label><textarea class="input" id="en-txt" rows="10" maxlength="${info.max_envio}"></textarea>
          <small class="hint" id="en-cuenta"></small><small class="hint">Lo que cambies aquí es solo para este envío: la plantilla no cambia.</small></div>`,
      previa: `<div class="wa-previa" aria-label="Así se verá" data-con-mensaje><span class="wa-previa-tit">Así se verá</span><div class="wa-burbuja" id="en-previa"></div></div>
        <p class="hint" id="en-ayuda"></p>`,
    };
  }
  // Conecta el bloque del mensaje. tipo(): qué se envía; extra(): datos que cambian (el lugar); ayuda(medio): texto.
  // EN: Wires the message block. tipo(): kind of send; extra(): changing data (the place); ayuda(medio): help text.
  function conectarMensaje(d, info, { tipo, extra = () => ({}), ayuda, alPintar = () => {} }) {
    const $ = x => d.querySelector(x), txt = $('#en-txt'), sel = $('#en-pla');
    let editado = false, tipoPintado = null;
    const medio = () => d.querySelector('[name=medio]:checked')?.value || 'ninguno';
    const datos = () => ({ ...info.datos, ...extra() });
    const plantilla = () => info.plantillas.find(p => p.id === Number(sel.value)) || null;
    // Primero las plantillas de este tipo de envío. | EN: This kind's templates first.
    const opcionesPlantilla = () => {
      const t = tipo(), propias = info.plantillas.filter(p => p.uso === t), otras = info.plantillas.filter(p => p.uso !== t);
      sel.innerHTML = `${propias.map(p => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('')}${otras.length ? `<optgroup label="Otras">${otras.map(p => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('')}</optgroup>` : ''}
        <option value="">Sin plantilla (escribir libre)</option>`;
      sel.value = propias[0]?.id ?? otras[0]?.id ?? '';
      tipoPintado = t;
    };
    const pintar = () => {
      const t = txt.value, m = medio();
      d.querySelectorAll('[data-con-mensaje]').forEach(x => { x.hidden = m === 'ninguno'; });
      $('#en-previa').innerHTML = t.trim() ? formatoWhatsapp(t) : '<span class="muted">Escribe el mensaje…</span>';
      $('#en-cuenta').textContent = `${t.length.toLocaleString('es-CO')} de ${info.max_envio.toLocaleString('es-CO')} caracteres`;
      if ($('#en-para-campo')) $('#en-para-campo').hidden = m !== 'correo';
      $('#en-ayuda').textContent = ayuda(m);
      alPintar(m, t);
    };
    const llenarMensaje = () => { const p = plantilla(), x = datos(); txt.value = p ? llenar(sinNotaVacia(p.texto, x), x) : `Hola ${x.contacto}, `; editado = false; pintar(); };
    sel.addEventListener('change', llenarMensaje);
    txt.addEventListener('input', () => { editado = true; pintar(); });
    d.querySelectorAll('[name=medio]').forEach(x => x.addEventListener('change', pintar));
    opcionesPlantilla(); llenarMensaje();
    return {
      medio, pintar, texto: () => txt.value.trim(),
      // Cambió el tipo o el lugar: se vuelve a llenar si la persona no escribió encima. | EN: Refill unless edited.
      actualizar: () => { if (tipo() !== tipoPintado) { opcionesPlantilla(); llenarMensaje(); } else if (!editado) llenarMensaje(); else pintar(); },
      cuerpo: () => { const m = medio(); return m === 'ninguno' ? { medio: m } : { medio: m, texto: txt.value.trim(), plantilla_id: plantilla()?.id ?? null, ...(m === 'correo' ? { para: $('#en-para').value } : {}) }; },
    };
  }

  // ── Enviar al proveedor ── | EN: ── Send to the supplier ──
  // Un borrador se envía como solicitud de cotización o como pedido urgente (con el lugar de entrega): ahí nace su
  // código. WhatsApp: el enlace abre el chat y el envío se registra (WhatsApp no informa si se envió). Correo: sale con
  // el PDF adjunto y copia oculta para quien lo envía y los gerentes; si no sale, nada cambia.
  // EN: A draft goes out as a quotation request or an urgent order; its code is born here.
  async function dialogoEnvio(o) {
    const info = await api(`/ordenes/${o.id}/envio`);
    const pv = info.proveedor, reenvio = o.estado !== 'borrador';
    const m = htmlMensaje(info);
    const d = dialogo(`<h2>${reenvio ? `Reenviar ${codigoHtml(o.codigo)}` : `Enviar el borrador a ${esc(pv.nombre)}`}</h2>
      <p class="muted" style="margin:.2rem 0 .8rem">${esc(pv.nombre)} · ${plural(o.lineas.length, 'producto', 'productos')}. El mensaje y el PDF <strong>no llevan precios ni el número</strong>: el proveedor da los suyos.
        ${reenvio ? `Se reenvía como «${TIPO[tipoDe(o)]}»; no cambia su estado.` : 'Al enviarlo nace su código y ya no se edita.'}</p>
      ${m.medios.length ? `<form class="envio-grid wa-escribir" novalidate data-sin-aviso><div class="form-error" role="alert" hidden></div>
        <div class="envio-col">
          ${reenvio ? '' : `<fieldset class="pedido-medios"><legend>¿Qué le pides?</legend>
            <label class="radio"><input type="radio" name="tipo" value="cotizacion" checked> Solicitar cotización <span class="muted">(queda en Cotización)</span></label>
            <label class="radio"><input type="radio" name="tipo" value="urgente"> Pedido urgente <span class="muted">(queda en Pedido)</span></label></fieldset>
          <div class="field" id="en-lugar-campo" hidden><label for="en-lugar">Lugar de entrega</label><input class="input" id="en-lugar" maxlength="200" value="${esc(info.lugar_sugerido)}">
            <span class="field-error" data-err="lugar" hidden></span></div>`}
          ${m.opciones}</div>
        <div class="envio-col">${m.previa}</div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button>
          <a class="btn primary" id="en-wa" target="_blank" rel="noopener noreferrer">${icon('chat')}<span>Abrir WhatsApp y enviar</span></a>
          <button class="btn primary" type="submit" id="en-correo">${icon('mail')}<span>Enviar por correo</span></button></div></form>`
      : `<div class="notice warn">${esc(pv.nombre)} no tiene WhatsApp ni correo registrados: agrégalos en su ficha (Proveedores) para enviarle el pedido.</div>
        <div class="dlg-actions"><button class="btn primary" type="button" data-cancel>Cerrar</button></div>`}`, { clase: 'wide envio-dlg' });
    d.querySelector('[data-cancel]').onclick = () => d.close(true);
    if (!m.medios.length) return;
    const $ = x => d.querySelector(x), wa = $('#en-wa'), boton = $('#en-correo'), err = $('.form-error'), lugar = $('#en-lugar');
    const tipo = () => (reenvio ? tipoDe(o) : d.querySelector('[name=tipo]:checked').value);
    const lugarActual = () => (reenvio ? o.lugar_entrega || '' : lugar.value.trim());
    const msj = conectarMensaje(d, info, {
      tipo, extra: () => ({ lugar: lugarActual() }),
      ayuda: medio => (medio === 'whatsapp' ? `WhatsApp no permite adjuntar el PDF desde aquí: después de enviarlo, descárgalo del detalle y adjúntalo en el chat si lo necesitas.${!reenvio && pv.correos.length ? ' Además le llega un aviso del sistema por correo.' : ''}`
        : `El correo sale con el PDF adjunto. Las respuestas llegan a ${info.responder || 'tu correo'}; a ti y a los gerentes les llega una copia oculta.`),
      alPintar: (medio, t) => {
        wa.hidden = medio !== 'whatsapp'; boton.hidden = medio !== 'correo';
        if (pv.whatsapp) { wa.href = urlWhatsapp(pv.whatsapp, t.trim()); wa.classList.toggle('disabled', !t.trim()); wa.setAttribute('aria-disabled', String(!t.trim())); }
      },
    });
    d.querySelectorAll('[name=tipo]').forEach(x => x.addEventListener('change', () => { $('#en-lugar-campo').hidden = tipo() !== 'urgente'; msj.actualizar(); }));
    lugar?.addEventListener('input', conPausa(() => { $('[data-err=lugar]').hidden = true; msj.actualizar(); }));
    $('#en-txt').addEventListener('input', () => { err.hidden = true; });
    const cuerpo = () => ({ ...msj.cuerpo(), ...(reenvio ? {} : { tipo: tipo(), ...(tipo() === 'urgente' ? { lugar: lugarActual() } : {}) }) });
    // Lo que falta antes de enviar; devuelve false si no se puede. | EN: Pre-send checks.
    const listo = () => {
      if (!reenvio && tipo() === 'urgente' && lugarActual().length < 3) {
        const e = $('[data-err=lugar]'); e.textContent = 'Escribe el lugar de entrega'; e.hidden = false; lugar.focus(); return false;
      }
      if (!msj.texto()) { $('#en-txt').focus(); return false; }
      return true;
    };
    const aviso = (r, por) => mostrarAviso(reenvio ? `${r.codigo} reenviado por ${por}` : `${TIPO[tipoDe(r)]} ${r.codigo} enviada por ${por}`);
    // El enlace abre WhatsApp por sí solo; el registro va aparte. | EN: The link opens WhatsApp; recording is separate.
    wa.addEventListener('click', e => {
      if (!listo()) { e.preventDefault(); return; }
      api(`/ordenes/${o.id}/enviar`, { method: 'POST', body: cuerpo() })
        .then(r => { poner(r); aviso(r, 'WhatsApp'); })
        .catch(ex => mostrarAviso(`Se abrió WhatsApp, pero el envío no quedó registrado: ${ex.message}`, 'error'));
      setTimeout(() => d.close(true), 0);
    });
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      if (msj.medio() !== 'correo' || !listo()) return;
      boton.disabled = true; boton.querySelector('span').textContent = 'Enviando…';
      try {
        const r = await api(`/ordenes/${o.id}/enviar`, { method: 'POST', body: cuerpo() });
        d.close(true); poner(r); aviso(r, `correo a ${r.envio.para}`);
      } catch (ex) {
        const caja = ex.datos?.campo && d.querySelector(`[data-err="${ex.datos.campo}"]`);
        if (caja) { caja.textContent = ex.message; caja.hidden = false; } else { err.textContent = ex.message; err.hidden = false; }
        boton.disabled = false; boton.querySelector('span').textContent = 'Enviar por correo';
      }
    });
    (reenvio ? $('#en-txt') : d.querySelector('[name=tipo]:checked')).focus();
  }

  // ── Registrar la respuesta que el proveedor dio por fuera ── | EN: ── Record an answer given outside the app ──
  // La mayoría de proveedores responde por WhatsApp, correo o teléfono: aquí queda igual que si hubiera respondido en
  // su portal, como documento con su PDF, y se le puede pegar la foto o el PDF que mandó.
  // EN: Most suppliers answer by WhatsApp, email or phone: it is recorded as if answered in the portal.
  const hoyIso = () => new Date().toLocaleDateString('en-CA');
  const lineasCotizacion = o => o.lineas.map(l => ({ producto_id: l.producto_id, nombre: l.producto, unidad: l.unidad || 'und', cantidad: l.cantidad,
    cantidad_cotizada: l.cantidad_cotizada, precio_cotizado: l.precio_cotizado, precio_catalogo: l.precio }));
  const ARCHIVOS = 'application/pdf,image/jpeg,image/png,image/webp';
  function dialogoRegistrar(o) {
    const lineas = lineasCotizacion(o);
    const d = dialogo(`<h2>Registrar la respuesta de ${esc(o.proveedor.nombre)}</h2>
      <p class="muted" style="margin:.2rem 0 .8rem">${codigoHtml(o.codigo)} · Escribe lo que cotizó el proveedor por fuera del sistema: cuántas puede entregar (puede ser más de lo pedido) y su precio por unidad.
        Queda como su cotización, con su PDF${o.respondido_en ? ', y reemplaza la respuesta anterior (que sigue en el historial)' : ''}.</p>
      <form novalidate><div class="form-error" role="alert" hidden></div>
        <div class="field" style="max-width:20rem"><label for="rg-med">¿Por dónde llegó?</label><select class="input" id="rg-med">
          ${Object.entries(MEDIO_RESPUESTA).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select><span class="field-error" data-err="medio" hidden></span></div>
        ${tablaCotizacion(lineas, { prefijo: 'rg', tercera: true })}
        <div class="form-grid" style="margin-top:1rem">
          <div class="field"><label for="rg-fec">Fecha en que podría entregar</label><input class="input" id="rg-fec" type="date" min="${hoyIso()}" value="${esc(o.respuesta_entrega && o.respuesta_entrega >= hoyIso() ? o.respuesta_entrega : '')}">
            <span class="field-error" data-err="fecha_entrega" hidden></span></div>
          <div class="field"><label for="rg-not">Nota <span class="muted">(opcional)</span></label><textarea class="input" id="rg-not" rows="2" maxlength="500" placeholder="Ej. Precios válidos por 15 días"></textarea></div>
          <div class="field"><label for="rg-arc">Archivo que mandó <span class="muted">(opcional)</span></label><input class="input" id="rg-arc" type="file" accept="${ARCHIVOS}">
            <small class="hint">La foto o el PDF de su cotización, hasta 5 MB.</small></div></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${icon('check')}<span>Registrar respuesta</span></button></div>
      </form>`, { clase: 'wide pedido-dlg' });
    const $ = x => d.querySelector(x), err = $('.form-error');
    d.querySelector('[data-cancel]').onclick = () => d.close();
    $('#rg-fec').addEventListener('input', () => { $('[data-err=fecha_entrega]').hidden = true; });
    const tabla = conectarCotizacion(d, lineas, { prefijo: 'rg', alCambiar: () => { err.hidden = true; } });
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true; d.querySelectorAll('.field-error').forEach(x => { x.hidden = true; });
      const r = tabla.leer();
      if (r.error) { err.textContent = r.error; err.hidden = false; return $(r.foco).focus(); }
      const fecha = $('#rg-fec').value;
      if (!fecha) { const x = $('[data-err=fecha_entrega]'); x.textContent = 'Escribe la fecha en que podría entregar'; x.hidden = false; return $('#rg-fec').focus(); }
      const archivo = $('#rg-arc').files[0] || null;
      if (archivo && !ARCHIVOS.split(',').includes(archivo.type)) { err.textContent = 'El archivo debe ser PDF, JPG, PNG o WebP'; err.hidden = false; return $('#rg-arc').focus(); }
      if (archivo && archivo.size > 5 * 1024 * 1024) { err.textContent = 'El archivo pesa más de 5 MB'; err.hidden = false; return $('#rg-arc').focus(); }
      const boton = e.submitter || $('[type=submit]'); boton.disabled = true;
      let x;
      try { x = await api(`/ordenes/${o.id}/respuesta`, { method: 'POST', body: { medio: $('#rg-med').value, lineas: r.lineas, fecha_entrega: fecha, nota: $('#rg-not').value } }); }
      catch (ex) {
        const caja = ex.datos?.campo && d.querySelector(`[data-err="${ex.datos.campo}"]`);
        if (caja) { caja.textContent = ex.message; caja.hidden = false; } else { err.textContent = ex.message; err.hidden = false; }
        boton.disabled = false; return;
      }
      d.close(true); poner(x);
      if (!archivo) { mostrarAviso(`Registraste la respuesta de ${o.proveedor.nombre}`); return; }
      // La respuesta ya quedó; si el archivo falla, se avisa y se puede volver a registrar. | EN: Answer saved first.
      try { poner(await api(`/ordenes/${o.id}/cotizacion/${x.documento}/archivo`, { method: 'POST', blob: archivo })); mostrarAviso(`Registraste la respuesta de ${o.proveedor.nombre}, con su archivo`); }
      catch (ex) { mostrarAviso(`La respuesta quedó registrada, pero el archivo no se pudo guardar: ${ex.message}`, 'error'); }
    });
    $('#rg-med').focus();
  }

  // ── Pedir cambios ── | EN: ── Ask for changes ──
  // Si no está de acuerdo (o el proveedor no pudo cotizar): una nota y, si quiere, otras cantidades o quitar
  // productos. Empieza otra ronda y al proveedor le llega el aviso. | EN: A note and optional quantities; new round.
  function dialogoCambios(o) {
    const cant = new Map(o.lineas.map(l => [l.producto_id, l.cantidad])), quitar = new Set();
    const d = dialogo(`<h2>Pedir cambios en ${codigoHtml(o.codigo)}</h2>
      <p class="muted" style="margin:.2rem 0 .8rem">${esc(o.proveedor.nombre)} recibirá tu nota y la cotización volverá a «por responder». Puedes ajustar cuántas pides o quitar productos.
        Lo que cotizó queda en el historial.</p>
      <form novalidate><div class="form-error" role="alert" hidden></div>
        <div class="table-wrap"><table class="pedido-editor-tabla"><thead><tr><th>Producto</th><th>Cotizó</th><th>Cantidad que pides</th><th><span class="sr-only">Quitar</span></th></tr></thead>
          <tbody>${o.lineas.map(l => `<tr data-p="${l.producto_id}"><td><strong>${esc(l.producto)}</strong></td><td class="nowrap">${cotizadoHtml(l)}</td>
            <td><label class="sr-only" for="cb-can-${l.producto_id}">Cantidad de ${esc(l.producto)}</label><input class="input pd-num" id="cb-can-${l.producto_id}" data-can maxlength="7">${l.unidad ? ` <small class="muted">${esc(l.unidad)}</small>` : ''}</td>
            <td><label class="check" style="display:flex;gap:.3rem"><input type="checkbox" data-quitar> Quitar</label></td></tr>`).join('')}</tbody></table></div>
        <div class="field" style="margin-top:1rem"><label for="cb-not">Nota para el proveedor</label><textarea class="input" id="cb-not" rows="3" maxlength="500" placeholder="Ej. El precio está por encima de lo acordado; ¿nos lo puedes dejar en $12.000?"></textarea>
          <span class="field-error" data-err="nota" hidden></span></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${icon('send')}<span>Pedir cambios</span></button></div>
      </form>`, { clase: 'wide pedido-dlg' });
    const $ = x => d.querySelector(x), err = $('.form-error');
    d.querySelector('[data-cancel]').onclick = () => d.close();
    d.querySelectorAll('tr[data-p]').forEach(tr => ponerNumero(campoNumero(tr.querySelector('[data-can]')), cant.get(Number(tr.dataset.p))));
    d.querySelector('tbody').addEventListener('input', e => {
      const tr = e.target.closest('tr[data-p]'); if (!tr) return;
      const p = Number(tr.dataset.p); err.hidden = true;
      if (e.target.matches('[data-quitar]')) { if (e.target.checked) quitar.add(p); else quitar.delete(p); tr.querySelector('[data-can]').disabled = e.target.checked; }
      else { const n = leerNumero(e.target.value); cant.set(p, Number.isInteger(n) ? n : 0); }
    });
    $('#cb-not').addEventListener('input', () => { $('[data-err=nota]').hidden = true; });
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      if (quitar.size === o.lineas.length) { err.textContent = 'Deja al menos un producto: si ya no vas a pedir nada, anula el pedido'; err.hidden = false; return; }
      const mala = o.lineas.find(l => !quitar.has(l.producto_id) && !(cant.get(l.producto_id) >= 1));
      if (mala) { err.textContent = `Escribe cuántas pides de «${mala.producto}» o márcalo para quitarlo`; err.hidden = false; return $(`#cb-can-${mala.producto_id}`).focus(); }
      if ($('#cb-not').value.trim().length < 5) { const x = $('[data-err=nota]'); x.textContent = 'Escribe qué quieres que cambie (al menos 5 caracteres)'; x.hidden = false; return $('#cb-not').focus(); }
      const boton = e.submitter || $('[type=submit]'); boton.disabled = true;
      try {
        const x = await api(`/ordenes/${o.id}/cambios`, { method: 'POST', body: { nota: $('#cb-not').value,
          lineas: o.lineas.map(l => ({ producto_id: l.producto_id, cantidad: quitar.has(l.producto_id) ? 0 : cant.get(l.producto_id) })) } });
        d.close(true); poner(x); mostrarAviso(x.aviso ? `Pediste cambios a ${o.proveedor.nombre}; le llegó el aviso por correo` : `Pediste cambios a ${o.proveedor.nombre}. No tiene correo: avísale por WhatsApp.`);
      } catch (ex) {
        const caja = ex.datos?.campo && d.querySelector(`[data-err="${ex.datos.campo}"]`);
        if (caja) { caja.textContent = ex.message; caja.hidden = false; } else { err.textContent = ex.message; err.hidden = false; }
        boton.disabled = false;
      }
    });
    $('#cb-not').focus();
  }

  // ── Pasar una cotización a pedido ── | EN: ── Quotation to order ──
  // Con los precios y cantidades acordados: si el proveedor ofreció menos, se pide lo que puede; si ofreció más, se
  // puede pedir más; lo no disponible se quita. El proveedor siempre se entera: si tiene correo le llega el aviso del
  // sistema con el PDF; si no, hay que mandarle el mensaje por WhatsApp.
  // EN: With the agreed prices and quantities; the supplier is always notified.
  async function dialogoPedir(o) {
    const info = await api(`/ordenes/${o.id}/envio`);
    const pv = info.proveedor, conAviso = pv.correos.length > 0;
    const m = htmlMensaje(info, { sinMensaje: conAviso });
    if (!m.medios.length) { mostrarAviso(`${pv.nombre} no tiene WhatsApp ni correo registrados: agrégalos en su ficha (Proveedores) para avisarle del pedido.`, 'error'); return; }
    // Si el proveedor respondió, ya vienen sus precios y lo que puede entregar. | EN: Prefilled from the answer.
    const linea = new Map(o.lineas.map(l => [l.producto_id, {
      precio: l.precio_cotizado ?? l.precio, cantidad: l.cantidad_cotizada > 0 && l.cantidad_cotizada < l.cantidad ? l.cantidad_cotizada : l.cantidad, quitar: l.cantidad_cotizada === 0 }]));
    const d = dialogo(`<h2>Pasar a pedido ${codigoHtml(o.codigo)}</h2>
      <p class="muted" style="margin:.2rem 0 .8rem">${esc(pv.nombre)} · ${o.respondido_en ? 'ya están los precios y cantidades que cotizó el proveedor; puedes ajustarlos' : 'escribe los precios que cotizó el proveedor'} (neto por unidad). El número no cambia.</p>
      ${o.lineas.some(l => l.cantidad_cotizada === 0) ? '<div class="notice warn" style="margin-bottom:.8rem">Lo que el proveedor marcó como <strong>no disponible</strong> ya viene marcado para quitarlo del pedido.</div>' : ''}
      <form class="envio-grid wa-escribir" novalidate data-sin-aviso><div class="form-error" role="alert" hidden></div>
        <div class="envio-col"><div class="table-wrap"><table class="pedido-editor-tabla"><thead><tr><th>Producto</th><th>Cantidad</th><th>Precio</th><th class="num">Subtotal</th></tr></thead>
          <tbody>${o.lineas.map(l => `<tr data-p="${l.producto_id}"><td><strong>${esc(l.producto)}</strong>${l.articulo && l.articulo !== l.producto ? `<small class="muted" style="display:block">${esc(l.articulo)}</small>` : ''}
              <label class="check" style="display:flex;gap:.3rem;margin-top:.3rem"><input type="checkbox" data-quitar> Quitar del pedido</label></td>
            <td><label class="sr-only" for="pc-${l.producto_id}">Cantidad de ${esc(l.producto)}</label><input class="input pd-num" id="pc-${l.producto_id}" data-can maxlength="7">
              <small class="pd-cat">pediste ${l.cantidad.toLocaleString('es-CO')}${l.cantidad_cotizada === 0 ? ' · no disponible' : l.cantidad_cotizada !== null && l.cantidad_cotizada !== l.cantidad ? ` · ofrece ${l.cantidad_cotizada.toLocaleString('es-CO')}` : ''}</small></td>
            <td><label class="sr-only" for="pp-${l.producto_id}">Precio de ${esc(l.producto)}</label><input class="input pd-num" id="pp-${l.producto_id}" data-pre maxlength="12">
              <small class="pd-cat">antes ${moneda(l.precio)}</small></td><td class="num nowrap" data-sub></td></tr>`).join('')}</tbody></table></div>
          <p class="pedido-resumen" id="pp-total" role="status"></p>
          ${m.opciones}</div>
        <div class="envio-col">${m.previa}</div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button>
          <a class="btn primary" id="en-wa" target="_blank" rel="noopener noreferrer">${icon('chat')}<span>Pasar a pedido y abrir WhatsApp</span></a>
          <button class="btn primary" type="submit" id="en-ok">${icon('check')}<span>Pasar a pedido</span></button></div></form>`, { clase: 'wide envio-dlg' });
    d.querySelector('[data-cancel]').onclick = () => d.close();
    const $ = x => d.querySelector(x), wa = $('#en-wa'), boton = $('#en-ok'), err = $('.form-error');
    const sumar = () => {
      let total = 0;
      d.querySelectorAll('tr[data-p]').forEach(tr => {
        const x = linea.get(Number(tr.dataset.p));
        tr.querySelector('[data-can]').disabled = x.quitar; tr.querySelector('[data-pre]').disabled = x.quitar;
        tr.querySelector('[data-sub]').textContent = x.quitar ? 'Se quita' : x.precio > 0 && x.cantidad > 0 ? moneda(x.cantidad * x.precio) : '—';
        if (!x.quitar && x.precio > 0 && x.cantidad > 0) total += x.cantidad * x.precio;
      });
      $('#pp-total').innerHTML = `<strong>Total del pedido: ${moneda(total)}</strong>${total !== o.total ? ` <span class="muted">(antes ${moneda(o.total)})</span>` : ''}`;
    };
    d.querySelectorAll('tr[data-p]').forEach(tr => {
      const x = linea.get(Number(tr.dataset.p));
      ponerNumero(campoNumero(tr.querySelector('[data-pre]')), x.precio); ponerNumero(campoNumero(tr.querySelector('[data-can]')), x.cantidad);
      tr.querySelector('[data-quitar]').checked = x.quitar;
    });
    d.querySelector('tbody').addEventListener('input', e => {
      const tr = e.target.closest('tr[data-p]'); if (!tr) return;
      const x = linea.get(Number(tr.dataset.p)); err.hidden = true;
      if (e.target.matches('[data-quitar]')) x.quitar = e.target.checked;
      else { const n = leerNumero(e.target.value); x[e.target.matches('[data-can]') ? 'cantidad' : 'precio'] = Number.isInteger(n) ? n : 0; }
      sumar();
    });
    const msj = conectarMensaje(d, info, {
      tipo: () => 'pedido',
      ayuda: medio => (medio === 'ninguno' ? `Le llega el aviso del sistema a ${pv.correos.join(', ')}, con el PDF del pedido.`
        : medio === 'whatsapp' ? `Se abre el chat con el mensaje de confirmación${conAviso ? '; además le llega el aviso del sistema por correo' : ''}.`
          : `El correo sale con el PDF adjunto. Las respuestas llegan a ${info.responder || 'tu correo'}; a ti y a los gerentes les llega una copia oculta.`),
      alPintar: (medio, t) => {
        wa.hidden = medio !== 'whatsapp'; boton.hidden = medio === 'whatsapp'; boton.querySelector('span').textContent = medio === 'correo' ? 'Pasar a pedido y enviar correo' : 'Pasar a pedido';
        if (pv.whatsapp) { wa.href = urlWhatsapp(pv.whatsapp, t.trim()); wa.classList.toggle('disabled', !t.trim()); }
      },
    });
    sumar();
    const cuerpo = () => ({ precios: [...linea].map(([producto_id, x]) => (x.quitar ? { producto_id, cantidad: 0 } : { producto_id, cantidad: x.cantidad, precio: x.precio })), ...msj.cuerpo() });
    const listo = () => {
      if ([...linea.values()].every(x => x.quitar)) { err.textContent = 'Deja al menos un producto en el pedido: si no vas a pedir nada, anúlalo'; err.hidden = false; return false; }
      const malo = [...linea].find(([, x]) => !x.quitar && (!(x.precio > 0) || !(x.cantidad > 0)));
      if (malo) { err.textContent = 'Escribe la cantidad y el precio de cada producto que pides'; err.hidden = false; $(`#${malo[1].cantidad > 0 ? 'pp' : 'pc'}-${malo[0]}`).focus(); return false; }
      if (msj.medio() !== 'ninguno' && !msj.texto()) { $('#en-txt').focus(); return false; }
      return true;
    };
    wa.addEventListener('click', e => {
      if (!listo()) { e.preventDefault(); return; }
      api(`/ordenes/${o.id}/pedir`, { method: 'POST', body: cuerpo() })
        .then(r => { poner(r); mostrarAviso(`${r.codigo} pasó a pedido; confirmación por WhatsApp`); })
        .catch(ex => mostrarAviso(`Se abrió WhatsApp, pero no pasó a pedido: ${ex.message}`, 'error'));
      setTimeout(() => d.close(true), 0);
    });
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      if (msj.medio() === 'whatsapp' || !listo()) return;
      boton.disabled = true;
      try {
        const r = await api(`/ordenes/${o.id}/pedir`, { method: 'POST', body: cuerpo() });
        d.close(true); poner(r);
        mostrarAviso(r.envio.para ? `${r.codigo} pasó a pedido; confirmación enviada a ${r.envio.para}` : `${r.codigo} pasó a pedido; le llegó el aviso del sistema por correo`);
      } catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
    });
    d.querySelector('[data-can]:not(:disabled)')?.focus();
  }

  // ── Anular con motivo ── | EN: ── Cancel with a reason ──
  function dialogoAnular(o) {
    const d = dialogo(`<h2>Anular ${o.codigo ? codigoHtml(o.codigo) : esc(o.referencia)}</h2>
      <p class="muted" style="margin:.3rem 0 1rem">${esc(o.proveedor.nombre)} · ${moneda(o.total)}. No se borra: queda anulado con el motivo, a la vista en la lista y en la auditoría.</p>
      <form class="form-grid" novalidate><div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="an-mot">Motivo</label><textarea class="input" id="an-mot" rows="3" maxlength="300" required placeholder="Ej. El proveedor ya no tiene el producto"></textarea></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn danger-solid" type="submit">Anular</button></div></form>`);
    const err = d.querySelector('.form-error'), mot = d.querySelector('#an-mot');
    d.querySelector('[data-cancel]').onclick = () => d.close();
    d.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      if (mot.value.trim().length < 5) { err.textContent = 'Escribe el motivo (al menos 5 caracteres)'; err.hidden = false; mot.focus(); return; }
      const boton = e.submitter || d.querySelector('[type=submit]'); boton.disabled = true;
      try { const r = await api(`/ordenes/${o.id}/anular`, { method: 'POST', body: { motivo: mot.value } }); d.close(true); poner(r); mostrarAviso(`${r.referencia} anulado`); }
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
    let lineas = o ? o.lineas.map(l => ({ producto: porId.get(l.producto_id) || { id: l.producto_id, nombre: l.producto, proveedores: [], stock: l.stock, stock_minimo: l.stock_minimo, en_pedidos: 0 },
      proveedor_id: fijo, cantidad: l.cantidad, precio: l.precio, catalogo: l.precio_catalogo === null ? null : Math.round(l.precio_catalogo) })) : [];
    const lineaDe = p => { const v = fijo ? fuenteDe(p, fijo) : mejor(p); return { producto: p, proveedor_id: v.id, cantidad: sugerida(p), precio: precioBase(p, v), catalogo: v.precio ? Math.round(v.precio) : null }; };

    const d = dialogo(`<h2>${o ? `Editar el borrador para ${esc(o.proveedor.nombre)}` : 'Nuevo pedido'}</h2>
      <p class="muted" style="margin:.3rem 0 1rem">${o ? 'Solo se agregan productos que este proveedor suministra.'
        : 'Agrega productos y elige el proveedor de cada uno. Se crea un borrador por proveedor; el número nace al enviarlo.'} El precio es el neto del proveedor.</p>
      <form novalidate><div class="form-error" role="alert" hidden></div>
        <div class="pedido-buscar"><label for="pd-q">Agregar productos</label>
          <input class="input" id="pd-q" type="search" placeholder="Buscar en el inventario por nombre, alias o categoría…" autocomplete="off" data-sin-aviso>
          <div id="pd-res" class="pedido-resultados" role="list"></div></div>
        <div class="table-wrap"><table class="pedido-editor-tabla"><thead><tr><th>Producto</th>${fijo ? '' : '<th>Proveedor</th>'}<th>Cantidad</th><th>Precio unitario</th>
          <th class="num">Subtotal</th><th class="acts-col"><span class="sr-only">Quitar</span></th></tr></thead><tbody id="pd-lineas"></tbody></table></div>
        <div class="field" style="margin-top:1rem"><label for="pd-nota">Nota para el proveedor <span class="muted">(opcional)</span></label><textarea class="input" id="pd-nota" rows="2" maxlength="500">${esc(o?.nota || '')}</textarea>
          <span class="field-error" data-err="nota" hidden></span></div>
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
        <td class="num nowrap" data-sub></td>
        <td class="acts-col">${botonIcono('trash', 'Quitar', 'data-quitar', `Quitar ${p.nombre} del pedido`)}</td></tr>`;
    };
    const pintarLineas = () => {
      cuerpoL.innerHTML = lineas.map(fila).join('') || `<tr><td colspan="${fijo ? 5 : 6}" class="muted">Aún no hay productos: búscalos arriba${fijo ? '' : ' o agrega los sugeridos'}.</td></tr>`;
      cuerpoL.querySelectorAll('tr[data-i]').forEach(tr => {
        const l = lineas[Number(tr.dataset.i)];
        ponerNumero(campoNumero(tr.querySelector('[data-can]')), l.cantidad); ponerNumero(campoNumero(tr.querySelector('[data-pre]')), l.precio);
      });
      resumir(); pintarResultados();
    };
    // Totales por proveedor: cada uno será un borrador. | EN: Totals per supplier: each becomes a draft.
    const resumir = () => {
      cuerpoL.querySelectorAll('tr[data-i]').forEach(tr => {
        const l = lineas[Number(tr.dataset.i)], ok = l.cantidad > 0 && l.precio > 0;
        tr.querySelector('[data-sub]').innerHTML = ok ? moneda(l.cantidad * l.precio) : '<span class="muted">—</span>';
        const cat = tr.querySelector('[data-cat]');
        if (l.catalogo !== null) cat.innerHTML = `${l.precio !== l.catalogo ? '<span class="badge warn">Precio cambiado</span> ' : ''}catálogo ${moneda(l.catalogo)}`;
      });
      const grupos = new Map();
      for (const l of lineas) {
        const v = fuenteDe(l.producto, l.proveedor_id), g = grupos.get(l.proveedor_id) || { nombre: v?.nombre || o?.proveedor.nombre || '', n: 0, total: 0 };
        g.n++; if (l.cantidad > 0 && l.precio > 0) g.total += l.cantidad * l.precio;
        grupos.set(l.proveedor_id, g);
      }
      const gs = [...grupos.values()];
      $('#pd-resumen').innerHTML = gs.length ? `<h3>${o ? 'Total del borrador' : gs.length === 1 ? 'Se creará 1 borrador' : `Se crearán ${gs.length} borradores, uno por proveedor`}</h3>
        <ul>${gs.map(g => `<li><strong>${esc(g.nombre)}</strong> · ${plural(g.n, 'producto', 'productos')} · <strong>total ${moneda(g.total)}</strong></li>`).join('')}</ul>` : '';
      const b = $('[type=submit]');
      b.textContent = o ? 'Guardar borrador' : gs.length > 1 ? `Crear ${gs.length} borradores` : 'Crear borrador';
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
      const cuerpo = { nota: $('#pd-nota').value,
        lineas: lineas.map(l => ({ producto_id: l.producto.id, ...(fijo ? {} : { proveedor_id: l.proveedor_id }), cantidad: l.cantidad, precio: l.precio })) };
      try {
        if (o) { const r = await api(`/ordenes/${o.id}`, { method: 'PUT', body: cuerpo }); d.close(true); poner(r); mostrarAviso(`Borrador para ${r.proveedor.nombre} guardado`); }
        else {
          const r = await api('/ordenes', { method: 'POST', body: cuerpo });
          d.close(true); for (const x of [...r.pedidos].reverse()) poner(x);
          // Los borradores nuevos deben verse en la lista. | EN: New drafts must show in the list.
          if (!['abiertos', 'todos', 'borrador'].includes(fEstado.value)) { fEstado.value = 'abiertos'; recordar('estado', 'abiertos'); repintar(); }
          mostrarAviso(r.pedidos.length === 1 ? `Borrador para ${r.pedidos[0].proveedor.nombre} creado` : `Se crearon ${r.pedidos.length} borradores: ${r.pedidos.map(x => x.proveedor.nombre).join(', ')}`);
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
    const abrir = fn => api(`/ordenes/${o.id}`).then(fn).catch(ex => mostrarAviso(ex.message, 'error'));
    if (b.dataset.acc === 'ver') ver(o.id);
    else if (b.dataset.acc === 'editar') abrir(editor);
    else if (b.dataset.acc === 'anular') dialogoAnular(o);
    else if (b.dataset.acc === 'enviar') abrir(dialogoEnvio);
    else if (b.dataset.acc === 'pedir') abrir(dialogoPedir);
  });
  if (crear) root.querySelector('#nuevo').onclick = () => editor().catch(ex => mostrarAviso(ex.message, 'error'));
  root.querySelector('#q').addEventListener('input', conPausa(e => { q = e.target.value; repintar(); }));
  fEstado.addEventListener('change', () => { recordar('estado', fEstado.value); repintar(); });
  fProv.addEventListener('change', () => { recordar('proveedor', fProv.value); repintar(); });
  pintarProveedores(); repintar();
  // Desde la campana: #/ordenes?id=N abre su detalle. | EN: From the bell: opens the order's detail.
  const pedidoId = Number(parametros?.get('id'));
  if (Number.isInteger(pedidoId) && pedidoId > 0) ver(pedidoId).catch(ex => mostrarAviso(ex.message, 'error'));
}
