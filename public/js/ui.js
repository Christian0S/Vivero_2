// Utilidades de interfaz compartidas: formato, íconos, esqueletos y avisos.
// EN: Shared UI helpers: formatting, icons, skeletons and toasts.
import { api, guardadoEnCurso } from './api.js';

// Sin cursor «fantasma»: un clic en un espacio vacío (junto a un campo, entre campos, en un margen) deja la selección
// del navegador en ese hueco, y con la navegación por cursor (F7) se dibuja allí un cursor de texto. Si el clic no cayó
// sobre un texto ni dentro de un campo, se quita. Con CSS no se puede: Chrome ignora caret-color fuera de los campos, y
// con user-select:none el cursor salta al texto más cercano. Los textos y los campos funcionan igual.
// EN: No stray caret: an empty-space click leaves the selection in that gap; clear it (CSS cannot block it in Chrome).
if (typeof document !== 'undefined' && !window.__sinCursorFantasma) {
  window.__sinCursorFantasma = true;
  document.addEventListener('mouseup', e => {
    if (e.button !== 0 || e.target.closest?.('input, textarea, select, [contenteditable], [contenteditable] *')) return;
    setTimeout(() => {
      // Con el foco en un campo, el cursor es el del campo: no se toca (p. ej. tras el ojo de la contraseña).
      // EN: With focus in a field, the caret is the field's own: leave it (e.g. after the password eye).
      if (document.activeElement?.matches?.('input, textarea, select, [contenteditable]')) return;
      const s = getSelection();
      // Solo una selección vacía (no si la persona arrastró para seleccionar texto) que quedó en un hueco (un elemento,
      // no un texto). | EN: Only a collapsed selection resting on an element (a gap), not on text.
      if (s && s.rangeCount && s.isCollapsed && s.focusNode?.nodeType === Node.ELEMENT_NODE) s.removeAllRanges();
    }, 0);
  }, true);
}
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const moneda = n => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n || 0);
export const fechaCorta = s => s ? new Date(s + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
// Fecha sin hora para tablas (la hora completa va en el globo).
// EN: Date without time for tables (full time goes in the tooltip).
export const fechaDia = s => (s ? new Date(s).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
// «1 producto», «3 productos»: el número con su palabra en singular o plural.
// EN: «1 producto», «3 productos»: the number with its singular or plural word.
export const plural = (n, uno, varios) => `${Number(n).toLocaleString('es-CO')} ${Number(n) === 1 ? uno : varios}`;
export const fechaHora = s => s ? new Date(s).toLocaleString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Nunca';
// Avatar: la foto si existe; si no (o si falla al cargar), las iniciales.
// EN: Avatar: the photo if any; otherwise (or if it fails to load), the initials.
export const avatar = (nombre, fotoUrl, extra = '') => {
  const ini = iniciales(nombre);
  return `<span class="avatar ${extra}" data-ini="${esc(ini)}">${fotoUrl ? `<img src="${esc(fotoUrl)}" alt="">` : esc(ini)}</span>`;
};
export const BOTON_TEMA = '<button class="theme-btn" type="button" data-tema-toggle aria-label="Cambiar entre modo claro y oscuro" title="Modo claro / oscuro"><svg class="i-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/></svg><svg class="i-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>';
// Teléfonos: se guardan como +573101234567; aquí se muestran legibles y se arman los enlaces.
// EN: Phones: stored as +573101234567; shown readable here and links are built.
export const formatoTel = e => {
  const m = /^\+57(3\d{2})(\d{3})(\d{4})$/.exec(e || '') || /^\+57(60\d)(\d{3})(\d{4})$/.exec(e || '');
  return m ? `+57 ${m[1]} ${m[2]} ${m[3]}` : (e || '');
};
// En todo campo de teléfono solo se escriben números (y + al inicio, espacios, guiones, paréntesis), con un tope de
// dígitos: 10 sin indicativo; 12 si empieza por 57 (Colombia); con «+», el indicativo del país y hasta 10 dígitos (13
// en total). Largo del indicativo del país: 1 dígito (1, 7), 2 (lista de la UIT) o 3 (los demás). Igual en
// shared/phones.js.
const largoIndicativo = d => (/^[17]/.test(d) ? 1 : /^(2[07]|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58])/.test(d) ? 2 : 3);
function limpiarTel(v) {
  const s = String(v).replace(/[^\d+\s()-]/g, '').replace(/(?!^)\+/g, '');
  const d = s.replace(/\D/g, ''), cc = s.startsWith('00') ? d.slice(2) : d;
  const internacional = s.startsWith('+') || s.startsWith('00');
  const max = (s.startsWith('00') ? 2 : 0) + (internacional ? largoIndicativo(cc) + 10 : d.startsWith('57') ? 12 : 10);
  let n = 0, out = '';
  for (const ch of s) { if (/\d/.test(ch)) { if (n >= max) break; n++; } out += ch; }
  return out;
}
if (typeof document !== 'undefined') document.addEventListener('input', e => {
  const objetivo = e.target;
  if (objetivo.type !== 'tel') return;
  const limpio = limpiarTel(objetivo.value);
  if (limpio === objetivo.value) return;
  const pos = Math.max(0, (objetivo.selectionStart ?? limpio.length) - (objetivo.value.length - limpio.length));
  objetivo.value = limpio; objetivo.setSelectionRange(pos, pos);
// Antes que los demás: el aviso de repetidos ya lee el valor limpio.
// EN: Before the others: the duplicate check already reads the clean value.
}, true);
export const urlWhatsapp = (e164, texto = '') => `https://wa.me/${String(e164).replace(/\D/g, '')}${texto ? '?text=' + encodeURIComponent(texto) : ''}`;
export const norm = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const iniciales = n => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
export const conPausa = (fn, ms = 150) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

export const ESTADOS = {
  solicitada: ['Solicitada', 'info'], cotizada: ['Cotizada', 'info'], aceptada: ['Aceptada', 'info'],
  en_entrega: ['En entrega', 'warn'], por_validar: ['Por validar', 'warn'],
  completada: ['Completada', 'ok'], calificada: ['Calificada', 'ok'], rechazada: ['Rechazada', 'danger'],
};
export const etiquetaEstado = e => { const [t, c] = ESTADOS[e] || [e, '']; return `<span class="badge ${c}">${esc(t)}</span>`; };

export const estrellas = (r, n) => {
  if (r == null) return '<span class="muted">Sin calificaciones</span>';
  const llenas = Math.round(r);
  return `<span class="stars" aria-label="${r} de 5">${'★'.repeat(llenas)}<span class="off">${'★'.repeat(5 - llenas)}</span></span> <small class="muted">${Number(r).toFixed(1)}${n ? ` (${n})` : ''}</small>`;
};

const P = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  box: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  truck: '<path d="M2 6h11v10H2z"/><path d="M13 9h5l3 3v4h-8"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.5 12h11L21 7H6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.7a3.5 3.5 0 010 6.6M18 14.8c2 .7 3.2 2.5 3.5 5.2"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9zM9 12h6M9 16h4"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 13h6M9 17h6"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>',
  moon: '<path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  bell: '<path d="M6 9a6 6 0 0112 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z"/><path d="M10 20a2 2 0 004 0"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3h0a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9v0a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.6 9.6 0 005.4-1.6"/><path d="M9.9 9.9a3 3 0 004.2 4.2"/>',
  unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 017.5-1.8"/><path d="M12 15v2"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3M14 9l2 2"/>',
  chat: '<path d="M4 20l1.5-4A8 8 0 1112 20a8 8 0 01-4-1z"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 011-1h10"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  send: '<path d="M21 3L3 10.5l7.5 3L21 3z"/><path d="M21 3l-7.5 18-3-7.5"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  // Carpeta (Repositorios: no tenía ícono). | EN: Folder (Repositories had no icon).
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  userPlus: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M19 8v6M16 11h6"/>',  folder: '<path d="M3 6a1 1 0 011-1h5l2 2h9a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1z"/>',
  building: '<path d="M4 21V5l8-3v19M12 9l8 3v9M3 21h18"/><path d="M7 8h2M7 12h2M7 16h2M15 14h2M15 18h2"/>',
  ruler: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  cerrar: '<path d="M6 6l12 12M18 6L6 18"/>',
  arriba: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-9 9"/>',
  phone: '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 005 5L15 12l5 2v4a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z"/>',
  // Celular (verificación en dos pasos). | EN: Mobile phone (two-step verification).
  movil: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0112 2.5a7 7 0 017 7C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5v.01"/>',
  facebook: '<path d="M15 3h-2.5A4.5 4.5 0 008 7.5V10H5.5v4H8v7h4v-7h3l.8-4H12V7.8A.8.8 0 0112.8 7H15z"/>',
  tiktok: '<path d="M13 3v12.5a3.5 3.5 0 11-3.5-3.5"/><path d="M13 3c.4 2.8 2.4 4.8 5.5 5"/>',
  youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="M10 9.5v5l4.5-2.5z"/>',
  x: '<path d="M4 4h4.5L20 20h-4.5z"/><path d="M20 4l-6.6 7.2M10.6 12.8L4 20"/>',
  linkedin: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10.5V16M8 7.5v.01M12 16v-5.5M12 13a2.5 2.5 0 015 0v3"/>',
  pinterest: '<circle cx="12" cy="12" r="9"/><path d="M11 8.5c3.5-1 5.5 1.2 4.6 3.8-.7 2-2.8 2.4-3.9 1.2M11.6 10.5L9.5 20"/>',
  threads: '<path d="M16.5 11.2C16 8.5 14.3 7.5 12.3 7.5 9.6 7.5 8 9.6 8 12s1.6 4.5 4.3 4.5c3 0 4.2-2.6 3.4-4.5-1-2.2-5.2-2-5.3.3 0 1.4 1.5 2 2.7 1.7"/><path d="M19.5 9C18.4 5.4 15.6 3.5 12 3.5 7 3.5 4 7.3 4 12s3 8.5 8 8.5c3.6 0 6.3-1.8 7.4-5"/>',
};
// Como botonIcono, pero como enlace (WhatsApp, correo, descargar). | EN: Like botonIcono, but as a link.
export const enlaceIcono = (nombre, texto, href, attrs = '', etiqueta = texto) =>
  `<a class="btn icon-sm" href="${esc(href)}" aria-label="${esc(etiqueta)}" data-tip="${esc(texto)}" ${attrs}>${icon(nombre)}</a>`;
