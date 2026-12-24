// Menú: el administrador organiza el menú de todos. Crea, renombra, ordena y desactiva grupos, y decide en qué
// grupo y en qué orden va cada pantalla, arrastrando o con los botones ↑ ↓ y «Mover a» (teclado y celular). Al lado,
// la vista previa muestra el menú tal como lo verá un rol. Nada se guarda hasta «Guardar»; nada se borra: un grupo se
// desactiva cuando ya no tiene pantallas. Permiso: menu.organizar.
// EN: Menu: admins organize everyone's menu (groups, order, each screen's group) by dragging or with buttons, with
// a per-role preview. Nothing is saved until «Guardar»; groups are deactivated (when empty), never deleted.
import { api } from '../api.js';
import { esc, icon, mostrarAviso, confirmar, marcarPaginaConCambios, marcarPaginaGuardada } from '../ui.js';
export const titulo = 'Menú';

export async function mostrar(root, { vivo, senal }) {
  let cfg = await api('/menu/configuracion');
  if (!vivo()) return;
  const P = new Map(cfg.pantallas.map(p => [p.ruta, p]));
  let estado, original, nuevos = 0, arrastre = null;
  const clave = g => String(g.id ?? g.tmp);
  const cargar = c => {
    cfg = c;
    estado = { arriba: [...c.arriba], grupos: c.grupos.map(g => ({ id: g.id, nombre: g.nombre, activo: g.activo, pantallas: [...g.pantallas] })) };
    original = JSON.stringify(estado);
  };
  cargar(cfg);

  root.innerHTML = `<div class="page-head"><div><h1>Menú</h1>
      <p>Organiza el menú de todos: los grupos, su orden y en qué grupo va cada pantalla. Cada persona ve solo las pantallas que sus permisos le dejan abrir.</p></div>
      <button class="btn" type="button" id="nuevo-grupo">${icon('plus')}Nuevo grupo</button></div>
    ${cfg.tablas ? '' : '<div class="notice warn">Falta aplicar la migración del menú (negocio 024): se ve el menú inicial y aún no se puede guardar.</div>'}
    <p class="sr-only" id="anuncio" aria-live="polite"></p>
    <div class="menu-layout">
      <div class="menu-editor">
        <section class="card menu-grupo menu-arriba" data-g="" aria-labelledby="t-arriba">
          <div class="menu-grupo-head"><h2 id="t-arriba">Arriba, sin grupo</h2><span class="muted">Siempre a la vista, como «Inicio»</span></div>
          <ul class="menu-lista" data-lista=""></ul></section>
        <div id="grupos" class="menu-grupos"></div>
        <section id="inactivos" class="menu-inactivos" hidden><h2>Grupos desactivados</h2><ul id="lista-inactivos"></ul></section>
        <!-- Siempre a mano, aunque la lista sea larga. | EN: Always at hand, even with a long list. -->
        <div class="menu-barra" role="region" aria-label="Guardar el menú"><span id="estado-cambios" class="muted">Sin cambios</span>
          <button class="btn" type="button" id="descartar" disabled>Descartar</button><button class="btn primary" type="button" id="guardar" disabled>Guardar</button></div>
      </div>
      <aside class="card menu-previa" aria-labelledby="t-previa">
        <h2 id="t-previa">Vista previa</h2>
        ${cfg.roles ? `<div class="field"><label for="rol-previa">Cómo lo ve el rol</label><select class="input" id="rol-previa">${cfg.roles.map(r => `<option value="${esc(r.nombre)}">${esc(r.etiqueta)}${r.externo ? ' (externo)' : ''}</option>`).join('')}</select></div>
          <p class="muted menu-previa-nota">Con lo que tienes en pantalla, aunque no lo hayas guardado.</p><nav class="menu-previa-nav" id="previa" aria-label="Vista previa del menú"></nav>`
          : '<p class="muted">La vista previa no está disponible: el servicio de identidad no respondió.</p>'}
      </aside>
    </div>`;
  const $ = s => root.querySelector(s);
  const activos = () => estado.grupos.filter(g => g.activo);
  const grupoDe = k => (k === '' ? null : estado.grupos.find(g => clave(g) === k));
  const listaDe = k => (k === '' ? estado.arriba : grupoDe(k).pantallas);
  const nombreLista = k => (k === '' ? 'Arriba' : grupoDe(k).nombre || 'el grupo nuevo');
  const anunciar = t => { $('#anuncio').textContent = t; };

  // ── Pintar ── | EN: ── Render ──
  const etiqueta = p => p.externo === true ? '<span class="badge">Solo proveedores</span>' : p.externo === false ? '<span class="badge">Solo internos</span>' : '';
  const opcionesMover = k => [['', 'Arriba'], ...activos().map(g => [clave(g), g.nombre || 'Grupo nuevo'])]
    .map(([v, t]) => `<option value="${esc(v)}" ${v === k ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const item = (r, k, i, n) => {
    const p = P.get(r);
    return `<li class="menu-item" draggable="true" data-ruta="${esc(r)}">
      <span class="menu-asa" aria-hidden="true">${icon('menu')}</span>${icon(p.icono)}<span class="menu-item-t">${esc(p.titulo)}</span>
      ${p.pronto ? '<span class="soon">Pronto</span>' : ''}${etiqueta(p)}
      <span class="menu-item-acts">
        <button class="btn icon-sm" type="button" data-subir aria-label="Subir ${esc(p.titulo)}" ${i === 0 ? 'disabled' : ''}>${icon('arriba')}</button>
        <button class="btn icon-sm menu-bajar" type="button" data-bajar aria-label="Bajar ${esc(p.titulo)}" ${i === n - 1 ? 'disabled' : ''}>${icon('arriba')}</button>
        <select class="input menu-mover" data-mover aria-label="Mover ${esc(p.titulo)} a otro grupo">${opcionesMover(k)}</select></span></li>`;
  };
  const lista = (k, rutas) => rutas.map((r, i) => item(r, k, i, rutas.length)).join('') || '<li class="menu-vacio muted">Sin pantallas: arrastra aquí alguna.</li>';

  function pintar() {
    $('[data-lista=""]').innerHTML = lista('', estado.arriba);
    const act = activos();
    $('#grupos').innerHTML = act.map((g, i) => `<section class="card menu-grupo" data-g="${esc(clave(g))}" aria-label="Grupo ${esc(g.nombre)}">
        <div class="menu-grupo-head" draggable="true">
          <span class="menu-asa" aria-hidden="true" title="Arrastra para ordenar el grupo">${icon('menu')}</span>
          <input class="input menu-nombre" value="${esc(g.nombre)}" maxlength="40" aria-label="Nombre del grupo" data-nombre>
          <span class="muted menu-cuenta">${g.pantallas.length} ${g.pantallas.length === 1 ? 'pantalla' : 'pantallas'}</span>
          <span class="menu-item-acts">
            <button class="btn icon-sm" type="button" data-subir-grupo aria-label="Subir el grupo ${esc(g.nombre)}" ${i === 0 ? 'disabled' : ''}>${icon('arriba')}</button>
            <button class="btn icon-sm menu-bajar" type="button" data-bajar-grupo aria-label="Bajar el grupo ${esc(g.nombre)}" ${i === act.length - 1 ? 'disabled' : ''}>${icon('arriba')}</button>
            ${g.id ? `<button class="btn" type="button" data-desactivar>Desactivar</button>` : '<button class="btn" type="button" data-quitar-nuevo>Quitar</button>'}</span></div>
        <ul class="menu-lista" data-lista="${esc(clave(g))}">${lista(clave(g), g.pantallas)}</ul></section>`).join('');
    const inactivos = estado.grupos.filter(g => !g.activo);
    $('#inactivos').hidden = !inactivos.length;
    $('#lista-inactivos').innerHTML = inactivos.map(g => `<li data-g="${esc(clave(g))}"><span>${esc(g.nombre)}</span>
      <button class="btn" type="button" data-activar>Activar</button></li>`).join('');
    previa(); marcar();
  }

  // Vista previa: el menú de un rol, con lo que está en pantalla.
  // EN: Preview: a role's menu, unsaved changes included.
  function previa() {
    const sel = $('#rol-previa');
    if (!sel) return;
    const rol = cfg.roles.find(r => r.nombre === sel.value);
    const ve = r => { const p = P.get(r); return (!p.permiso.length || p.permiso.some(x => rol.permisos.includes(x))) && (p.externo === null || p.externo === rol.externo); };
    const enlace = r => { const p = P.get(r); return `<span class="menu-previa-item">${icon(p.icono)}<span>${esc(p.titulo)}</span>${p.pronto ? '<span class="soon">Pronto</span>' : ''}</span>`; };
    const grupos = activos().map(g => [g, g.pantallas.filter(ve)]).filter(([, l]) => l.length);
    const arriba = estado.arriba.filter(ve);
    $('#previa').innerHTML = (arriba.map(enlace).join('') + grupos.map(([g, l]) => `<div class="menu-previa-grupo"><span class="nav-seccion-t">${esc(g.nombre)}</span>${l.map(enlace).join('')}</div>`).join(''))
      || '<p class="muted">Este rol no ve ninguna pantalla.</p>';
  }

  // Cambios sin guardar: habilita los botones y avisa al salir. | EN: Unsaved changes: enable buttons, warn on leave.
  function marcar() {
    const sucio = JSON.stringify(estado) !== original;
    $('#guardar').disabled = !sucio || !cfg.tablas; $('#descartar').disabled = !sucio;
    $('#estado-cambios').textContent = sucio ? 'Tienes cambios sin guardar' : 'Sin cambios'; $('.menu-barra').classList.toggle('con-cambios', sucio);
    if (sucio) marcarPaginaConCambios(); else marcarPaginaGuardada();
  }

  // ── Mover ── | EN: ── Move ──
  function moverPantalla(r, destino, indice) {
    const origen = estado.arriba.includes(r) ? '' : clave(estado.grupos.find(g => g.pantallas.includes(r)));
    const de = listaDe(origen), a = listaDe(destino), i = de.indexOf(r);
    de.splice(i, 1);
    const pos = Math.max(0, Math.min(indice ?? a.length, a.length));
    a.splice(pos, 0, r);
    pintar();
    anunciar(`${P.get(r).titulo}: ${nombreLista(destino)}, posición ${pos + 1} de ${a.length}`);
    root.querySelector(`.menu-item[data-ruta="${r}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  function moverGrupo(k, indice) {
    const act = activos(), g = grupoDe(k), resto = estado.grupos.filter(x => !x.activo);
    const orden = act.filter(x => x !== g);
    orden.splice(Math.max(0, Math.min(indice, orden.length)), 0, g);
    estado.grupos = [...orden, ...resto];
    pintar();
    anunciar(`Grupo ${g.nombre}: posición ${orden.indexOf(g) + 1} de ${orden.length}`);
  }

  root.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    const li = b.closest('.menu-item'), sec = b.closest('[data-g]'), k = sec?.dataset.g;
    if (li && (b.matches('[data-subir]') || b.matches('[data-bajar]'))) {
      const r = li.dataset.ruta, l = listaDe(k), i = l.indexOf(r);
      moverPantalla(r, k, b.matches('[data-subir]') ? i - 1 : i + 1);
      root.querySelector(`.menu-item[data-ruta="${r}"] [${b.matches('[data-subir]') ? 'data-subir' : 'data-bajar'}]:not(:disabled)`)?.focus();
    } else if (b.matches('[data-subir-grupo], [data-bajar-grupo]')) {
      const i = activos().indexOf(grupoDe(k)), sube = b.matches('[data-subir-grupo]');
      moverGrupo(k, sube ? i - 1 : i + 1);
      root.querySelector(`[data-g="${k}"] [${sube ? 'data-subir-grupo' : 'data-bajar-grupo'}]:not(:disabled)`)?.focus();
    } else if (b.matches('[data-desactivar]')) {
      const g = grupoDe(k);
      if (g.pantallas.length) return mostrarAviso(`Para desactivar «${g.nombre}», primero mueve sus pantallas a otro grupo.`, 'warn');
      g.activo = false; pintar(); anunciar(`Grupo ${g.nombre} desactivado`);
    } else if (b.matches('[data-quitar-nuevo]')) {
      estado.grupos = estado.grupos.filter(g => clave(g) !== k); pintar(); anunciar('Grupo nuevo quitado');
    } else if (b.matches('[data-activar]')) {
      const g = grupoDe(b.closest('li').dataset.g);
      g.activo = true; estado.grupos = [...activos().filter(x => x !== g), g, ...estado.grupos.filter(x => !x.activo)];
      pintar(); anunciar(`Grupo ${g.nombre} activado, al final`);
    }
  }, { signal: senal });
  root.addEventListener('change', e => {
    if (e.target.matches('[data-mover]')) moverPantalla(e.target.closest('.menu-item').dataset.ruta, e.target.value);
    if (e.target.matches('#rol-previa')) previa();
  }, { signal: senal });
  // El nombre se guarda al escribir; la vista previa y «Mover a» lo toman al salir del campo.
  // EN: The name updates while typing; the preview and «Mover a» pick it up on blur.
  root.addEventListener('input', e => {
    if (!e.target.matches('[data-nombre]')) return;
    grupoDe(e.target.closest('[data-g]').dataset.g).nombre = e.target.value.trim().replace(/\s+/g, ' ');
    marcar(); previa();
  }, { signal: senal });
  root.addEventListener('focusout', e => { if (e.target.matches('[data-nombre]')) root.querySelectorAll('[data-mover]').forEach(s => {
    const k = s.closest('[data-g]').dataset.g; s.innerHTML = opcionesMover(k);
  }); }, { signal: senal });

  $('#nuevo-grupo').addEventListener('click', () => {
    const g = { id: null, tmp: `n${++nuevos}`, nombre: '', activo: true, pantallas: [] };
    estado.grupos = [...activos(), g, ...estado.grupos.filter(x => !x.activo)];
    pintar();
    const campo = root.querySelector(`[data-g="${g.tmp}"] [data-nombre]`);
    campo.scrollIntoView({ block: 'center' }); campo.focus();
    anunciar('Grupo nuevo al final: escribe su nombre');
  });

  // ── Arrastrar y soltar ── | EN: ── Drag and drop ──
  const marca = document.createElement('li'); marca.className = 'menu-marca'; marca.setAttribute('aria-hidden', 'true');
  const marcaG = document.createElement('div'); marcaG.className = 'menu-marca'; marcaG.setAttribute('aria-hidden', 'true');
  const posicion = (cont, sel, y) => { const hijos = [...cont.querySelectorAll(sel)].filter(x => !x.classList.contains('arrastrando'));
    const i = hijos.findIndex(h => { const r = h.getBoundingClientRect(); return y < r.top + r.height / 2; }); return [hijos, i < 0 ? hijos.length : i]; };
  root.addEventListener('dragstart', e => {
    const li = e.target.closest?.('.menu-item'), head = e.target.closest?.('.menu-grupo-head');
    if (e.target.matches?.('input, select, button')) return e.preventDefault();
    if (li) { arrastre = { tipo: 'pantalla', ruta: li.dataset.ruta }; li.classList.add('arrastrando'); }
    else if (head && head.closest('[data-g]').dataset.g !== '') { const sec = head.closest('.menu-grupo'); arrastre = { tipo: 'grupo', k: sec.dataset.g }; sec.classList.add('arrastrando'); }
    else return;
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', arrastre.ruta || arrastre.k);
  }, { signal: senal });
  root.addEventListener('dragover', e => {
    if (!arrastre) return;
    if (arrastre.tipo === 'pantalla') {
      const ul = e.target.closest('.menu-grupo')?.querySelector('.menu-lista');
      if (!ul) return;
      e.preventDefault();
      const [hijos, i] = posicion(ul, '.menu-item', e.clientY);
      ul.insertBefore(marca, hijos[i] || null);
    } else {
      const cont = $('#grupos');
      if (!e.target.closest('#grupos')) return;
      e.preventDefault();
      const [hijos, i] = posicion(cont, '.menu-grupo', e.clientY);
      cont.insertBefore(marcaG, hijos[i] || null);
    }
  }, { signal: senal });
  root.addEventListener('drop', e => {
    if (!arrastre) return;
    e.preventDefault();
    if (arrastre.tipo === 'pantalla' && marca.parentNode) {
      const ul = marca.parentNode, k = ul.dataset.lista;
      // Posición = pantallas (sin la que se arrastra) que quedan antes de la marca. | EN: Items before the marker.
      const hijos = [...ul.children], i = hijos.slice(0, hijos.indexOf(marca)).filter(x => x.matches('.menu-item:not(.arrastrando)')).length;
      marca.remove(); moverPantalla(arrastre.ruta, k, i);
    } else if (arrastre.tipo === 'grupo' && marcaG.parentNode) {
      const sig = marcaG.nextElementSibling, k = arrastre.k;
      const orden = activos().filter(g => clave(g) !== k);
      const i = sig ? orden.indexOf(grupoDe(sig.dataset.g)) : orden.length;
      marcaG.remove(); moverGrupo(k, i);
    }
  }, { signal: senal });
  root.addEventListener('dragend', () => { arrastre = null; marca.remove(); marcaG.remove(); root.querySelectorAll('.arrastrando').forEach(x => x.classList.remove('arrastrando')); }, { signal: senal });

  // ── Guardar y descartar ── | EN: ── Save and discard ──
  $('#descartar').addEventListener('click', async () => {
    if (!(await confirmar('Se pierden los cambios que no has guardado.', { titulo: '¿Descartar los cambios?', aceptar: 'Descartar', peligro: true }))) return;
    cargar(cfg); pintar(); mostrarAviso('Cambios descartados');
  });
  $('#guardar').addEventListener('click', async () => {
    const b = $('#guardar');
    const vacio = estado.grupos.find(g => g.activo && g.nombre.length < 2);
    if (vacio) { mostrarAviso('Cada grupo lleva un nombre de al menos 2 letras', 'error'); root.querySelector(`[data-g="${clave(vacio)}"] [data-nombre]`)?.focus(); return; }
    b.disabled = true;
    try {
      const r = await api('/menu', { method: 'PUT', body: { version: cfg.version, arriba: estado.arriba, grupos: estado.grupos.map(g => ({ id: g.id, nombre: g.nombre, activo: g.activo, pantallas: g.pantallas })) } });
      cargar({ ...r, pantallas: cfg.pantallas, roles: cfg.roles }); pintar();
      mostrarAviso(r.cambios ? 'Menú guardado: ya lo ven así todos' : 'No había cambios para guardar');
      window.dispatchEvent(new Event('menu:cambio'));
    } catch (ex) {
      mostrarAviso(ex.message, 'error'); marcar();
      if (ex.status === 409 && await confirmar('Al recargar verás el menú como quedó, y se pierden tus cambios.', { titulo: 'Otra persona cambió el menú', aceptar: 'Recargar' })) {
        const c = await api('/menu/configuracion'); cargar(c); pintar();
      }
    }
  });

  pintar();
}
