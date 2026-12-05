// Utilidades de interfaz compartidas: formato, iconos, esqueletos, avisos.
import { api, guardadoEnCurso } from './api.js';
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = n => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n || 0);
export const fechaCorta = s => s ? new Date(s + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
// 5B.4: fecha sin hora para tablas (la hora completa va en el globo)
export const fechaDia = s => (s ? new Date(s).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const fechaHora = s => s ? new Date(s).toLocaleString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Nunca';
// Avatar: la foto si existe; si no (o si falla al cargar), las iniciales
export const avatar = (nombre, fotoUrl, extra = '') => {
  const ini = initials(nombre);
  return `<span class="avatar ${extra}" data-ini="${esc(ini)}">${fotoUrl ? `<img src="${esc(fotoUrl)}" alt="">` : esc(ini)}</span>`;
};
export const BOTON_TEMA = '<button class="theme-btn" type="button" data-tema-toggle aria-label="Cambiar entre modo claro y oscuro" title="Modo claro / oscuro"><svg class="i-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/></svg><svg class="i-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>';
// Teléfonos: se guardan en formato internacional (+573101234567); aquí se muestran legibles y se arman los enlaces
export const fmtTel = e => {
  const m = /^\+57(3\d{2})(\d{3})(\d{4})$/.exec(e || '') || /^\+57(60\d)(\d{3})(\d{4})$/.exec(e || '');
  return m ? `+57 ${m[1]} ${m[2]} ${m[3]}` : (e || '');
};
// 5B.11: en todo campo de teléfono solo se escriben números (y + al inicio, espacios, guiones, paréntesis), con un tope de dígitos:
// 10 sin indicativo; 12 si empieza por 57 (Colombia); con «+», el indicativo del país y hasta 10 dígitos (13 en total).
// Largo del indicativo del país: 1 dígito (1, 7), 2 (lista de la UIT) o 3 (los demás). Igual en compartido/telefonos.js.
const largoIndicativo = d => (/^[17]/.test(d) ? 1 : /^(2[07]|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58])/.test(d) ? 2 : 3);
export function limpiarTel(v) {
  const s = String(v).replace(/[^\d+\s()-]/g, '').replace(/(?!^)\+/g, '');
  const d = s.replace(/\D/g, ''), cc = s.startsWith('00') ? d.slice(2) : d;
  const internacional = s.startsWith('+') || s.startsWith('00');
  const max = (s.startsWith('00') ? 2 : 0) + (internacional ? largoIndicativo(cc) + 10 : d.startsWith('57') ? 12 : 10);
  let n = 0, out = '';
  for (const ch of s) { if (/\d/.test(ch)) { if (n >= max) break; n++; } out += ch; }
  return out;
}
if (typeof document !== 'undefined') document.addEventListener('input', e => {
  const el = e.target;
  if (el.type !== 'tel') return;
  const limpio = limpiarTel(el.value);
  if (limpio === el.value) return;
  const pos = Math.max(0, (el.selectionStart ?? limpio.length) - (el.value.length - limpio.length));
  el.value = limpio; el.setSelectionRange(pos, pos);
}, true);   // antes que los demás: el aviso de repetidos ya lee el valor limpio
export const urlWhatsapp = (e164, texto = '') => `https://wa.me/${String(e164).replace(/\D/g, '')}${texto ? '?text=' + encodeURIComponent(texto) : ''}`;
export const norm = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const initials = n => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
export const debounce = (fn, ms = 150) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

export const ESTADOS = {
  solicitada: ['Solicitada', 'info'], cotizada: ['Cotizada', 'info'], aceptada: ['Aceptada', 'info'],
  en_entrega: ['En entrega', 'warn'], por_validar: ['Por validar', 'warn'],
  completada: ['Completada', 'ok'], calificada: ['Calificada', 'ok'], rechazada: ['Rechazada', 'danger'],
};
export const estadoBadge = e => { const [t, c] = ESTADOS[e] || [e, '']; return `<span class="badge ${c}">${esc(t)}</span>`; };

export const stars = (r, n) => {
  if (r == null) return '<span class="muted">Sin calificaciones</span>';
  const full = Math.round(r);
  return `<span class="stars" aria-label="${r} de 5">${'★'.repeat(full)}<span class="off">${'★'.repeat(5 - full)}</span></span> <small class="muted">${Number(r).toFixed(1)}${n ? ` (${n})` : ''}</small>`;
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
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  userPlus: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M19 8v6M16 11h6"/>',  folder: '<path d="M3 6a1 1 0 011-1h5l2 2h9a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1z"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  cerrar: '<path d="M6 6l12 12M18 6L6 18"/>',
  arriba: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-9 9"/>',
  phone: '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 005 5L15 12l5 2v4a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z"/>',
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
// Botón de solo ícono con su descripción: se ve al pasar el mouse o al enfocarlo con el teclado (y la lee el lector de pantalla)
// texto: lo que dice el globo ("Editar"); etiqueta: lo que oye el lector de pantalla ("Editar Helecho")
// Lo mismo, pero como enlace (WhatsApp, correo, descargar)
export const enlaceIcono = (nombre, texto, href, attrs = '', etiqueta = texto) =>
  `<a class="btn icon-sm" href="${esc(href)}" aria-label="${esc(etiqueta)}" data-tip="${esc(texto)}" ${attrs}>${icon(nombre)}</a>`;
// La papelera es una acción de borrar: su globo va en rojo (data-peligro)
export const botonIcono = (nombre, texto, attrs = '', etiqueta = texto) =>
  `<button class="btn icon-sm" type="button" aria-label="${esc(etiqueta)}" data-tip="${esc(texto)}" ${nombre === 'trash' ? 'data-peligro ' : ''}${attrs}>${icon(nombre)}</button>`;
// Globos: si a la derecha del botón no cabe el texto, sale a la izquierda. Solo los que van a la derecha (los demás ya tienen su lugar).
function ladoDelGlobo(e) {
  const b = e.target.closest?.('[data-tip]');
  if (!b) return;
  b.removeAttribute('data-tip-izq');
  if (getComputedStyle(b, '::after').left === 'auto') return;
  const espacio = document.documentElement.clientWidth - b.getBoundingClientRect().right;
  if (espacio < b.dataset.tip.length * 7 + 30) b.setAttribute('data-tip-izq', '');
}
if (typeof document !== 'undefined') { document.addEventListener('pointerover', ladoDelGlobo); document.addEventListener('focusin', ladoDelGlobo); }
export const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;

// Imagen con esqueleto: el bloque brilla hasta que la foto carga (ver watchImages)
export const img = (src, alt = '', cls = '') =>
  `<div class="media ${cls}"><img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async"></div>`;
export function watchImages() {
  const done = e => { if (e.target.tagName === 'IMG') e.target.closest('.media')?.classList.add('done'); };
  document.addEventListener('load', done, true);
  document.addEventListener('error', e => {
    done(e);
    const av = e.target.tagName === 'IMG' && e.target.closest('.avatar');
    if (av) av.textContent = av.dataset.ini || '?';    // la foto no cargó: se muestran las iniciales
  }, true);
  settleImages(document);   // imágenes que ya cargaron antes de que corriera este script
}
export const settleImages = root => root.querySelectorAll('.media img').forEach(i => { if (i.complete) i.closest('.media').classList.add('done'); });

export const skKpis = (n = 4) => `<div class="grid kpis">${'<div class="sk sk-kpi"></div>'.repeat(n)}</div>`;
export const skBlocks = (n = 2) => `<div class="grid two">${'<div class="sk sk-block"></div>'.repeat(n)}</div>`;
export const skHead = () => '<div class="sk sk-title"></div><div class="sk sk-line w40" style="margin-bottom:1.5rem"></div>';

export function toast(msg, type = '') {
  const box = document.getElementById('toasts'); if (!box) return;
  const t = document.createElement('div'); t.className = 'toast ' + type; t.textContent = msg; box.append(t);
  setTimeout(() => t.remove(), 4500);
}

// Ventana modal accesible (usa <dialog>: foco atrapado y Esc de serie). cerrable:false la hace obligatoria.
// Valor de una característica para mostrar: "45 cm", "Sí", "1,5 kg", "Semisombra"
export const valorCaracteristica = k => k.tipo === 'si_no' ? (k.valor === 'si' ? 'Sí' : 'No')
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
    d.addEventListener('close', () => { d.remove(); resolve(respuesta); });   // Escape también cierra: cuenta como «no»
    document.body.append(d); d.showModal();
    d.querySelector('[data-r="no"]').focus();   // el foco en la opción segura
  });
}
const confirmarSalida = () => confirmar(PREGUNTA_SALIR, { titulo: '¿Descartar los cambios?', aceptar: 'Salir sin guardar', cancelar: 'Seguir editando', peligro: true });

