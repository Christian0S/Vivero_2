import { api } from '../api.js';
import { esc, money, img, norm, debounce, dialogo, confirmar, toast, settleImages, botonIcono, listaCaracteristicas, guardarSoloConCambios } from '../ui.js';
import { calcularPrecioVenta, precioSugerido, gananciaDesdePrecio } from '../precios.js';
import { campoNumero, leerNumero, ponerNumero } from '../numeros.js';
import { prepararFoto, seccionFotos } from '../fotos-producto.js';
import { galeria } from '../galeria.js';
export const title = 'Inventario';

// Nivel de unidades: Alto (más del doble del mínimo), Medio (hasta el doble), Bajo (en el mínimo o menos), Agotado (0).
// El color y la palabra van juntos: no se depende solo del color.
const nivelUnidades = p => p.stock <= 0 ? ['agotado', 'Agotado'] : p.stock <= p.stock_minimo ? ['bajo', 'Bajo']
  : p.stock <= p.stock_minimo * 2 ? ['medio', 'Medio'] : ['alto', 'Alto'];

export async function render(root, { user, params, alive }) {
  const editor = user.permisos.includes('inventario.editar');
  const st = { q: '', cat: '', bajo: params.get('bajo') === '1', inactivos: false };
  // Las categorías salen de la tabla de categorías (no de los productos): así aparecen también las nuevas, aún sin productos
  let [data, categorias] = await Promise.all([api('/productos'), api('/categorias')]);
  if (!alive()) return;
  const cats = categorias.map(c => c.nombre);

  root.innerHTML = `<div class="page-head"><div><h1>Inventario</h1><p id="count"></p></div>${editor ? '<button class="btn primary" id="nuevo" type="button">Nuevo producto</button>' : ''}</div>
    <div class="toolbar">
      <input class="input" id="q" type="search" placeholder="Buscar producto o proveedor…" aria-label="Buscar">
      <label class="switch"><input type="checkbox" id="bajo" ${st.bajo ? 'checked' : ''}> Solo pocas unidades</label>
      ${editor ? '<label class="switch"><input type="checkbox" id="inactivos"> Mostrar inactivos</label>' : ''}
    </div>
    <div class="chips" id="chips" style="margin-bottom:1rem">${['', ...cats].map(c => `<button class="chip" type="button" data-c="${esc(c)}" aria-pressed="${c === ''}">${esc(c || 'Todas')}</button>`).join('')}</div>
    <div class="card"><div class="table-wrap"><table><thead><tr>${editor ? '<th class="acts-col"><span class="sr-only">Acciones</span></th>' : ''}<th>Producto</th><th class="num">Precio</th><th class="num">Disponibles</th><th>Categoría</th><th>Proveedor</th></tr></thead><tbody id="rows"></tbody></table></div></div>`;

  const rows = root.querySelector('#rows'), count = root.querySelector('#count');
  function draw() {
    const q = norm(st.q);
    const list = data.filter(p => (!st.cat || p.categoria === st.cat) && (!st.bajo || p.stock <= p.stock_minimo) && (!q || norm(p.nombre + ' ' + (p.alias || '') + ' ' + (p.proveedor || '')).includes(q)));
    count.textContent = `${list.length} de ${data.length} productos`;
    rows.innerHTML = list.map(p => {
      const off = p.activo === false;
      const [nivel, etiqueta] = nivelUnidades(p);
      // Acciones a la IZQUIERDA y solo con íconos: en el celular se alcanzan sin desplazar la tabla
      const verbo = off ? 'Activar' : 'Desactivar';
      const acciones = editor ? `<td class="acts-col"><div class="acts">${botonIcono('edit', 'Editar', 'data-acc="editar"', `Editar ${p.nombre}`)}${
        botonIcono(off ? 'eye' : 'eyeOff', verbo, 'data-acc="activo"', `${verbo} ${p.nombre}`)}</div></td>` : '';
      return `<tr class="${off ? 'row-off' : ''}" data-id="${p.id}">${acciones}<td><button class="prod prod-abrir" type="button" data-acc="detalle" aria-label="Ver detalle de ${esc(p.nombre)}">${img(p.foto_mini_url || p.imagen_url, '')}<span><strong>${esc(p.nombre)}</strong>${p.alias ? `<small>${esc(p.alias)}</small>` : ''}</span>${off ? ' <span class="badge">Inactivo</span>' : ''}</button></td>
        <td class="num precio-col">${money(p.precio_venta)}</td>
        <td class="num"><span class="uds ${nivel}" title="Mínimo: ${p.stock_minimo.toLocaleString('es-CO')}">${p.stock.toLocaleString('es-CO')} <small>${etiqueta}</small></span></td>
        <td>${esc(p.categoria || '—')}</td><td>${esc(p.proveedor || '—')}</td></tr>`;
    }).join('') || `<tr><td colspan="${editor ? 6 : 5}" class="empty">No hay productos con esos filtros.</td></tr>`;
    settleImages(rows);
  }
  const cargar = async () => { data = await api('/productos' + (st.inactivos ? '?inactivos=1' : '')); draw(); };

  // ── Formulario de producto (crear y editar) ──
  async function formulario(p) {
    let op;
    let valoresPrevios = [];
    try {
      [op, categorias, valoresPrevios] = await Promise.all([api('/productos/opciones'), api('/categorias'), p ? api(`/productos/${p.id}/caracteristicas`) : []]);
    } catch (ex) { toast(ex.message, 'error'); return; }
    const valores = Object.fromEntries(valoresPrevios.map(k => [k.id, k.valor]));   // lo escrito se recuerda aunque se cambie de categoría y se vuelva
    const v = p || { nombre: '', alias: '', descripcion: '', categoria_id: '', proveedor_id: '', precio_base: '', costo_transporte: 0, pct_ganancia: 20, pct_iva: op.defaults.iva, stock: 0, stock_minimo: op.defaults.stock_minimo };
    const sel = (valor, items, vacio) => `<option value="">${vacio}</option>${items.map(i => `<option value="${i.id}" ${i.id === valor ? 'selected' : ''}>${esc(i.etiqueta)}</option>`).join('')}`;
    // Al editar, la foto principal (o la de la categoría si no tiene) acompaña al título y se cambia desde el ícono.
    // Las demás fotos son para el detalle del producto (Fase 4C).
    const d = dialogo(`${p ? `<div class="dlg-prod"><div class="foto-editable">${img(p.foto_mini_url || p.imagen_url, '', 'foto-actual')}
        ${botonIcono('camera', p.foto_mini_url ? 'Cambiar foto' : 'Agregar foto', 'data-foto="elegir"', `${p.foto_mini_url ? 'Cambiar' : 'Agregar'} la foto principal de ${p.nombre}`)}
        ${p.foto_mini_url ? botonIcono('trash', 'Quitar foto', 'data-foto="quitar"', `Quitar la foto principal de ${p.nombre}`) : ''}
        <input type="file" id="f-foto" accept="image/jpeg,image/png,image/webp" hidden></div>
        <div><h2>Editar ${esc(p.nombre)}</h2><p class="muted">${esc(p.categoria || '')}</p>
          <p class="foto-nota" id="f-foto-nota" hidden><span></span> <button type="button" class="btn sm" id="f-foto-deshacer">Deshacer</button></p></div></div>` : '<h2>Nuevo producto</h2>'}
      <form class="form-grid" novalidate style="margin-top:1rem">
        <div class="form-error" role="alert" hidden></div>
        <p class="form-section">Producto</p>
        <div class="form-2">
          <div class="field"><label for="f-nom">Nombre</label><input class="input" id="f-nom" maxlength="120" value="${esc(v.nombre)}" required></div>
          <div class="field"><label for="f-ali">Alias <span class="muted">(opcional)</span></label><input class="input" id="f-ali" maxlength="60" value="${esc(v.alias || '')}" placeholder="Como lo piden los clientes"></div>
          <div class="field"><label for="f-cat">Categoría</label><select class="input" id="f-cat">${sel(v.categoria_id, op.categorias.filter(c => c.activo || c.id === v.categoria_id).map(c => ({ id: c.id, etiqueta: c.activo ? c.nombre : `${c.nombre} (inactiva)` })), 'Elige una categoría…')}</select></div>
          <div class="field"><label for="f-prov">Proveedor habitual</label><select class="input" id="f-prov"></select><span class="hint" id="f-prov-nota"></span></div>
        </div>
        <div class="field"><label for="f-des">Descripción <span class="muted">(opcional)</span></label><textarea class="input" id="f-des" maxlength="500">${esc(v.descripcion || '')}</textarea></div>
        <p class="form-section">Costo y precio</p>
        <div class="form-3">
          <div class="field"><label for="f-base">Costo unitario</label><input class="input" id="f-base" type="number" inputmode="numeric" min="0" step="1" value="${esc(v.precio_base)}"><span class="hint">Antes de impuestos.</span></div>
          <div class="field"><label for="f-tra">Transporte por unidad</label><input class="input" id="f-tra" type="number" inputmode="numeric" min="0" step="1" value="${esc(v.costo_transporte ?? 0)}"><span class="hint">Hasta nuestras instalaciones. 0 si ya viene incluido.</span></div>
          <div class="field"><span class="field-label">Costo total</span><output class="valor-calc" id="f-total" for="f-base f-tra">—</output></div>
          <div class="field"><label for="f-gan">Ganancia (%)</label><input class="input" id="f-gan" type="number" inputmode="decimal" min="0" max="1000" step="0.01" value="${esc(v.pct_ganancia)}"><span class="hint" id="f-gan-nota"></span></div>
          <div class="field"><label for="f-iva">IVA (%)</label><input class="input" id="f-iva" type="number" inputmode="decimal" min="0" max="100" step="0.01" value="${esc(v.pct_iva)}"></div>
          <div class="field"><label for="f-precio">Precio de venta</label>
            <div class="preview precio-venta"><span class="muted">$</span><input class="input" id="f-precio" type="number" inputmode="numeric" min="1" step="1" value="${esc(p ? p.precio_venta : '')}" aria-describedby="f-precio-nota"></div></div>
        </div>
        <p class="hint precio-nota" id="f-precio-nota"></p>
        <p class="form-section">Unidades</p>
        <div class="form-2">
          <div class="field"><label for="f-stock">Unidades disponibles</label><input class="input" id="f-stock" type="number" inputmode="numeric" min="0" step="1" value="${esc(v.stock)}"></div>
          <div class="field"><label for="f-min">Mínimo de unidades</label><input class="input" id="f-min" type="number" inputmode="numeric" min="0" step="1" value="${esc(v.stock_minimo)}"><span class="hint">Avisa cuando queden estas o menos.</span></div>
        </div>
        <section class="caracts" id="f-cars" aria-label="Características"></section>
        ${p ? '' : '<p class="hint fotos-vacio">La foto se agrega después de crear el producto.</p>'}
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${p ? 'Guardar cambios' : 'Crear producto'}</button></div>
      </form>`, { clase: 'wide amplio' });
    const $ = s => d.querySelector(s), err = $('.form-error');
    // Montos y cantidades con separador de miles al escribir; ganancia e IVA admiten 2 decimales con coma
    ['#f-base', '#f-tra', '#f-precio', '#f-stock', '#f-min'].forEach(id => campoNumero($(id)));
    // costo total = costo unitario + transporte; sobre él se calculan el precio sugerido y la ganancia
    const costo = () => { const b = num('#f-base'), tr = num('#f-tra') ?? 0; return b === null || !Number.isFinite(b) || !Number.isFinite(tr) ? null : b + tr; };
    const verTotal = () => { const c = costo(); $('#f-total').textContent = c !== null ? money(c) : '—'; };
    ['#f-gan', '#f-iva'].forEach(id => campoNumero($(id), { decimales: 2 }));
    const num = id => leerNumero($(id).value);
    // Foto principal PENDIENTE: se prepara y se ve como vista previa, pero solo se sube al pulsar «Guardar cambios».
    // «Cancelar» (o cerrar) la descarta sin tocar nada.
    // Quitar la principal también queda PENDIENTE hasta guardar. Si hay fotos en la galería, la más antigua pasa a ser la principal.
    let fotoPendiente = null, quitarPrincipal = false, ctrl = null;   // ctrl: «Guardar cambios» solo con cambios (al editar)
    const revisar = () => ctrl?.revisar();
    if (p) {
      settleImages(d);
      const caja = $('.foto-editable'), boton = $('[data-foto="elegir"]'), entrada = $('#f-foto');
      const original = $('.foto-actual img').getAttribute('src');
      const nota = texto => { $('#f-foto-nota span').textContent = texto; $('#f-foto-nota').hidden = !texto; };
      boton.addEventListener('click', () => entrada.click());
      entrada.addEventListener('change', async () => {
        const file = entrada.files[0]; entrada.value = '';
        if (!file) return;
        caja.classList.add('subiendo'); boton.disabled = true;
        try {
          fotoPendiente = await prepararFoto(file); quitarPrincipal = false; d.marcarCambios();
          $('.foto-actual img').src = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(fotoPendiente.mini); });
          nota('Foto nueva: se guarda al pulsar «Guardar cambios».'); revisar();
        } catch (ex) { toast(ex.message, 'error'); }
        finally { caja.classList.remove('subiendo'); boton.disabled = false; }
      });
      $('[data-foto="quitar"]')?.addEventListener('click', () => {
        fotoPendiente = null; quitarPrincipal = true; d.marcarCambios();
        $('.foto-actual img').src = p.imagen_url || original;   // vista previa: la imagen de su categoría
        nota('La foto principal se quitará al pulsar «Guardar cambios» (si hay fotos en la galería, la más antigua pasa a ser la principal).'); revisar();
      });
      $('#f-foto-deshacer').addEventListener('click', () => { fotoPendiente = null; quitarPrincipal = false; $('.foto-actual img').src = original; nota(''); revisar(); });
    }
    // Costo, ganancia o IVA cambian -> el precio pasa al SUGERIDO (redondeado para dar cambio).
    // El precio se cambia a mano -> la ganancia se recalcula. Debajo se ve el valor exacto y la ganancia real.
    const ok = x => x !== null && Number.isFinite(x);
    const pct = n => `${n.toLocaleString('es-CO', { maximumFractionDigits: 2 })} %`;
    const notas = () => {
      const a = costo(), g = num('#f-gan'), i = num('#f-iva'), pv = num('#f-precio');
      verTotal();
      const nP = $('#f-precio-nota'), nG = $('#f-gan-nota');
      if (![a, g, i].every(ok)) { nP.textContent = ''; nG.textContent = ''; return; }
      const sug = precioSugerido(a, g, i);
      nP.innerHTML = `Valor exacto de la operación: <strong>${money(calcularPrecioVenta(a, g, i))}</strong> · sugerido: ${money(sug)}`
        + (ok(pv) && pv !== sug ? ' <button type="button" class="btn sm" id="f-usar">Usar sugerido</button>' : '');
      $('#f-usar')?.addEventListener('click', () => { ponerNumero($('#f-precio'), sug); precioAMano(); revisar(); });
      const real = ok(pv) ? gananciaDesdePrecio(pv, a, i) : null;
      nG.textContent = real !== null && Math.abs(real - g) >= 0.005 ? `Ganancia real con este precio: ${pct(real)}` : '';
      nG.classList.toggle('error', real !== null && real < 0);
    };
    const vista = () => {
      const a = costo(), g = num('#f-gan'), i = num('#f-iva');
      if ([a, g, i].every(ok)) ponerNumero($('#f-precio'), precioSugerido(a, g, i));
      notas();
    };
    const precioAMano = () => {
      const a = costo(), i = num('#f-iva'), pv = num('#f-precio');
      const g = ok(a) && ok(i) && ok(pv) ? gananciaDesdePrecio(pv, a, i) : null;
      if (g !== null) ponerNumero($('#f-gan'), g, 2);
      notas();
    };
    // El proveedor se elige entre los de LA categoría del producto (activos); si cambia la categoría, la lista cambia
    const pintarProveedores = () => {
      const cat = Number($('#f-cat').value) || null, actual = Number($('#f-prov').value) || v.proveedor_id || null;
      // un proveedor puede tener varias categorías (Fase 5A)
      const lista = cat ? op.proveedores.filter(x => (x.categorias || [x.categoria_id]).includes(cat)) : [];
      const items = lista.map(x => ({ id: x.id, etiqueta: x.nombre }));
      if (p && p.categoria_id === cat && p.proveedor_id && !lista.some(x => x.id === p.proveedor_id)) items.unshift({ id: p.proveedor_id, etiqueta: `${p.proveedor} (inactivo)` });   // el que ya tenía, aunque esté inactivo
      $('#f-prov').innerHTML = `<option value="">${cat ? 'Elige un proveedor…' : 'Elige primero una categoría'}</option>${items.map(x => `<option value="${x.id}" ${x.id === actual ? 'selected' : ''}>${esc(x.etiqueta)}</option>`).join('')}`;
      $('#f-prov').disabled = !cat;
      $('#f-prov-nota').textContent = cat && !items.length ? 'No hay proveedores activos de esta categoría. Crea o activa uno primero.' : '';
    };
    // Características de la categoría elegida (las define el administrador en Categorías)
    const leerCars = () => d.querySelectorAll('[data-car]').forEach(el => { valores[el.dataset.car] = el.dataset.tipo === 'numero' ? (el.value.trim() ? String(leerNumero(el.value)) : '') : el.value; });
    const pintarCars = () => {
      const cat = categorias.find(c => c.id === Number($('#f-cat').value));
      const lista = cat?.caracteristicas || [];
      const campo = k => {
        const v = valores[k.id] ?? '', id = `f-car-${k.id}`, lab = `<label for="${id}">${esc(k.nombre)}${k.unidad ? ` <span class="muted">(${esc(k.unidad)})</span>` : ''}${k.publico ? '' : ' <span class="muted">· interna</span>'}</label>`;
        const attrs = `id="${id}" data-car="${k.id}" data-tipo="${k.tipo}"`;
        if (k.tipo === 'opciones') return `<div class="field">${lab}<select class="input" ${attrs}><option value="">Sin especificar</option>${k.opciones.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;
        if (k.tipo === 'si_no') return `<div class="field">${lab}<select class="input" ${attrs}><option value="">Sin especificar</option><option value="si" ${v === 'si' ? 'selected' : ''}>Sí</option><option value="no" ${v === 'no' ? 'selected' : ''}>No</option></select></div>`;
        if (k.tipo === 'numero') return `<div class="field">${lab}<input class="input" ${attrs} value="${esc(v ? String(v).replace('.', ',') : '')}"></div>`;
        return `<div class="field">${lab}<input class="input" ${attrs} maxlength="120" value="${esc(v)}"></div>`;
      };
      $('#f-cars').innerHTML = !cat ? '' : lista.length ? `<p class="form-section">Características de ${esc(cat.nombre)}</p><div class="form-2">${lista.map(campo).join('')}</div>`
        : `<p class="hint">La categoría ${esc(cat.nombre)} aún no tiene características. Se definen en Categorías.</p>`;
      d.querySelectorAll('[data-tipo="numero"]').forEach(el => campoNumero(el, { decimales: 2 }));
    };
    $('#f-cat').addEventListener('change', () => { leerCars(); $('#f-prov').value = ''; pintarProveedores(); pintarCars(); });
    pintarProveedores(); pintarCars();
    ['#f-base', '#f-tra', '#f-gan', '#f-iva'].forEach(id => $(id).addEventListener('input', vista));
    $('#f-precio').addEventListener('input', precioAMano);
    if (p) notas(); else vista();   // al editar se respeta el precio guardado; al crear se propone el sugerido
    if (p) ctrl = guardarSoloConCambios($('form'), { extra: () => fotoPendiente || quitarPrincipal });
    $('form').addEventListener('input', () => { err.hidden = true; });   // el aviso se va apenas empiezas a corregir
    $('[data-cancel]').onclick = () => d.close();
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true; const btn = e.submitter; btn.disabled = true;
      const body = { nombre: $('#f-nom').value, alias: $('#f-ali').value, costo_transporte: num('#f-tra') ?? 0, descripcion: $('#f-des').value, categoria_id: Number($('#f-cat').value) || null, proveedor_id: Number($('#f-prov').value) || null,
        precio_base: num('#f-base'), pct_ganancia: num('#f-gan'), pct_iva: num('#f-iva'), precio_venta: num('#f-precio'), stock: num('#f-stock'), stock_minimo: num('#f-min'), caracteristicas: {} };
      for (const el of d.querySelectorAll('[data-car]')) {   // solo las de la categoría elegida; vacío = sin valor
        if (el.dataset.tipo === 'numero') { const n = leerNumero(el.value); if (Number.isNaN(n)) { err.textContent = `Revisa el número en «${el.closest('.field').querySelector('label').firstChild.textContent}»`; err.hidden = false; btn.disabled = false; return; } body.caracteristicas[el.dataset.car] = n; }
        else body.caracteristicas[el.dataset.car] = el.value || null;
      }
      try { await api(p ? `/productos/${p.id}` : '/productos', { method: p ? 'PUT' : 'POST', body }); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; revisar(); return; }
      // Primero se guardan los datos; solo si salió bien se sube la foto pendiente (la nueva queda principal y la anterior como evidencia)
      if (fotoPendiente) {
        try {
          await api(`/productos/${p.id}/fotos?reemplazar=1`, { method: 'POST',
            blob: new Blob([fotoPendiente.mini, fotoPendiente.grande], { type: 'image/webp' }), headers: { 'X-Mini-Bytes': String(fotoPendiente.mini.size) } });
        } catch (ex) { toast(`Los datos se guardaron, pero la foto no: ${ex.message}`, 'error'); }
      }
      if (quitarPrincipal) {
        try {
          const principal = (await api(`/productos/${p.id}/fotos`)).find(f => f.principal);
          if (principal) await api(`/productos/${p.id}/fotos/${principal.id}`, { method: 'DELETE' });   // queda guardada como evidencia
        } catch (ex) { toast(`Los datos se guardaron, pero la foto no se pudo quitar: ${ex.message}`, 'error'); }
      }
      d.close(); toast(p ? 'Producto actualizado' : 'Producto creado'); await cargar();
    });
    $('#f-nom').focus();
  }

  // ── Detalle del producto: galería, descripción y datos. Quien edita administra aquí la galería. ──
  async function detalle(p) {
    let fotos;
    let cars;
    try { [fotos, cars] = await Promise.all([api(`/productos/${p.id}/fotos`), api(`/productos/${p.id}/caracteristicas`)]); } catch (ex) { toast(ex.message, 'error'); return; }
    const [nivel, aviso] = nivelUnidades(p);
    const dato = (t, v) => `<div><dt>${t}</dt><dd>${v}</dd></div>`;
    const d = dialogo(`<article class="detalle">
        <div class="detalle-galeria"></div>
        <div class="detalle-info">
          <span class="muted">${esc(p.categoria || '')}${p.activo === false ? ' · <span class="badge">Inactivo</span>' : ''}</span>
          <h2>${esc(p.nombre)}</h2>${p.alias ? `<p class="muted">Alias: ${esc(p.alias)}</p>` : ''}
          <div class="row"><span class="price">${money(p.precio_venta)}</span><span class="uds ${nivel}">${p.stock.toLocaleString('es-CO')} · ${aviso}</span></div>
          ${p.descripcion ? `<p class="detalle-desc">${esc(p.descripcion)}</p>` : '<p class="muted">Sin descripción.</p>'}
          ${listaCaracteristicas(cars)}
          <dl class="detalle-datos">${dato('Mínimo de unidades', p.stock_minimo.toLocaleString('es-CO'))}${dato('Proveedor habitual', esc(p.proveedor || '—'))}
            ${editor ? dato('Costo unitario', money(p.precio_base)) + (p.costo_transporte ? dato('Transporte por unidad', money(p.costo_transporte)) + dato('Costo total', money(p.precio_base + p.costo_transporte)) : '') + dato('Ganancia', `${Number(p.pct_ganancia).toLocaleString('es-CO')} %`) + dato('IVA', `${Number(p.pct_iva).toLocaleString('es-CO')} %`) : ''}</dl>
        </div></article>
      ${editor ? '<section class="fotos" id="d-fotos" aria-label="Galería del producto"></section>' : ''}
      <div class="dlg-actions">${editor ? '<button class="btn" type="button" data-editar>Editar</button>' : ''}<button class="btn primary" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide', protegido: editor });
    const pintar = lista => galeria(d.querySelector('.detalle-galeria'), lista, { alt: p.nombre, respaldo: p.imagen_url });
    pintar(fotos.map(f => ({ grande: f.grandeUrl, mini: f.miniUrl })));
    let cambio = false, gal = null;
    // la galería de arriba muestra cómo QUEDARÍA mientras hay cambios pendientes
    if (editor) gal = seccionFotos(d.querySelector('#d-fotos'), p.id, { inicial: fotos, onVista: pintar, onCambio: () => { cambio = true; } });
    // con cambios sin guardar en la galería, cerrar pide confirmación (la X también)
    const salir = async () => !gal?.pendientes() || confirmar('Hay cambios en la galería sin guardar. Si sales ahora, se pierden.',
      { titulo: '¿Descartar los cambios de la galería?', aceptar: 'Salir sin guardar', cancelar: 'Seguir editando', peligro: true });
    d.puedeCerrar = salir;
    d.addEventListener('close', () => { if (cambio) cargar(); });
    d.querySelector('[data-cerrar]').onclick = async () => { if (await salir()) d.close(); };
    d.querySelector('[data-editar]')?.addEventListener('click', async () => {
      if (!(await salir())) return;
      const recargar = cambio; cambio = false; d.close();
      if (recargar) await cargar();   // el formulario debe mostrar la foto principal recién elegida
      formulario(data.find(x => x.id === p.id) || p);
    });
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
  rows.addEventListener('click', async e => {
    const b = e.target.closest('[data-acc]'); if (!b) return;
    const p = data.find(x => x.id === Number(b.closest('tr').dataset.id)); if (!p) return;
    if (b.dataset.acc === 'detalle') return detalle(p);   // todos los que ven el inventario
    if (!editor) return;
    if (b.dataset.acc === 'editar') return formulario(p);
    if (p.activo === false) { try { await api(`/productos/${p.id}/activo`, { method: 'PATCH', body: { activo: true } }); toast('Producto activado'); await cargar(); } catch (ex) { toast(ex.message, 'error'); } }
    else confirmarDesactivar(p);
  });
  if (editor) {
    root.querySelector('#nuevo').onclick = () => formulario();
    root.querySelector('#inactivos').addEventListener('change', async e => { st.inactivos = e.target.checked; try { await cargar(); } catch (ex) { toast(ex.message, 'error'); } });
  }
  draw();
}