// Botón de solo ícono con su descripción: se ve al pasar el mouse o al enfocarlo con el teclado (y la lee el lector de
// pantalla). texto: lo que dice el globo («Editar»); etiqueta: lo que oye el lector de pantalla («Editar Helecho»).
// La papelera es una acción de borrar: su globo va en rojo (data-peligro).
export const botonIcono = (nombre, texto, attrs = '', etiqueta = texto) =>
  `<button class="btn icon-sm" type="button" aria-label="${esc(etiqueta)}" data-tip="${esc(texto)}" ${nombre === 'trash' ? 'data-peligro ' : ''}${attrs}>${icon(nombre)}</button>`;
// Globos: si a la derecha no cabe el texto, sale a la izquierda (solo los que van a la derecha).
// EN: Tooltips: if the text does not fit on the right, show it on the left (right-side ones only).
function ladoDelGlobo(e) {
  const b = e.target.closest?.('[data-tip]');
  if (!b) return;
  b.removeAttribute('data-tip-izq');
  if (getComputedStyle(b, '::after').left === 'auto') return;
  // El borde que cuenta es el de la caja con barra propia (p. ej. una tabla), si la hay.
  // EN: The edge that counts is the nearest scrolling box (e.g. a table), if any.
  let borde = document.documentElement.clientWidth;
  for (let p = b.parentElement; p && p !== document.body; p = p.parentElement) {
    if (/(auto|scroll|hidden)/.test(getComputedStyle(p).overflowX)) { borde = Math.min(borde, p.getBoundingClientRect().right); break; }
  }
  const espacio = borde - b.getBoundingClientRect().right;
  if (espacio < b.dataset.tip.length * 7 + 30) b.setAttribute('data-tip-izq', '');
}
if (typeof document !== 'undefined') { document.addEventListener('pointerover', ladoDelGlobo); document.addEventListener('focusin', ladoDelGlobo); }
export const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;

