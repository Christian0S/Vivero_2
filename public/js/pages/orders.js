// Órdenes de compra: la lista con filtros, el detalle, el armado de borradores, el envío al proveedor y el paso de una
// cotización a pedido. Los pasos: Borrador → Cotización → Pedido (o Pedido urgente de una vez). Un borrador no tiene
// número: el código nace al enviarlo. Un pedido es para un solo proveedor: si se eligen productos de varios, al
// guardar se crea un borrador por cada uno. El precio es el neto del proveedor (sin IVA aparte) y se puede cambiar
// (queda marcado); lo que se envía al proveedor (mensaje y PDF) no lleva precios.
// Permisos: ordenes.ver, ordenes.crear (también enviar y pasar a pedido) y ordenes.anular.
// EN: Purchase orders: list, detail, drafts, sending and quotation to order. One supplier per order.
import { api } from '../api.js';
import { esc, norm, conPausa, dialogo, mostrarAviso, botonIcono, moneda, fechaDia, fechaHora, plural, icon, urlWhatsapp, formatoTel } from '../ui.js';
import { formatoWhatsapp, llenar } from '../whatsapp.js';
import { campoNumero, leerNumero, ponerNumero } from '../numbers.js';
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
const urgente = o => (o.tipo === 'urgente' ? ' <span class="badge warn">Urgente</span>' : '');
// El código es largo: puede partirse después de cada guion. | EN: Long code: may break after each hyphen.
const codigoHtml = c => esc(c).replace(/-/g, '-<wbr>');
const nombreHtml = o => (o.codigo ? codigoHtml(o.codigo) : `Borrador <span class="muted">#${o.id}</span>`);
// Sin nota, la línea de la plantilla donde iría se quita. | EN: Without a note, its template line is dropped.
const sinNotaVacia = (texto, datos) => (datos.nota ? texto : texto.split('\n').filter(l => !l.includes('{nota}')).join('\n').replace(/\n{3,}/g, '\n\n'));
const recordar = (k, v) => { try { sessionStorage.setItem(`ordenes:${k}`, v); } catch { /* Sin almacenamiento. | EN: No storage. */ } };
const recordado = k => { try { return sessionStorage.getItem(`ordenes:${k}`); } catch { return null; } };

