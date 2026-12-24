// Pantalla de valores por pestañas, compartida por Parámetros y Empresa: una sección a la vez. Los grupos, su
// orden y las ayudas vienen de la base (columnas grupo, orden y ayuda), así un valor nuevo aparece en su lugar sin
// tocar el código. Empresa agrega la pestaña de redes sociales (su propia tabla).
// Sin permiso de edición, todo se muestra pero no se puede cambiar.
// EN: Tabbed values screen shared by Settings and Company. Groups, order and help come from the database.
import { api } from './api.js';
import { esc, mostrarAviso, fechaHora, icon, botonIcono, marcarPaginaConCambios } from './ui.js';
import { editorLogo } from './logo-editor.js';
import { revisarSesion } from './inactivity.js';

// Datos de contacto que ve el cliente en el catálogo: si alguno está vacío, se avisa y se resalta.
// EN: Contact data customers see in the catalog: empty ones are flagged and highlighted.
const CONTACTO = ['empresa.whatsapp', 'empresa.telefono', 'empresa.direccion', 'empresa.ciudad', 'empresa.horario', 'empresa.correo'];
// Los decimales se muestran con coma, como en el resto de la aplicación. | EN: Decimals are shown with a comma.
const conComa = (p, v) => (p.tipo === 'decimal' ? String(v).replace('.', ',') : String(v));
const slug = g => g.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');

