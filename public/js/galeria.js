// Galería de un producto: foto grande arriba y miniaturas debajo para cambiarla. La usan el catálogo público y el inventario.
// fotos: [{ grande, mini, credito?, credito_url? }] con la principal primero. Sin fotos, muestra la imagen de respaldo (la de su categoría).
// Si la foto es de referencia (banco libre), su crédito se muestra debajo: las licencias CC BY / CC BY-SA lo exigen.
import { esc, img, settleImages } from './ui.js';

const credito = f => !f?.credito ? ''
  : `<p class="galeria-credito">Foto de referencia: ${f.credito_url && /^https:\/\//.test(f.credito_url)
    ? `<a href="${esc(f.credito_url)}" target="_blank" rel="noopener noreferrer">${esc(f.credito)}</a>` : esc(f.credito)}</p>`;

export function galeria(cont, fotos = [], { alt = '', respaldo = '' } = {}) {
  if (!fotos.length) {
    cont.innerHTML = `<div class="galeria-grande sin-fotos">${img(respaldo, alt)}</div>`;
    cont.onclick = null; settleImages(cont); return;
  }
  cont.innerHTML = `<div class="galeria-grande">${img(fotos[0].grande, alt)}</div><div class="galeria-pie">${credito(fotos[0])}</div>
    ${fotos.length > 1 ? `<div class="galeria-minis" role="list">${fotos.map((f, i) => `<button type="button" role="listitem" class="${i ? '' : 'activa'}"
      data-i="${i}" aria-label="Ver foto ${i + 1} de ${fotos.length}" aria-pressed="${!i}"><img src="${esc(f.mini)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}`;
  settleImages(cont);
  cont.onclick = e => {   // asignación (no addEventListener): la galería se puede volver a pintar sin duplicar eventos
    const b = e.target.closest('[data-i]'); if (!b) return;
    const f = fotos[Number(b.dataset.i)];
    const grande = cont.querySelector('.galeria-grande');
    grande.innerHTML = img(f.grande, alt); settleImages(grande);
    cont.querySelector('.galeria-pie').innerHTML = credito(f);
    cont.querySelectorAll('[data-i]').forEach(x => { const on = x === b; x.classList.toggle('activa', on); x.setAttribute('aria-pressed', String(on)); });
  };
}