export async function mostrar(root, { usuario, vivo }) {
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
        <td>${etiqueta(o.estado)}${urgente(o)}</td>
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
  const tablaLineas = o => `<div class="table-wrap"><table class="pedido-lineas"><thead><tr><th>Producto</th><th class="num">Cantidad</th><th class="num">Precio unitario</th>
      <th class="num">Subtotal</th></tr></thead><tbody>${o.lineas.map(l => `<tr>
      <td><strong>${esc(l.producto)}</strong>${l.articulo && l.articulo !== l.producto ? `<small class="muted" style="display:block">En su catálogo: ${esc(l.articulo)}</small>` : ''}</td>
      <td class="num">${l.cantidad.toLocaleString('es-CO')}${l.unidad ? ` <span class="muted">${esc(l.unidad)}</span>` : ''}</td>
      <td class="num nowrap">${moneda(l.precio)}${l.precio_cambiado ? `<small style="display:block"><span class="badge warn">Precio cambiado</span> catálogo ${moneda(l.precio_catalogo)}</small>` : ''}</td>
      <td class="num nowrap">${moneda(l.subtotal)}</td></tr>`).join('')}</tbody></table></div>`;
  const totalHtml = total => `<dl class="pedido-totales"><dt>Total (precio neto del proveedor)</dt><dd><strong>${moneda(total)}</strong></dd></dl>`;

  async function ver(id) {
    const o = await api(`/ordenes/${id}`);
    const d = dialogo(`<h2 class="pedido-titulo">${nombreHtml(o)} ${etiqueta(o.estado)}${urgente(o)}</h2>
      <p class="muted" style="margin:.3rem 0 1rem">${esc(o.proveedor.nombre)} · creado el ${esc(fechaDia(o.creado_en))}${o.creado_por ? ` por ${esc(o.creado_por)}` : ''}</p>
      ${o.enviado_en ? `<p class="pedido-enviado">${icon('send')}<span>${o.tipo === 'urgente' ? 'Pedido urgente' : 'Solicitud de cotización'} enviada el ${esc(fechaHora(o.enviado_en))}${o.enviado_por ? ` por ${esc(o.enviado_por)}` : ''} por ${MEDIO[o.medio_envio] || esc(o.medio_envio)}</span></p>` : ''}
      ${o.lugar_entrega ? `<p style="margin:0 0 1rem"><strong>Lugar de entrega:</strong> ${esc(o.lugar_entrega)}</p>` : ''}
      ${o.pedido_en && o.tipo !== 'urgente' ? `<p class="pedido-enviado">${icon('check')}<span>Pasó a pedido el ${esc(fechaHora(o.pedido_en))}${o.pedido_por ? ` por ${esc(o.pedido_por)}` : ''}</span></p>` : ''}
      ${o.estado === 'anulada' ? `<div class="notice warn" style="margin-bottom:1rem">Anulado el ${esc(fechaDia(o.anulado_en))}${o.anulado_por ? ` por ${esc(o.anulado_por)}` : ''}: ${esc(o.anulado_motivo)}</div>` : ''}
      ${tablaLineas(o)}${totalHtml(o.total)}
      ${o.nota ? `<p style="margin-top:1rem"><strong>Nota para el proveedor:</strong> ${esc(o.nota)}</p>` : ''}
      <div class="dlg-actions">${o.codigo && o.estado !== 'anulada' ? `<a class="btn" href="/api/ordenes/${o.id}/pdf" download data-pdf>${icon('download')}<span>PDF sin precios</span></a>` : ''}
        ${crear && o.estado === 'borrador' ? '<button class="btn" type="button" data-editar>Editar</button>' : ''}
        ${crear && (o.estado === 'borrador' || REENVIABLES.includes(o.estado)) ? `<button class="btn" type="button" data-enviar>${icon('send')}<span>${o.estado === 'borrador' ? 'Enviar al proveedor' : 'Reenviar'}</span></button>` : ''}
        ${crear && o.estado === 'cotizacion' ? `<button class="btn" type="button" data-pedir>${icon('check')}<span>Pasar a pedido</span></button>` : ''}
        <button class="btn primary" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide pedido-dlg' });
    d.querySelector('[data-cerrar]').onclick = () => d.close();
    d.querySelector('[data-editar]')?.addEventListener('click', () => { d.close(); editor(o); });
    d.querySelector('[data-enviar]')?.addEventListener('click', () => { d.close(); dialogoEnvio(o).catch(ex => mostrarAviso(ex.message, 'error')); });
    d.querySelector('[data-pedir]')?.addEventListener('click', () => { d.close(); dialogoPedir(o).catch(ex => mostrarAviso(ex.message, 'error')); });
  }

  // ── Mensaje al proveedor ── | EN: ── Message to the supplier ──
  // Medio, correo de destino, plantilla, texto y vista previa; lo usan «Enviar» y «Pasar a pedido». Ni el mensaje ni
  // el PDF llevan el número ni precios. sinMensaje: ofrece «Sin mensaje» (al pasar a pedido).
  // EN: Medium, recipient, template, text and preview, shared by «Send» and «Pass to order». No number, no prices.
  function htmlMensaje(info, { sinMensaje = false } = {}) {
    const pv = info.proveedor;
    const medios = [sinMensaje && 'ninguno', pv.whatsapp && 'whatsapp', pv.correos.length && 'correo'].filter(Boolean);
    return {
      medios,
      opciones: `<fieldset class="pedido-medios"><legend>${sinMensaje ? 'Avisarle al proveedor' : 'Enviar por'}</legend>
          ${sinMensaje ? '<label class="radio"><input type="radio" name="medio" value="ninguno" checked> Sin mensaje</label>' : ''}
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
      ayuda: medio => (medio === 'whatsapp' ? 'WhatsApp no permite adjuntar el PDF desde aquí: después de enviarlo, descárgalo del detalle y adjúntalo en el chat si lo necesitas.'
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

  // ── Pasar una cotización a pedido ── | EN: ── Quotation to order ──
  // Con los precios que cotizó el proveedor (si cambian, quedan marcados) y, si se quiere, un mensaje de confirmación.
  // EN: With the quoted prices and an optional confirmation message.
  async function dialogoPedir(o) {
    const info = await api(`/ordenes/${o.id}/envio`);
    const pv = info.proveedor, m = htmlMensaje(info, { sinMensaje: true });
    const precios = new Map(o.lineas.map(l => [l.producto_id, l.precio]));
    const d = dialogo(`<h2>Pasar a pedido ${codigoHtml(o.codigo)}</h2>
      <p class="muted" style="margin:.2rem 0 .8rem">${esc(pv.nombre)} · escribe los precios que cotizó el proveedor (neto por unidad). El número no cambia.</p>
      <form class="envio-grid wa-escribir" novalidate data-sin-aviso><div class="form-error" role="alert" hidden></div>
        <div class="envio-col"><div class="table-wrap"><table class="pedido-editor-tabla"><thead><tr><th>Producto</th><th class="num">Cantidad</th><th>Precio cotizado</th><th class="num">Subtotal</th></tr></thead>
          <tbody>${o.lineas.map(l => `<tr data-p="${l.producto_id}"><td><strong>${esc(l.producto)}</strong>${l.articulo && l.articulo !== l.producto ? `<small class="muted" style="display:block">${esc(l.articulo)}</small>` : ''}</td>
            <td class="num">${l.cantidad.toLocaleString('es-CO')}${l.unidad ? ` <span class="muted">${esc(l.unidad)}</span>` : ''}</td>
            <td><label class="sr-only" for="pp-${l.producto_id}">Precio cotizado de ${esc(l.producto)}</label><input class="input pd-num" id="pp-${l.producto_id}" data-pre maxlength="12">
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
        const l = o.lineas.find(x => x.producto_id === Number(tr.dataset.p)), p = precios.get(l.producto_id);
        tr.querySelector('[data-sub]').textContent = p > 0 ? moneda(l.cantidad * p) : '—';
        total += p > 0 ? l.cantidad * p : 0;
      });
      $('#pp-total').innerHTML = `<strong>Total del pedido: ${moneda(total)}</strong>${total !== o.total ? ` <span class="muted">(antes ${moneda(o.total)})</span>` : ''}`;
    };
    d.querySelectorAll('tr[data-p]').forEach(tr => ponerNumero(campoNumero(tr.querySelector('[data-pre]')), precios.get(Number(tr.dataset.p))));
    d.querySelector('tbody').addEventListener('input', e => {
      const tr = e.target.closest('tr[data-p]'); if (!tr) return;
      const n = leerNumero(e.target.value); precios.set(Number(tr.dataset.p), Number.isInteger(n) ? n : 0); err.hidden = true; sumar();
    });
    const msj = conectarMensaje(d, info, {
      tipo: () => 'pedido',
      ayuda: medio => (medio === 'ninguno' ? 'Solo cambia el estado a Pedido: no se le envía nada al proveedor.'
        : medio === 'whatsapp' ? 'Se abre el chat con el mensaje de confirmación.' : `El correo sale con el PDF adjunto. Las respuestas llegan a ${info.responder || 'tu correo'}; a ti y a los gerentes les llega una copia oculta.`),
      alPintar: (medio, t) => {
        wa.hidden = medio !== 'whatsapp'; boton.hidden = medio === 'whatsapp'; boton.querySelector('span').textContent = medio === 'correo' ? 'Pasar a pedido y enviar correo' : 'Pasar a pedido';
        if (pv.whatsapp) { wa.href = urlWhatsapp(pv.whatsapp, t.trim()); wa.classList.toggle('disabled', !t.trim()); }
      },
    });
    sumar();
    const cuerpo = () => ({ precios: [...precios].map(([producto_id, precio]) => ({ producto_id, precio })), ...msj.cuerpo() });
    const listo = () => {
      const malo = [...precios].find(([, p]) => !(p > 0));
      if (malo) { err.textContent = 'Escribe el precio cotizado de cada producto'; err.hidden = false; $(`#pp-${malo[0]}`).focus(); return false; }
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
        d.close(true); poner(r); mostrarAviso(r.envio.para ? `${r.codigo} pasó a pedido; confirmación enviada a ${r.envio.para}` : `${r.codigo} pasó a pedido`);
      } catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
    });
    d.querySelector('[data-pre]')?.focus();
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
}