// opciones: { titulo, descripcion, base ('/parametros' o '/empresa'), memoria (pestaña recordada), redes, editar,
// guardado (aviso) }
// EN: opciones: { titulo, descripcion, base, memoria (remembered tab), redes, editar, guardado (notice) }
export async function panelValores(root, { vivo, senal }, { titulo, descripcion, base, memoria, redes: conRedes = false, editar = true, guardado = 'Cambios guardados' }) {
  const [lista, redesDatos] = await Promise.all([api(base), conRedes ? api(`${base}/redes`).catch(() => null) : null]);
  if (!vivo()) return;
  const grupos = [...new Set(lista.map(p => p.grupo))];   // En el orden de la base. | EN: In database order.
  const vacio = p => CONTACTO.includes(p.clave) && p.publico && !String(p.valor).trim();
  const faltanDe = g => lista.filter(p => p.grupo === g && vacio(p)).length;
  const faltan = lista.filter(vacio);
  const grupoContacto = faltan[0]?.grupo;
  const pestanas = [...grupos.map(g => ({ id: slug(g), nombre: g, aviso: faltanDe(g) })), ...(redesDatos ? [{ id: 'redes', nombre: 'Redes sociales', aviso: 0 }] : [])];
  const bloqueo = editar ? '' : 'disabled';

  // Ayuda debajo del campo: la de la base y, si es un número con rango, el rango.
  // EN: Help under the field: the stored one and, for ranged numbers, the range.
  const ayuda = p => [p.ayuda, p.minimo !== null || p.maximo !== null ? `Entre ${p.minimo ?? '…'} y ${p.maximo ?? '…'}.` : ''].filter(Boolean).join(' ');
  const publicoDe = p => (p.publico ? ` <span class="param-pub" title="Se muestra en el catálogo público">${icon('eye')}<span class="sr-only">Se muestra en el catálogo</span></span>` : '');
  const nombreImagen = p => p.clave.split('.').pop();
  // Los 8 caracteres al azar del nombre. | EN: The name's 8 random characters.
  const dirImagen = (nombre, v) => `/api/catalogo/imagen/${nombre}?v=${encodeURIComponent(String(v).split('-').pop().split('.')[0])}`;
  const campo = p => {
    // Una imagen no se escribe: se elige con su botón y se guarda con «Guardar» de la sección. Sin permiso, solo se ve.
    // EN: An image is not typed: pick it with its button and save with the section's «Guardar». Read-only: just shown.
    if (p.tipo === 'imagen') return `<div class="field ancho" role="group" aria-label="${esc(p.descripcion)}"><span class="field-label">${esc(p.descripcion)}${publicoDe(p)}</span>
      ${editar ? `<div data-imagen="${esc(p.clave)}"></div>` : `<img class="param-imagen-ver" alt="${esc(p.descripcion)}" src="${p.valor ? dirImagen(nombreImagen(p), p.valor) : `/api/catalogo/imagen/${nombreImagen(p)}?base=1`}">`}</div>`;
    const id = `p-${esc(p.clave)}`, valor = conComa(p, p.valor), comun = `id="${id}" data-clave="${esc(p.clave)}" data-orig="${esc(valor)}" ${bloqueo}`;
    const tipo = { entero: 'inputmode="decimal"', decimal: 'inputmode="decimal"', correo: 'type="email"', url: 'type="url" placeholder="https://"', telefono: 'type="tel"', whatsapp: 'type="tel"' }[p.tipo] || '';
    const control = p.tipo === 'si_no'
      ? `<select class="input" ${comun}><option value="no" ${p.valor !== 'si' ? 'selected' : ''}>No</option><option value="si" ${p.valor === 'si' ? 'selected' : ''}>Sí</option></select>`
      : p.tipo === 'parrafo'
      ? `<textarea class="input" ${comun} maxlength="300" rows="4">${esc(p.valor)}</textarea>`
      : `<input class="input" ${comun} value="${esc(valor)}" maxlength="120" ${tipo}>`;
    return `<div class="field ${vacio(p) ? 'falta' : ''} ${p.tipo === 'parrafo' ? 'ancho' : ''}"><label for="${id}">${esc(p.descripcion)}${publicoDe(p)}</label>
      ${control}${ayuda(p) ? `<span class="hint">${esc(ayuda(p))}</span>` : ''}<span class="field-error" data-err hidden></span></div>`;
  };

  root.innerHTML = `<div class="page-head"><div><h1>${esc(titulo)}</h1><p>${descripcion}</p></div></div>
    ${!editar ? '<div class="notice" style="margin-bottom:1rem">Solo puedes ver estos datos: para cambiarlos se necesita el permiso de editar.</div>' : ''}
    ${faltan.length && editar ? `<div class="notice warn param-aviso"><span>Al catálogo le faltan <b>${faltan.length}</b> ${faltan.length === 1 ? 'dato' : 'datos'} de contacto para que los clientes sepan cómo comunicarse.</span>
      <button class="btn sm" type="button" data-ir="${slug(grupoContacto)}">Completar</button></div>` : ''}
    <div class="card param-card">
      <div class="param-tabs" role="tablist" aria-label="Secciones de ${esc(titulo.toLowerCase())}">${pestanas.map(t => `
        <button class="param-tab" type="button" role="tab" id="tab-${t.id}" aria-controls="panel-${t.id}" data-tab="${t.id}" aria-selected="false" tabindex="-1">
          ${esc(t.nombre)}${t.aviso ? `<span class="param-tab-aviso" title="Requiere atención">${t.aviso}</span>` : ''}<span class="param-tab-cambios" title="Cambios sin guardar" hidden></span></button>`).join('')}
      </div>
      ${grupos.map(g => `<section class="param-panel" role="tabpanel" id="panel-${slug(g)}" aria-labelledby="tab-${slug(g)}" hidden>
        <form class="form-grid" data-grupo="${esc(g)}" novalidate>
          <div class="param-grid">${lista.filter(p => p.grupo === g).map(campo).join('')}</div>
          ${editar ? `<div class="dlg-actions"><button class="btn primary" type="submit">Guardar ${esc(g.toLowerCase())}</button></div>` : ''}
        </form></section>`).join('')}
      ${redesDatos ? `<section class="param-panel" role="tabpanel" id="panel-redes" aria-labelledby="tab-redes" hidden>
        <form id="form-redes" novalidate>
          <p class="muted" style="margin-bottom:1rem">Las redes de la empresa. En el pie del catálogo se ven como íconos, máximo ${redesDatos.maximo}, en este orden.
            Una red sin el enlace de su perfil no se ve en el catálogo.</p>
          <ul class="redes-lista"></ul>
          ${editar ? `<div class="redes-agregar"><label class="sr-only" for="red-nueva">Red para agregar</label><select class="input" id="red-nueva"></select>
            <button class="btn" type="button" id="red-agregar">${icon('plus')} Agregar red</button><span class="hint" id="redes-cuenta" role="status"></span></div>
          <div class="dlg-actions"><button class="btn primary" type="submit">Guardar redes sociales</button></div>` : ''}
        </form></section>` : ''}
    </div>
    <p class="muted param-ultima" style="margin-top:1rem;font-size:.85rem">Última modificación: ${esc(fechaHora(lista.map(p => p.actualizado_en).sort().pop()))}</p>`;
  // Al guardar, la fecha se actualiza sin recargar. | EN: Saving updates the date without reloading.
  const marcarModificacion = () => { root.querySelector('.param-ultima').textContent = `Última modificación: ${fechaHora(new Date())}`; };

  // ── Pestañas: una sección a la vez; lo escrito en otra pestaña se conserva hasta guardarlo ──
  // EN: ── Tabs: one section at a time; input in other tabs is kept until saved ──
  const botonesPestana = [...root.querySelectorAll('.param-tab')];
  const abrir = (id, foco = false) => {
    if (!botonesPestana.some(t => t.dataset.tab === id)) id = botonesPestana[0].dataset.tab;
    for (const t of botonesPestana) {
      const sel = t.dataset.tab === id;
      t.setAttribute('aria-selected', String(sel)); t.tabIndex = sel ? 0 : -1;
      root.querySelector(`#panel-${t.dataset.tab}`).hidden = !sel;
      if (sel && foco) t.focus();
    }
    /* Sin almacenamiento: no pasa nada. | EN: No storage: nothing happens. */
    try { sessionStorage.setItem(memoria, id); } catch { }
  };
  const barra = root.querySelector('.param-tabs');
  barra.addEventListener('click', e => { const t = e.target.closest('.param-tab'); if (t) abrir(t.dataset.tab); });
  // Flechas, Inicio y Fin para moverse entre pestañas. | EN: Arrows, Home and End move between tabs.
  barra.addEventListener('keydown', e => {
    const i = botonesPestana.indexOf(document.activeElement); if (i < 0) return;
    const j = { ArrowRight: (i + 1) % botonesPestana.length, ArrowLeft: (i - 1 + botonesPestana.length) % botonesPestana.length, Home: 0, End: botonesPestana.length - 1 }[e.key];
    if (j !== undefined) { e.preventDefault(); abrir(botonesPestana[j].dataset.tab, true); }
  });
  root.querySelector('[data-ir]')?.addEventListener('click', e => {
    abrir(e.currentTarget.dataset.ir); root.querySelector(`#panel-${e.currentTarget.dataset.ir} .falta .input`)?.focus();
  });
  let guardada = null; try { guardada = sessionStorage.getItem(memoria); } catch { /* */ }
  abrir(guardada || (grupoContacto ? slug(grupoContacto) : botonesPestana[0].dataset.tab));

  if (redesDatos) pintarRedes(root, redesDatos, base, editar, marcarModificacion);
  if (!editar) return;

  // Imágenes: pendientes hasta «Guardar»; al guardar el logo se actualizan encabezado y pestaña.
  // EN: Images: pending until «Guardar»; saving the logo updates the header and tab title.
  const avisarMarca = () => window.dispatchEvent(new Event('marca:cambio'));
  // Logo (círculo, PNG para los correos), fondo del ingreso y banner (anchos); sin subida, la de instalación.
  // EN: Logo (circle, PNG for email), login background and banner (wide); no upload, the installed one.
  const FORMA = { logo: { forma: 'logo', formato: 'png' }, login: { forma: 'ancha', proporcion: '4 / 3', lado: 1600 }, banner: { forma: 'ancha', proporcion: '8 / 3', lado: 1920 } };
  const imagenes = lista.filter(x => x.tipo === 'imagen').map(p => {
    const caja = root.querySelector(`[data-imagen="${p.clave}"]`), nombre = nombreImagen(p);
    const editor = editorLogo(caja, { ...(FORMA[nombre] || FORMA.banner), nombre: `${p.descripcion} de ${lista.find(x => x.clave === 'empresa.nombre')?.valor || 'la empresa'}`,
      url: p.valor ? dirImagen(nombre, p.valor) : null, base: `/api/catalogo/imagen/${nombre}?base=1`, urlDe: r => (r.valor ? dirImagen(nombre, r.valor) : null),
      ayuda: `${p.ayuda || ''} Mientras no subas ${nombre === 'logo' ? 'uno, se usa el de' : 'una, se usa la de'} instalación.`.trim(),
      alCambiar: () => { marcarPaginaConCambios(); revisar(caja.closest('form')); } });
    return { editor, form: caja.closest('form'), nombre };
  });
  const imagenesDe = formulario => imagenes.filter(x => x.form === formulario && x.editor.cambio());

  // «Guardar» de cada sección deshabilitado sin cambios; la pestaña marca los cambios pendientes.
  // EN: Each section's «Guardar» is disabled without changes; the tab marks pending changes.
  const revisar = formulario => {
    const b = formulario.querySelector('[type="submit"]'), hay = [...formulario.querySelectorAll('[data-clave]')].some(i => i.value.trim() !== i.dataset.orig) || imagenesDe(formulario).length > 0;
    b.disabled = !hay; b.title = hay ? '' : 'No hay cambios para guardar';
    root.querySelector(`#tab-${formulario.closest('.param-panel').id.slice('panel-'.length)} .param-tab-cambios`).hidden = !hay;
  };
  root.querySelectorAll('form[data-grupo]').forEach(f => { revisar(f); f.addEventListener('input', () => revisar(f)); });

  root.addEventListener('submit', async e => {
    const formulario = e.target.closest('form');
    if (!formulario?.matches('form[data-grupo]')) return;
    e.preventDefault();
    const boton = e.submitter || formulario.querySelector('[type="submit"]');
    const campos = [...formulario.querySelectorAll('[data-clave]')].filter(i => i.value.trim() !== i.dataset.orig);
    const cambiadas = imagenesDe(formulario);
    if (!campos.length && !cambiadas.length) { mostrarAviso('No hay cambios para guardar'); return; }
    boton.disabled = true; let ok = 0;
    for (const { editor, nombre } of cambiadas) {   // primero las imágenes: si una falla, se avisa y queda pendiente para reintentar
      try { await editor.guardar(`${base}/imagen/${nombre}`); ok++; if (nombre === 'logo') avisarMarca(); }
      catch (ex) { mostrarAviso(`La imagen no se guardó: ${ex.message}`, 'error'); }
    }
    for (const i of campos) {
      const caja = i.closest('.field'), err = caja.querySelector('[data-err]'); err.hidden = true;
      try {
        const r = await api(`${base}/${encodeURIComponent(i.dataset.clave)}`, { method: 'PUT', body: { valor: i.value } });
        i.value = i.dataset.orig = conComa(lista.find(p => p.clave === r.clave) || {}, r.valor); ok++;
        // Bajar los minutos sin actividad cambia lo que le queda a esta sesión. | EN: Changing idle minutes changes this session's time left.
        if (r.clave === 'seguridad.minutos_inactividad') revisarSesion();
        // el encabezado y la pestaña muestran el nombre nuevo | EN: the header and the tab show the new name
        if (i.dataset.clave === 'empresa.nombre') avisarMarca();
        if (String(r.valor).trim()) caja.classList.remove('falta');
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    }
    revisar(formulario);
    if (ok) marcarModificacion();
    const total = campos.length + cambiadas.length;
    if (ok) mostrarAviso(ok === total ? guardado : `Se guardaron ${ok} de ${total}; revisa los marcados`, ok === total ? '' : 'error');
  }, { signal: senal });
}

// ── Redes sociales sin lista fija: se edita una copia y se guarda completa con «Guardar redes sociales» ──
// EN: ── Social networks, no fixed list: edit a copy and save it whole ──
function pintarRedes(root, redesDatos, base, editar, marcarModificacion) {
  const formRedes = root.querySelector('#form-redes');
  const ul = formRedes.querySelector('.redes-lista'), sel = formRedes.querySelector('#red-nueva'), agregar = formRedes.querySelector('#red-agregar');
  const RED = Object.fromEntries(redesDatos.catalogo.map(c => [c.red, c])), MAX = redesDatos.maximo;
  const copia = d => d.redes.map(r => ({ red: r.red, url: r.url || '', visible: r.visible }));
  let redes = copia(redesDatos), inicial = JSON.stringify(redes);
  const visibles = () => redes.filter(r => r.visible).length;
  const revisarRedes = () => {
    if (!editar) return;
    const hay = JSON.stringify(redes) !== inicial, b = formRedes.querySelector('[type="submit"]');
    b.disabled = !hay; b.title = hay ? '' : 'No hay cambios para guardar';
    root.querySelector('#tab-redes .param-tab-cambios').hidden = !hay;
  };
  // En el catálogo solo se ven las marcadas que tienen enlace. | EN: Only checked networks with a link show in the catalog.
  const contar = () => {
    const sinEnlace = redes.filter(r => r.visible && !r.url).length;
    formRedes.querySelector('#redes-cuenta').textContent = `En el catálogo: ${visibles() - sinEnlace} de ${MAX}.${sinEnlace
      ? ` ${sinEnlace === 1 ? '1 marcada no se ve' : `${sinEnlace} marcadas no se ven`}: falta el enlace.` : ''}`;
  };
  const pintar = () => {
    const vis = visibles(), bloqueo = editar ? '' : 'disabled';
    ul.innerHTML = redes.length ? redes.map((r, i) => { const c = RED[r.red]; return `<li class="red-fila" data-i="${i}">
        <span class="red-ico">${icon(r.red)}</span>
        <div class="field"><label for="red-url-${r.red}">${esc(c.nombre)}</label>
          <input class="input" id="red-url-${r.red}" data-url type="url" maxlength="120" value="${esc(r.url)}" placeholder="${esc(c.base)}" ${bloqueo}>
          <span class="hint">Enlace del perfil. Sin enlace, no se ve en el catálogo.</span><span class="field-error" data-err hidden></span></div>
        <label class="red-ver" title="${editar && !r.visible && vis >= MAX ? `Ya hay ${MAX} marcadas: quita una para mostrar esta` : ''}">
          <input type="checkbox" data-ver ${r.visible ? 'checked' : ''} ${!editar || (!r.visible && vis >= MAX) ? 'disabled' : ''}> Mostrar en el catálogo</label>
        ${editar ? `<div class="acts">${i > 0 ? botonIcono('arriba', 'Subir', 'data-subir', `Subir ${c.nombre}`) : ''}${botonIcono('trash', 'Quitar', 'data-quitar', `Quitar ${c.nombre}`)}</div>` : ''}</li>`; }).join('')
      : `<li class="muted red-vacia">Aún no hay redes sociales: el catálogo no muestra ninguna.${editar ? ' Elige una abajo para agregarla.' : ''}</li>`;
    if (editar) {
      const libres = redesDatos.catalogo.filter(c => !redes.some(r => r.red === c.red));
      sel.innerHTML = libres.length ? `<option value="">Elige una red…</option>${libres.map(c => `<option value="${c.red}">${esc(c.nombre)}</option>`).join('')}` : '<option value="">Ya están todas</option>';
      sel.disabled = !libres.length; agregar.disabled = !libres.length;
      contar();
    }
    revisarRedes();
  };
  pintar();
  if (!editar) return;
  const fila = e => Number(e.target.closest('.red-fila')?.dataset.i);
  formRedes.addEventListener('input', e => { if (e.target.matches('[data-url]')) { redes[fila(e)].url = e.target.value.trim(); contar(); revisarRedes(); } });
  formRedes.addEventListener('change', e => {
    if (!e.target.matches('[data-ver]')) return;
    redes[fila(e)].visible = e.target.checked; marcarPaginaConCambios(); pintar();
    ul.querySelector(`[data-i="${fila(e)}"] [data-ver]`)?.focus();
  });
  formRedes.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.matches('[data-subir]')) { const i = fila(e); [redes[i - 1], redes[i]] = [redes[i], redes[i - 1]]; marcarPaginaConCambios(); pintar(); ul.querySelector(`[data-i="${Math.max(i - 1, 1)}"] [data-subir]`)?.focus(); }
    else if (b.matches('[data-quitar]')) { redes.splice(fila(e), 1); marcarPaginaConCambios(); pintar(); sel.focus(); }
    else if (b === agregar) {
      if (!sel.value) { mostrarAviso('Elige primero qué red agregar'); sel.focus(); return; }
      redes.push({ red: sel.value, url: '', visible: visibles() < MAX }); marcarPaginaConCambios(); pintar();
      ul.querySelector('.red-fila:last-child [data-url]')?.focus();
    }
  });
  formRedes.addEventListener('submit', async e => {
    e.preventDefault(); e.stopPropagation();
    if (JSON.stringify(redes) === inicial) { mostrarAviso('No hay cambios para guardar'); return; }
    ul.querySelectorAll('[data-err]').forEach(x => { x.hidden = true; });
    const boton = e.submitter || formRedes.querySelector('[type="submit"]'); boton.disabled = true;
    try {
      const r = await api(`${base}/redes`, { method: 'PUT', body: { redes } });
      redesDatos.redes = r.redes; redes = copia(r); inicial = JSON.stringify(redes); pintar(); marcarModificacion();
      mostrarAviso('Redes sociales guardadas');
    } catch (ex) {
      const red = redes.find(x => ex.message.includes(RED[x.red].nombre) && x.url);
      const err = red && ul.querySelector(`#red-url-${red.red}`)?.closest('.field').querySelector('[data-err]');
      if (err) { err.textContent = ex.message; err.hidden = false; } else mostrarAviso(ex.message, 'error');
      revisarRedes();
    }
  });
}
