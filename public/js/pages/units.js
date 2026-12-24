// Unidades de medida: la lista que eligen los proveedores en su catálogo (Unidad, Docena, Bulto…). Es una tabla
// paramétrica: sus registros se crean y se editan; no se desactivan ni se borran. Al editar una, todos los artículos
// que la usan la muestran corregida. Permisos: unidades.ver, unidades.crear y unidades.editar.
// EN: Units of measure: parametric list used in supplier catalogs. Created and edited only.
import { api } from '../api.js';
import { esc, norm, conPausa, dialogo, mostrarAviso, botonIcono, fechaDia, guardarSoloConCambios, plural } from '../ui.js';
export const titulo = 'Unidades de medida';

export async function mostrar(root, { usuario, vivo }) {
  const puede = p => usuario.permisos.includes(p);
  const crear = puede('unidades.crear'), editar = puede('unidades.editar');
  let lista = await api('/unidades');
  if (!vivo()) return;
  let q = '';
  root.innerHTML = `<div class="page-head"><div><h1>Unidades de medida</h1>
      <p>Las unidades en que los proveedores venden sus artículos y con que se miden las características. Se crean y se editan; no se borran, porque se usan.</p></div>
      ${crear ? '<button class="btn primary" id="nueva" type="button">Nueva unidad</button>' : ''}</div>
    <div class="toolbar"><input class="input" id="q" type="search" placeholder="Buscar por nombre o abreviatura…" aria-label="Buscar unidades"></div>
    <div class="card"><div class="table-wrap"><table><thead><tr><th>Unidad</th><th>Abreviatura</th><th class="num">Artículos que la usan</th><th class="num">Características</th><th>Actualizada</th>
      <th class="acciones">${editar ? 'Acciones' : ''}</th></tr></thead><tbody id="filas"></tbody></table></div></div>`;
  const cuerpo = root.querySelector('#filas');

  const repintar = () => {
    const t = norm(q), filas = lista.filter(u => !t || norm(`${u.nombre} ${u.abreviatura}`).includes(t));
    cuerpo.innerHTML = filas.map(u => `<tr data-id="${u.id}"><td><strong>${esc(u.nombre)}</strong></td><td><code>${esc(u.abreviatura)}</code></td>
        <td class="num">${u.articulos.toLocaleString('es-CO')}</td><td class="num">${u.caracteristicas.toLocaleString('es-CO')}</td><td>${esc(fechaDia(u.actualizado_en))}</td>
        <td class="acciones">${editar ? botonIcono('edit', 'Editar', 'data-editar', `Editar la unidad ${u.nombre}`) : ''}</td></tr>`).join('')
      || `<tr><td colspan="6" class="muted">${t ? 'Sin resultados: prueba con otra búsqueda.' : 'Aún no hay unidades.'}</td></tr>`;
  };
  const reemplazar = u => { lista = lista.some(x => x.id === u.id) ? lista.map(x => (x.id === u.id ? u : x)) : [...lista, u]; repintar(); };

  function formulario(u) {
    const d = dialogo(`<h2>${u ? `Editar «${esc(u.nombre)}»` : 'Nueva unidad de medida'}</h2>
      ${u && (u.articulos || u.caracteristicas) ? `<p class="notice" style="margin-top:.8rem">La usan ${[u.articulos && plural(u.articulos, 'artículo', 'artículos'), u.caracteristicas && plural(u.caracteristicas, 'característica', 'características')].filter(Boolean).join(' y ')}: el cambio se verá en todos.</p>` : ''}
      <form class="form-grid" novalidate style="margin-top:1rem"><div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="u-nom">Nombre</label><input class="input" id="u-nom" maxlength="30" value="${esc(u?.nombre || '')}" placeholder="Bulto" required>
          <span class="field-error" data-err="nombre" hidden></span></div>
        <div class="field"><label for="u-abr">Abreviatura</label><input class="input" id="u-abr" maxlength="8" value="${esc(u?.abreviatura || '')}" placeholder="bto" required>
          <span class="hint">Corta, sin espacios: se usará en los pedidos (ej. und, kg, L).</span><span class="field-error" data-err="abreviatura" hidden></span></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${u ? 'Guardar cambios' : 'Crear unidad'}</button></div>
      </form>`);
    const $ = s => d.querySelector(s), err = $('.form-error');
    const limpiar = () => { err.hidden = true; d.querySelectorAll('[data-err]').forEach(x => { x.hidden = true; }); };
    $('form').addEventListener('input', limpiar);
    $('[data-cancel]').onclick = () => d.close();
    if (u) guardarSoloConCambios($('form'));
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); limpiar();
      const boton = e.submitter || $('[type=submit]'); boton.disabled = true;
      try {
        const r = await api(u ? `/unidades/${u.id}` : '/unidades', { method: u ? 'PUT' : 'POST', body: { nombre: $('#u-nom').value, abreviatura: $('#u-abr').value } });
        d.close(true); reemplazar(r); mostrarAviso(u ? 'Unidad guardada' : `Unidad «${r.nombre}» creada`);
      } catch (ex) {
        const caja = ex.datos?.campo && d.querySelector(`[data-err="${ex.datos.campo}"]`);
        if (caja) { caja.textContent = ex.message; caja.hidden = false; $(ex.datos.campo === 'nombre' ? '#u-nom' : '#u-abr').focus(); }
        else { err.textContent = ex.message; err.hidden = false; }
        boton.disabled = false;
      }
    });
    $('#u-nom').focus();
  }

  cuerpo.addEventListener('click', e => {
    const b = e.target.closest('[data-editar]'); if (!b) return;
    formulario(lista.find(x => x.id === Number(b.closest('[data-id]').dataset.id)));
  });
  if (crear) root.querySelector('#nueva').onclick = () => formulario(null);
  root.querySelector('#q').addEventListener('input', conPausa(e => { q = e.target.value; repintar(); }));
  repintar();
}
