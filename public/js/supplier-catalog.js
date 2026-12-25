// Catálogo de un proveedor (lo que ofrece), aparte del Inventario de la empresa compradora.
// Lo usan «Mis artículos» (el proveedor, base '/mi-catalogo') y la ficha del proveedor (el personal interno,
// base '/proveedores/ID/articulos').
//   listaArticulos(caja, opciones): buscador, filtro de estado, tabla y acciones
//   formularioArticulo(...): crear o editar un artículo (categoría de la lista del sistema, unidad de medida,
//     precio por unidad tal cual)
//   historialPrecios(...): cada cambio de precio (antes, después, quién y cuándo)
import { api } from './api.js';
import { esc, dialogo, mostrarAviso, confirmar, norm, conPausa, botonIcono, fechaHora, guardarSoloConCambios } from './ui.js';
import { filtroEstado } from './filters.js';
import { selectorCategorias } from './category-picker.js';
import { editorLogo } from './logo-editor.js';

// Precio tal cual lo escribió el proveedor (con centavos solo si los tiene).
// EN: Price exactly as the supplier typed it (cents only if present).
export const pesos = n => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n || 0);
const porUnidad = a => `${pesos(a.precio)} <small class="muted">/ ${esc(String(a.unidad).toLowerCase())}</small>`;

// opciones: { categorias, unidades: [{ id, nombre }], misCategorias }; propio: lo usa el proveedor (textos en «tú»).
// EN: opciones: { categorias, unidades: [{ id, nombre }], misCategorias }; propio: used by the supplier («tú» wording).
function formularioArticulo({ a = null, base, opciones, propio, alGuardar }) {
  const nuevo = !a, v = k => esc(a?.[k] ?? '');
  const d = dialogo(`<h2>${nuevo ? 'Nuevo artículo' : `Editar ${esc(a.nombre)}`}</h2>
    <form class="form-grid" novalidate style="margin-top:1rem">
      <div class="form-error" role="alert" hidden></div>
      <div id="a-foto"></div>
      <div class="field"><label for="a-nom">Nombre</label><input class="input" id="a-nom" maxlength="120" value="${v('nombre')}" placeholder="Ej.: Bulto de compost x 40 kg" required></div>
      <div class="field" id="a-cat-caja"></div>
      <div class="form-2">
        <div class="field"><label for="a-uni">Unidad</label><select class="input" id="a-uni">${opciones.unidades
          .map(u => `<option value="${u.id}" ${u.id === a?.unidad_id ? 'selected' : ''}>${esc(u.nombre)}</option>`).join('')}</select>
          <span class="hint">Cómo lo vende${propio ? 's' : ''}: por unidad, docena, bulto…</span></div>
        <div class="field"><label for="a-pre">Precio por unidad</label><input class="input" id="a-pre" type="number" inputmode="decimal" min="0.01" step="0.01" value="${v('precio')}" placeholder="25000">
          <span class="hint">${propio ? 'El precio al que lo vendes, tal cual.' : 'El precio del proveedor, tal cual.'} Sin IVA ni ganancias agregadas.</span></div>
      </div>
      <div class="field"><label for="a-des">Descripción <span class="muted">(opcional)</span></label><textarea class="input" id="a-des" rows="2" maxlength="500" placeholder="Tamaño, presentación, variedad…">${v('descripcion')}</textarea></div>
      ${nuevo ? '' : `<label class="check"><input type="checkbox" id="a-act" ${a.activo ? 'checked' : ''}> Activo (${propio ? 'lo sigo ofreciendo' : 'el proveedor lo sigue ofreciendo'})</label>`}
      <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${nuevo ? 'Agregar artículo' : 'Guardar cambios'}</button></div>
    </form>`, { clase: 'wide' });
  const $ = s => d.querySelector(s), err = $('.form-error');
  let cambios = null;
  const foto = editorLogo($('#a-foto'), { nombre: a?.nombre || 'Artículo', url: a?.imagen_url || null, forma: 'ancha', proporcion: '4 / 3', lado: 900,
    ayuda: 'Foto del artículo (opcional). PNG, JPG o WebP.', urlDe: r => r.imagen_url ?? null, alCambiar: () => { d.marcarCambios(); cambios?.revisar(); } });
  const deEmpresa = id => opciones.misCategorias.includes(id);
  // El proveedor solo ve las de su empresa (y la que el artículo ya tenía); las demás las pide aparte.
  // EN: The supplier only sees its company's categories (plus the item's current one); others are requested.
  const lista = propio ? opciones.categorias.filter(c => deEmpresa(c.id) || c.id === a?.categoria_id) : opciones.categorias;
  const cats = selectorCategorias($('#a-cat-caja'), { id: 'a-cat', etiqueta: 'Categoría', unica: true, opciones: lista,
    elegidas: a ? [a.categoria_id] : [], principal: a?.categoria_id,
    hint: propio ? 'Solo las categorías de tu empresa. Si necesitas otra, pídela con «Pedir otra categoría».' : 'Si el proveedor aún no tiene esa categoría, se le agrega.' });
  // Aviso en el momento (personal interno): la categoría elegida es nueva para el proveedor.
  // EN: Instant notice (staff): the chosen category is new for the supplier.
  const ayuda = $('#a-cat-caja .hint'), ayudaBase = ayuda.textContent;
  const revisarCat = () => {
    const c = cats.valor()[0], nombre = lista.find(x => x.id === c)?.nombre, nueva = !propio && !!c && !deEmpresa(c);
    ayuda.textContent = nueva ? `«${nombre}» aún no es de este proveedor: se agregará al guardar.` : ayudaBase;
    ayuda.classList.toggle('aviso-cat', nueva);
  };
  $('#a-cat-caja').addEventListener('change', revisarCat); revisarCat();

  if (!nuevo) cambios = guardarSoloConCambios($('form'), { extra: () => !!foto.cambio() });
  $('form').addEventListener('input', () => { err.hidden = true; });
  $('[data-cancel]').onclick = () => d.close();
  $('form').addEventListener('submit', async e => {
    e.preventDefault(); err.hidden = true;
    const falla = (m, campo) => { err.textContent = m; err.hidden = false; campo?.focus(); };
    const precio = Number($('#a-pre').value), categoria = cats.valor()[0];
    if ($('#a-nom').value.trim().length < 2) return falla('Escribe el nombre del artículo.', $('#a-nom'));
    if (!categoria) { falla('Elige la categoría del artículo.'); return cats.foco(); }
    if (!(precio > 0)) return falla('Escribe el precio por unidad (mayor que cero).', $('#a-pre'));
    if (precio > 9999999999.99) return falla('El precio por unidad no puede pasar de $9.999.999.999,99.', $('#a-pre'));
    const cuerpo = { nombre: $('#a-nom').value, categoria_id: categoria, unidad_id: Number($('#a-uni').value), precio, descripcion: $('#a-des').value };
    if (!nuevo) cuerpo.activo = $('#a-act').checked;
    const boton = e.submitter; boton.disabled = true;
    try {
      let fila = await api(nuevo ? base : `${base}/${a.id}`, { method: nuevo ? 'POST' : 'PUT', body: cuerpo });
      let error = null;
      if (foto.cambio()) { try { fila = { ...fila, imagen_url: (await foto.guardar(`${base}/${fila.id}/foto`)).imagen_url ?? null }; } catch (ex) { error = ex.message; } }
      d.close(true);
      if (error) mostrarAviso(`Artículo guardado, pero la foto no se pudo guardar: ${error}`, 'error');
      else mostrarAviso(fila.categoria_nueva ? `Artículo guardado. «${fila.categoria}» se agregó a las categorías del proveedor.` : nuevo ? 'Artículo agregado' : 'Artículo actualizado');
      alGuardar(fila);
    } catch (ex) { falla(ex.message); boton.disabled = false; }
  });
  $('#a-nom').focus();
}

