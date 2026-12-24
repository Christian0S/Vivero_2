import { api } from '../api.js';
import { esc, moneda, img, norm, conPausa, dialogo, confirmar, mostrarAviso, marcarImagenesCargadas, botonIcono, listaCaracteristicas, guardarSoloConCambios } from '../ui.js';
import { calcularPrecioVenta, precioSugerido, gananciaDesdePrecio } from '../prices.js';
import { campoNumero, leerNumero, ponerNumero } from '../numbers.js';
import { prepararFoto, seccionFotos } from '../product-photos.js';
import { galeria } from '../gallery.js';
import { pesos } from '../supplier-catalog.js';
import { filtroEstado, filtroCategoria } from '../filters.js';
import { escribirWhatsapp } from '../whatsapp.js';
export const titulo = 'Inventario';

// Nivel de unidades frente al mínimo de cada producto (que se muestra al lado): Alto (más del doble del mínimo), Medio
// (hasta el doble), Bajo (en el mínimo o menos), Agotado (0).
// El color y la palabra van juntos: no se depende solo del color.
const nivelUnidades = p => p.stock <= 0 ? ['agotado', 'Agotado'] : p.stock <= p.stock_minimo ? ['bajo', 'Bajo']
  : p.stock <= p.stock_minimo * 2 ? ['medio', 'Medio'] : ['alto', 'Alto'];