// Campos de contraseña con el ojo para verla u ocultarla (con su globo de ayuda). Se aplica a los que haya dentro de root.
export function ojosClave(root) {
  root.querySelectorAll('input[type=password]:not([data-con-ojo])').forEach(input => {
    input.dataset.conOjo = '';
    // Mover el campo a su caja le quita el foco (y el navegador dejaba un cursor «fantasma» en el borde): se le devuelve
    const teniaFoco = document.activeElement === input;
    const caja = document.createElement('div'); caja.className = 'pw';
    input.replaceWith(caja); caja.append(input);
    if (teniaFoco) input.focus();
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pw-ojo';
    const pintar = () => {
      const visible = input.type === 'text', texto = visible ? 'Ocultar contraseña' : 'Mostrar contraseña';
      b.innerHTML = icon(visible ? 'eyeOff' : 'eye'); b.dataset.tip = texto; b.setAttribute('aria-label', texto); b.setAttribute('aria-pressed', String(visible));
    };
    // El clic en el ojo no le quita el foco al campo (evita parpadeos) y el cursor queda donde estaba
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', () => {
      const [ini, fin] = [input.selectionStart, input.selectionEnd];
      input.type = input.type === 'password' ? 'text' : 'password'; input.focus();
      try { if (ini !== null) input.setSelectionRange(ini, fin); } catch { /* algunos tipos no admiten selección */ }
    });
    // Si algo más cambia el tipo del campo (el navegador, un formulario que se limpia), el ícono lo sigue
    new MutationObserver(pintar).observe(input, { attributes: true, attributeFilter: ['type'] });
    input.form?.addEventListener('reset', () => { input.type = 'password'; pintar(); });   // tras guardar, vuelve a ocultarse
    caja.append(b); pintar();
  });
}

