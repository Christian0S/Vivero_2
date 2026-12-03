// Utilidades de interfaz compartidas: formato, iconos, esqueletos, avisos.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = n => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n || 0);
export const fechaCorta = s => s ? new Date(s + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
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
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.6 9.6 0 005.4-1.6"/><path d="M9.9 9.9a3 3 0 004.2 4.2"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3M14 9l2 2"/>',
  chat: '<path d="M4 20l1.5-4A8 8 0 1112 20a8 8 0 01-4-1z"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 011-1h10"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-9 9"/>',
};
// Botón de solo ícono con su descripción: se ve al pasar el mouse o al enfocarlo con el teclado (y la lee el lector de pantalla)
// texto: lo que dice el globo ("Editar"); etiqueta: lo que oye el lector de pantalla ("Editar Helecho")
// Lo mismo, pero como enlace (WhatsApp, correo, descargar)
export const enlaceIcono = (nombre, texto, href, attrs = '', etiqueta = texto) =>
  `<a class="btn icon-sm" href="${esc(href)}" aria-label="${esc(etiqueta)}" data-tip="${esc(texto)}" ${attrs}>${icon(nombre)}</a>`;
export const botonIcono = (nombre, texto, attrs = '', etiqueta = texto) =>
  `<button class="btn icon-sm" type="button" aria-label="${esc(etiqueta)}" data-tip="${esc(texto)}" ${attrs}>${icon(nombre)}</button>`;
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
export const skRows = (n = 6) => `<div class="card">${'<div class="sk sk-row"></div>'.repeat(n)}</div>`;
export const skCards = (n = 6) => `<div class="grid cards">${'<div class="sk sk-block"></div>'.repeat(n)}</div>`;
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

// Si el diálogo trae un formulario (crear o editar), NO se cierra al hacer clic afuera ni con Escape:
// solo con «Cancelar» o con la X, para no perder lo escrito por un clic accidental.
export function dialogo(html, { cerrable = true, clase = '', protegido: forzar = false } = {}) {
  const d = document.createElement('dialog');
  const protegido = forzar || !cerrable || /<form[\s>]/i.test(html);
  d.className = `dlg ${clase}`.trim();
  d.innerHTML = `<div class="dlg-in">${cerrable ? '<button class="dlg-x" type="button" data-dlg-x aria-label="Cerrar" title="Cerrar">×</button>' : ''}${html}</div>`;
  // d.puedeCerrar (opcional): quien abre el diálogo puede pedir confirmación antes de cerrarlo con la X
  d.querySelector('[data-dlg-x]')?.addEventListener('click', () => { if (d.puedeCerrar?.() !== false) d.close(); });
  if (protegido) d.addEventListener('cancel', e => e.preventDefault());
  d.addEventListener('click', e => { if (!protegido && e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
  return d;
}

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