// Imagen con esqueleto: el bloque brilla hasta que la foto carga (ver watchImages).
// EN: Image with skeleton: the block shimmers until the photo loads (see watchImages).
export const img = (src, alt = '', cls = '') =>
  `<div class="media ${cls}"><img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async"></div>`;
export function vigilarImagenes() {
  const listo = e => { if (e.target.tagName === 'IMG') e.target.closest('.media')?.classList.add('done'); };
  document.addEventListener('load', listo, true);
  document.addEventListener('error', e => {
    listo(e);
    const av = e.target.tagName === 'IMG' && e.target.closest('.avatar');
    // La foto no cargó: se muestran las iniciales. | EN: Photo failed: show the initials.
    if (av) av.textContent = av.dataset.ini || '?';
  }, true);
  // Imágenes que ya cargaron antes de que corriera este script. | EN: Images that loaded before this script ran.
  marcarImagenesCargadas(document);
}
export const marcarImagenesCargadas = root => root.querySelectorAll('.media img').forEach(i => { if (i.complete) i.closest('.media').classList.add('done'); });

export const esqIndicadores = (n = 4) => `<div class="grid kpis">${'<div class="sk sk-kpi"></div>'.repeat(n)}</div>`;
export const esqBloques = (n = 2) => `<div class="grid two">${'<div class="sk sk-block"></div>'.repeat(n)}</div>`;
export const esqEncabezado = () => '<div class="sk sk-title"></div><div class="sk sk-line w40" style="margin-bottom:1.5rem"></div>';