export async function mostrar(root, { usuario, parametros, vivo }) {
  // Un permiso por acción; «gestiona» (cualquiera además de ver) muestra costos, proveedores y los desactivados.
  // EN: One permission per action; «gestiona» (any besides view) shows costs, suppliers and inactive ones.
  const puede = p => usuario.permisos.includes(p);
  const editar = puede('inventario.editar'), desactivar = puede('inventario.desactivar'), eliminar = puede('inventario.eliminar');
  // Costos, ganancia y el precio de cada proveedor: solo con su permiso; crear lo necesita (se llenan al crear).
  // EN: Costs, margin and each supplier's price: only with their permission; creating needs it.
  const costos = puede('inventario.costos'), crear = puede('inventario.crear') && costos, contactar = puede('proveedores.contactar');
  const editor = crear || editar || desactivar || eliminar;
  const st = { q: '', bajo: parametros.get('bajo') === '1' };
  // Categorías de su tabla (no de los productos): así salen también las nuevas, aún sin productos.
  // EN: Categories from their table (not products): new ones show up even without products.
  let [data, categorias] = await Promise.all([api('/productos'), api('/categorias')]);
  if (!vivo()) return;

  root.innerHTML = `<div class="page-head"><div><h1>Inventario</h1><p id="count"></p></div>${crear ? '<button class="btn primary" id="nuevo" type="button">Nuevo producto</button>' : ''}</div>
    <div class="toolbar">
      <input class="input" id="q" type="search" placeholder="Buscar por producto, alias o proveedor…" aria-label="Buscar">
      <div id="filtro-cat"></div>${editor ? '<div id="estados"></div>' : ''}
      <label class="switch"><input type="checkbox" id="bajo" ${st.bajo ? 'checked' : ''}> Solo pocas unidades</label>
    </div>
    <div class="card"><div class="table-wrap"><table><thead><tr>${editor ? '<th class="acts-col"><span class="sr-only">Acciones</span></th>' : ''}<th>Producto</th><th class="num">Precio</th><th class="num">Disponibles</th><th>Categoría</th><th>Proveedores</th></tr></thead><tbody id="rows"></tbody></table></div></div>`;

  const filas = root.querySelector('#rows'), contador = root.querySelector('#count');
  function repintar() {
    const q = norm(st.q);
    const cat = fCat.nombre();
    const filtrados = data.filter(p => (!fEstado || fEstado.coincide(p.activo)) && (!cat || p.categoria === cat) && (!st.bajo || p.stock <= p.stock_minimo) && (!q || norm(p.nombre + ' ' + (p.alias || '') + ' ' + (p.proveedor || '')).includes(q)));
    contador.textContent = `${filtrados.length} de ${data.length} productos`;
    if (fEstado && todos) fEstado.contar(data.filter(p => p.activo === false).length);
    filas.innerHTML = filtrados.map(p => {
      const inactivo = p.activo === false;
      const [nivel, etiqueta] = nivelUnidades(p);
      // Acciones a la IZQUIERDA y solo con íconos: en el celular se alcanzan sin desplazar la tabla.
      // EN: Actions on the LEFT, icon-only: reachable on mobile without scrolling the table.
      const verbo = inactivo ? 'Activar' : 'Desactivar';
      const acciones = editor ? `<td class="acts-col"><div class="acts">${editar ? botonIcono('edit', 'Editar', 'data-acc="editar"', `Editar ${p.nombre}`) : ''}${
        desactivar ? botonIcono(inactivo ? 'eye' : 'eyeOff', verbo, 'data-acc="activo"', `${verbo} ${p.nombre}`) : ''}</div></td>` : '';
      return `<tr class="${inactivo ? 'row-off' : ''}" data-id="${p.id}">${acciones}<td><button class="prod prod-abrir" type="button" data-acc="detalle" aria-label="Ver detalle de ${esc(p.nombre)}">${img(p.foto_mini_url || p.imagen_url, '')}<span><strong>${esc(p.nombre)}</strong>${p.alias ? `<small>${esc(p.alias)}</small>` : ''}</span>${inactivo ? ' <span class="badge">Inactivo</span>' : ''}</button></td>
        <td class="num precio-col">${moneda(p.precio_venta)}</td>
        <td class="num"><span class="uds ${nivel}">${p.stock.toLocaleString('es-CO')} <small>${etiqueta}</small></span><small class="uds-min">mínimo ${p.stock_minimo.toLocaleString('es-CO')}</small></td>
        <td>${esc(p.categoria || '—')}</td><td>${esc(p.proveedor || '—')}</td></tr>`;
    }).join('') || `<tr><td colspan="${editor ? 6 : 5}" class="empty">No hay productos con esos filtros.</td></tr>`;
    marcarImagenesCargadas(filas);
  }
  // «Inactivos» y «Todos» piden también los inactivos (solo quien edita los ve).
  // EN: «Inactivos» and «Todos» also fetch inactive ones (editors only).
  let todos = false;
  const cargar = async () => { todos = !!fEstado && fEstado.valor() !== 'activos'; data = await api('/productos' + (todos ? '?inactivos=1' : '')); repintar(); };
  const fEstado = editor ? filtroEstado(root.querySelector('#estados'), { pantalla: 'inventario', alCambiar: () => cargar().catch(ex => mostrarAviso(ex.message, 'error')) }) : null;
  const fCat = filtroCategoria(root.querySelector('#filtro-cat'), { pantalla: 'inventario', categorias: categorias.map(c => ({ id: c.id, nombre: c.nombre })), alCambiar: () => repintar() });

  // ── Formulario de producto (crear y editar) ── | EN: ── Product form (create and edit) ──
  async function formulario(p) {
    let op;
    let valoresPrevios = [];
    try {
      [op, categorias, valoresPrevios] = await Promise.all([api('/productos/opciones'), api('/categorias'), p ? api(`/productos/${p.id}/caracteristicas`) : []]);
    } catch (ex) { mostrarAviso(ex.message, 'error'); return; }
    // Lo escrito se recuerda aunque se cambie de categoría y se vuelva.
    // EN: Typed values survive switching category and back.
    const valores = Object.fromEntries(valoresPrevios.map(k => [k.id, k.valor]));
    const v = p || { nombre: '', alias: '', descripcion: '', categoria_id: '', proveedores: [], precio_base: '', costo_transporte: 0, pct_ganancia: 20, pct_iva: op.defaults.iva, stock: 0, stock_minimo: op.defaults.stock_minimo };
    const sel = (valor, items, vacio) => `<option value="">${vacio}</option>${items.map(i => `<option value="${i.id}" ${i.id === valor ? 'selected' : ''}>${esc(i.etiqueta)}</option>`).join('')}`;
    // Al editar, la foto principal (o la de la categoría si no tiene) acompaña al título y se cambia desde el ícono.
    // Las demás fotos son para el detalle del producto.
    const d = dialogo(`${p ? `<div class="dlg-prod"><div class="foto-editable">${img(p.foto_mini_url || p.imagen_url, '', 'foto-actual')}
        ${botonIcono('camera', p.foto_mini_url ? 'Cambiar foto' : 'Agregar foto', 'data-foto="elegir"', `${p.foto_mini_url ? 'Cambiar' : 'Agregar'} la foto principal de ${p.nombre}`)}
        ${p.foto_mini_url && eliminar ? botonIcono('trash', 'Quitar foto', 'data-foto="quitar"', `Quitar la foto principal de ${p.nombre}`) : ''}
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
        </div>
        <div class="field"><label for="f-des">Descripción <span class="muted">(opcional)</span></label><textarea class="input" id="f-des" maxlength="500">${esc(v.descripcion || '')}</textarea></div>
        <div class="grupo-costos" ${costos ? '' : 'hidden'}>
        <p class="form-section" id="f-provs-tit">Proveedores que lo suministran</p>
        <div class="provs" role="group" aria-labelledby="f-provs-tit">
          <ul class="provs-lista" id="f-provs-lista"></ul>
          <div class="field provs-agregar"><label for="f-prov">Agregar un proveedor</label><select class="input" id="f-prov"></select>
            <span class="hint" id="f-prov-nota">Las unidades son unas solas, vengan de quien vengan. Si el proveedor no tiene el producto en su catálogo, al guardar se le crea un artículo con él (con el costo unitario como precio).</span></div>
          <input type="hidden" id="f-provs">
        </div>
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
        </div>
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
    // Montos y cantidades con separador de miles al escribir; ganancia e IVA admiten 2 decimales.
    // EN: Amounts and quantities get thousands separators while typing; margin and VAT allow 2 decimals.
    ['#f-base', '#f-tra', '#f-precio', '#f-stock', '#f-min'].forEach(id => campoNumero($(id)));
    // Costo total = costo unitario + transporte; sobre él se calculan el precio sugerido y la ganancia.
    // EN: Total cost = unit cost + transport; suggested price and margin are based on it.
    const costo = () => { const b = num('#f-base'), tr = num('#f-tra') ?? 0; return b === null || !Number.isFinite(b) || !Number.isFinite(tr) ? null : b + tr; };
    const verTotal = () => { const c = costo(); $('#f-total').textContent = c !== null ? moneda(c) : '—'; };
    ['#f-gan', '#f-iva'].forEach(id => campoNumero($(id), { decimales: 2 }));
    const num = id => leerNumero($(id).value);
    // Foto principal PENDIENTE: se prepara y se ve como vista previa, pero solo se sube al pulsar «Guardar cambios».
    // «Cancelar» (o cerrar) la descarta sin tocar nada. Quitar la principal también queda PENDIENTE hasta guardar. Si
    // hay fotos en la galería, la más antigua pasa a ser la principal.
    // ctrl: «Guardar cambios» solo con cambios (al editar).
    // EN: ctrl: «Guardar cambios» only with changes (when editing).
    let fotoPendiente = null, quitarPrincipal = false, ctrl = null;
    const revisar = () => ctrl?.revisar();
    if (p) {
      marcarImagenesCargadas(d);
      const caja = $('.foto-editable'), boton = $('[data-foto="elegir"]'), entrada = $('#f-foto');
      const original = $('.foto-actual img').getAttribute('src');
      const nota = texto => { $('#f-foto-nota span').textContent = texto; $('#f-foto-nota').hidden = !texto; };
      boton.addEventListener('click', () => entrada.click());
      entrada.addEventListener('change', async () => {
        const archivo = entrada.files[0]; entrada.value = '';
        if (!archivo) return;
        caja.classList.add('subiendo'); boton.disabled = true;
        try {
          fotoPendiente = await prepararFoto(archivo); quitarPrincipal = false; d.marcarCambios();
          $('.foto-actual img').src = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(fotoPendiente.mini); });
          nota('Foto nueva: se guarda al pulsar «Guardar cambios».'); revisar();
        } catch (ex) { mostrarAviso(ex.message, 'error'); }
        finally { caja.classList.remove('subiendo'); boton.disabled = false; }
      });
      $('[data-foto="quitar"]')?.addEventListener('click', () => {
        fotoPendiente = null; quitarPrincipal = true; d.marcarCambios();
        // Vista previa: la imagen de su categoría. | EN: Preview: its category image.
        $('.foto-actual img').src = p.imagen_url || original;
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
      nP.innerHTML = `Valor exacto de la operación: <strong>${moneda(calcularPrecioVenta(a, g, i))}</strong> · sugerido: ${moneda(sug)}`
        + (ok(pv) && pv !== sug ? ' <button type="button" class="btn sm" id="f-usar">Usar sugerido</button>' : '');
      $('#f-usar')?.addEventListener('click', () => { ponerNumero($('#f-precio'), sug); precioAMano(); revisar(); });
      const real = ok(pv) ? gananciaDesdePrecio(pv, a, i) : null;
      nG.textContent = real !== null && pv !== sug && Math.abs(real - g) >= 0.005 ? `Ganancia real con este precio: ${pct(real)}` : '';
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
    // Proveedores que suministran el producto (ninguno, uno o varios). Cada uno enlaza un artículo de su catálogo
    // (así se ve su precio por unidad al lado del de los demás) o, si no lo tiene, se le crea uno con el producto al
    // guardar. Si un proveedor no tiene la categoría del producto, se le agrega al guardar.
    // [{ proveedor_id, nombre, activo, articulo_id, articulo, precio, unidad, articulo_activo }]
    // EN: one entry per supplier with its linked catalog item.
    const provs = (v.proveedores || []).map(x => ({ ...x }));
    const articulosDe = id => op.articulos.filter(a => a.proveedor_id === id);
    const etiquetaArt = a => `${a.nombre} · ${pesos(a.precio)} por ${a.unidad.toLowerCase()}`;
    const pintarProveedores = () => {
      const cat = Number($('#f-cat').value) || null;
      $('#f-provs-lista').innerHTML = provs.map(x => {
        const arts = articulosDe(x.proveedor_id);
        // El enlazado ya no está activo: se conserva y se marca.
        // EN: The linked item is no longer active: kept and flagged.
        if (x.articulo_id && !arts.some(a => a.id === x.articulo_id))
          arts.unshift({ id: x.articulo_id, nombre: `${x.articulo} (inactivo)`, precio: x.precio, unidad: x.unidad });
        const sid = `f-prov-art-${x.proveedor_id}`;
        return `<li class="provs-fila" data-prov="${x.proveedor_id}">
          <span class="provs-nombre"><strong>${esc(x.nombre)}</strong>${x.activo === false ? ' <span class="badge">Inactivo</span>' : ''}</span>
          <label class="sr-only" for="${sid}">Artículo del catálogo de ${esc(x.nombre)}</label>
          <select class="input" id="${sid}" data-art="${x.proveedor_id}">
            <option value="">Crear artículo con este producto</option>
            ${arts.map(a => `<option value="${a.id}" ${a.id === x.articulo_id ? 'selected' : ''}>${esc(etiquetaArt(a))}</option>`).join('')}
          </select>
          ${botonIcono('cerrar', `Quitar ${x.nombre}`, `data-quitar-prov="${x.proveedor_id}"`, `Quitar ${x.nombre} de los proveedores de este producto`)}</li>`;
      }).join('') || '<li class="provs-vacia muted">Ningún proveedor todavía.</li>';
      // Para agregar: los activos que no están; primero los que ya tienen la categoría del producto.
      // EN: To add: active ones not yet listed; those with the product's category first.
      const libres = op.proveedores.filter(x => !provs.some(y => y.proveedor_id === x.id));
      const deCat = libres.filter(x => cat && (x.categorias || [x.categoria_id]).includes(cat)), otros = libres.filter(x => !deCat.includes(x));
      const opciones = l => l.map(x => `<option value="${x.id}">${esc(x.nombre)}${x.activo === false ? ' (inactivo)' : ''}</option>`).join('');
      $('#f-prov').innerHTML = `<option value="">${libres.length ? 'Elige un proveedor…' : 'Ya están todos los proveedores activos'}</option>`
        + (deCat.length ? `<optgroup label="Con esta categoría">${opciones(deCat)}</optgroup>` : '')
        + (otros.length ? `<optgroup label="${cat ? 'Otros (se les agrega la categoría al guardar)' : 'Proveedores'}">${opciones(otros)}</optgroup>` : '');
      $('#f-prov').disabled = !libres.length;
      $('#f-provs').value = JSON.stringify(provs.map(x => [x.proveedor_id, x.articulo_id || null]));
    };
    const cambioProveedores = () => { pintarProveedores(); $('#f-provs').dispatchEvent(new Event('change', { bubbles: true })); };
    $('#f-prov').addEventListener('change', () => {
      const x = op.proveedores.find(y => y.id === Number($('#f-prov').value));
      if (!x) return;
      const arts = articulosDe(x.id), cat = Number($('#f-cat').value) || null;
      // Si su catálogo ya tiene un artículo con el mismo nombre del producto, se propone enlazarlo; si no, se le crea
      // uno con el producto al guardar.
      // EN: If its catalog already has an item named like the product, suggest linking it; otherwise one is created.
      const nombre = $('#f-nom').value.trim().replace(/\s+/g, ' ').toLowerCase();
      const a = nombre ? arts.find(y => y.nombre.trim().replace(/\s+/g, ' ').toLowerCase() === nombre && (!cat || y.categoria_id === cat)) ?? null : null;
      provs.push({ proveedor_id: x.id, nombre: x.nombre, activo: x.activo !== false, articulo_id: a?.id ?? null, articulo: a?.nombre, precio: a?.precio, unidad: a?.unidad });
      cambioProveedores();
      d.querySelector(`[data-art="${x.id}"]`)?.focus();
    });
    $('#f-provs-lista').addEventListener('change', e => {
      const s = e.target.closest('[data-art]'); if (!s) return;
      const x = provs.find(y => y.proveedor_id === Number(s.dataset.art)), a = op.articulos.find(y => y.id === Number(s.value));
      if (a) Object.assign(x, { articulo_id: a.id, articulo: a.nombre, precio: a.precio, unidad: a.unidad });
      else if (!s.value) Object.assign(x, { articulo_id: null });
      $('#f-provs').value = JSON.stringify(provs.map(y => [y.proveedor_id, y.articulo_id || null]));
    });
    $('#f-provs-lista').addEventListener('click', e => {
      const b = e.target.closest('[data-quitar-prov]'); if (!b) return;
      const i = provs.findIndex(y => y.proveedor_id === Number(b.dataset.quitarProv));
      if (i >= 0) provs.splice(i, 1);
      cambioProveedores();
      (d.querySelector('[data-quitar-prov]') || $('#f-prov')).focus();
    });
    // Características de la categoría elegida (las define el administrador en Categorías).
    // EN: Features of the chosen category (defined by the admin in Categories).
    const leerCars = () => d.querySelectorAll('[data-car]').forEach(control => { valores[control.dataset.car] = control.dataset.tipo === 'numero' ? (control.value.trim() ? String(leerNumero(control.value)) : '') : control.value; });
    const pintarCars = () => {
      const cat = categorias.find(c => c.id === Number($('#f-cat').value));
      const lista = cat?.caracteristicas || [];
      const campo = k => {
        const v = valores[k.id] ?? '', id = `f-car-${k.id}`, lab = `<label for="${id}">${esc(k.nombre)}${k.unidad ? ` <span class="muted">(${esc(k.unidad)})</span>` : ''}${k.publico ? '' : ' <span class="muted">· interna</span>'}</label>`;
        const atributos = `id="${id}" data-car="${k.id}" data-tipo="${k.tipo}"`;
        if (k.tipo === 'opciones') return `<div class="field">${lab}<select class="input" ${atributos}><option value="">Sin especificar</option>${k.opciones.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;
        if (k.tipo === 'si_no') return `<div class="field">${lab}<select class="input" ${atributos}><option value="">Sin especificar</option><option value="si" ${v === 'si' ? 'selected' : ''}>Sí</option><option value="no" ${v === 'no' ? 'selected' : ''}>No</option></select></div>`;
        if (k.tipo === 'numero') return `<div class="field">${lab}<input class="input" ${atributos} value="${esc(v ? String(v).replace('.', ',') : '')}"></div>`;
        return `<div class="field">${lab}<input class="input" ${atributos} maxlength="120" value="${esc(v)}"></div>`;
      };
      $('#f-cars').innerHTML = !cat ? '' : lista.length ? `<p class="form-section">Características de ${esc(cat.nombre)}</p><div class="form-2">${lista.map(campo).join('')}</div>`
        : `<p class="hint">La categoría ${esc(cat.nombre)} aún no tiene características. Se definen en Categorías.</p>`;
      d.querySelectorAll('[data-tipo="numero"]').forEach(control => campoNumero(control, { decimales: 2 }));
    };
    $('#f-cat').addEventListener('change', () => { leerCars(); pintarProveedores(); pintarCars(); });
    pintarProveedores(); pintarCars();
    ['#f-base', '#f-tra', '#f-gan', '#f-iva'].forEach(id => $(id).addEventListener('input', vista));
    $('#f-precio').addEventListener('input', precioAMano);
    // al editar se respeta el precio guardado; al crear se propone el sugerido
    // EN: editing keeps the saved price; creating proposes the suggested one
    if (p) notas(); else vista();
    if (p) ctrl = guardarSoloConCambios($('form'), { extra: () => fotoPendiente || quitarPrincipal });
    // el aviso se va apenas empiezas a corregir | EN: the warning goes away as soon as you start fixing
    $('form').addEventListener('input', () => { err.hidden = true; });
    $('[data-cancel]').onclick = () => d.close();
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true; const botonEnvio = e.submitter; botonEnvio.disabled = true;
      const cuerpo = { nombre: $('#f-nom').value, alias: $('#f-ali').value, costo_transporte: num('#f-tra') ?? 0, descripcion: $('#f-des').value, categoria_id: Number($('#f-cat').value) || null,
        proveedores: provs.map(x => ({ proveedor_id: x.proveedor_id, articulo_id: x.articulo_id || null })),
        precio_base: num('#f-base'), pct_ganancia: num('#f-gan'), pct_iva: num('#f-iva'), precio_venta: num('#f-precio'), stock: num('#f-stock'), stock_minimo: num('#f-min'), caracteristicas: {} };
      for (const control of d.querySelectorAll('[data-car]')) {   // solo las de la categoría elegida; vacío = sin valor
        if (control.dataset.tipo === 'numero') { const n = leerNumero(control.value); if (Number.isNaN(n)) { err.textContent = `Revisa el número en «${control.closest('.field').querySelector('label').firstChild.textContent}»`; err.hidden = false; botonEnvio.disabled = false; return; } cuerpo.caracteristicas[control.dataset.car] = n; }
        else cuerpo.caracteristicas[control.dataset.car] = control.value || null;
      }
      // Sin permiso de costos no se envían: el servidor conserva los guardados.
      // EN: Without cost permission they are not sent.
      if (!costos) for (const k of ['precio_base', 'costo_transporte', 'pct_ganancia', 'pct_iva', 'precio_venta', 'proveedores']) delete cuerpo[k];
      let guardado;
      try { guardado = await api(p ? `/productos/${p.id}` : '/productos', { method: p ? 'PUT' : 'POST', body: cuerpo }); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; botonEnvio.disabled = false; revisar(); return; }
      // Primero se guardan los datos; solo si salió bien se sube la foto pendiente (la nueva queda principal y la
      // anterior como evidencia)
      // EN: Data is saved first; only then is the pending photo uploaded (the new one becomes main, the old one stays
      // as evidence)
      if (fotoPendiente) {
        try {
          await api(`/productos/${p.id}/fotos?reemplazar=1`, { method: 'POST',
            blob: new Blob([fotoPendiente.mini, fotoPendiente.grande], { type: 'image/webp' }), headers: { 'X-Mini-Bytes': String(fotoPendiente.mini.size) } });
        } catch (ex) { mostrarAviso(`Los datos se guardaron, pero la foto no: ${ex.message}`, 'error'); }
      }
      if (quitarPrincipal) {
        try {
          const principal = (await api(`/productos/${p.id}/fotos`)).find(f => f.principal);
          // queda guardada como evidencia | EN: kept as evidence
          if (principal) await api(`/productos/${p.id}/fotos/${principal.id}`, { method: 'DELETE' });
        } catch (ex) { mostrarAviso(`Los datos se guardaron, pero la foto no se pudo quitar: ${ex.message}`, 'error'); }
      }
      const agregada = guardado?.categoria_agregada_a || [], creados = guardado?.articulos_creados || [];
      d.close(); mostrarAviso((p ? 'Producto actualizado' : 'Producto creado') + (agregada.length ? `. La categoría se agregó a: ${agregada.join(', ')}` : '')
        + (creados.length ? `. Se agregó al catálogo de: ${creados.map(x => x.proveedor).join(', ')}` : '')); await cargar();
    });
    $('#f-nom').focus();
  }

  // ── Detalle del producto: galería, descripción y datos. Quien edita administra aquí la galería. ──
  // EN: ── Product detail: gallery, description and data. Editors manage the gallery here. ──
  async function detalle(p) {
    let fotos;
    let cars;
    try { [fotos, cars] = await Promise.all([api(`/productos/${p.id}/fotos`), api(`/productos/${p.id}/caracteristicas`)]); } catch (ex) { mostrarAviso(ex.message, 'error'); return; }
    const [nivel, aviso] = nivelUnidades(p);
    const dato = (t, v) => `<div><dt>${t}</dt><dd>${v}</dd></div>`;
    const d = dialogo(`<article class="detalle">
        <div class="detalle-galeria"></div>
        <div class="detalle-info">
          <span class="muted">${esc(p.categoria || '')}${p.activo === false ? ' · <span class="badge">Inactivo</span>' : ''}</span>
          <h2>${esc(p.nombre)}</h2>${p.alias ? `<p class="muted">Alias: ${esc(p.alias)}</p>` : ''}
          <div class="row"><span class="price">${moneda(p.precio_venta)}</span><span class="uds ${nivel}">${p.stock.toLocaleString('es-CO')} · ${aviso} (mín. ${p.stock_minimo.toLocaleString('es-CO')})</span></div>
          ${p.descripcion ? `<p class="detalle-desc">${esc(p.descripcion)}</p>` : '<p class="muted">Sin descripción.</p>'}
          ${listaCaracteristicas(cars)}
          <dl class="detalle-datos">${dato('Mínimo de unidades', p.stock_minimo.toLocaleString('es-CO'))}${costos ? '' : dato('Proveedores', esc(p.proveedor || '—'))}
            ${costos ? dato('Costo unitario', moneda(p.precio_base)) + (p.costo_transporte ? dato('Transporte por unidad', moneda(p.costo_transporte)) + dato('Costo total', moneda(p.precio_base + p.costo_transporte)) : '') + dato('Ganancia', `${Number(p.pct_ganancia).toLocaleString('es-CO')} %`) + dato('IVA', `${Number(p.pct_iva).toLocaleString('es-CO')} %`) : ''}</dl>
        </div></article>
      ${costos ? seccionProveedores(p) : ''}
      ${editar ? '<section class="fotos" id="d-fotos" aria-label="Galería del producto"></section>' : ''}
      <div class="dlg-actions">${usuario.permisos.includes('auditoria.ver') ? `<a class="btn" href="#/auditoria?modulo=producto&registro=${p.id}" data-historial>Ver su historial</a>` : ''}${editar ? '<button class="btn" type="button" data-editar>Editar</button>' : ''}<button class="btn primary" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide', protegido: editor });
    const pintar = lista => galeria(d.querySelector('.detalle-galeria'), lista, { alt: p.nombre, respaldo: p.imagen_url });
    pintar(fotos.map(f => ({ grande: f.grandeUrl, mini: f.miniUrl })));
    let cambio = false, gal = null;
    // la galería de arriba muestra cómo QUEDARÍA mientras hay cambios pendientes
    // EN: the gallery above shows how it WOULD look while changes are pending
    if (editar) gal = seccionFotos(d.querySelector('#d-fotos'), p.id, { inicial: fotos, onVista: pintar, onCambio: () => { cambio = true; }, quitar: eliminar });
    // con cambios sin guardar en la galería, cerrar pide confirmación (la X también)
    // EN: with unsaved gallery changes, closing asks first (the X too)
    const salir = async () => !gal?.pendientes() || confirmar('Hay cambios en la galería sin guardar. Si sales ahora, se pierden.',
      { titulo: '¿Descartar los cambios de la galería?', aceptar: 'Salir sin guardar', cancelar: 'Seguir editando', peligro: true });
    d.puedeCerrar = salir;
    d.addEventListener('close', () => { if (cambio) cargar(); });
    d.querySelector('[data-cerrar]').onclick = async () => { if (await salir()) d.close(); };
    // «Ver su historial» lleva a la Auditoría filtrada por este producto. | EN: Opens the audit for this product.
    d.querySelector('[data-historial]')?.addEventListener('click', async e => { e.preventDefault(); if (await salir()) { d.close(); location.hash = e.currentTarget.getAttribute('href'); } });
    // Escribir a un proveedor sobre este producto (la plantilla de disponibilidad ya trae el producto y su artículo)
    // EN: Message a supplier about this product (the availability template already brings the product and its item)
    d.querySelector('.provs-detalle')?.addEventListener('click', e => {
      const b = e.target.closest('[data-wa-prv]'); if (!b) return;
      const x = p.proveedores.find(v => v.proveedor_id === Number(b.dataset.waPrv));
      escribirWhatsapp({ proveedor: { id: x.proveedor_id, nombre: x.nombre, whatsapp: x.whatsapp, activo: x.activo }, producto: { id: p.id, nombre: p.nombre, articulo: x.articulo }, usuario });
    });
    d.querySelector('[data-editar]')?.addEventListener('click', async () => {
      if (!(await salir())) return;
      const recargar = cambio; cambio = false; d.close();
      // el formulario debe mostrar la foto principal recién elegida
      // EN: the form must show the newly chosen main photo
      if (recargar) await cargar();
      formulario(data.find(x => x.id === p.id) || p);
    });
  }

  // Quién lo suministra y a qué precio (el de su catálogo, por su unidad; el más barato primero)
  // EN: Who supplies it and at what price (from their catalog, per their unit; cheapest first)
  function seccionProveedores(p) {
    const l = p.proveedores || [];
    return `<section class="card card-pad provs-detalle" aria-labelledby="d-provs"><h3 id="d-provs">Proveedores que lo suministran</h3>
      ${l.length ? `<div class="table-wrap"><table class="compacta"><thead><tr><th>Proveedor</th><th>Artículo de su catálogo</th><th class="num">Su precio</th><th><span class="sr-only">Escribir</span></th></tr></thead><tbody>
        ${l.map(x => `<tr><td>${esc(x.nombre)}${x.activo === false ? ' <span class="badge">Inactivo</span>' : ''}</td>
          <td>${x.articulo ? esc(x.articulo) + (x.articulo_activo === false ? ' <span class="badge">Inactivo</span>' : '') : '<span class="muted">Sin enlazar</span>'}</td>
          <td class="num">${x.precio != null ? `${pesos(x.precio)} <small class="muted">por ${esc(x.unidad.toLowerCase())}</small>` : '—'}</td>
          <td class="acts">${!contactar ? '' : x.whatsapp ? botonIcono('chat', 'WhatsApp', `data-wa-prv="${x.proveedor_id}"`, `Escribir por WhatsApp a ${x.nombre} sobre ${p.nombre}`) : '<span class="muted" title="Sin WhatsApp">—</span>'}</td></tr>`).join('')}
      </tbody></table></div><p class="hint">Es el precio que cada proveedor publica en su catálogo. El costo del producto se define al recibir el pedido.</p>`
      : '<p class="muted">Ningún proveedor todavía. Se agregan al editar el producto.</p>'}</section>`;
  }

  function confirmarDesactivar(p) {
    const d = dialogo(`<h2>¿Desactivar ${esc(p.nombre)}?</h2><p class="muted" style="margin:.4rem 0 1rem">Dejará de verse en el catálogo y en las alertas. No se borra: puedes activarlo de nuevo cuando quieras.</p>
      <div class="dlg-actions"><button class="btn" data-cancel type="button">Cancelar</button><button class="btn primary" id="ok" type="button">Desactivar</button></div>`);
    d.querySelector('[data-cancel]').onclick = () => d.close();
    d.querySelector('#ok').onclick = async () => {
      try { await api(`/productos/${p.id}/activo`, { method: 'PATCH', body: { activo: false } }); d.close(); mostrarAviso('Producto desactivado'); await cargar(); }
      catch (ex) { d.close(); mostrarAviso(ex.message, 'error'); }
    };
  }

  root.querySelector('#q').addEventListener('input', conPausa(e => { st.q = e.target.value; repintar(); }));
  root.querySelector('#bajo').addEventListener('change', e => { st.bajo = e.target.checked; repintar(); });
  filas.addEventListener('click', async e => {
    const b = e.target.closest('[data-acc]'); if (!b) return;
    const p = data.find(x => x.id === Number(b.closest('tr').dataset.id)); if (!p) return;
    // Todos los que ven el inventario. | EN: Everyone who sees the inventory.
    if (b.dataset.acc === 'detalle') return detalle(p);
    if (b.dataset.acc === 'editar') return editar && formulario(p);
    if (b.dataset.acc !== 'activo' || !desactivar) return;
    if (p.activo === false) { try { await api(`/productos/${p.id}/activo`, { method: 'PATCH', body: { activo: true } }); mostrarAviso('Producto activado'); await cargar(); } catch (ex) { mostrarAviso(ex.message, 'error'); } }
    else confirmarDesactivar(p);
  });
  if (crear) root.querySelector('#nuevo').onclick = () => formulario();
  // Se recuerda la elección de la sesión. | EN: The session's choice is remembered.
  if (fEstado && fEstado.valor() !== 'activos') await cargar(); else repintar();
}
