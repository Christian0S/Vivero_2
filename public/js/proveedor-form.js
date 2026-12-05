// Formulario de proveedor, compartido: el gerente y el administrador lo usan completo; el propio proveedor solo ve su contacto.
import { api } from './api.js';
import { esc, dialogo, toast, fmtTel, guardarSoloConCambios, avisoDuplicados } from './ui.js';
import { editorLogo } from './logo-editor.js';

// Sin p.id es un proveedor NUEVO (se crea con POST); con id, se edita.
export function formularioProveedor({ p = {}, opciones, propio = false, alGuardar }) {
  const nuevo = !propio && !p.id;
  const v = k => esc(p[k] ?? '');
  const opts = (items, sel, vacio) => `<option value="">${vacio}</option>${items.map(i => `<option value="${esc(i.valor)}" ${String(i.valor) === String(sel ?? '') ? 'selected' : ''}>${esc(i.texto)}</option>`).join('')}`;
  const mismoNumero = !!p.telefono && p.whatsapp === p.telefono;
  const d = dialogo(`<h2>${propio ? 'Actualizar mis datos de contacto' : nuevo ? 'Nuevo proveedor' : `Editar ${esc(p.nombre)}`}</h2>
    <form class="form-grid" novalidate style="margin-top:1rem">
      <div class="form-error" role="alert" hidden></div>
      ${propio ? `<p class="muted" style="font-size:.9rem">Empresa: <b>${esc(p.nombre)}</b>${p.categoria ? ` · ${esc(p.categoria)}` : ''}. El nombre, el documento y la categoría los cambia el administrador.</p>
      <div id="v-logo"></div>` : `
      <p class="form-section">Empresa</p>
      <div id="v-logo"></div>
      <div class="field"><label for="v-nom">Nombre</label><input class="input" id="v-nom" maxlength="120" value="${v('nombre')}" required></div>
      <div class="form-2">
        <div class="field"><label for="v-tdoc">Tipo de documento</label><select class="input" id="v-tdoc">${opts(opciones.tiposDoc.map(t => ({ valor: t, texto: t })), p.tipo_doc, 'Sin especificar')}</select></div>
        <div class="field"><label for="v-ndoc">Número de documento</label><input class="input" id="v-ndoc" maxlength="30" value="${v('numero_doc')}"></div>
      </div>
      <fieldset class="field"><legend>Categorías que suministra <span class="muted">(una o varias)</span></legend>
        <div class="check-lista">${[...opciones.categorias, ...(p.categorias || []).filter(c => !opciones.categorias.some(o => o.id === c.id)).map(c => ({ ...c, nombre: `${c.nombre} (inactiva)` }))]
          .map(c => `<label class="check"><input type="checkbox" name="v-cats" value="${c.id}" ${(p.categorias || []).some(x => x.id === c.id) ? 'checked' : ''}> ${esc(c.nombre)}</label>`).join('')}</div>
        <span class="hint">${nuevo ? 'Sus artículos podrán ser de cualquiera de estas categorías.' : 'No se puede quitar una categoría de la que el proveedor tenga productos.'}</span></fieldset>`}
      <p class="form-section">Ubicación</p>
      <div class="form-2">
        ${propio ? '' : `<div class="field"><label for="v-pais">País</label><input class="input" id="v-pais" maxlength="60" value="${v('pais')}"></div>`}
        <div class="field"><label for="v-ciu">Ciudad</label><input class="input" id="v-ciu" maxlength="80" value="${v('ciudad')}"></div>
        ${propio ? `<div class="field"><label for="v-dir">Dirección</label><input class="input" id="v-dir" maxlength="160" value="${v('direccion')}"></div>` : ''}
      </div>
      ${propio ? '' : `<div class="field"><label for="v-dir">Dirección</label><input class="input" id="v-dir" maxlength="160" value="${v('direccion')}"></div>`}
      <p class="form-section">Contacto</p>
      <div class="form-2">
        <div class="field"><label for="v-tel">Teléfono</label><input class="input" id="v-tel" type="tel" maxlength="24" value="${esc(fmtTel(p.telefono))}" placeholder="+57 300 123 4567">
          <span class="hint">Para llamar. Un fijo lleva el indicativo (601, 602…).</span></div>
        <div class="field" id="v-wa-campo"><label for="v-wa">WhatsApp</label><input class="input" id="v-wa" type="tel" maxlength="24" value="${esc(fmtTel(p.whatsapp))}" placeholder="+57 300 123 4567">
          <label class="check"><input type="checkbox" id="v-mismo" ${mismoNumero ? 'checked' : ''}> Es el mismo número del teléfono</label></div>
      </div>
      <div class="field"><label for="v-mail">Correo electrónico</label><input class="input" id="v-mail" type="email" maxlength="120" value="${v('correo')}" placeholder="nombre@dominio.com"></div>
      <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${nuevo ? 'Crear proveedor' : 'Guardar cambios'}</button></div>
    </form>`, { clase: 'wide' });
  const $ = s => d.querySelector(s), err = $('.form-error');
  // 5B.2: el logo queda pendiente (vista previa) y se sube con «Guardar cambios» / «Crear proveedor», como la foto de Mi perfil
  let cambios = null;
  const logo = editorLogo($('#v-logo'), { nombre: p.nombre || 'el proveedor', url: p.logo_url, alCambiar: () => { d.marcarCambios(); cambios?.revisar(); } });
  // el WhatsApp se atenúa (no el interruptor que lo controla, que debe seguir legible)
  const alternar = () => { const mismo = $('#v-mismo').checked; $('#v-wa').disabled = mismo; if (mismo) $('#v-wa').value = $('#v-tel').value; };
  $('#v-tel').addEventListener('input', () => { if ($('#v-mismo').checked) $('#v-wa').value = $('#v-tel').value; });
  $('#v-mismo').addEventListener('change', alternar); alternar();
  // 5B: los números de la empresa no pueden ser de otro proveedor (se avisa al salir del campo)
  const telRepetido = avisoDuplicados($('#v-tel'), { para: 'proveedor', proveedor: p.id }), waRepetido = avisoDuplicados($('#v-wa'), { para: 'proveedor', proveedor: p.id });
  // Datos que se envían; «inicial» sirve para saber si cambiaron (si solo cambió el logo no se reenvían)
  const cuerpo = () => {
    const tel = $('#v-tel').value;
    const body = { ciudad: $('#v-ciu').value, direccion: $('#v-dir').value, telefono: tel, whatsapp: $('#v-mismo').checked ? tel : $('#v-wa').value, correo: $('#v-mail').value };
    if (!propio) Object.assign(body, { nombre: $('#v-nom').value, tipo_doc: $('#v-tdoc').value, numero_doc: $('#v-ndoc').value, pais: $('#v-pais').value,
      categorias: [...d.querySelectorAll('input[name=v-cats]:checked')].map(i => Number(i.value)).sort((a, b) => (b === p.categoria_id) - (a === p.categoria_id)) });   // la principal sigue primero
    return body;
  };
  const inicial = JSON.stringify(cuerpo());
  if (!nuevo) cambios = guardarSoloConCambios($('form'), { extra: () => !!logo.cambio() });   // «Guardar cambios» deshabilitado mientras no cambie nada
  $('form').addEventListener('input', () => { err.hidden = true; });
  $('[data-cancel]').onclick = () => d.close();
  $('form').addEventListener('submit', async e => {
    e.preventDefault(); err.hidden = true;
    if (telRepetido() || (!$('#v-mismo').checked && waRepetido())) { err.textContent = 'Corrige el número marcado en rojo: ya es de otro proveedor.'; err.hidden = false; return; }
    const btn = e.submitter; btn.disabled = true;
    const body = cuerpo();
    try {
      // Los datos solo se envían si cambiaron (si solo cambió el logo, no se registra una edición vacía)
      let fila = nuevo || JSON.stringify(body) !== inicial ? await api(propio ? '/mi-proveedor' : nuevo ? '/proveedores' : `/proveedores/${p.id}`, { method: nuevo ? 'POST' : 'PUT', body }) : p;
      let error = null;
      if (logo.cambio()) {   // los datos ya quedaron: si el logo falla, se avisa sin repetir el guardado
        try { fila = { ...fila, logo_url: (await logo.guardar(propio ? '/mi-proveedor/logo' : `/proveedores/${fila.id}/logo`)).logo_url ?? null }; }
        catch (ex) { error = ex.message; }
      }
      d.close(true);
      if (error) toast(`${nuevo ? 'Proveedor creado' : 'Datos guardados'}, pero el logo no se pudo guardar: ${error}`, 'error');
      else toast(nuevo ? 'Proveedor creado' : 'Datos actualizados');
      alGuardar(fila);
    } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; }
  });
  (propio ? $('#v-tel') : $('#v-nom')).focus();
}