async function historialPrecios(a, base) {
  let filas; try { filas = await api(`${base}/${a.id}/precios`); } catch (ex) { mostrarAviso(ex.message, 'error'); return; }
  const d = dialogo(`<h2>Precios de ${esc(a.nombre)}</h2><p class="muted" style="margin:.3rem 0 1rem">Precio por ${esc(String(a.unidad).toLowerCase())}. Cada cambio queda guardado.</p>
    <div class="table-wrap"><table><thead><tr><th>Fecha</th><th class="num">Antes</th><th class="num">Ahora</th><th>Quién</th></tr></thead><tbody>
      ${filas.map(h => `<tr><td class="nowrap">${esc(fechaHora(h.creado_en))}</td><td class="num">${h.antes == null ? '<span class="muted">Precio inicial</span>' : pesos(h.antes)}</td>
        <td class="num"><strong>${pesos(h.despues)}</strong></td><td>${esc(h.quien || '—')}</td></tr>`).join('')}</tbody></table></div>
    <div class="dlg-actions"><button class="btn primary" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide' });
  d.querySelector('[data-cerrar]').onclick = () => d.close();
}

// caja: donde se pinta · base: ruta de la API · editable: puede crear y editar · propio: lo usa el proveedor
// cargar(): lista de artículos · opciones(): { categorias, unidades, misCategorias } (se pide al abrir el formulario)
// compacta: para el detalle del proveedor (ventana angosta): categoría y estado van debajo del nombre
export function listaArticulos(caja, { base, editable, propio, cargar, opciones, alCambiar = () => {}, compacta = false }) {
  let articulos = [], st = { q: '' };
  caja.innerHTML = `<div class="cat-prov">
      <div class="toolbar cat-prov-barra">
        <input class="input" type="search" placeholder="Buscar por artículo, categoría o descripción…" aria-label="Buscar en el catálogo" data-sin-aviso>
        <div class="cat-prov-estado"></div>
        ${editable ? '<button class="btn primary sm" type="button" data-nuevo>+ Nuevo artículo</button>' : ''}
      </div>
      <div class="cat-prov-lista"></div>
    </div>`;
  const lista = caja.querySelector('.cat-prov-lista');
  // Estado como lista desplegable, igual que en las demás pantallas. | EN: Status as a dropdown, same as other screens.
  const fEstado = filtroEstado(caja.querySelector('.cat-prov-estado'), { pantalla: propio ? 'mis-articulos' : 'catalogo-proveedor', alCambiar: () => pintar() });
  const pintar = () => {
    const q = norm(st.q.trim());
    const vis = articulos.filter(a => fEstado.coincide(a.activo)
      && (!q || norm(`${a.nombre} ${a.categoria} ${a.descripcion || ''}`).includes(q)));
    fEstado.contar(articulos.filter(a => !a.activo).length);
    if (!articulos.length) { lista.innerHTML = `<p class="muted cat-prov-vacio">${propio ? 'Aún no has registrado artículos. Agrega lo que nos ofreces con «Nuevo artículo».' : 'Este proveedor aún no ha registrado artículos en su catálogo.'}</p>`; return; }
    if (!vis.length) { lista.innerHTML = '<p class="muted cat-prov-vacio">Ningún artículo coincide con la búsqueda o el filtro.</p>'; return; }
    lista.innerHTML = `<div class="table-wrap"><table class="${compacta ? 'cat-compacta' : ''}"><thead><tr><th>Artículo</th>${compacta ? '' : '<th>Categoría</th>'}<th class="num">Precio por unidad</th>${compacta ? '' : '<th>Estado</th>'}<th class="acciones">${editable ? 'Acciones' : ''}</th></tr></thead><tbody>
      ${vis.map(a => `<tr class="${a.activo ? '' : 'row-off'}" data-id="${a.id}"><td><div class="prod">${a.imagen_url || a.imagen_respaldo ? `<div class="media"><img src="${esc(a.imagen_url || a.imagen_respaldo)}" alt="" loading="lazy"></div>` : '<div class="media sin-foto"></div>'}
          <div><strong>${esc(a.nombre)}</strong>${a.descripcion ? `<small class="muted" style="display:block">${esc(a.descripcion)}</small>` : ''}
          ${compacta ? `<div class="cat-prov-etiquetas"><span class="badge">${esc(a.categoria)}</span>${a.activo ? '' : '<span class="badge">Inactivo</span>'}</div>` : ''}</div></div></td>
        ${compacta ? '' : `<td><span class="badge">${esc(a.categoria)}</span></td>`}
        <td class="num nowrap">${porUnidad(a)}${a.cambios_precio > 0 ? `<small class="muted" style="display:block">${a.cambios_precio} cambio${a.cambios_precio === 1 ? '' : 's'}</small>` : ''}</td>
        ${compacta ? '' : `<td>${a.activo ? '<span class="badge ok">Activo</span>' : '<span class="badge">Inactivo</span>'}</td>`}
        <td class="acciones nowrap">${botonIcono('clock', 'Historial de precios', 'data-precios', `Historial de precios de ${a.nombre}`)}${editable
          ? `${botonIcono('edit', 'Editar', 'data-editar', `Editar ${a.nombre}`)}${a.activo ? botonIcono('eyeOff', 'Desactivar', 'data-desactivar', `Desactivar ${a.nombre}`) : botonIcono('eye', 'Activar', 'data-activar', `Activar ${a.nombre}`)}` : ''}</td></tr>`).join('')}
    </tbody></table></div>`;
  };
  const recargar = async () => { articulos = await cargar(); pintar(); };
  const abrir = async a => {
    let op; try { op = await opciones(); } catch (ex) { mostrarAviso(ex.message, 'error'); return; }
    formularioArticulo({ a, base, opciones: op, propio, alGuardar: async () => { await recargar(); alCambiar(); } });
  };
  caja.querySelector('[type=search]').addEventListener('input', conPausa(e => { st.q = e.target.value; pintar(); }));
  caja.querySelector('[data-nuevo]')?.addEventListener('click', () => abrir(null));
  lista.addEventListener('click', async e => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    const a = articulos.find(x => x.id === Number(tr.dataset.id));
    if (e.target.closest('[data-precios]')) return historialPrecios(a, base);
    if (e.target.closest('[data-editar]')) return abrir(a);
    const activar = !!e.target.closest('[data-activar]');
    if (!activar && !e.target.closest('[data-desactivar]')) return;
    if (!activar && !(await confirmar(`«${a.nombre}» queda como inactivo (${propio ? 'ya no lo ofreces' : 'el proveedor ya no lo ofrece'}). No se borra: lo puedes volver a activar.`, { titulo: '¿Desactivar el artículo?', aceptar: 'Desactivar' }))) return;
    try { await api(`${base}/${a.id}`, { method: 'PUT', body: { activo: activar } }); mostrarAviso(activar ? 'Artículo activado' : 'Artículo desactivado'); await recargar(); alCambiar(); }
    catch (ex) { mostrarAviso(ex.message, 'error'); }
  });
  return { recargar, cargarInicial: lista => { articulos = lista; pintar(); } };
}
