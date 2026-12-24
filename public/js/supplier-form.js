// Formulario de proveedor: gerente y administrador lo usan completo; el proveedor solo ve su contacto.
// EN: Supplier form: manager and admin use all of it; the supplier only sees its contact data.
import { api } from './api.js';
import { esc, dialogo, mostrarAviso, formatoTel, guardarSoloConCambios, avisoDuplicados, icon } from './ui.js';
import { editorLogo } from './logo-editor.js';
import { selectorCategorias } from './category-picker.js';

// Sin p.id es un proveedor NUEVO (se crea con POST); con id, se edita.
// EN: Without p.id it is a NEW supplier (POST); with an id, it is edited.
export function formularioProveedor({ p = {}, opciones, propio = false, alGuardar }) {
  const nuevo = !propio && !p.id;
  const v = k => esc(p[k] ?? '');
  const opcionesHtml = (items, sel, vacio) => `<option value="">${vacio}</option>${items.map(i => `<option value="${esc(i.valor)}" ${String(i.valor) === String(sel ?? '') ? 'selected' : ''}>${esc(i.texto)}</option>`).join('')}`;
  const mismoNumero = !!p.telefono && p.whatsapp === p.telefono;
  const d = dialogo(`<h2>${propio ? 'Actualizar mis datos de contacto' : nuevo ? 'Nuevo proveedor' : `Editar ${esc(p.nombre)}`}</h2>
    <form class="form-grid" novalidate style="margin-top:1rem">
      <div class="form-error" role="alert" hidden></div>
      <div class="aviso-form" id="v-repetido" role="status" hidden></div>
      ${propio ? `<p class="muted" style="font-size:.9rem">Empresa: <b>${esc(p.nombre)}</b>${p.categoria ? ` · ${esc(p.categoria)}` : ''}. El nombre y el documento los cambia el administrador.</p>
      <div id="v-logo"></div>` : `
      <p class="form-section">Empresa</p>
      <div id="v-logo"></div>
      <div class="field"><label for="v-nom">Nombre</label><input class="input" id="v-nom" maxlength="120" value="${v('nombre')}" required></div>
      <div class="form-2">
        <div class="field"><label for="v-tdoc">Tipo de documento</label><select class="input" id="v-tdoc">${opcionesHtml(opciones.tiposDoc.map(t => ({ valor: t, texto: t })), p.tipo_doc, 'Sin especificar')}</select></div>
        <div class="field"><label for="v-ndoc">Número de documento</label><input class="input" id="v-ndoc" maxlength="30" value="${v('numero_doc')}"></div>
      </div>
      <div class="field" id="v-cats-caja"></div>`}
      <p class="form-section">Ubicación</p>
      <div class="form-2">
        ${propio ? '' : `<div class="field"><label for="v-pais">País</label><input class="input" id="v-pais" maxlength="60" value="${v('pais')}"></div>`}
        <div class="field"><label for="v-ciu">Ciudad</label><input class="input" id="v-ciu" maxlength="80" value="${v('ciudad')}"></div>
        ${propio ? `<div class="field"><label for="v-dir">Dirección</label><input class="input" id="v-dir" maxlength="160" value="${v('direccion')}"></div>` : ''}
      </div>
      ${propio ? '' : `<div class="field"><label for="v-dir">Dirección</label><input class="input" id="v-dir" maxlength="160" value="${v('direccion')}"></div>`}
      <p class="form-section">Contacto</p>
      <div class="form-2">
        <div class="field"><label for="v-tel">Teléfono</label><input class="input" id="v-tel" type="tel" maxlength="18" value="${esc(formatoTel(p.telefono))}" placeholder="+57 300 123 4567">
          <span class="hint">Para llamar. Un fijo lleva el indicativo (601, 602…).</span></div>
        <div class="field" id="v-wa-campo"><label for="v-wa">WhatsApp</label><input class="input" id="v-wa" type="tel" maxlength="18" value="${esc(formatoTel(p.whatsapp))}" placeholder="+57 300 123 4567">
          <label class="check"><input type="checkbox" id="v-mismo" ${mismoNumero ? 'checked' : ''}> Es el mismo número del teléfono</label></div>
      </div>
      <div class="field"><label for="v-mail">Correo electrónico</label><input class="input" id="v-mail" type="email" maxlength="120" value="${v('correo')}" placeholder="nombre@dominio.com"></div>
      <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${nuevo ? 'Crear proveedor' : 'Guardar cambios'}</button></div>
    </form>`, { clase: 'wide' });
  const $ = s => d.querySelector(s), err = $('.form-error');
  // El logo queda pendiente (vista previa) y se sube al guardar, como la foto de Mi perfil.
  // EN: The logo stays pending (preview) and is uploaded on save, like the profile photo.
  let cambios = null;
  const logo = editorLogo($('#v-logo'), { nombre: p.nombre || 'el proveedor', url: p.logo_url, alCambiar: () => { d.marcarCambios(); cambios?.revisar(); } });
  // El WhatsApp se atenúa (no el interruptor que lo controla, que debe seguir legible).
  // EN: WhatsApp is dimmed (not its toggle, which must stay readable).
  const alternar = () => { const mismo = $('#v-mismo').checked; $('#v-wa').disabled = mismo; if (mismo) $('#v-wa').value = $('#v-tel').value; };
  $('#v-tel').addEventListener('input', () => { if ($('#v-mismo').checked) $('#v-wa').value = $('#v-tel').value; });
  $('#v-mismo').addEventListener('change', alternar); alternar();
  // Los números de la empresa no pueden ser de otro proveedor (se avisa al salir del campo).
  // Si el proveedor está marcado «Número repetido», arriba se dice con quién lo comparte; se actualiza mientras se
  // corrige.
  const res = { tel: null, wa: null }, suyos = [p.telefono, p.whatsapp].filter(Boolean);
  const pintarRepetido = () => {
    const caja = $('#v-repetido'), mismo = $('#v-mismo').checked;
    const lineas = [['El teléfono', res.tel], ['El WhatsApp', mismo ? null : res.wa]].filter(([, r]) => r?.proveedores?.length)
      .map(([k, r]) => `<li>${k} <b>${esc(formatoTel(r.numero))}</b> también ${r.proveedores.length > 1 ? 'lo tienen' : 'lo tiene'} ${r.proveedores.map(x => `<b>${esc(x.nombre)}</b> (${esc(x.campo)}${x.activo === false ? ', inactivo' : ''})`).join(', ')}.</li>`);
    if (lineas.length) caja.innerHTML = `<b>${icon('alert')} Número repetido</b><ul>${lineas.join('')}</ul><span>Cada empresa debe tener sus propios números: deja aquí los de ${esc(p.nombre)}.</span>`;
    else caja.innerHTML = `<b>${icon('check')} Listo: los números ya no se repiten.</b> <span>Guarda los cambios para quitar la marca «Número repetido».</span>`;
    caja.classList.toggle('ok', !lineas.length); caja.hidden = false;
  };
  const conBanner = !propio && !!p.numero_repetido;
  const alResultado = k => r => { res[k] = r; if (conBanner) pintarRepetido(); };
  const telRepetido = avisoDuplicados($('#v-tel'), { para: 'proveedor', proveedor: p.id, suyos, alResultado: alResultado('tel') }),
    waRepetido = avisoDuplicados($('#v-wa'), { para: 'proveedor', proveedor: p.id, suyos, alResultado: alResultado('wa') });
  if (conBanner) { telRepetido.revisar(); waRepetido.revisar(); $('#v-mismo').addEventListener('change', () => { waRepetido.revisar(); pintarRepetido(); }); }
  // Categorías con buscador; las inactivas que ya tenía se conservan (no se pueden elegir de nuevo).
  // EN: Categories with search; inactive ones it had are kept (cannot be picked again).
  const cats = propio ? null : selectorCategorias($('#v-cats-caja'), {
    id: 'v-cats', etiqueta: 'Categorías que suministra',
    opciones: [...opciones.categorias, ...(p.categorias || []).filter(c => !opciones.categorias.some(o => o.id === c.id)).map(c => ({ ...c, nombre: `${c.nombre} (inactiva)`, inactiva: true }))],
    elegidas: (p.categorias || []).map(c => c.id), principal: p.categoria_id, enUso: opciones.enUso || {},
    hint: `La de la estrella es la principal.${nuevo ? ' Sus artículos podrán ser de cualquiera de estas categorías.' : ' Las que tienen productos no se pueden quitar.'}` });
  // Datos que se envían; «inicial» dice si cambiaron (si solo cambió el logo no se reenvían).
  // EN: Data to send; «inicial» tells if it changed (logo-only changes are not resent).
  const cuerpo = () => {
    const tel = $('#v-tel').value;
    const envio = { ciudad: $('#v-ciu').value, direccion: $('#v-dir').value, telefono: tel, whatsapp: $('#v-mismo').checked ? tel : $('#v-wa').value, correo: $('#v-mail').value };
    if (!propio) Object.assign(envio, { nombre: $('#v-nom').value, tipo_doc: $('#v-tdoc').value, numero_doc: $('#v-ndoc').value, pais: $('#v-pais').value,
      categorias: cats.valor() });   // La principal va primero. | EN: The main one goes first.
    return envio;
  };
  const inicial = JSON.stringify(cuerpo());
  // «Guardar cambios» deshabilitado mientras no cambie nada. | EN: «Guardar cambios» disabled until something changes.
  if (!nuevo) cambios = guardarSoloConCambios($('form'), { extra: () => !!logo.cambio() });
  $('form').addEventListener('input', () => { err.hidden = true; });
  $('[data-cancel]').onclick = () => d.close();
  $('form').addEventListener('submit', async e => {
    e.preventDefault(); err.hidden = true;
    if (cats && !cats.valor().length) { err.textContent = 'Elige al menos una categoría: búscala en «Categorías que suministra».'; err.hidden = false; cats.foco(); return; }
    if (telRepetido() || (!$('#v-mismo').checked && waRepetido())) { err.textContent = 'Corrige el número marcado en rojo: ya es de otro proveedor.'; err.hidden = false; return; }
    const boton = e.submitter; boton.disabled = true;
    const envio = cuerpo();
    try {
      // Los datos solo se envían si cambiaron (si solo cambió el logo, no queda una edición vacía).
      // EN: Data is only sent if changed (a logo-only change does not log an empty edit).
      let fila = nuevo || JSON.stringify(envio) !== inicial ? await api(propio ? '/mi-proveedor' : nuevo ? '/proveedores' : `/proveedores/${p.id}`, { method: nuevo ? 'POST' : 'PUT', body: envio }) : p;
      let error = null;
      // Los datos ya quedaron: si el logo falla, se avisa sin repetir el guardado.
      // EN: Data is already saved: if the logo fails, warn without saving again.
      if (logo.cambio()) {
        try { fila = { ...fila, logo_url: (await logo.guardar(propio ? '/mi-proveedor/logo' : `/proveedores/${fila.id}/logo`)).logo_url ?? null }; }
        catch (ex) { error = ex.message; }
      }
      d.close(true);
      if (error) mostrarAviso(`${nuevo ? 'Proveedor creado' : 'Datos guardados'}, pero el logo no se pudo guardar: ${error}`, 'error');
      else mostrarAviso(nuevo ? 'Proveedor creado' : 'Datos actualizados');
      alGuardar(fila);
    } catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
  });
  (propio ? $('#v-tel') : $('#v-nom')).focus();
}