export function mostrarAviso(mensaje, tipo = '') {
  const contenedor = document.getElementById('toasts'); if (!contenedor) return;
  const t = document.createElement('div'); t.className = 'toast ' + tipo; t.textContent = mensaje; contenedor.append(t);
  setTimeout(() => t.remove(), 4500);
}

// Valor de una característica para mostrar: «45 cm», «Sí», «1,5 kg», «Semisombra». | EN: Feature value for display.
const valorCaracteristica = k => k.tipo === 'si_no' ? (k.valor === 'si' ? 'Sí' : 'No')
  : k.tipo === 'numero' ? `${Number(k.valor).toLocaleString('es-CO', { maximumFractionDigits: 2 })}${k.unidad ? ` ${k.unidad}` : ''}` : k.valor;
export const listaCaracteristicas = lista => !lista?.length ? ''
  : `<dl class="detalle-datos caracteristicas">${lista.map(k => `<div><dt>${esc(k.nombre)}</dt><dd>${esc(valorCaracteristica(k))}</dd></div>`).join('')}</dl>`;

// Ventanas que se editan (traen un formulario o cualquier campo): NO se cierran al hacer clic afuera ni con Escape,
// solo con «Cancelar» o con la X. Y si se cambió algo, cerrar pregunta antes de descartarlo.
//   d.marcarCambios()  -> marca cambios hechos fuera de un campo (p. ej. elegir una foto)
//   d.close(true)      -> cierra sin preguntar (después de guardar)
//   d.puedeCerrar      -> (opcional) confirmación propia antes de cerrar con la X
const PREGUNTA_SALIR = 'Tienes cambios sin guardar. Si sales ahora, se pierden.';

// Confirmación del sistema (reemplaza al confirm() del navegador). Se abre encima de cualquier otra ventana.
// Devuelve una promesa: true si la persona acepta; false si cancela, cierra con la X o pulsa Escape.
export function confirmar(mensaje, { titulo = '¿Continuar?', aceptar = 'Aceptar', cancelar = 'Cancelar', peligro = false } = {}) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'dlg dlg-confirmar';
    d.setAttribute('role', 'alertdialog');
    d.innerHTML = `<div class="dlg-in"><h2 id="cf-t">${esc(titulo)}</h2><p class="muted" id="cf-m">${esc(mensaje)}</p>
      <div class="dlg-actions"><button class="btn" type="button" data-r="no">${esc(cancelar)}</button>
        <button class="btn ${peligro ? 'danger-solid' : 'primary'}" type="button" data-r="si">${esc(aceptar)}</button></div></div>`;
    d.setAttribute('aria-labelledby', 'cf-t'); d.setAttribute('aria-describedby', 'cf-m');
    let respuesta = false;
    d.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) { respuesta = b.dataset.r === 'si'; d.close(); } });
    // Escape también cierra: cuenta como «no». | EN: Escape also closes: counts as «no».
    d.addEventListener('close', () => { d.remove(); resolve(respuesta); });
    document.body.append(d); d.showModal();
    d.querySelector('[data-r="no"]').focus();   // El foco en la opción segura. | EN: Focus on the safe option.
  });
}
const confirmarSalida = () => confirmar(PREGUNTA_SALIR, { titulo: '¿Descartar los cambios?', aceptar: 'Salir sin guardar', cancelar: 'Seguir editando', peligro: true });

