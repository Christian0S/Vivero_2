// Parámetros del sistema, por pestañas: una sección a la vez. Los grupos, su orden y las ayudas vienen de la base
// (columnas orden y ayuda), así un parámetro nuevo aparece en su lugar sin tocar esta pantalla.
import { api } from '../api.js';
import { esc, mostrarAviso, fechaHora, icon, botonIcono, marcarPaginaConCambios } from '../ui.js';
import { editorLogo } from '../logo-editor.js';
export const titulo = 'Parámetros';

const tam = n => (n >= 1048576 ? `${(n / 1048576).toLocaleString('es-CO', { maximumFractionDigits: 1 })} MB` : `${Math.max(0, Math.round(n / 1024)).toLocaleString('es-CO')} KB`);
const ESTADO_REPO = { sin_ubicacion: '<span class="badge danger">Sin ubicación</span>', no_disponible: '<span class="badge warn">No disponible</span>', otro_sistema: '<span class="badge warn">Otro sistema</span>' };
// Datos de contacto que ve el cliente en el catálogo: si alguno está vacío, se avisa y se resalta.
// EN: Contact data customers see in the catalog: empty ones are flagged and highlighted.
const CONTACTO = ['empresa.whatsapp', 'empresa.telefono', 'empresa.direccion', 'empresa.ciudad', 'empresa.horario', 'empresa.correo'];
const slug = g => g.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
const MEMORIA = 'parametros-pestana';

