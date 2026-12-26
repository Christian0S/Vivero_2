// Plantillas de mensajes de WhatsApp para escribir a los proveedores. Un permiso por acción: plantillas.ver, .crear,
// .editar y .desactivar. Nada se borra: una plantilla se desactiva y deja de ofrecerse al escribir.
import { api } from '../api.js';
import { filtroEstado } from '../filters.js';
import { esc, norm, conPausa, dialogo, mostrarAviso, botonIcono, fechaDia, guardarSoloConCambios } from '../ui.js';
import { formatoWhatsapp, llenar, fechaHoy, olvidarPlantillas, usaProducto, usaPedido } from '../whatsapp.js';
export const titulo = 'Mensajes de WhatsApp';

export async function mostrar(root, { usuario, vivo }) {
  // Cada botón según su permiso. | EN: Each button by its permission.
  const puede = p => usuario.permisos.includes(p);
  const crear = puede('plantillas.crear'), editar = puede('plantillas.editar'), desactivar = puede('plantillas.desactivar');
  let [datos, info] = await Promise.all([api('/plantillas?todas=1'), api('/catalogo/info').catch(() => ({}))]);
  if (!vivo()) return;
  const { variables, usos, max_texto: maximo } = datos;
  let lista = datos.plantillas;
  const nombreUso = u => usos.find(x => x.clave === u)?.nombre || u;
  // Datos de ejemplo para la vista previa (al escribir de verdad se usan los del proveedor y el producto).
  // EN: Sample data for the preview (real messages use the supplier's and product's data).
  const ejemplo = { proveedor: 'Plantas y Flores S.A.', contacto: 'Gustavo', empresa: info.nombre || 'nuestra empresa', mi_nombre: usuario.nombreCorto || usuario.nombre || '',
    fecha: fechaHoy(), producto: 'Abono orgánico', articulo: 'Abono orgánico x 5 kg',
    productos: '• 10 und · Abono orgánico x 5 kg\n• 4 und · Matera de barro', lugar: 'Calle 10 # 5-20, Bogotá', nota: 'Entregar en la mañana' };
  const st = { q: '' };
  root.innerHTML = `<div class="page-head"><div><h1>Mensajes de WhatsApp</h1>
      <p>Plantillas para escribir a los proveedores. Al usarlas, los datos entre llaves se llenan solos y el mensaje se puede ajustar antes de enviarlo.</p></div>
      ${crear ? '<button class="btn primary" id="nueva" type="button">Nueva plantilla</button>' : ''}</div>
    <div class="toolbar"><input class="input" id="q" type="search" placeholder="Buscar por nombre o por texto del mensaje…" aria-label="Buscar plantillas"><div id="estados"></div></div>
    <div class="pla-lista" id="lista"></div>`;
  const caja = root.querySelector('#lista');
  const fEstado = filtroEstado(root.querySelector('#estados'), { pantalla: 'plantillas', femenino: true, alCambiar: () => repintar() });

  function repintar() {
    fEstado.contar(lista.filter(p => !p.activo).length);
    const q = norm(st.q);
    const filas = lista.filter(p => fEstado.coincide(p.activo) && (!q || norm(`${p.nombre} ${p.texto}`).includes(q)));
    caja.innerHTML = filas.map(p => `<article class="card pla-card ${p.activo ? '' : 'row-off'}" data-id="${p.id}">
        <header><div><h2>${esc(p.nombre)} ${p.activo ? '' : '<span class="badge">Inactiva</span>'}</h2>
          <p class="muted"><span class="badge">${esc(nombreUso(p.uso))}</span>${usaProducto(p.texto, variables) ? ' <span class="badge info" title="Usa datos del producto: se ofrece al escribir desde el Inventario">Desde un producto</span>' : ''}${!usaPedido(p.texto, variables) ? '' : p.uso === 'recibido' ? ' <span class="badge info" title="Usa datos del pedido: se ofrece al registrar una entrega en Recepción de pedidos">Al recibir un pedido</span>'
            : ' <span class="badge info" title="Usa datos del pedido: se ofrece al enviarlo desde Órdenes de compra">Al enviar un pedido</span>'}
</p>
          <small class="muted pla-fecha">Actualizada el ${esc(fechaDia(p.actualizado_en))}</small></div>
          <div class="acts">${editar ? botonIcono('edit', 'Editar', 'data-acc="editar"', `Editar la plantilla ${p.nombre}`) : ''}${
            desactivar ? botonIcono(p.activo ? 'eyeOff' : 'eye', p.activo ? 'Desactivar' : 'Activar', 'data-acc="activo"', `${p.activo ? 'Desactivar' : 'Activar'} la plantilla ${p.nombre}`) : ''}</div></header>
        <div class="wa-burbuja">${formatoWhatsapp(llenar(p.texto, ejemplo))}</div>
      </article>`).join('')
      || `<div class="card empty"><h2>${q ? 'Sin resultados' : fEstado.valor() === 'inactivos' ? 'No hay plantillas inactivas' : 'No hay plantillas'}</h2>${q ? '<p>Prueba con otra búsqueda.</p>' : ''}</div>`;
  }
  const reemplazar = p => { olvidarPlantillas(); lista = lista.some(x => x.id === p.id) ? lista.map(x => (x.id === p.id ? p : x)) : [...lista, p]; repintar(); };

  function formulario(p) {
    const d = dialogo(`<h2>${p ? `Editar «${esc(p.nombre)}»` : 'Nueva plantilla'}</h2>
      <form class="form-grid pla-form" novalidate style="margin-top:1rem"><div class="form-error" role="alert" hidden></div>
        <div class="pla-dos">
          <div class="field"><label for="p-nom">Nombre</label><input class="input" id="p-nom" maxlength="60" value="${esc(p?.nombre || '')}" required></div>
          <div class="field"><label for="p-uso">Para qué sirve</label><select class="input" id="p-uso">
            ${usos.map(u => `<option value="${u.clave}" ${u.clave === (p?.uso || 'saludo') ? 'selected' : ''}>${esc(u.nombre)}</option>`).join('')}</select></div>
        </div>
        <div class="field"><label for="p-tex">Mensaje</label>
          <div class="pla-barra" role="toolbar" aria-label="Insertar datos y formato">
            ${variables.map(v => `<button class="chip" type="button" data-var="${v.clave}" title="${esc(v.descripcion)}">{${v.clave}}</button>`).join('')}
            <span class="pla-sep" aria-hidden="true"></span>
            <button class="chip" type="button" data-fmt="*" title="Negrita: *así*"><strong>N</strong></button><button class="chip" type="button" data-fmt="_" title="Cursiva: _así_"><em>C</em></button>
          </div>
          <textarea class="input" id="p-tex" rows="7" maxlength="${maximo}" required>${esc(p?.texto || '')}</textarea>
          <small class="hint" id="p-cuenta"></small><p class="notice warn" id="p-malas" hidden></p>
          <small class="hint">Los datos entre llaves se llenan solos al escribir. <code>{producto}</code> y <code>{articulo}</code> solo existen al escribir desde un producto del Inventario; <code>{productos}</code>, <code>{lugar}</code> y <code>{nota}</code>, al enviar un pedido.</small></div>
        <div class="wa-previa"><span class="wa-previa-tit">Vista previa (con un proveedor de ejemplo)</span><div class="wa-burbuja" id="p-previa"></div></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${p ? 'Guardar cambios' : 'Crear plantilla'}</button></div>
      </form>`, { clase: 'wide' });
    const $ = s => d.querySelector(s), err = $('.form-error'), tex = $('#p-tex');
    const malas = () => [...new Set([...tex.value.matchAll(/\{([^{}]*)\}/g)].map(m => m[1]))].filter(v => !variables.some(x => x.clave === v));
    const pintar = () => {
      $('#p-previa').innerHTML = tex.value.trim() ? formatoWhatsapp(llenar(tex.value, ejemplo)) : '<span class="muted">Escribe el mensaje…</span>';
      $('#p-cuenta').textContent = `${tex.value.length.toLocaleString('es-CO')} de ${maximo.toLocaleString('es-CO')} caracteres`;
      const m = malas(); $('#p-malas').hidden = !m.length;
      $('#p-malas').textContent = m.length ? `Estos datos no existen: ${m.map(v => `{${v}}`).join(', ')}. Usa los botones de arriba para insertarlos.` : '';
    };
    // Inserta en el cursor (o envuelve la selección con el formato) y avisa del cambio como si se escribiera.
    // EN: Inserts at the caret (or wraps the selection) and fires a change as if typed.
    const insertar = (antes, despues = '') => {
      const [a, b] = [tex.selectionStart, tex.selectionEnd], sel = tex.value.slice(a, b);
      tex.setRangeText(antes + sel + despues, a, b, 'end');
      if (!sel && despues) tex.setSelectionRange(a + antes.length, a + antes.length);
      tex.focus(); tex.dispatchEvent(new Event('input', { bubbles: true }));
    };
    $('.pla-barra').addEventListener('click', e => {
      const v = e.target.closest('[data-var]'), f = e.target.closest('[data-fmt]');
      if (v) insertar(`{${v.dataset.var}}`); else if (f) insertar(f.dataset.fmt, f.dataset.fmt);
    });
    tex.addEventListener('input', pintar);
    $('form').addEventListener('input', () => { err.hidden = true; });
    $('[data-cancel]').onclick = () => d.close();
    if (p) guardarSoloConCambios($('form'));
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      if (malas().length) { err.textContent = $('#p-malas').textContent; err.hidden = false; tex.focus(); return; }
      const cuerpo = { nombre: $('#p-nom').value, uso: $('#p-uso').value, texto: tex.value };
      const boton = e.submitter || $('[type=submit]'); boton.disabled = true;
      try {
        const r = await api(p ? `/plantillas/${p.id}` : '/plantillas', { method: p ? 'PUT' : 'POST', body: cuerpo });
        d.close(true); reemplazar(r); mostrarAviso(p ? 'Plantilla guardada' : 'Plantilla creada');
        if (!p && fEstado.valor() === 'inactivos') fEstado.poner('activos');
      } catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
    });
    pintar();
    $('#p-nom').focus();
  }

  caja.addEventListener('click', async e => {
    const b = e.target.closest('[data-acc]'); if (!b) return;
    const p = lista.find(x => x.id === Number(b.closest('[data-id]').dataset.id));
    if (b.dataset.acc === 'editar') return formulario(p);
    try { reemplazar(await api(`/plantillas/${p.id}`, { method: 'PUT', body: { activo: !p.activo } })); mostrarAviso(p.activo ? `«${p.nombre}» quedó inactiva: ya no se ofrece al escribir` : `«${p.nombre}» quedó activa`); }
    catch (ex) { mostrarAviso(ex.message, 'error'); }
  });
  if (crear) root.querySelector('#nueva').onclick = () => formulario(null);
  root.querySelector('#q').addEventListener('input', conPausa(e => { st.q = e.target.value; repintar(); }));
  repintar();
}