// Campos de contraseña con el ojo para verla u ocultarla (con su globo); aplica a los de root.
// EN: Password fields with the eye to show or hide it (with tooltip); applies inside root.
export function ojosClave(root) {
  root.querySelectorAll('input[type=password]:not([data-con-ojo])').forEach(input => {
    input.dataset.conOjo = '';
    // Mover el campo a su caja le quita el foco (y dejaba un cursor «fantasma»): se le devuelve.
    // EN: Moving the field into its box steals focus (leaving a «ghost» caret): give it back.
    const teniaFoco = document.activeElement === input;
    const caja = document.createElement('div'); caja.className = 'pw';
    input.replaceWith(caja); caja.append(input);
    if (teniaFoco) input.focus();
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pw-ojo';
    const pintar = () => {
      const visible = input.type === 'text', texto = visible ? 'Ocultar contraseña' : 'Mostrar contraseña';
      b.innerHTML = icon(visible ? 'eyeOff' : 'eye'); b.dataset.tip = texto; b.setAttribute('aria-label', texto); b.setAttribute('aria-pressed', String(visible));
    };
    // El clic en el ojo no le quita el foco al campo (evita parpadeos) y el cursor queda donde estaba.
    // EN: Clicking the eye keeps focus on the field (no flicker) and the caret stays put.
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', () => {
      const [ini, fin] = [input.selectionStart, input.selectionEnd];
      input.type = input.type === 'password' ? 'text' : 'password'; input.focus();
      /* Algunos tipos no admiten selección. | EN: Some input types do not support selection. */
      try { if (ini !== null) input.setSelectionRange(ini, fin); } catch { }
    });
    // Si algo más cambia el tipo del campo (navegador, un reset), el ícono lo sigue.
    // EN: If something else changes the field type (browser, a reset), the icon follows.
    new MutationObserver(pintar).observe(input, { attributes: true, attributeFilter: ['type'] });
    // Tras guardar, vuelve a ocultarse. | EN: Hidden again after saving.
    input.form?.addEventListener('reset', () => { input.type = 'password'; pintar(); });
    caja.append(b); pintar();
  });
}

// Ventana modal accesible (<dialog>: foco atrapado y Esc de serie); cerrable: false la hace obligatoria.
// EN: Accessible modal (<dialog>: focus trap and Esc built in); cerrable: false makes it mandatory.
export function dialogo(html, { cerrable = true, clase = '', protegido: forzar = false } = {}) {
  const d = document.createElement('dialog');
  const protegido = forzar || !cerrable || /<(form|input|textarea|select)[\s>]/i.test(html);
  d.className = `dlg ${clase}`.trim();
  d.innerHTML = `<div class="dlg-in">${cerrable ? '<button class="dlg-x" type="button" data-dlg-x aria-label="Cerrar" title="Cerrar">×</button>' : ''}${html}</div>`;
  // Hay cambios si algún campo quedó distinto de como estaba antes de tocarlo (escribir y dejarlo igual no cuenta).
  // Los componentes propios (selector de categorías, foto…) y marcarCambios() cuentan siempre.
  // EN: Changes exist if a field differs from its value before the first touch (typing it back does not count).
  // Custom components (category picker, photo…) and marcarCambios() always count.
  let tocado = false, forzado = false, base = null;
  const foto = () => JSON.stringify([...d.querySelectorAll('input, select, textarea')].filter(c => c.type !== 'file' && !c.closest('[data-sin-aviso]'))
    .map(c => (c.type === 'checkbox' || c.type === 'radio' ? c.checked : c.value)));
  const fijarBase = () => { if (base === null) base = foto(); };
  for (const ev of ['focusin', 'pointerdown', 'keydown']) d.addEventListener(ev, fijarBase, true);
  d.marcarCambios = () => { forzado = true; };
  const anotar = e => {
    if (!e.target.closest('form, [data-campo]') || e.target.closest('[data-sin-aviso]')) return;
    if (e.target.matches('input, select, textarea')) tocado = true; else forzado = true;
  };
  d.addEventListener('input', anotar); d.addEventListener('change', anotar);
  const hayCambios = () => forzado || (tocado && (base === null || foto() !== base));
  // Al guardar, lo escrito ya no se pierde. | EN: Once saved, the input is no longer at risk.
  d.addEventListener('submit', () => { tocado = forzado = false; base = null; }, true);
  const cerrar = d.close.bind(d);
  // Cerrar con cambios pregunta con la ventana del sistema (asíncrona); d.close() sirve igual.
  // EN: Closing with changes asks via the system dialog (async); d.close() still works.
  let cerrando = false;
  d.close = async forzar => { if (forzar !== true && hayCambios() && !(await confirmarSalida())) return; cerrando = true; cerrar(); };
  d.querySelector('[data-dlg-x]')?.addEventListener('click', async () => { if ((await d.puedeCerrar?.()) !== false) d.close(); });
  if (protegido) d.addEventListener('cancel', e => e.preventDefault());
  // El segundo clic de un doble clic que abrió la ventana no debe cerrarla.
  // EN: The second click of the double click that opened the dialog must not close it.
  const abiertoEn = Date.now();
  d.addEventListener('click', e => { if (!protegido && e.target === d && Date.now() - abiertoEn > 500) d.close(); });
  // Una ventana obligatoria (no cerrable) que el navegador cierra por su cuenta (Chrome deja pasar Escape si no hubo un
  // clic
  // antes) se vuelve a abrir; solo la cierra su propio close(). | EN: A mandatory dialog closed by the browser reopens.
  d.addEventListener('close', e => {
    if (!cerrable && !cerrando && d.isConnected) { e.stopImmediatePropagation(); d.showModal(); return; }
    d.remove();
  });
  document.body.append(d); d.showModal();
  return d;
}