export async function mostrar(root, { usuario, vivo }) {
  const verRepos = usuario.permisos.includes('repositorios.admin') || usuario.permisos.includes('parametros.admin');
  const [lista, repos, correo, redesDatos] = await Promise.all([api('/parametros'), verRepos ? api('/repositorios').then(r => r.repositorios.filter(x => !x.eliminado)).catch(() => []) : [],
    // null: identidad no responde; la pestaña no se muestra. | EN: null: identity is not responding; the tab is hidden.
    api('/admin/correo').catch(() => null),
    // Redes sociales (su propia tabla). | EN: Social networks (own table).
    api('/parametros/redes').catch(() => null)]);
  if (!vivo()) return;
  const grupos = [...new Set(lista.map(p => p.grupo))];   // En el orden de la base. | EN: In database order.
  const vacio = p => CONTACTO.includes(p.clave) && p.publico && !String(p.valor).trim();
  const faltanDe = g => lista.filter(p => p.grupo === g && vacio(p)).length;
  const faltan = lista.filter(vacio);
  const grupoContacto = faltan[0]?.grupo;
  const reposMal = repos.filter(r => r.estado !== 'ok').length;
  // La pestaña de redes va donde estaban sus parámetros (orden 300), antes del grupo siguiente.
  // EN: The networks tab sits where its settings were (order 300), before the next group.
  const ordenDe = g => Math.min(...lista.filter(p => p.grupo === g).map(p => p.orden));
  const deGrupos = grupos.map(g => ({ id: slug(g), nombre: g, aviso: faltanDe(g) }));
  if (redesDatos) { const i = grupos.findIndex(g => ordenDe(g) > 300); deGrupos.splice(i < 0 ? deGrupos.length : i, 0, { id: 'redes', nombre: 'Redes sociales', aviso: 0 }); }
  const pestanas = [...deGrupos, ...(correo ? [{ id: 'correo', nombre: 'Correo', aviso: correo.configurado ? 0 : '!' }] : []), ...(repos.length ? [{ id: 'archivos', nombre: 'Archivos', aviso: reposMal }] : [])];

  // Ayuda debajo del campo: la de la base y, si es un número con rango, el rango.
  // EN: Help under the field: the stored one and, for ranged numbers, the range.
  const ayuda = p => [p.ayuda, p.minimo !== null || p.maximo !== null ? `Entre ${p.minimo ?? '…'} y ${p.maximo ?? '…'}.` : ''].filter(Boolean).join(' ');
  const campo = p => {
    // El logo (tipo «imagen») no se escribe: se elige con su botón y se guarda con «Guardar» de la sección.
    // EN: The logo («imagen» type) is not typed: pick it with its button and save with the section's «Guardar».
    if (p.tipo === 'imagen') return `<div class="field ancho" role="group" aria-label="${esc(p.descripcion)}"><span class="field-label">${esc(p.descripcion)}${p.publico ? ` <span class="param-pub" title="Se muestra en el catálogo público">${icon('eye')}</span>` : ''}</span>
      <div data-imagen="${esc(p.clave)}"></div></div>`;
    const id = `p-${esc(p.clave)}`, comun = `id="${id}" data-clave="${esc(p.clave)}" data-orig="${esc(p.valor)}"`;
    const publico = p.publico ? ` <span class="param-pub" title="Se muestra en el catálogo público">${icon('eye')}<span class="sr-only">Se muestra en el catálogo</span></span>` : '';
    const tipo = { entero: 'inputmode="decimal"', decimal: 'inputmode="decimal"', correo: 'type="email"', url: 'type="url" placeholder="https://"', telefono: 'type="tel"', whatsapp: 'type="tel"' }[p.tipo] || '';
    const control = p.tipo === 'si_no'   // 5B.12
      ? `<select class="input" ${comun}><option value="no" ${p.valor !== 'si' ? 'selected' : ''}>No</option><option value="si" ${p.valor === 'si' ? 'selected' : ''}>Sí</option></select>`
      : p.tipo === 'parrafo'
      ? `<textarea class="input" ${comun} maxlength="300" rows="4">${esc(p.valor)}</textarea>`
      : `<input class="input" ${comun} value="${esc(p.valor)}" maxlength="120" ${tipo}>`;
    return `<div class="field ${vacio(p) ? 'falta' : ''} ${p.tipo === 'parrafo' ? 'ancho' : ''}"><label for="${id}">${esc(p.descripcion)}${publico}</label>
      ${control}${ayuda(p) ? `<span class="hint">${esc(ayuda(p))}</span>` : ''}<span class="field-error" data-err hidden></span></div>`;
  };

  root.innerHTML = `<div class="page-head"><div><h1>Parámetros</h1>
      <p>Ajustes del sistema por secciones. Los campos con <span class="param-pub">${icon('eye')}</span> se muestran en el catálogo público.</p></div></div>
    ${faltan.length ? `<div class="notice warn param-aviso"><span>Al catálogo le faltan <b>${faltan.length}</b> dato(s) de contacto para que los clientes sepan cómo comunicarse.</span>
      <button class="btn sm" type="button" data-ir="${slug(grupoContacto)}">Completar</button></div>` : ''}
    <div class="card param-card">
      <div class="param-tabs" role="tablist" aria-label="Secciones de parámetros">${pestanas.map(t => `
        <button class="param-tab" type="button" role="tab" id="tab-${t.id}" aria-controls="panel-${t.id}" data-tab="${t.id}" aria-selected="false" tabindex="-1">
          ${esc(t.nombre)}${t.aviso ? `<span class="param-tab-aviso" title="Requiere atención">${t.aviso}</span>` : ''}<span class="param-tab-cambios" title="Cambios sin guardar" hidden></span></button>`).join('')}
      </div>
      ${grupos.map(g => `<section class="param-panel" role="tabpanel" id="panel-${slug(g)}" aria-labelledby="tab-${slug(g)}" hidden>
        <form class="form-grid" data-grupo="${esc(g)}" novalidate>
          <div class="param-grid">${lista.filter(p => p.grupo === g).map(campo).join('')}</div>
          <div class="dlg-actions"><button class="btn primary" type="submit">Guardar ${esc(g.toLowerCase())}</button></div>
        </form></section>`).join('')}
      ${redesDatos ? `<section class="param-panel" role="tabpanel" id="panel-redes" aria-labelledby="tab-redes" hidden>
        <form id="form-redes" novalidate>
          <p class="muted" style="margin-bottom:1rem">Las redes de la empresa. En el pie del catálogo se ven como íconos, máximo ${redesDatos.maximo}, en este orden.
            Si no pegas el enlace del perfil, el ícono lleva a la página principal de la red.</p>
          <ul class="redes-lista"></ul>
          <div class="redes-agregar"><label class="sr-only" for="red-nueva">Red para agregar</label><select class="input" id="red-nueva"></select>
            <button class="btn" type="button" id="red-agregar">${icon('plus')} Agregar red</button><span class="hint" id="redes-cuenta" role="status"></span></div>
          <div class="dlg-actions"><button class="btn primary" type="submit">Guardar redes sociales</button></div>
        </form></section>` : ''}
      ${correo ? `<section class="param-panel" role="tabpanel" id="panel-correo" aria-labelledby="tab-correo" hidden>
        <p class="muted" style="margin-bottom:1rem">Por este correo le llegan a cada persona su clave temporal y el aviso cuando cambia su contraseña.
          Se configura en el archivo <code>.env</code> del servidor; la clave nunca se muestra aquí.</p>
        <div class="param-correo">
          <dl class="param-datos">
            <dt>Estado</dt><dd>${correo.configurado ? '<span class="badge ok">Configurado</span>' : '<span class="badge warn">Sin configurar</span>'}</dd>
            <dt>Servidor</dt><dd>${correo.servidor ? `<code>${esc(correo.servidor)}</code> · puerto ${esc(correo.puerto)}` : '<span class="muted">—</span>'}</dd>
            <dt>Cuenta</dt><dd>${esc(correo.usuario) || '<span class="muted">—</span>'}</dd>
            <dt>Remitente</dt><dd>${esc(correo.remitente) || '<span class="muted">—</span>'}</dd>
          </dl>
          ${correo.configurado ? '' : `<div class="notice warn"><b>Para activarlo con Gmail:</b> en la cuenta de Google activa la verificación en dos pasos,
            crea una «contraseña de aplicación» y escribe en el <code>.env</code>: <code>SMTP_HOST=smtp.gmail.com</code>, <code>SMTP_PUERTO=465</code>,
            <code>SMTP_USUARIO</code> (la cuenta), <code>SMTP_CLAVE</code> (la contraseña de aplicación, sin espacios) y <code>SMTP_REMITENTE</code>. Luego reinicia el servidor.</div>`}
        </div>
        <form id="form-prueba" class="con-boton" novalidate>
          <div class="field" style="flex:1"><label for="prueba-para">Enviar un correo de prueba a</label>
            <input class="input" id="prueba-para" type="email" maxlength="120" value="${esc(usuario.email || '')}" required>
            <span class="hint">Llega en menos de un minuto; si no lo ves, revisa la carpeta de spam.</span></div>
          <button class="btn primary" type="submit">${icon('mail')} Enviar prueba</button>
        </form>
        <div id="prueba-res" class="notice" role="status" hidden></div>
      </section>` : ''}
      ${repos.length ? `<section class="param-panel" role="tabpanel" id="panel-archivos" aria-labelledby="tab-archivos" hidden>
        <div class="cat-cars-head"><p class="muted">Dónde se guarda cada clase de archivo. Se administran en su propia pantalla.</p>
          ${usuario.permisos.includes('repositorios.admin') ? '<a class="btn sm" href="#/repositorios">Administrar repositorios</a>' : ''}</div>
        <div class="table-wrap"><table><thead><tr><th>Repositorio</th><th>Ubicación</th><th>Carpeta</th><th>Máximo</th><th>Tipos</th></tr></thead><tbody>
          ${repos.map(r => `<tr><td><strong>${esc(r.nombre)}</strong><small class="muted" style="display:block"><code>${esc(r.codigo)}</code></small></td>
            <td>${r.ubicacion ? `<code>${esc(r.ubicacion)}</code> ` : ''}${ESTADO_REPO[r.estado] || ''}</td>
            <td><code>${esc(r.carpeta)}</code></td><td>${tam(r.max_bytes)}</td><td>${esc(r.tipos.join(', '))}</td></tr>`).join('')}</tbody></table></div>
      </section>` : ''}
    </div>
    <p class="muted" style="margin-top:1rem;font-size:.85rem">Última modificación: ${esc(fechaHora(lista.map(p => p.actualizado_en).sort().pop()))}</p>`;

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
    try { sessionStorage.setItem(MEMORIA, id); } catch { }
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
  // Logo: pendiente hasta «Guardar»; al guardar se actualizan encabezado y pestaña.
  // EN: Logo: pending until «Guardar»; saving updates the header and tab title.
  const avisarMarca = () => window.dispatchEvent(new Event('marca:cambio'));
  // Logo (círculo, PNG para los correos), fondo del ingreso y banner (anchos); sin subida, la de instalación.
  // EN: Logo (circle, PNG for email), login background and banner (wide); no upload, the installed one.
  const FORMA = { logo: { forma: 'logo', formato: 'png' }, login: { forma: 'ancha', proporcion: '4 / 3', lado: 1600 }, banner: { forma: 'ancha', proporcion: '8 / 3', lado: 1920 } };
  const imagenes = lista.filter(x => x.tipo === 'imagen').map(p => {
    const caja = root.querySelector(`[data-imagen="${p.clave}"]`), nombre = p.clave.split('.').pop();
    // Los 8 caracteres al azar del nombre. | EN: The name's 8 random characters.
    const dir = v => `/api/catalogo/imagen/${nombre}?v=${encodeURIComponent(String(v).split('-').pop().split('.')[0])}`;
    const editor = editorLogo(caja, { ...(FORMA[nombre] || FORMA.banner), nombre: `${p.descripcion} de ${lista.find(x => x.clave === 'empresa.nombre')?.valor || 'la empresa'}`,
      url: p.valor ? dir(p.valor) : null, base: `/api/catalogo/imagen/${nombre}?base=1`, urlDe: r => (r.valor ? dir(r.valor) : null),
      ayuda: `${p.ayuda || ''} Mientras no subas ${nombre === 'logo' ? 'uno, se usa el de' : 'una, se usa la de'} instalación.`.trim(),
      alCambiar: () => { marcarPaginaConCambios(); revisar(caja.closest('form')); } });
    return { editor, form: caja.closest('form'), nombre };
  });
  const logosDe = formulario => imagenes.filter(x => x.form === formulario && x.editor.cambio());

  let guardada = null; try { guardada = sessionStorage.getItem(MEMORIA); } catch { /* */ }
  abrir(guardada || (grupoContacto ? slug(grupoContacto) : botonesPestana[0].dataset.tab));

  // «Guardar» de cada sección deshabilitado sin cambios; la pestaña marca los cambios pendientes.
  // EN: Each section's «Guardar» is disabled without changes; the tab marks pending changes.
  const revisar = formulario => {
    const b = formulario.querySelector('[type="submit"]'), hay = [...formulario.querySelectorAll('[data-clave]')].some(i => i.value.trim() !== i.dataset.orig) || logosDe(formulario).length > 0;
    b.disabled = !hay; b.title = hay ? '' : 'No hay cambios para guardar';
    root.querySelector(`#tab-${formulario.closest('.param-panel').id.slice('panel-'.length)} .param-tab-cambios`).hidden = !hay;
  };
  root.querySelectorAll('form[data-grupo]').forEach(f => { revisar(f); f.addEventListener('input', () => revisar(f)); });

  // ── Redes sociales sin lista fija: se edita una copia y se guarda completa con «Guardar redes sociales» ──
  // EN: ── Social networks, no fixed list: edit a copy and save it whole ──
  const formRedes = root.querySelector('#form-redes');
  if (formRedes) {
    const ul = formRedes.querySelector('.redes-lista'), sel = formRedes.querySelector('#red-nueva'), agregar = formRedes.querySelector('#red-agregar');
    const RED = Object.fromEntries(redesDatos.catalogo.map(c => [c.red, c])), MAX = redesDatos.maximo;
    const copia = d => d.redes.map(r => ({ red: r.red, url: r.url || '', visible: r.visible }));
    let redes = copia(redesDatos), inicial = JSON.stringify(redes);
    const visibles = () => redes.filter(r => r.visible).length;
    const revisarRedes = () => {
      const hay = JSON.stringify(redes) !== inicial, b = formRedes.querySelector('[type="submit"]');
      b.disabled = !hay; b.title = hay ? '' : 'No hay cambios para guardar';
      root.querySelector('#tab-redes .param-tab-cambios').hidden = !hay;
    };
    const pintar = () => {
      const vis = visibles();
      ul.innerHTML = redes.length ? redes.map((r, i) => { const c = RED[r.red]; return `<li class="red-fila" data-i="${i}">
          <span class="red-ico">${icon(r.red)}</span>
          <div class="field"><label for="red-url-${r.red}">${esc(c.nombre)}</label>
            <input class="input" id="red-url-${r.red}" data-url type="url" maxlength="120" value="${esc(r.url)}" placeholder="${esc(c.base)}">
            <span class="hint">Enlace del perfil. Vacío: lleva a ${esc(c.base)}</span><span class="field-error" data-err hidden></span></div>
          <label class="red-ver" title="${!r.visible && vis >= MAX ? `Ya hay ${MAX} en el catálogo: quita una para mostrar esta` : ''}">
            <input type="checkbox" data-ver ${r.visible ? 'checked' : ''} ${!r.visible && vis >= MAX ? 'disabled' : ''}> Mostrar en el catálogo</label>
          <div class="acts">${i > 0 ? botonIcono('arriba', 'Subir', 'data-subir', `Subir ${c.nombre}`) : ''}${botonIcono('trash', 'Quitar', 'data-quitar', `Quitar ${c.nombre}`)}</div></li>`; }).join('')
        : '<li class="muted red-vacia">Aún no hay redes sociales: el catálogo no muestra ninguna. Elige una abajo para agregarla.</li>';
      const libres = redesDatos.catalogo.filter(c => !redes.some(r => r.red === c.red));
      sel.innerHTML = libres.length ? `<option value="">Elige una red…</option>${libres.map(c => `<option value="${c.red}">${esc(c.nombre)}</option>`).join('')}` : '<option value="">Ya están todas</option>';
      sel.disabled = !libres.length; agregar.disabled = !libres.length;
      formRedes.querySelector('#redes-cuenta').textContent = `En el catálogo: ${vis} de ${MAX}.`;
      revisarRedes();
    };
    const fila = e => Number(e.target.closest('.red-fila')?.dataset.i);
    formRedes.addEventListener('input', e => { if (e.target.matches('[data-url]')) { redes[fila(e)].url = e.target.value.trim(); revisarRedes(); } });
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
      const boton = e.submitter; boton.disabled = true;
      try {
        const r = await api('/parametros/redes', { method: 'PUT', body: { redes } });
        redesDatos.redes = r.redes; redes = copia(r); inicial = JSON.stringify(redes); pintar();
        mostrarAviso('Redes sociales guardadas');
      } catch (ex) {
        const red = redes.find(x => ex.message.includes(RED[x.red].nombre) && x.url);
        const err = red && ul.querySelector(`#red-url-${red.red}`)?.closest('.field').querySelector('[data-err]');
        if (err) { err.textContent = ex.message; err.hidden = false; } else mostrarAviso(ex.message, 'error');
        revisarRedes();
      }
    });
    pintar();
  }

  // Correo de prueba: dice en palabras sencillas qué falló (clave rechazada, servidor, sin configurar…)
  root.querySelector('#form-prueba')?.addEventListener('submit', async e => {
    e.preventDefault();
    const para = root.querySelector('#prueba-para'), res = root.querySelector('#prueba-res'), boton = e.submitter;
    if (!para.checkValidity()) { res.className = 'notice warn'; res.textContent = 'Escribe un correo válido.'; res.hidden = false; return; }
    boton.disabled = true; res.className = 'notice'; res.textContent = `Enviando a ${para.value.trim()}…`; res.hidden = false;
    try {
      const r = await api('/admin/correo/prueba', { method: 'POST', body: { para: para.value.trim() } });
      res.className = `notice ${r.estado === 'enviado' ? 'ok' : 'warn'}`; res.textContent = r.mensaje;
    } catch (ex) { res.className = 'notice warn'; res.textContent = ex.message; }
    finally { boton.disabled = false; }
  });

  root.addEventListener('submit', async e => {
    e.preventDefault();
    const formulario = e.target.closest('form'), boton = e.submitter;
    if (!formulario?.matches('form[data-grupo]')) return;
    const campos = [...formulario.querySelectorAll('[data-clave]')].filter(i => i.value.trim() !== i.dataset.orig);
    const logos = logosDe(formulario);
    if (!campos.length && !logos.length) { mostrarAviso('No hay cambios para guardar'); return; }
    boton.disabled = true; let ok = 0;
    for (const { editor, nombre } of logos) {   // primero las imágenes: si una falla, se avisa y queda pendiente para reintentar
      try { await editor.guardar(`/parametros/imagen/${nombre}`); ok++; if (nombre === 'logo') avisarMarca(); }
      catch (ex) { mostrarAviso(`La imagen no se guardó: ${ex.message}`, 'error'); }
    }
    for (const i of campos) {
      const caja = i.closest('.field'), err = caja.querySelector('[data-err]'); err.hidden = true;
      try {
        const r = await api(`/parametros/${encodeURIComponent(i.dataset.clave)}`, { method: 'PUT', body: { valor: i.value } });
        i.value = i.dataset.orig = r.valor; ok++;
        if (i.dataset.clave === 'empresa.nombre') avisarMarca();   // el encabezado y la pestaña muestran el nombre nuevo
        if (String(r.valor).trim()) caja.classList.remove('falta');
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    }
    revisar(formulario);
    const total = campos.length + logos.length;
    if (ok) mostrarAviso(ok === total ? 'Parámetros guardados' : `Se guardaron ${ok} de ${total}; revisa los marcados`, ok === total ? '' : 'error');
  });
}
