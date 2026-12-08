import { api } from '../api.js';
import { esc, icon, avatar, norm, debounce, stars, fmtTel, copiar, toast, dialogo, money, img, settleImages, botonIcono, enlaceIcono, fechaHora, fechaDia } from '../ui.js';
import { formularioProveedor } from '../proveedor-form.js';
import { dialogoPersonal, mostrarClavePersonal } from '../personal.js';
import { listaArticulos, pesos } from '../catalogo-proveedor.js';
import { filtroEstado, filtroCategoria } from '../filtros.js';
import { escribirWhatsapp } from '../whatsapp.js';
import { panelContactos, ultimoContacto } from '../historial-contacto.js';
export const title = 'Proveedores';

export async function render(root, { user, params, alive }) {
  const editor = user.permisos.includes('proveedores.editar');
  let [data, categorias] = await Promise.all([api('/proveedores'), api('/categorias').catch(() => [])]);
  if (!alive()) return;
  const nombresCat = p => (p.categorias || []).map(c => c.nombre);   // un proveedor puede tener varias categorías
  // 5B.13: la tarjeta muestra solo la principal y «+N» (las demás en el globo y en el detalle), para no sobrecargarla
  const etiquetasCat = p => {
    const n = nombresCat(p);
    if (!n.length) return '<span class="badge">Sin categoría</span>';
    return `<span class="badge">${esc(n[0])}</span>${n.length > 1 ? ` <span class="badge" title="${esc(n.slice(1).join(', '))}">+${n.length - 1}</span>` : ''}`;
  };
  // 5B.13: filtro de categoría con buscador: las categorías activas (también las que aún no tienen proveedores) y las que tengan los proveedores
  const porId = new Map(categorias.map(c => [c.id, { id: c.id, nombre: c.nombre }]));
  data.forEach(p => (p.categorias || []).forEach(c => porId.has(c.id) || porId.set(c.id, { id: c.id, nombre: c.nombre })));
  const cats = [...porId.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const st = { q: '' };
  root.innerHTML = `<div class="page-head"><div><h1>Proveedores</h1><p id="count"></p></div>${editor ? '<button class="btn primary" id="nuevo" type="button">Nuevo proveedor</button>' : ''}</div>
    <div class="toolbar"><input class="input" id="q" type="search" placeholder="Buscar por nombre o ciudad…" aria-label="Buscar">
      <div id="f-cat"></div><div id="estados"></div></div>
    <div class="grid cards" id="list"></div>`;
  const list = root.querySelector('#list'), count = root.querySelector('#count');
  const fEstado = filtroEstado(root.querySelector('#estados'), { pantalla: 'proveedores', alCambiar: () => draw() });
  const fCat = filtroCategoria(root.querySelector('#f-cat'), { pantalla: 'proveedores', categorias: cats, alCambiar: () => draw() });

  // En el computador no existe "llamar": el número se muestra y, al pulsarlo, se copia
  const numero = p => p.telefono
    ? `<button class="copiable" type="button" data-copiar="${esc(p.telefono)}" title="Copiar teléfono">${esc(fmtTel(p.telefono))}</button>${!p.whatsapp ? ' <span class="badge">Sin WhatsApp</span>' : ''}${p.numero_repetido ? ' <span class="badge warn" title="Otro proveedor tiene el mismo teléfono o WhatsApp. Edítalo y deja el número de esta empresa.">Número repetido</span>' : ''}`
    : '<span class="muted">Sin teléfono</span>';
  // Acciones con íconos (con globo de ayuda) para ahorrar espacio en la tarjeta
  const acciones = p => {
    const b = [];
    if (p.whatsapp) b.push(botonIcono('chat', 'WhatsApp', `data-wa="${p.id}"`, `Escribir por WhatsApp a ${p.nombre}`));   // 5C: con plantilla
    if (p.telefono) b.push(botonIcono('copy', 'Copiar teléfono', `data-copiar="${esc(p.telefono)}"`, `Copiar el teléfono de ${p.nombre}`));
    if (p.correo) b.push(enlaceIcono('mail', 'Correo', `mailto:${p.correo}`, '', `Escribir un correo a ${p.nombre}`));
    b.push(botonIcono('file', 'Ficha', `data-ficha="${p.id}"`, `Ver la ficha de ${p.nombre}: datos, personas e historial de contacto`));   // 5D
    b.push(botonIcono('list', `Artículos (${p.productos ?? 0})`, `data-detalle="${p.id}"`, `Ver los ${p.productos ?? 0} artículos de ${p.nombre}`));
    if (editor) b.push(botonIcono('edit', 'Editar', `data-editar="${p.id}"`, `Editar a ${p.nombre}`));
    if (editor) b.push(p.activo === false ? botonIcono('eye', 'Activar', `data-activar="${p.id}"`, `Activar de nuevo a ${p.nombre}`)
      : botonIcono('eyeOff', 'Desactivar', `data-desactivar="${p.id}"`, `Desactivar a ${p.nombre}`));
    return b.length ? `<div class="acts prov-acts">${b.join('')}</div>` : '';
  };  function draw() {
    const q = norm(st.q);
    const cat = fCat.valor();
    const rows = data.filter(p => fEstado.coincide(p.activo) && (!cat || (p.categorias || []).some(c => c.id === cat)) && (!q || norm(p.nombre + ' ' + (p.ciudad || '')).includes(q)));
    fEstado.contar(data.filter(p => p.activo === false).length);
    count.textContent = `${rows.length} de ${data.length} proveedores`;
    list.innerHTML = rows.map(p => `<article class="card prov-card${p.activo === false ? ' inactivo' : ''}">
      <header>${avatar(p.nombre, p.logo_url, 'logo')}<div><h3>${esc(p.nombre)}${p.activo === false ? ` <span class="badge danger" title="${esc(`${p.inactivo_motivo || 'Sin motivo'}${p.inactivo_en ? ` · desde el ${fechaDia(p.inactivo_en)}` : ''}`)}">Inactivo</span>` : ''}</h3><div class="prov-cats">${etiquetasCat(p)}</div></div></header>
      <div>${stars(p.promedio, p.calificaciones)}</div>
      <dl><div>${esc(p.ciudad || '—')}</div><div>${numero(p)}</div>${p.correo ? `<div>${esc(p.correo)}</div>` : ''}</dl>
      ${acciones(p)}</article>`).join('')
      || (cat && !st.q && fEstado.valor() === 'activos' ? `<div class="card empty" style="grid-column:1/-1"><h2>Aún no hay proveedores activos de ${esc(fCat.nombre())}</h2><p>${editor ? 'Créalo con «Nuevo proveedor» o marca esta categoría en uno existente.' : 'Aún no se han registrado.'}</p></div>`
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
    const wa = e.target.closest('[data-wa]');
    if (wa) return escribirWhatsapp({ proveedor: data.find(x => x.id === Number(wa.dataset.wa)), user });
    const det = e.target.closest('[data-detalle]');
    if (det) return detalle(data.find(x => x.id === Number(det.dataset.detalle)), 'articulos');
    const fic = e.target.closest('[data-ficha]');
    if (fic) return detalle(data.find(x => x.id === Number(fic.dataset.ficha)));
    const off = e.target.closest('[data-desactivar]'), on = e.target.closest('[data-activar]');
    if (off) return desactivar(data.find(x => x.id === Number(off.dataset.desactivar)));
    if (on) return activar(data.find(x => x.id === Number(on.dataset.activar)));
    const ed = e.target.closest('[data-editar]');
    if (!ed) return;
    const p = data.find(x => x.id === Number(ed.dataset.editar));
    let opciones; try { opciones = await api(`/proveedores/opciones?proveedor=${p.id}`); } catch (ex) { toast(ex.message, 'error'); return; }   // 5B.11: trae qué categorías tienen productos
    formularioProveedor({ p, opciones, alGuardar: recargar });
  });
  // 5B.12: desactivar con motivo. Solo deja de poder recibir pedidos; nada más cambia.
  const MOTIVOS = ['Ya no trabajamos con él', 'Dejó de existir', 'Otro'];
  function desactivar(p) {
    const d = dialogo(`<h2>¿Desactivar a ${esc(p.nombre)}?</h2>
      <p class="muted" style="margin:.4rem 0 1rem">Lo único que cambia es que <strong>ya no se le podrán hacer pedidos</strong>. Sus cuentas siguen entrando y su catálogo,
        sus productos del inventario y su historial quedan igual. No se le avisa. Puedes activarlo de nuevo cuando quieras.</p>
      <form class="form-grid" novalidate>
        <div class="form-error" role="alert" hidden></div>
        <fieldset class="field"><legend class="field-label">Motivo</legend>
          ${MOTIVOS.map((m, i) => `<label class="radio"><input type="radio" name="motivo" value="${esc(m)}" ${i === 0 ? 'checked' : ''}> ${esc(m)}</label>`).join('')}</fieldset>
        <div class="field" id="d-otro-caja" hidden><label for="d-otro">¿Cuál?</label><input class="input" id="d-otro" maxlength="200"></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">Desactivar</button></div>
      </form>`);
    const $ = sel => d.querySelector(sel), err = $('.form-error');
    const elegido = () => d.querySelector('[name=motivo]:checked').value;
    d.addEventListener('change', () => { $('#d-otro-caja').hidden = elegido() !== 'Otro'; if (elegido() === 'Otro') $('#d-otro').focus(); });
    $('[data-cancel]').onclick = () => d.close();
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      const motivo = elegido() === 'Otro' ? $('#d-otro').value.trim() : elegido();
      if (motivo.length < 3) { err.textContent = 'Escribe el motivo (al menos 3 letras)'; err.hidden = false; $('#d-otro').focus(); return; }
      const btn = e.submitter; btn.disabled = true;
      try { await api(`/proveedores/${p.id}/activo`, { method: 'PATCH', body: { activo: false, motivo } }); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; return; }
      d.close(true); toast(`${p.nombre} quedó inactivo`); await recargar();
    });
  }
  async function activar(p) {
    try { await api(`/proveedores/${p.id}/activo`, { method: 'PATCH', body: { activo: true } }); toast(`${p.nombre} quedó activo`); await recargar(); }
    catch (ex) { toast(ex.message, 'error'); }
  }
  // 5D: ficha del proveedor, por pestañas. «Artículos» solo muestra artículos (catálogo e inventario); las personas y su historial
  // van en «Personas» y el historial de contacto en «Contactos» (interno de la empresa).
  const NIVEL = p => p.stock <= 0 ? ['agotado', 'Agotado'] : p.stock <= p.stock_minimo ? ['bajo', 'Bajo'] : p.stock <= p.stock_minimo * 2 ? ['medio', 'Medio'] : ['alto', 'Alto'];
  const PESTANAS = [['datos', 'Datos'], ['articulos', 'Artículos'], ['personas', 'Personas'], ['contactos', 'Contactos']];
  async function detalle(p, inicial = 'datos') {
    let items, personas, articulos, hist;
    try {
      [items, personas, articulos, hist] = await Promise.all([api(`/proveedores/${p.id}/productos`), api(`/proveedores/${p.id}/contactos`).catch(() => []),
        api(`/proveedores/${p.id}/articulos`), api(`/contactos-proveedor?proveedor=${p.id}`)]);
    } catch (ex) { toast(ex.message, 'error'); return; }
    const costos = items.some(i => 'precio_base' in i), activos = items.filter(i => i.activo);
    // 5B.10: se ve quién es el Personal vigente; el administrador lo agrega (si no hay) o lo cambia
    const personal = personas.find(h => h.tipo === 'contacto' && h.vigente), titular = personas.find(h => h.tipo === 'titular' && h.vigente);
    const admin = user.permisos.includes('usuarios.admin'), agregarPersonal = admin && !personal;
    const vigentes = hist.contactos.filter(c => !c.anulado_en).length;
    const ultimo = lista => { const u = ultimoContacto(lista); return u ? `<span title="${esc(fechaHora(u.fecha))}">${esc(u.texto)}</span>` : '<span class="muted">Aún no hay contactos registrados</span>'; };
    const datoPersona = (titulo, h) => `<div><dt>${titulo}</dt><dd><strong>${esc(`${h.nombre} ${h.apellidos}`.trim())}</strong>${h.telefono || h.email ? `<small class="muted" style="display:block">${esc([h.telefono && fmtTel(h.telefono), h.email].filter(Boolean).join(' · '))}</small>` : ''}</dd></div>`;
    const d = dialogo(`<div class="dlg-prod">${avatar(p.nombre, p.logo_url, 'xl logo')}<div><h2>${esc(p.nombre)}</h2>
        <p class="muted">${esc(nombresCat(p).join(' · ') || 'Sin categoría')}${p.ciudad ? ` · ${esc(p.ciudad)}` : ''}</p>${stars(p.promedio, p.calificaciones)}
        ${p.whatsapp ? `<button class="btn sm" type="button" data-wa-detalle style="margin-top:.5rem">${icon('chat')}<span>Escribir por WhatsApp</span></button>` : ''}</div></div>
      <div class="fic-tabs" role="tablist" aria-label="Secciones de la ficha">${PESTANAS.map(([id, t]) => `<button class="fic-tab" type="button" role="tab" id="fic-tab-${id}" aria-controls="fic-${id}" data-tab="${id}" aria-selected="false" tabindex="-1">${t}${
        id === 'contactos' ? ` <span class="fic-n" id="fic-n-contactos">${vigentes}</span>` : ''}</button>`).join('')}</div>

      <section class="fic-panel" role="tabpanel" id="fic-datos" aria-labelledby="fic-tab-datos" hidden>
        ${p.activo === false ? `<p class="notice warn"><strong>Inactivo</strong> desde el ${esc(fechaDia(p.inactivo_en))}${p.inactivo_quien ? ` (lo desactivó ${esc(p.inactivo_quien)})` : ''}. Motivo: ${esc(p.inactivo_motivo || '—')}. No se le pueden hacer pedidos; lo demás sigue igual.</p>` : ''}
        <dl class="detalle-datos">
          <div><dt>Último contacto</dt><dd id="fic-ultimo">${ultimo(hist.contactos)}</dd></div>
          ${p.telefono ? `<div><dt>Teléfono</dt><dd>${esc(fmtTel(p.telefono))}</dd></div>` : ''}${p.correo ? `<div><dt>Correo</dt><dd>${esc(p.correo)}</dd></div>` : ''}
          ${p.direccion ? `<div><dt>Dirección</dt><dd>${esc(p.direccion)}</dd></div>` : ''}${p.numero_doc ? `<div><dt>Documento</dt><dd>${esc(`${p.tipo_doc || ''} ${p.numero_doc}`.trim())}</dd></div>` : ''}
          ${personal ? datoPersona('Personal (encargado de revisar el sistema)', personal) : ''}${titular ? datoPersona('Titular', titular) : ''}</dl>
      </section>

      <section class="fic-panel" role="tabpanel" id="fic-articulos" aria-labelledby="fic-tab-articulos" hidden>
        <h3 style="margin-bottom:.5rem">Catálogo del proveedor <span class="muted">(lo que ofrece, con su precio por unidad)</span></h3>
        <div id="catalogo-prv"></div>
        <h3 style="margin:1.2rem 0 .5rem">En el inventario <span class="muted">(${activos.length} activos${items.length > activos.length ? `, ${items.length - activos.length} inactivos` : ''})</span></h3>
        ${items.length ? `<div class="table-wrap"><table><thead><tr><th>Producto</th>${costos ? '<th>Su artículo</th><th class="num">Su precio</th>' : ''}<th class="num">Precio de venta</th><th class="num">Disponibles</th></tr></thead><tbody>
          ${items.map(i => { const [n, t] = NIVEL(i); return `<tr class="${i.activo ? '' : 'row-off'}"><td><div class="prod">${img(i.foto_mini_url || i.imagen_url, '')}<strong>${esc(i.nombre)}</strong>${i.activo ? '' : ' <span class="badge">Inactivo</span>'}</div></td>
            ${costos ? `<td>${i.articulo ? esc(i.articulo) : '<span class="muted">Sin enlazar</span>'}</td><td class="num">${i.precio_proveedor != null ? `${pesos(i.precio_proveedor)} <small class="muted">por ${esc(i.unidad.toLowerCase())}</small>` : '—'}</td>` : ''}
            <td class="num precio-col">${money(i.precio_venta)}</td>
            <td class="num"><span class="uds ${n}">${i.stock.toLocaleString('es-CO')} <small>${t}</small></span></td></tr>`; }).join('')}</tbody></table></div>`
          : '<p class="muted">Este proveedor aún no suministra productos del inventario. Se le asignan desde Inventario, al crear o editar un producto (un producto puede tener varios proveedores).</p>'}
      </section>

      <section class="fic-panel" role="tabpanel" id="fic-personas" aria-labelledby="fic-tab-personas" hidden>
        <div class="page-head" style="margin:0 0 .5rem"><h3>Personas de la empresa</h3>${admin ? `<button class="btn sm${personal ? '' : ' primary'}" id="agregar-personal" type="button">${personal ? 'Cambiar' : 'Agregar'} personal</button>` : ''}</div>
        ${personal ? `<dl class="detalle-datos" style="margin:0 0 .8rem"><div><dt>Personal (encargado de revisar el sistema)</dt><dd><strong>${esc(`${personal.nombre} ${personal.apellidos}`.trim())}</strong></dd></div>
          ${personal.telefono ? `<div><dt>Teléfono</dt><dd>${esc(fmtTel(personal.telefono))}</dd></div>` : ''}${personal.email ? `<div><dt>Correo de la cuenta</dt><dd>${esc(personal.email)}</dd></div>` : ''}</dl>` : ''}
        ${agregarPersonal ? '<p class="notice warn" style="margin-bottom:.6rem">Esta empresa aún no tiene personal (la persona encargada de revisar el sistema por parte de la empresa).</p>' : ''}
        ${personas.length ? `<h4 class="fic-sub">Historial de personas</h4><div class="table-wrap"><table><thead><tr><th>Persona</th><th>Papel</th><th>Desde</th><th>Hasta</th><th>Estado</th></tr></thead><tbody>
          ${personas.map(h => `<tr class="${h.vigente ? '' : 'row-off'}"><td><strong>${esc(`${h.nombre} ${h.apellidos}`.trim())}</strong>${h.telefono || h.email ? `<small class="muted" style="display:block">${esc([h.telefono && fmtTel(h.telefono), h.email].filter(Boolean).join(' · '))}</small>` : ''}</td>
            <td>${h.tipo === 'titular' ? 'Titular' : 'Personal'}</td><td class="nowrap" title="${esc(fechaHora(h.desde))}">${esc(fechaDia(h.desde))}</td><td class="nowrap" title="${h.hasta ? esc(fechaHora(h.hasta)) : ''}">${h.hasta ? esc(fechaDia(h.hasta)) : '—'}</td><td><span class="badge ${h.vigente ? 'ok' : ''}">${h.vigente ? 'Vigente' : 'Inactiva'}</span></td></tr>`).join('')}</tbody></table></div>`
          : (admin ? '' : '<p class="muted">Esta empresa aún no tiene personas registradas.</p>')}
      </section>

      <section class="fic-panel" role="tabpanel" id="fic-contactos" aria-labelledby="fic-tab-contactos" hidden></section>
      <div class="dlg-actions"><button class="btn primary" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide ficha-prv' });
    settleImages(d);
    // Pestañas (con flechas del teclado, como en Parámetros)
    const tabs = [...d.querySelectorAll('.fic-tab')];
    const abrir = id => tabs.forEach(t => { const sel = t.dataset.tab === id; t.setAttribute('aria-selected', String(sel)); t.tabIndex = sel ? 0 : -1; d.querySelector(`#fic-${t.dataset.tab}`).hidden = !sel; });
    d.querySelector('.fic-tabs').addEventListener('click', e => { const t = e.target.closest('.fic-tab'); if (t) abrir(t.dataset.tab); });
    d.querySelector('.fic-tabs').addEventListener('keydown', e => {
      const i = tabs.indexOf(document.activeElement); if (i < 0 || !['ArrowRight', 'ArrowLeft'].includes(e.key)) return;
      const t = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; abrir(t.dataset.tab); t.focus(); e.preventDefault();
    });
    abrir(PESTANAS.some(([id]) => id === inicial) ? inicial : 'datos');
    // 5B.14: catálogo del proveedor (lo ve quien ve proveedores; lo corrige quien los edita)
    const base = `/proveedores/${p.id}/articulos`;
    listaArticulos(d.querySelector('#catalogo-prv'), { base, editable: editor, propio: false, compacta: true,
      cargar: () => api(base),
      opciones: async () => { const o = await api(`/proveedores/opciones?proveedor=${p.id}`); const fila = (await api('/proveedores')).find(x => x.id === p.id) || p;
        return { categorias: o.categorias, unidades: o.unidades, misCategorias: (fila.categorias || []).map(c => c.id) }; },
      alCambiar: recargar }).cargarInicial(articulos);
    // 5D: historial de contacto; al cambiar, se actualizan el «Último contacto» y el número de la pestaña
    const panel = panelContactos(d.querySelector('#fic-contactos'), { proveedor: p, personas, datos: hist,
      alCambiar: lista => { d.querySelector('#fic-ultimo').innerHTML = ultimo(lista); d.querySelector('#fic-n-contactos').textContent = lista.filter(c => !c.anulado_en).length; } });
    d.querySelector('[data-cerrar]').onclick = () => d.close();
    d.querySelector('[data-wa-detalle]')?.addEventListener('click', async () => {
      const w = await escribirWhatsapp({ proveedor: p, user });
      w?.addEventListener('close', async () => { if (w.registro) { await w.registro; if (d.open) panel.recargar(); } });
    });
    d.querySelector('#agregar-personal')?.addEventListener('click', async () => {
      const r = await dialogoPersonal({ empresa: p.nombre, url: `/admin/usuarios/empresas/${p.id}/personal`,
        actual: personal ? { nombre: `${personal.nombre} ${personal.apellidos}`.trim(), email: personal.email || '' } : null });
      if (!r) return;
      d.close(true);
      mostrarClavePersonal(r).addEventListener('close', () => detalle(p, 'personas'));   // la ficha vuelve, ya actualizada, al cerrar la clave
    });
  }
  if (editor) root.querySelector('#nuevo').onclick = async () => {
    let opciones; try { opciones = await api('/proveedores/opciones'); } catch (ex) { toast(ex.message, 'error'); return; }
    formularioProveedor({ opciones, alGuardar: recargar });
  };
  root.querySelector('#q').addEventListener('input', debounce(e => { st.q = e.target.value; draw(); }));
  draw();
  // 5B.14: desde la campana se llega con #/proveedores?detalle=ID: se abre la ficha de ese proveedor en sus artículos (el aviso es de su catálogo)
  const pedido = data.find(x => x.id === Number(params?.get('detalle')));
  if (pedido) detalle(pedido, 'articulos');
}