// Nada se ejecuta dos veces: mientras se guarda algo (y un momento después) se ignoran nuevos envíos de formularios y
// clics en botones de acción. Cubre todas las pantallas sin que cada una lo programe. Cerrar o cancelar siempre se
// puede.
if (typeof document !== 'undefined') {
  const bloquear = e => { e.preventDefault(); e.stopImmediatePropagation(); };
  document.addEventListener('submit', e => { if (guardadoEnCurso()) bloquear(e); }, true);
  document.addEventListener('click', e => {
    // Botones de acción (no menús, temas ni el ojo de la contraseña).
    // EN: Action buttons (not menus, theme or the password eye).
    const b = e.target.closest('button.btn');
    if (b && guardadoEnCurso() && !b.matches('[data-dlg-x], [data-cancel], [data-cerrar]')) bloquear(e);
  }, true);
}

// Formularios de EDICIÓN: «Guardar» queda deshabilitado mientras no haya nada distinto de lo cargado.
// extra(): cambios que no son campos (ej. una foto pendiente). Devuelve { revisar, reiniciar }.
export function guardarSoloConCambios(form, { boton, extra = () => false } = {}) {
  const botonEnvio = boton || form.querySelector('[type="submit"]');
  const leer = () => JSON.stringify([...form.elements]
    .filter(objetivo => (objetivo.id || objetivo.name) && !['submit', 'button', 'file', 'reset'].includes(objetivo.type) && objetivo.tagName !== 'FIELDSET' && objetivo.tagName !== 'OUTPUT')
    .map(objetivo => [objetivo.id || objetivo.name, objetivo.type === 'checkbox' || objetivo.type === 'radio' ? objetivo.checked : objetivo.value]));
  let base = leer();
  const revisar = () => {
    if (!botonEnvio.isConnected) return;
    const hay = leer() !== base || !!extra();
    botonEnvio.disabled = !hay; botonEnvio.title = hay ? '' : 'No hay cambios para guardar';
  };
  form.addEventListener('input', revisar); form.addEventListener('change', revisar);
  revisar();
  return { revisar, reiniciar: () => { base = leer(); revisar(); } };
}

