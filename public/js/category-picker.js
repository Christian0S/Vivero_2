// Selector de categorías con buscador (la lista de casillas no sirve con muchas categorías).
//   - se escribe y la lista se filtra (sin importar tildes ni mayúsculas); Enter o clic agrega;
//   - las elegidas quedan arriba como etiquetas con «×»; la principal lleva la estrella y se cambia tocando otra;
//   - máximo `max`; una categoría de la que el proveedor tiene productos no se puede quitar (enUso: { id: n }).
// El valor queda en un campo oculto (id), así el formulario sabe si hubo cambios. valor(): ids con la principal
// primero.
import { esc, norm, icon } from './ui.js';

let serie = 0;
export function selectorCategorias(caja, { id = 'sel-cats', etiqueta = 'Categorías', opciones = [], elegidas = [], principal = null, enUso = {}, max = 10, hint = '', unica = false, vacio = 'Ninguna todavía: búscala abajo.', placeholder = '' }) {
  // unica = se elige UNA sola (sin estrella): elegir otra la reemplaza.
  // EN: unica = only ONE can be picked (no star): picking another replaces it.
  if (unica) max = 1;
  const n = ++serie, lista = `${id}-lista`, lbl = `${id}-lbl`;
  const porId = new Map(opciones.map(o => [o.id, o]));
  let sel = elegidas.filter(x => porId.has(x));
  let pri = sel.includes(principal) ? principal : sel[0] ?? null;
  let activa = -1, visibles = [];
  caja.innerHTML = `<div class="selcat">
      <span class="selcat-titulo" id="${lbl}">${esc(etiqueta)} <span class="muted selcat-cuenta"></span></span>
      <ul class="selcat-elegidas" aria-label="Categorías elegidas"></ul>
      <div class="selcat-buscar">
        ${icon('search')}
        <input class="input" type="text" role="combobox" autocomplete="off" aria-autocomplete="list" aria-expanded="false" aria-controls="${lista}"
          aria-labelledby="${lbl}" placeholder="${esc(placeholder || (unica ? 'Escribe para buscar o cambiar la categoría…' : 'Escribe para buscar una categoría…'))}" data-selcat="${n}">
        <ul class="selcat-lista" id="${lista}" role="listbox" aria-labelledby="${lbl}" hidden></ul>
      </div>
      <input type="hidden" id="${id}">
      ${hint ? `<span class="hint">${esc(hint)}</span>` : ''}
    </div>`;
  const $ = s => caja.querySelector(s);
  const buscar = $('[role=combobox]'), ul = $('.selcat-lista'), oculto = $(`#${id}`);
  const valor = () => (pri == null ? sel : [pri, ...sel.filter(x => x !== pri)]);
  const avisar = () => { oculto.value = valor().join(','); caja.dispatchEvent(new Event('change', { bubbles: true })); };

  const pintarElegidas = () => {
    $('.selcat-cuenta').textContent = unica ? '' : `(${sel.length} de ${max})`;
    $('.selcat-elegidas').innerHTML = valor().map(c => {
      const o = porId.get(c), usos = enUso[c] || 0, esPri = c === pri;
      return `<li class="selcat-tag${esPri && !unica ? ' principal' : ''}">
        ${unica ? '' : `<button type="button" class="selcat-estrella" data-principal="${c}" aria-pressed="${esPri}"
          aria-label="${esPri ? `${esc(o.nombre)} es la principal` : `Marcar ${esc(o.nombre)} como principal`}" title="${esPri ? 'Categoría principal' : 'Marcar como principal'}">${icon('star')}</button>`}
        <span>${esc(o.nombre)}</span>${usos ? `<small title="Productos de este proveedor en esta categoría">${usos} prod.</small>` : ''}
        <button type="button" class="selcat-quitar" data-quitar="${c}" ${usos ? `disabled title="No se puede quitar: el proveedor tiene ${usos} producto${usos === 1 ? '' : 's'} de esta categoría"`
          : `title="Quitar ${esc(o.nombre)}"`} aria-label="Quitar ${esc(o.nombre)}">${icon('cerrar')}</button></li>`;
    }).join('') || `<li class="selcat-vacia muted">${esc(vacio)}</li>`;
  };

  const pintarLista = () => {
    const q = norm(buscar.value.trim());
    visibles = opciones.filter(o => !sel.includes(o.id) && !o.inactiva && (!q || norm(o.nombre).includes(q)));
    if (activa >= visibles.length) activa = visibles.length - 1;
    if (sel.length >= max && !unica) ul.innerHTML = `<li class="selcat-nota">Llegaste al máximo de ${max} categorías. Quita una para agregar otra.</li>`;
    else if (!visibles.length) ul.innerHTML = `<li class="selcat-nota">${q ? `Ninguna categoría coincide con «${esc(buscar.value.trim())}».` : 'Ya elegiste todas las categorías.'}</li>`;
    else ul.innerHTML = visibles.map((o, i) => `<li role="option" id="${id}-op-${o.id}" data-agregar="${o.id}" aria-selected="${i === activa}">${marcar(o.nombre, q)}</li>`).join('');
    buscar.setAttribute('aria-activedescendant', activa >= 0 && visibles[activa] && (unica || sel.length < max) ? `${id}-op-${visibles[activa].id}` : '');
    ul.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  };
  // Resalta lo escrito dentro del nombre (sin tildes, la posición es la misma letra a letra).
  // EN: Highlights the typed text in the name (accent-free, positions match letter by letter).
  const marcar = (nombre, q) => {
    const i = q ? norm(nombre).indexOf(q) : -1;
    return i < 0 ? esc(nombre) : `${esc(nombre.slice(0, i))}<mark>${esc(nombre.slice(i, i + q.length))}</mark>${esc(nombre.slice(i + q.length))}`;
  };
  const abrir = () => { ul.hidden = false; buscar.setAttribute('aria-expanded', 'true'); pintarLista(); };
  const cerrar = () => { ul.hidden = true; buscar.setAttribute('aria-expanded', 'false'); activa = -1; };

  const agregar = c => {
    if (sel.includes(c) || (sel.length >= max && !unica)) return;
    if (unica) { sel = [c]; pri = c; } else { sel.push(c); if (pri == null) pri = c; }
    buscar.value = ''; activa = 0;
    pintarElegidas(); pintarLista(); avisar();
  };
  const quitar = c => {
    if (enUso[c]) return;
    sel = sel.filter(x => x !== c); if (pri === c) pri = sel[0] ?? null;
    pintarElegidas(); if (!ul.hidden) pintarLista(); avisar();
  };

  buscar.addEventListener('focus', abrir);
  buscar.addEventListener('input', () => { activa = buscar.value.trim() ? 0 : -1; abrir(); });
  buscar.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== buscar) cerrar(); }, 120));
  buscar.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); if (ul.hidden) abrir();
      if (visibles.length) activa = (activa + (e.key === 'ArrowDown' ? 1 : -1) + visibles.length) % visibles.length;
      pintarLista();
    } else if (e.key === 'Enter') {
      // Enter aquí elige; no envía el formulario. | EN: Enter picks here; it does not submit the form.
      e.preventDefault();
      const o = visibles[activa >= 0 ? activa : 0];
      if (!ul.hidden && o && buscar.value.trim() || activa >= 0 && o) agregar(o.id);
    // Cierra la lista, no la ventana. | EN: Closes the list, not the dialog.
    } else if (e.key === 'Escape' && !ul.hidden) { e.preventDefault(); e.stopPropagation(); cerrar(); }
  });
  // El clic no le quita el foco al buscador. | EN: The click keeps focus on the search box.
  ul.addEventListener('mousedown', e => e.preventDefault());
  ul.addEventListener('click', e => { const li = e.target.closest('[data-agregar]'); if (li) agregar(Number(li.dataset.agregar)); });
  $('.selcat-elegidas').addEventListener('click', e => {
    const q = e.target.closest('[data-quitar]'), p = e.target.closest('[data-principal]');
    if (q && !q.disabled) quitar(Number(q.dataset.quitar));
    else if (p) { pri = Number(p.dataset.principal); pintarElegidas(); avisar(); caja.querySelector(`[data-principal="${pri}"]`)?.focus(); }
  });

  pintarElegidas(); oculto.value = valor().join(',');
  return { valor, principal: () => pri, foco: () => buscar.focus() };
}