export function dialogo(html, { cerrable = true, clase = '', protegido: forzar = false } = {}) {
  const d = document.createElement('dialog');
  const protegido = forzar || !cerrable || /<(form|input|textarea|select)[\s>]/i.test(html);
  d.className = `dlg ${clase}`.trim();
  d.innerHTML = `<div class="dlg-in">${cerrable ? '<button class="dlg-x" type="button" data-dlg-x aria-label="Cerrar" title="Cerrar">×</button>' : ''}${html}</div>`;
  let cambios = false;
  d.marcarCambios = () => { cambios = true; };
  const anotar = e => { if (e.target.closest('form, [data-campo]') && !e.target.closest('[data-sin-aviso]')) cambios = true; };
  d.addEventListener('input', anotar); d.addEventListener('change', anotar);
  d.addEventListener('submit', () => { cambios = false; }, true);   // al guardar, lo escrito ya no se pierde
  const cerrar = d.close.bind(d);
  // Cerrar con cambios pregunta con la ventana del sistema (asíncrono): d.close() sigue sirviendo igual que antes
  d.close = async forzar => { if (forzar !== true && cambios && !(await confirmarSalida())) return; cerrar(); };
  d.querySelector('[data-dlg-x]')?.addEventListener('click', async () => { if ((await d.puedeCerrar?.()) !== false) d.close(); });
  if (protegido) d.addEventListener('cancel', e => e.preventDefault());
  const abiertoEn = Date.now();   // el segundo clic de un doble clic que abrió la ventana no debe cerrarla
  d.addEventListener('click', e => { if (!protegido && e.target === d && Date.now() - abiertoEn > 500) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
  return d;
}

// Nada se ejecuta dos veces: mientras se guarda algo (y un momento después) se ignoran nuevos envíos de formularios y clics
// en botones de acción. Cubre todas las pantallas sin que cada una lo programe. Cerrar o cancelar siempre se puede.
if (typeof document !== 'undefined') {
  const bloquear = e => { e.preventDefault(); e.stopImmediatePropagation(); };
  document.addEventListener('submit', e => { if (guardadoEnCurso()) bloquear(e); }, true);
  document.addEventListener('click', e => {
    const b = e.target.closest('button.btn');   // botones de acción (no menús, temas ni el ojo de la contraseña)
    if (b && guardadoEnCurso() && !b.matches('[data-dlg-x], [data-cancel], [data-cerrar]')) bloquear(e);
  }, true);
}

// Formularios de EDICIÓN: «Guardar» queda deshabilitado mientras no haya nada distinto de lo cargado.
// extra(): cambios que no son campos (ej. una foto pendiente). Devuelve { revisar, reiniciar }.
export function guardarSoloConCambios(form, { boton, extra = () => false } = {}) {
  const btn = boton || form.querySelector('[type="submit"]');
  const leer = () => JSON.stringify([...form.elements]
    .filter(el => (el.id || el.name) && !['submit', 'button', 'file', 'reset'].includes(el.type) && el.tagName !== 'FIELDSET' && el.tagName !== 'OUTPUT')
    .map(el => [el.id || el.name, el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value]));
  let base = leer();
  const revisar = () => {
    if (!btn.isConnected) return;
    const hay = leer() !== base || !!extra();
    btn.disabled = !hay; btn.title = hay ? '' : 'No hay cambios para guardar';
  };
  form.addEventListener('input', revisar); form.addEventListener('change', revisar);
  revisar();
  return { revisar, reiniciar: () => { base = leer(); revisar(); } };
}

// Formularios de una PÁGINA (Mi perfil, Parámetros…): si quedaron cambios sin guardar, cambiar de sección pregunta antes
let paginaConCambios = false;
if (typeof document !== 'undefined') {   // (las pruebas importan este módulo desde Node, sin navegador)
  document.addEventListener('input', e => { if (e.target.closest('.main form') && !e.target.closest('[data-sin-aviso], dialog')) paginaConCambios = true; });
  document.addEventListener('submit', e => { if (e.target.closest('.main')) paginaConCambios = false; }, true);
}
export const salirDePagina = async () => { if (paginaConCambios && !(await confirmarSalida())) return false; paginaConCambios = false; return true; };
export const marcarPaginaGuardada = () => { paginaConCambios = false; };
export const marcarPaginaConCambios = () => { paginaConCambios = true; };
export const salirDePaginaSilencioso = () => !paginaConCambios;   // para el aviso del navegador al cerrar o recargar

// Copiar al portapapeles con aviso (en el computador no existe "llamar": se copia el número y se pega donde haga falta)
export async function copiar(texto, mensaje = 'Copiado') {
  try { await navigator.clipboard.writeText(texto); }
  catch {                                    // respaldo para páginas sin permiso del portapapeles
    const t = document.createElement('textarea');
    t.value = texto; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.append(t); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* sin respaldo */ }
    t.remove();
    if (!ok) { toast('No se pudo copiar. Selecciónalo y cópialo a mano', 'error'); return false; }
  }
  toast(mensaje);
  return true;
}

// 5B: al salir de un campo de teléfono o WhatsApp, avisa si el número ya lo tiene otro proveedor o usuario.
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
      if (mio !== turno) return;   // llegó tarde: ya se escribió otro número
      // 5B.11: un repetido que ya era suyo no impide guardar otros datos (así lo decide también el servidor): solo se avisa
      const yaEra = !!r.numero && suyos.includes(r.numero);
      bloquea = !!r.bloquea && !yaEra;
      nota.textContent = yaEra && r.proveedores?.length ? `También lo tiene ${r.proveedores.map(x => x.nombre).join(', ')}. Deja aquí el número propio de esta empresa.` : r.mensaje;
      nota.hidden = !nota.textContent; nota.classList.toggle('error', bloquea);
      alResultado(r);
    } catch { nota.hidden = true; bloquea = false; alResultado(null); }   // si la revisión falla, decide el servidor al guardar
  };
  const pronto = debounce(revisar, 450);   // 5B.11: también mientras se escribe (no solo al salir del campo)
  input.addEventListener('blur', revisar);
  input.addEventListener('input', () => { if (input.value.trim() !== ultimo) { nota.hidden = true; bloquea = false; } pronto(); });
  return Object.assign(() => bloquea, { revisar });
}
