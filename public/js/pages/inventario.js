import { api } from '../api.js';
import { esc, money, img, norm, debounce, dialogo, toast, settleImages, botonIcono } from '../ui.js';
import { calcularPrecioVenta, precioSugerido, gananciaDesdePrecio } from '../precios.js';
import { campoNumero, leerNumero, ponerNumero } from '../numeros.js';
import { seccionFotos } from '../fotos-producto.js';
export const title = 'Inventario';

export async function render(root, { user, params, alive }) {
  const editor = user.permisos.includes('inventario.editar');
  const st = { q: '', cat: '', bajo: params.get('bajo') === '1', inactivos: false };
  let data = await api('/productos');
  if (!alive()) return;
  const cats = [...new Set(data.map(p => p.categoria).filter(Boolean))].sort();

  root.innerHTML = `<div class="page-head"><div><h1>Inventario</h1><p id="count"></p></div>${editor ? '<button class="btn primary" id="nuevo" type="button">Nuevo producto</button>' : ''}</div>
    <div class="toolbar">
      <input class="input" id="q" type="search" placeholder="Buscar producto o proveedor…" aria-label="Buscar">
      <label class="switch"><input type="checkbox" id="bajo" ${st.bajo ? 'checked' : ''}> Solo stock bajo</label>
      ${editor ? '<label class="switch"><input type="checkbox" id="inactivos"> Mostrar inactivos</label>' : ''}
    </div>
    <div class="chips" id="chips" style="margin-bottom:1rem">${['', ...cats].map(c => `<button class="chip" type="button" data-c="${esc(c)}" aria-pressed="${c === ''}">${esc(c || 'Todas')}</button>`).join('')}</div>
    <div class="card"><div class="table-wrap"><table><thead><tr>${editor ? '<th class="acts-col"><span class="sr-only">Acciones</span></th>' : ''}<th>Producto</th><th>Categoría</th><th>Proveedor</th><th>Stock</th><th class="num">Precio venta</th></tr></thead><tbody id="rows"></tbody></table></div></div>`;

  const rows = root.querySelector('#rows'), count = root.querySelector('#count');
  function draw() {
    const q = norm(st.q);
    const list = data.filter(p => (!st.cat || p.categoria === st.cat) && (!st.bajo || p.stock <= p.stock_minimo) && (!q || norm(p.nombre + ' ' + (p.proveedor || '')).includes(q)));
    count.textContent = `${list.length} de ${data.length} productos`;
    rows.innerHTML = list.map(p => {
      const bajo = p.stock <= p.stock_minimo, pct = Math.min(100, Math.round(p.stock / Math.max(p.stock_minimo * 2, 1) * 100)), off = p.activo === false;
      // Acciones a la IZQUIERDA y solo con íconos: en el celular se alcanzan sin desplazar la tabla
      const verbo = off ? 'Activar' : 'Desactivar';
      const acciones = editor ? `<td class="acts-col"><div class="acts">${botonIcono('edit', 'Editar', 'data-acc="editar"', `Editar ${p.nombre}`)}${
        botonIcono(off ? 'eye' : 'eyeOff', verbo, 'data-acc="activo"', `${verbo} ${p.nombre}`)}</div></td>` : '';
      return `<tr class="${off ? 'row-off' : ''}" data-id="${p.id}">${acciones}<td><div class="prod">${img(p.foto_mini_url || p.imagen_url, '')}<strong>${esc(p.nombre)}</strong>${off ? ' <span class="badge">Inactivo</span>' : ''}</div></td>
        <td>${esc(p.categoria || '—')}</td><td>${esc(p.proveedor || '—')}</td>
        <td><div style="display:flex;align-items:center;gap:.6rem"><div class="meter ${bajo ? 'low' : ''}"><i style="width:${pct}%"></i></div><b>${p.stock}</b>
          ${bajo && !off ? '<span class="badge warn">Bajo</span>' : ''}</div></td><td class="num">${money(p.precio_venta)}</td></tr>`;
    }).join('') || `<tr><td colspan="${editor ? 6 : 5}" class="empty">No hay productos con esos filtros.</td></tr>`;
    settleImages(rows);
  }
  const cargar = async () => { data = await api('/productos' + (st.inactivos ? '?inactivos=1' : '')); draw(); };

  // ── Formulario de producto (crear y editar) ──
  async function formulario(p) {
    let op;
    try { op = await api('/productos/opciones'); } catch (ex) { toast(ex.message, 'error'); return; }
    const v = p || { nombre: '', descripcion: '', categoria_id: '', proveedor_id: '', precio_base: '', pct_ganancia: 20, pct_iva: op.defaults.iva, stock: 0, stock_minimo: op.defaults.stock_minimo };
    const sel = (valor, items, vacio) => `<option value="">${vacio}</option>${items.map(i => `<option value="${i.id}" ${i.id === valor ? 'selected' : ''}>${esc(i.etiqueta)}</option>`).join('')}`;
    // Al editar, la foto actual (la principal, o la de la categoría si no tiene) acompaña al título
    const d = dialogo(`${p ? `<div class="dlg-prod">${img(p.foto_mini_url || p.imagen_url, '', 'foto-actual')}<div><h2>Editar ${esc(p.nombre)}</h2>
        <p class="muted">${esc(p.categoria || '')}</p></div></div>` : '<h2>Nuevo producto</h2>'}
      <form class="form-grid" novalidate style="margin-top:1rem">
        <div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="f-nom">Nombre</label><input class="input" id="f-nom" maxlength="120" value="${esc(v.nombre)}" required></div>
        <div class="form-2">
          <div class="field"><label for="f-cat">Categoría</label><select class="input" id="f-cat">${sel(v.categoria_id, op.categorias.map(c => ({ id: c.id, etiqueta: c.nombre })), 'Elige una categoría…')}</select></div>
          <div class="field"><label for="f-prov">Proveedor habitual</label><select class="input" id="f-prov"></select><span class="hint" id="f-prov-nota"></span></div>
        </div>
        <div class="field"><label for="f-des">Descripción <span class="muted">(opcional)</span></label><textarea class="input" id="f-des" maxlength="500">${esc(v.descripcion || '')}</textarea></div>
        <div class="form-2">
          <div class="field"><label for="f-base">Costo (pesos)</label><input class="input" id="f-base" type="number" inputmode="numeric" min="0" step="1" value="${esc(v.precio_base)}"></div>
          <div class="field"><label for="f-gan">Ganancia (%)</label><input class="input" id="f-gan" type="number" inputmode="decimal" min="0" max="1000" step="0.01" value="${esc(v.pct_ganancia)}"><span class="hint" id="f-gan-nota"></span></div>
          <div class="field"><label for="f-iva">IVA (%)</label><input class="input" id="f-iva" type="number" inputmode="decimal" min="0" max="100" step="0.01" value="${esc(v.pct_iva)}"></div>
          <div class="field"><label for="f-precio">Precio de venta <span class="muted">(editable)</span></label>
            <div class="preview precio-venta"><span class="muted">$</span><input class="input" id="f-precio" type="number" inputmode="numeric" min="1" step="1" value="${esc(p ? p.precio_venta : '')}" aria-describedby="f-precio-nota"></div>
            <span class="hint" id="f-precio-nota"></span></div>
          <div class="field"><label for="f-stock">Stock actual</label><input class="input" id="f-stock" type="number" inputmode="numeric" min="0" step="1" value="${esc(v.stock)}"></div>
          <div class="field"><label for="f-min">Stock mínimo (avisa al llegar aquí)</label><input class="input" id="f-min" type="number" inputmode="numeric" min="0" step="1" value="${esc(v.stock_minimo)}"></div>
        </div>
        ${p ? '<section class="fotos" id="f-fotos" aria-label="Fotos del producto"></section>'
          : '<p class="hint fotos-vacio">Las fotos se agregan después de crear el producto.</p>'}
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${p ? 'Guardar cambios' : 'Crear producto'}</button></div>
      </form>`, { clase: 'wide' });
    const $ = s => d.querySelector(s), err = $('.form-error');
    // Montos y cantidades con separador de miles al escribir; ganancia e IVA admiten 2 decimales con coma
    ['#f-base', '#f-precio', '#f-stock', '#f-min'].forEach(id => campoNumero($(id)));
    ['#f-gan', '#f-iva'].forEach(id => campoNumero($(id), { decimales: 2 }));
    const num = id => leerNumero($(id).value);
    let fotosCambiaron = false;
    if (p) {
      settleImages(d);
      let primera = true;
      seccionFotos($('#f-fotos'), p.id, { onCambio: fotos => {
        if (!primera) fotosCambiaron = true;
        primera = false;
        const src = fotos.find(f => f.principal)?.miniUrl || p.imagen_url;   // la foto actual sigue a la principal
        const im = $('.foto-actual img');
        if (im && src && im.getAttribute('src') !== src) im.src = src;
      } });
    }
    d.addEventListener('close', () => { if (fotosCambiaron) cargar(); });   // la miniatura de la lista se actualiza al cerrar
    // Costo, ganancia o IVA cambian -> el precio pasa al SUGERIDO (redondeado para dar cambio).
    // El precio se cambia a mano -> la ganancia se recalcula. Debajo se ve el valor exacto y la ganancia real.
    const ok = x => x !== null && Number.isFinite(x);
    const pct = n => `${n.toLocaleString('es-CO', { maximumFractionDigits: 2 })} %`;
    const notas = () => {
      const a = num('#f-base'), g = num('#f-gan'), i = num('#f-iva'), pv = num('#f-precio');
      const nP = $('#f-precio-nota'), nG = $('#f-gan-nota');
      if (![a, g, i].every(ok)) { nP.textContent = ''; nG.textContent = ''; return; }
      const sug = precioSugerido(a, g, i);
      nP.innerHTML = `Valor exacto de la operación: <strong>${money(calcularPrecioVenta(a, g, i))}</strong> · sugerido: ${money(sug)}`
        + (ok(pv) && pv !== sug ? ' <button type="button" class="btn sm" id="f-usar">Usar sugerido</button>' : '');
      $('#f-usar')?.addEventListener('click', () => { ponerNumero($('#f-precio'), sug); precioAMano(); });
      const real = ok(pv) ? gananciaDesdePrecio(pv, a, i) : null;
      nG.textContent = real !== null && Math.abs(real - g) >= 0.005 ? `Ganancia real con este precio: ${pct(real)}` : '';
      nG.classList.toggle('error', real !== null && real < 0);
    };
    const vista = () => {
      const a = num('#f-base'), g = num('#f-gan'), i = num('#f-iva');
      if ([a, g, i].every(ok)) ponerNumero($('#f-precio'), precioSugerido(a, g, i));
      notas();
    };
    const precioAMano = () => {
      const a = num('#f-base'), i = num('#f-iva'), pv = num('#f-precio');
      const g = ok(a) && ok(i) && ok(pv) ? gananciaDesdePrecio(pv, a, i) : null;
      if (g !== null) ponerNumero($('#f-gan'), g, 2);
      notas();
    };
    // El proveedor se elige entre los de LA categoría del producto (activos); si cambia la categoría, la lista cambia
    const pintarProveedores = () => {
      const cat = Number($('#f-cat').value) || null, actual = Number($('#f-prov').value) || v.proveedor_id || null;
      const lista = cat ? op.proveedores.filter(x => x.categoria_id === cat) : [];
      const items = lista.map(x => ({ id: x.id, etiqueta: x.nombre }));
      if (p && p.categoria_id === cat && p.proveedor_id && !lista.some(x => x.id === p.proveedor_id)) items.unshift({ id: p.proveedor_id, etiqueta: `${p.proveedor} (inactivo)` });   // el que ya tenía, aunque esté inactivo
      $('#f-prov').innerHTML = `<option value="">${cat ? 'Elige un proveedor…' : 'Elige primero una categoría'}</option>${items.map(x => `<option value="${x.id}" ${x.id === actual ? 'selected' : ''}>${esc(x.etiqueta)}</option>`).join('')}`;
      $('#f-prov').disabled = !cat;
      $('#f-prov-nota').textContent = cat && !items.length ? 'No hay proveedores activos de esta categoría. Crea o activa uno primero.' : '';
    };
    $('#f-cat').addEventListener('change', () => { $('#f-prov').value = ''; pintarProveedores(); });
    pintarProveedores();
    ['#f-base', '#f-gan', '#f-iva'].forEach(id => $(id).addEventListener('input', vista));
    $('#f-precio').addEventListener('input', precioAMano);
    if (p) notas(); else vista();   // al editar se respeta el precio guardado; al crear se propone el sugerido
    $('form').addEventListener('input', () => { err.hidden = true; });   // el aviso se va apenas empiezas a corregir
    $('[data-cancel]').onclick = () => d.close();
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true; const btn = e.submitter; btn.disabled = true;
      const body = { nombre: $('#f-nom').value, descripcion: $('#f-des').value, categoria_id: Number($('#f-cat').value) || null, proveedor_id: Number($('#f-prov').value) || null,
        precio_base: num('#f-base'), pct_ganancia: num('#f-gan'), pct_iva: num('#f-iva'), precio_venta: num('#f-precio'), stock: num('#f-stock'), stock_minimo: num('#f-min') };
      try { await api(p ? `/productos/${p.id}` : '/productos', { method: p ? 'PUT' : 'POST', body }); d.close(); toast(p ? 'Producto actualizado' : 'Producto creado'); await cargar(); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; }
    });
    $('#f-nom').focus();
  }

  function confirmarDesactivar(p) {
    const d = dialogo(`<h2>¿Desactivar ${esc(p.nombre)}?</h2><p class="muted" style="margin:.4rem 0 1rem">Dejará de verse en el catálogo y en las alertas. No se borra: puedes activarlo de nuevo cuando quieras.</p>
      <div class="dlg-actions"><button class="btn" data-cancel type="button">Cancelar</button><button class="btn primary" id="ok" type="button">Desactivar</button></div>`);
    d.querySelector('[data-cancel]').onclick = () => d.close();
    d.querySelector('#ok').onclick = async () => {
      try { await api(`/productos/${p.id}/activo`, { method: 'PATCH', body: { activo: false } }); d.close(); toast('Producto desactivado'); await cargar(); }
      catch (ex) { d.close(); toast(ex.message, 'error'); }
    };
  }

  root.querySelector('#q').addEventListener('input', debounce(e => { st.q = e.target.value; draw(); }));
  root.querySelector('#bajo').addEventListener('change', e => { st.bajo = e.target.checked; draw(); });
  root.querySelector('#chips').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    st.cat = b.dataset.c; root.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === b))); draw();
  });
  if (editor) {
    root.querySelector('#nuevo').onclick = () => formulario();
    root.querySelector('#inactivos').addEventListener('change', async e => { st.inactivos = e.target.checked; try { await cargar(); } catch (ex) { toast(ex.message, 'error'); } });
    rows.addEventListener('click', async e => {
      const b = e.target.closest('[data-acc]'); if (!b) return;
      const p = data.find(x => x.id === Number(b.closest('tr').dataset.id)); if (!p) return;
      if (b.dataset.acc === 'editar') return formulario(p);
      if (p.activo === false) { try { await api(`/productos/${p.id}/activo`, { method: 'PATCH', body: { activo: true } }); toast('Producto activado'); await cargar(); } catch (ex) { toast(ex.message, 'error'); } }
      else confirmarDesactivar(p);
    });
  }
  draw();
}
