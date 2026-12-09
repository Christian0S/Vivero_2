// Galería de un producto: foto grande arriba y miniaturas debajo para cambiarla. La usan el catálogo público y el
// inventario. fotos: [{ grande, mini }] con la principal primero. Sin fotos, muestra la imagen de respaldo (la de su
// categoría).
import { esc, img, marcarImagenesCargadas } from './ui.js';

export function galeria(cont, fotos = [], { alt = '', respaldo = '' } = {}) {
  if (!fotos.length) {
    cont.innerHTML = `<div class="galeria-grande sin-fotos">${img(respaldo, alt)}</div>`;
    cont.onclick = null; marcarImagenesCargadas(cont); return;
  }
  cont.innerHTML = `<div class="galeria-grande">${img(fotos[0].grande, alt)}</div>
    ${fotos.length > 1 ? `<div class="galeria-minis" role="list">${fotos.map((f, i) => `<button type="button" role="listitem" class="${i ? '' : 'activa'}"
      data-i="${i}" aria-label="Ver foto ${i + 1} de ${fotos.length}" aria-pressed="${!i}"><img src="${esc(f.mini)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}`;
  marcarImagenesCargadas(cont);
  // Asignación (no addEventListener): la galería se puede repintar sin duplicar eventos.
  // EN: Assignment (not addEventListener): the gallery can repaint without duplicate handlers.
  cont.onclick = e => {
    const b = e.target.closest('[data-i]'); if (!b) return;
    const f = fotos[Number(b.dataset.i)];
    const grande = cont.querySelector('.galeria-grande');
    grande.innerHTML = img(f.grande, alt); marcarImagenesCargadas(grande);
    cont.querySelectorAll('[data-i]').forEach(x => { const activa = x === b; x.classList.toggle('activa', activa); x.setAttribute('aria-pressed', String(activa)); });
  };
}