// Formularios de PÁGINA (Mi perfil, Parámetros…): con cambios sin guardar, cambiar de sección pregunta.
// EN: PAGE forms (Profile, Settings…): with unsaved changes, leaving the section asks first.
let paginaConCambios = false;
// Las pruebas importan este módulo desde Node, sin navegador.
// EN: Tests import this module from Node, without a browser.
if (typeof document !== 'undefined') {
  document.addEventListener('input', e => { if (e.target.closest('.main form') && !e.target.closest('[data-sin-aviso], dialog')) paginaConCambios = true; });
  document.addEventListener('submit', e => { if (e.target.closest('.main')) paginaConCambios = false; }, true);
}
export const salirDePagina = async () => { if (paginaConCambios && !(await confirmarSalida())) return false; paginaConCambios = false; return true; };
export const marcarPaginaGuardada = () => { paginaConCambios = false; };
export const marcarPaginaConCambios = () => { paginaConCambios = true; };
// Para el aviso del navegador al cerrar o recargar. | EN: For the browser prompt on close or reload.
export const salirDePaginaSilencioso = () => !paginaConCambios;

// Copiar al portapapeles con aviso (en el computador no se «llama»: se copia el número).
// EN: Copy to clipboard with a toast (desktops cannot «call»: the number is copied).
export async function copiar(texto, mensaje = 'Copiado') {
  try { await navigator.clipboard.writeText(texto); }
  // Respaldo para páginas sin permiso del portapapeles. | EN: Fallback for pages without clipboard permission.
  catch {
    const t = document.createElement('textarea');
    t.value = texto; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.append(t); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {   /* Sin respaldo. | EN: No fallback. */ }
    t.remove();
    if (!ok) { mostrarAviso('No se pudo copiar. Selecciónalo y cópialo a mano', 'error'); return false; }
  }
  mostrarAviso(mensaje);
  return true;
}

// Al salir de un campo de teléfono o WhatsApp, avisa si el número ya lo tiene otro proveedor o usuario.
// para: 'proveedor' (entre empresas no se puede guardar: aviso en rojo) | 'usuario' (solo aviso).
// El servidor vuelve a revisar al guardar; esto solo avisa a tiempo. Devuelve una función que dice si el campo bloquea.
export function avisoDuplicados(input, { para = 'proveedor', proveedor = null, cuenta = null, suyos = [], alResultado = () => {} } = {}) {
  const caja = input.closest('.field'); if (!caja) return Object.assign(() => false, { revisar: () => {} });
  const nota = document.createElement('span'); nota.className = 'hint aviso-dup'; nota.setAttribute('role', 'status'); nota.hidden = true;
  input.insertAdjacentElement('afterend', nota);
  let bloquea = false, ultimo = null, turno = 0;
  const revisar = async () => {
    const valor = input.value.trim();
    if (valor === ultimo) return; ultimo = valor;
    const mio = ++turno;
    if (!valor) { nota.hidden = true; bloquea = false; alResultado(null); return; }
    const q = new URLSearchParams({ numero: valor, para, ...(proveedor ? { proveedor } : {}), ...(cuenta ? { cuenta } : {}) });
    try {
      const r = await api(`/telefonos/duplicados?${q}`);
      // Llegó tarde: ya se escribió otro número. | EN: Late reply: another number was typed meanwhile.
      if (mio !== turno) return;
      // Un repetido que ya era suyo no impide guardar otros datos (igual que el servidor): solo se avisa.
      // EN: A duplicate that was already theirs does not block saving (same as the server): just a warning.
      const yaEra = !!r.numero && suyos.includes(r.numero);
      bloquea = !!r.bloquea && !yaEra;
      nota.textContent = yaEra && r.proveedores?.length ? `También ${r.proveedores.length > 1 ? 'lo tienen' : 'lo tiene'} ${r.proveedores.map(x => x.nombre).join(', ')}. Deja aquí el número propio de esta empresa.` : r.mensaje;
      nota.hidden = !nota.textContent; nota.classList.toggle('error', bloquea);
      alResultado(r);
    // Si la revisión falla, decide el servidor al guardar. | EN: If the check fails, the server decides on save.
    } catch { nota.hidden = true; bloquea = false; alResultado(null); }
  };
  // También mientras se escribe (no solo al salir del campo). | EN: Also while typing (not only on blur).
  const pronto = conPausa(revisar, 450);
  input.addEventListener('blur', revisar);
  input.addEventListener('input', () => { if (input.value.trim() !== ultimo) { nota.hidden = true; bloquea = false; } pronto(); });
  return Object.assign(() => bloquea, { revisar });
}
