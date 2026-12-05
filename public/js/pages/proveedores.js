import { api } from '../api.js';
import { esc, avatar, norm, debounce, stars, fmtTel, urlWhatsapp, copiar, toast, dialogo, money, img, settleImages, botonIcono, enlaceIcono, fechaHora, fechaDia } from '../ui.js';
import { formularioProveedor } from '../proveedor-form.js';
export const title = 'Proveedores';

export async function render(root, { user, alive }) {
  const editor = user.permisos.includes('proveedores.editar');
  let [data, info, categorias] = await Promise.all([api('/proveedores'), api('/catalogo/info').catch(() => ({})), api('/categorias').catch(() => [])]);
  if (!alive()) return;
  const deEmpresa = info.nombre ? `, le escribimos de ${info.nombre}` : '';   // el nombre sale de Parámetros
  const nombresCat = p => (p.categorias || []).map(c => c.nombre);   // un proveedor puede tener varias categorías
  // filtros desde las categorías activas (también las que aún no tienen proveedores, como una categoría nueva)
  const cats = [...new Set([...categorias.map(c => c.nombre), ...data.flatMap(nombresCat)])].sort((a, b) => a.localeCompare(b, 'es'));
  const st = { q: '', cat: '' };
  root.innerHTML = `<div class="page-head"><div><h1>Proveedores</h1><p id="count"></p></div>${editor ? '<button class="btn primary" id="nuevo" type="button">Nuevo proveedor</button>' : ''}</div>
    <div class="toolbar"><input class="input" id="q" type="search" placeholder="Buscar por nombre o ciudad…" aria-label="Buscar"></div>
    <div class="chips" style="margin-bottom:1rem" id="chips">${['', ...cats].map(c => `<button class="chip" type="button" data-c="${esc(c)}" aria-pressed="${c === ''}">${esc(c || 'Todas')}</button>`).join('')}</div>
    <div class="grid cards" id="list"></div>`;
  const list = root.querySelector('#list'), count = root.querySelector('#count');

  // En el computador no existe "llamar": el número se muestra y, al pulsarlo, se copia
  const numero = p => p.telefono
    ? `<button class="copiable" type="button" data-copiar="${esc(p.telefono)}" title="Copiar teléfono">${esc(fmtTel(p.telefono))}</button>${!p.whatsapp ? ' <span class="badge">Sin WhatsApp</span>' : ''}${p.numero_repetido ? ' <span class="badge warn" title="Otro proveedor tiene el mismo teléfono o WhatsApp. Edítalo y deja el número de esta empresa.">Número repetido</span>' : ''}`
    : '<span class="muted">Sin teléfono</span>';
  // Acciones con íconos (con globo de ayuda) para ahorrar espacio en la tarjeta
  const acciones = p => {
    const b = [];
    if (p.whatsapp) b.push(enlaceIcono('chat', 'WhatsApp', urlWhatsapp(p.whatsapp, `Hola ${p.nombre}${deEmpresa}.`), 'target="_blank" rel="noopener noreferrer"', `Escribir por WhatsApp a ${p.nombre}`));
    if (p.telefono) b.push(botonIcono('copy', 'Copiar teléfono', `data-copiar="${esc(p.telefono)}"`, `Copiar el teléfono de ${p.nombre}`));
    if (p.correo) b.push(enlaceIcono('mail', 'Correo', `mailto:${p.correo}`, '', `Escribir un correo a ${p.nombre}`));
    b.push(botonIcono('list', `Artículos (${p.productos ?? 0})`, `data-detalle="${p.id}"`, `Ver los ${p.productos ?? 0} artículos de ${p.nombre}`));
    if (editor) b.push(botonIcono('edit', 'Editar', `data-editar="${p.id}"`, `Editar a ${p.nombre}`));
    return b.length ? `<div class="acts prov-acts">${b.join('')}</div>` : '';
  };  function draw() {
    const q = norm(st.q);
    const rows = data.filter(p => (!st.cat || nombresCat(p).includes(st.cat)) && (!q || norm(p.nombre + ' ' + (p.ciudad || '')).includes(q)));
    count.textContent = `${rows.length} de ${data.length} proveedores`;
    list.innerHTML = rows.map(p => `<article class="card prov-card">
      <header>${avatar(p.nombre, p.logo_url, 'logo')}<div><h3>${esc(p.nombre)}</h3><div class="prov-cats">${nombresCat(p).length ? nombresCat(p).map(n => `<span class="badge">${esc(n)}</span>`).join('') : '<span class="badge">Sin categoría</span>'}</div></div></header>
      <div>${stars(p.promedio, p.calificaciones)}</div>
      <dl><div>${esc(p.ciudad || '—')}</div><div>${numero(p)}</div>${p.correo ? `<div>${esc(p.correo)}</div>` : ''}</dl>
      ${acciones(p)}</article>`).join('')
      || (st.cat && !st.q ? `<div class="card empty" style="grid-column:1/-1"><h2>Aún no hay proveedores de ${esc(st.cat)}</h2><p>${editor ? 'Créalo con «Nuevo proveedor» o marca esta categoría en uno existente.' : 'Aún no se han registrado.'}</p></div>`
        : '<div class="card empty" style="grid-column:1/-1"><h2>Sin resultados</h2><p>Prueba con otra búsqueda o categoría.</p></div>');
  }
  // Tras guardar se recarga la lista: el «Número repetido» depende también de los otros proveedores
  // (al corregir uno, su pareja deja de estar repetida), y la respuesta de guardar no lo trae.
  async function recargar(fila) {
    try { data = await api('/proveedores'); } catch (ex) { toast(ex.message, 'error'); if (fila) Object.assign(data.find(x => x.id === fila.id) || {}, fila); }
    if (alive()) draw();
  }
  list.addEventListener('click', async e => {
    const c = e.target.closest('[data-copiar]');
    if (c) return copiar(c.dataset.copiar, 'Teléfono copiado exitosamente');
    const det = e.target.closest('[data-detalle]');
    if (det) return detalle(data.find(x => x.id === Number(det.dataset.detalle)));
    const ed = e.target.closest('[data-editar]');
    if (!ed) return;
    const p = data.find(x => x.id === Number(ed.dataset.editar));
    let opciones; try { opciones = await api('/proveedores/opciones'); } catch (ex) { toast(ex.message, 'error'); return; }
    formularioProveedor({ p, opciones, alGuardar: recargar });
  });
  // Detalle del proveedor: sus datos y el listado de artículos que suministra
  const NIVEL = p => p.stock <= 0 ? ['agotado', 'Agotado'] : p.stock <= p.stock_minimo ? ['bajo', 'Bajo'] : p.stock <= p.stock_minimo * 2 ? ['medio', 'Medio'] : ['alto', 'Alto'];
  async function detalle(p) {
    let items, personas;
    try { [items, personas] = await Promise.all([api(`/proveedores/${p.id}/productos`), api(`/proveedores/${p.id}/contactos`).catch(() => [])]); } catch (ex) { toast(ex.message, 'error'); return; }
    const costos = items.some(i => 'precio_base' in i), activos = items.filter(i => i.activo);
    const d = dialogo(`<div class="dlg-prod">${avatar(p.nombre, p.logo_url, 'xl logo')}<div><h2>${esc(p.nombre)}</h2>
        <p class="muted">${esc(nombresCat(p).join(' · ') || 'Sin categoría')}${p.ciudad ? ` · ${esc(p.ciudad)}` : ''}</p>${stars(p.promedio, p.calificaciones)}</div></div>
      <dl class="detalle-datos" style="margin:1rem 0">${p.telefono ? `<div><dt>Teléfono</dt><dd>${esc(fmtTel(p.telefono))}</dd></div>` : ''}${p.correo ? `<div><dt>Correo</dt><dd>${esc(p.correo)}</dd></div>` : ''}
        ${p.direccion ? `<div><dt>Dirección</dt><dd>${esc(p.direccion)}</dd></div>` : ''}${p.numero_doc ? `<div><dt>Documento</dt><dd>${esc(`${p.tipo_doc || ''} ${p.numero_doc}`.trim())}</dd></div>` : ''}</dl>
      <h3 style="margin-bottom:.5rem">Artículos que suministra <span class="muted">(${activos.length} activos${items.length > activos.length ? `, ${items.length - activos.length} inactivos` : ''})</span></h3>
      ${items.length ? `<div class="table-wrap"><table><thead><tr><th>Artículo</th><th class="num">Precio</th>${costos ? '<th class="num">Costo</th>' : ''}<th class="num">Disponibles</th></tr></thead><tbody>
        ${items.map(i => { const [n, t] = NIVEL(i); return `<tr class="${i.activo ? '' : 'row-off'}"><td><div class="prod">${img(i.foto_mini_url || i.imagen_url, '')}<strong>${esc(i.nombre)}</strong>${i.activo ? '' : ' <span class="badge">Inactivo</span>'}</div></td>
          <td class="num precio-col">${money(i.precio_venta)}</td>${costos ? `<td class="num">${money(i.precio_base)}</td>` : ''}
          <td class="num"><span class="uds ${n}">${i.stock.toLocaleString('es-CO')} <small>${t}</small></span></td></tr>`; }).join('')}</tbody></table></div>`
        : '<p class="muted">Este proveedor aún no tiene artículos. Se asignan desde Inventario, al crear o editar un producto de alguna de sus categorías.</p>'}
      ${personas.length ? `<h3 style="margin:1.2rem 0 .5rem">Personas de la empresa</h3><div class="table-wrap"><table><thead><tr><th>Persona</th><th>Papel</th><th>Desde</th><th>Hasta</th><th>Estado</th></tr></thead><tbody>
        ${personas.map(h => `<tr class="${h.vigente ? '' : 'row-off'}"><td><strong>${esc(`${h.nombre} ${h.apellidos}`.trim())}</strong>${h.telefono || h.email ? `<small class="muted" style="display:block">${esc([h.telefono && fmtTel(h.telefono), h.email].filter(Boolean).join(' · '))}</small>` : ''}</td>
          <td>${h.tipo === 'titular' ? 'Titular' : 'Contacto'}</td><td class="nowrap" title="${esc(fechaHora(h.desde))}">${esc(fechaDia(h.desde))}</td><td class="nowrap" title="${h.hasta ? esc(fechaHora(h.hasta)) : ''}">${h.hasta ? esc(fechaDia(h.hasta)) : '—'}</td><td><span class="badge ${h.vigente ? 'ok' : ''}">${h.vigente ? 'Vigente' : 'Inactiva'}</span></td></tr>`).join('')}</tbody></table></div>` : ''}
      <div class="dlg-actions"><button class="btn primary" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide' });
    settleImages(d);
    d.querySelector('[data-cerrar]').onclick = () => d.close();
  }
  if (editor) root.querySelector('#nuevo').onclick = async () => {
    let opciones; try { opciones = await api('/proveedores/opciones'); } catch (ex) { toast(ex.message, 'error'); return; }
    formularioProveedor({ opciones, alGuardar: recargar });
  };
  root.querySelector('#q').addEventListener('input', debounce(e => { st.q = e.target.value; draw(); }));
  root.querySelector('#chips').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    st.cat = b.dataset.c; root.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === b))); draw();
  });
  draw();
}
