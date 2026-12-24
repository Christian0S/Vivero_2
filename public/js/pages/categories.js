// Categorías y sus características. Un permiso por acción: categorias.ver, .crear, .editar y .desactivar.
// Nada se borra: categorías y características se desactivan.
import { api } from '../api.js';
import { filtroEstado } from '../filters.js';
import { esc, img, dialogo, mostrarAviso, marcarImagenesCargadas, botonIcono, guardarSoloConCambios, plural } from '../ui.js';
import { editorLogo } from '../logo-editor.js';
export const titulo = 'Categorías';

const TIPOS = { texto: 'Texto libre', numero: 'Número', opciones: 'Lista de opciones', si_no: 'Sí / No' };

export async function mostrar(root, { usuario, vivo }) {
  // Cada botón según su permiso. | EN: Each button by its permission.
  const puede = p => usuario.permisos.includes(p);
  const crear = puede('categorias.crear'), editar = puede('categorias.editar'), desactivar = puede('categorias.desactivar');
  // Unidades de medida para las características numéricas (se eligen de la tabla).
  // EN: Units of measure for numeric features (picked from the table).
  const [cats0, unidades] = await Promise.all([api('/categorias?todas=1'), crear || editar ? api('/categorias/unidades') : []]);
  let cats = cats0;
  if (!vivo()) return;
  root.innerHTML = `<div class="page-head"><div><h1>Categorías</h1><p>Organiza el inventario y define qué datos lleva cada tipo de producto (altura, luz, material…).</p></div>
      ${crear ? '<button class="btn primary" id="nueva" type="button">Nueva categoría</button>' : ''}</div>
    <div class="toolbar"><div id="estados"></div></div>
    <div class="cat-lista" id="lista"></div>`;
  const lista = root.querySelector('#lista');
  // Activas / Inactivas / Todas, como en las demás pantallas. | EN: Active / Inactive / All, as on other screens.
  const fEstado = filtroEstado(root.querySelector('#estados'), { pantalla: 'categorias', femenino: true, alCambiar: () => repintar() });

  const chipCar = (k) => `<li class="${k.activo ? '' : 'off'}"><div><strong>${esc(k.nombre)}</strong>${k.unidad ? ` <span class="muted">(${esc(k.unidad)})</span>` : ''}
      <small>${TIPOS[k.tipo]}${k.tipo === 'opciones' ? `: ${esc(k.opciones.join(', '))}` : ''}${k.publico ? '' : ' · interna'}${k.activo ? '' : ' · inactiva'}${k.usos ? ` · en ${plural(k.usos, 'producto', 'productos')}` : ''}</small></div>
      ${editar ? botonIcono('edit', 'Editar característica', `data-car="${k.id}"`, `Editar la característica ${k.nombre}`) : ''}</li>`;
  function repintar() {
    fEstado.contar(cats.filter(c => !c.activo).length);
    lista.innerHTML = cats.filter(c => fEstado.coincide(c.activo)).map(c => `<article class="card cat-card ${c.activo ? '' : 'row-off'}" data-id="${c.id}">
        <header>${img(c.imagen_url || '', '')}<div><h2>${esc(c.nombre)} ${c.activo ? '' : '<span class="badge">Inactiva</span>'}</h2>
          <p class="muted">${esc(c.descripcion || 'Sin descripción')}</p>
          <p class="cat-cuentas">${plural(c.productos, 'producto activo', 'productos activos')} · ${plural(c.proveedores, 'proveedor activo', 'proveedores activos')}</p></div>
          <div class="acts">${editar ? botonIcono('edit', 'Editar categoría', 'data-acc="editar"', `Editar la categoría ${c.nombre}`) : ''}${
            desactivar ? botonIcono(c.activo ? 'eyeOff' : 'eye', c.activo ? 'Desactivar' : 'Activar', 'data-acc="activo"', `${c.activo ? 'Desactivar' : 'Activar'} ${c.nombre}`) : ''}</div></header>
        <div class="cat-cars"><div class="cat-cars-head"><strong>Características</strong>${editar ? '<button class="btn sm" type="button" data-acc="car">Agregar característica</button>' : ''}</div>
          ${c.caracteristicas.length ? `<ul>${c.caracteristicas.map(chipCar).join('')}</ul>` : '<p class="muted">Aún no tiene características.</p>'}</div>
      </article>`).join('') || `<div class="card empty"><h2>${fEstado.valor() === 'inactivos' ? 'No hay categorías inactivas' : 'No hay categorías'}</h2></div>`;
    marcarImagenesCargadas(lista);
  }
  const reemplazar = c => { cats = cats.some(x => x.id === c.id) ? cats.map(x => (x.id === c.id ? c : x)) : [...cats, c].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')); repintar(); };

  // ── Categoría: crear o editar ── | EN: ── Category: create or edit ──
  function formCategoria(c) {
    const d = dialogo(`<h2>${c ? `Editar ${esc(c.nombre)}` : 'Nueva categoría'}</h2>
      <form class="form-grid" novalidate style="margin-top:1rem"><div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="c-nom">Nombre</label><input class="input" id="c-nom" maxlength="40" value="${esc(c?.nombre || '')}" required></div>
        <div class="field"><span class="field-label">Imagen</span><div id="c-img"></div></div>
        <div class="field"><label for="c-des">Descripción <span class="muted">(opcional)</span></label><textarea class="input" id="c-des" maxlength="300">${esc(c?.descripcion || '')}</textarea></div>
        ${c ? '' : '<p class="hint">Después de crearla, agrega sus características y un proveedor de esta categoría para poder cargar sus productos.</p>'}
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${c ? 'Guardar cambios' : 'Crear categoría'}</button></div>
      </form>`);
    const $ = s => d.querySelector(s), err = $('.form-error');
    $('[data-cancel]').onclick = () => d.close();
    $('form').addEventListener('input', () => { err.hidden = true; });
    // La imagen queda pendiente (vista previa) y se sube con «Guardar cambios» / «Crear categoría».
    // EN: The image stays pending (preview) and uploads on «Guardar cambios» / «Crear categoría».
    let cambios = null;
    const imagen = editorLogo($('#c-img'), { nombre: c?.nombre || 'la categoría nueva', forma: 'ancha', proporcion: '4 / 3', lado: 1200,
      url: c?.imagen_propia ? c.imagen_url : null, base: c ? c.imagen_base : '/img/genericas/categoria.svg',
      ayuda: 'Se ve en el catálogo y en los productos que aún no tienen foto. JPG, PNG o WebP; mejor horizontal. Sin imagen propia se usa la de instalación o una genérica.',
      urlDe: r => (r.imagen_propia ? r.imagen_url : null), alCambiar: () => { d.marcarCambios(); cambios?.revisar(); } });
    // «Guardar cambios» deshabilitado mientras no cambie nada.
    // EN: «Guardar cambios» disabled until something changes.
    if (c) cambios = guardarSoloConCambios($('form'), { extra: () => !!imagen.cambio() });
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); const boton = e.submitter; boton.disabled = true;
      try {
        const cuerpo = { nombre: $('#c-nom').value, descripcion: $('#c-des').value };
        let r = !c || cuerpo.nombre !== c.nombre || cuerpo.descripcion !== (c.descripcion || '')
          ? await api(c ? `/categorias/${c.id}` : '/categorias', { method: c ? 'PUT' : 'POST', body: cuerpo }) : c;
        let error = null;
        // Los datos ya quedaron: si la imagen falla, se avisa sin repetir el guardado.
        // EN: Data is already saved: if the image fails, warn without saving again.
        if (imagen.cambio()) {
          try { r = await imagen.guardar(`/categorias/${r.id}/imagen`); } catch (ex) { error = ex.message; }
        }
        d.close(true); reemplazar(r);
        if (error) mostrarAviso(`${c ? 'Categoría actualizada' : 'Categoría creada'}, pero la imagen no se pudo guardar: ${error}`, 'error');
        else mostrarAviso(c ? 'Categoría actualizada' : 'Categoría creada');
      } catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
    });
    $('#c-nom').focus();
  }

  // ── Característica: crear o editar ── | EN: ── Feature: create or edit ──
  function formCaracteristica(c, k) {
    const usada = k?.usos > 0;
    const d = dialogo(`<h2>${k ? `Editar «${esc(k.nombre)}»` : `Nueva característica de ${esc(c.nombre)}`}</h2>
      <form class="form-grid" novalidate style="margin-top:1rem"><div class="form-error" role="alert" hidden></div>
        <div class="form-2">
          <div class="field"><label for="k-nom">Nombre</label><input class="input" id="k-nom" maxlength="60" value="${esc(k?.nombre || '')}" placeholder="Ej. Altura" required></div>
          <div class="field"><label for="k-tipo">Tipo de dato</label><select class="input" id="k-tipo" ${usada ? 'disabled' : ''}>${Object.entries(TIPOS).map(([v, t]) => `<option value="${v}" ${v === (k?.tipo || 'texto') ? 'selected' : ''}>${t}</option>`).join('')}</select>
            ${usada ? '<span class="hint">No se cambia: ya hay productos con valor.</span>' : ''}</div>
        </div>
        <div class="field" id="k-uni-campo"><label for="k-uni">Unidad <span class="muted">(opcional)</span></label><select class="input" id="k-uni">
          <option value="">Sin unidad</option>${unidades.map(u => `<option value="${u.id}" ${u.id === k?.unidad_id ? 'selected' : ''}>${esc(u.nombre)} (${esc(u.abreviatura)})</option>`).join('')}</select>
          <span class="hint">Se agregan en Unidades de medida.</span></div>
        <div class="field" id="k-ops-campo"><label for="k-ops">Opciones <span class="muted">(una por línea, de 2 a 20)</span></label><textarea class="input" id="k-ops" rows="4">${esc((k?.opciones || []).join('\n'))}</textarea></div>
        <label class="check"><input type="checkbox" id="k-pub" ${k?.publico === false ? '' : 'checked'}> Mostrar en el catálogo público</label>
        ${k ? `<label class="check"><input type="checkbox" id="k-act" ${k.activo ? 'checked' : ''}> Activa (si la desactivas deja de pedirse y de mostrarse; los valores se conservan)</label>` : ''}
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${k ? 'Guardar cambios' : 'Agregar'}</button></div>
      </form>`);
    const $ = s => d.querySelector(s), err = $('.form-error');
    const alternar = () => { const t = $('#k-tipo').value; $('#k-ops-campo').hidden = t !== 'opciones'; $('#k-uni-campo').hidden = t !== 'numero'; };
    $('#k-tipo').addEventListener('change', alternar); alternar();
    if (k) guardarSoloConCambios($('form'));
    $('[data-cancel]').onclick = () => d.close();
    $('form').addEventListener('input', () => { err.hidden = true; });
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); const boton = e.submitter; boton.disabled = true;
      const tipo = $('#k-tipo').value;
      const cuerpo = { nombre: $('#k-nom').value, publico: $('#k-pub').checked, unidad_id: tipo === 'numero' ? Number($('#k-uni').value) || null : null };
      if (!usada) cuerpo.tipo = tipo;
      if (tipo === 'opciones') cuerpo.opciones = $('#k-ops').value.split('\n').map(s => s.trim()).filter(Boolean);
      if (k) cuerpo.activo = $('#k-act').checked;
      try {
        const r = await api(k ? `/categorias/caracteristicas/${k.id}` : `/categorias/${c.id}/caracteristicas`, { method: k ? 'PUT' : 'POST', body: cuerpo });
        d.close(); mostrarAviso(k ? 'Característica actualizada' : 'Característica agregada'); reemplazar(r);
      } catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
    });
    $('#k-nom').focus();
  }

  lista.addEventListener('click', async e => {
    const tarjeta = e.target.closest('[data-id]'); if (!tarjeta) return;
    const c = cats.find(x => x.id === Number(tarjeta.dataset.id));
    const car = e.target.closest('[data-car]');
    if (car) return formCaracteristica(c, c.caracteristicas.find(k => k.id === Number(car.dataset.car)));
    const b = e.target.closest('[data-acc]'); if (!b) return;
    if (b.dataset.acc === 'editar') return formCategoria(c);
    if (b.dataset.acc === 'car') return formCaracteristica(c);
    if (b.dataset.acc === 'activo') {
      try { reemplazar(await api(`/categorias/${c.id}`, { method: 'PUT', body: { activo: !c.activo } })); mostrarAviso(c.activo ? 'Categoría desactivada' : 'Categoría activada'); }
      catch (ex) { mostrarAviso(ex.message, 'error'); }
    }
  });
  if (crear) root.querySelector('#nueva').onclick = () => formCategoria();
  repintar();
}
