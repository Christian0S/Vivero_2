// Fotos de producto (Fase 4B): el navegador prepara dos WebP (grande y miniatura) y los sube en un solo envío.
// El servidor revisa, quita metadatos (GPS…) y guarda. Aquí solo se reduce para que viaje liviano.
import { api } from './api.js';
import { esc, toast } from './ui.js';

const LIM = { max: 6, ladoGrande: 1200, ladoMini: 400, kbGrande: 400, kbMini: 80 };

// Dibuja la imagen con su lado mayor en `lado` px (sin agrandar) y la exporta en WebP bajo `kb`, bajando calidad si hace falta
async function aWebp(bmp, lado, kb) {
  for (const escala of [1, 0.8, 0.6]) {
    const f = Math.min(1, (lado * escala) / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * f)); c.height = Math.max(1, Math.round(bmp.height * f));
    const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bmp, 0, 0, c.width, c.height);
    for (const calidad of [0.85, 0.75, 0.6]) {
      const blob = await new Promise(r => c.toBlob(r, 'image/webp', calidad));
      if (!blob || blob.type !== 'image/webp') throw new Error('Este navegador no puede preparar fotos WebP. Usa Chrome, Edge o Firefox.');
      if (blob.size <= kb * 1024) return blob;
    }
  }
  throw new Error('No se pudo reducir la foto lo suficiente; prueba con otra');
}

export async function prepararFoto(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error(`${file.name}: solo se aceptan fotos JPG, PNG o WebP`);
  if (file.size > 25 * 1024 * 1024) throw new Error(`${file.name}: la foto es demasiado grande (máximo 25 MB)`);
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }   // respeta si el celular la tomó girada
  catch { throw new Error(`${file.name}: no se pudo leer la imagen`); }
  try {
    const grande = await aWebp(bmp, LIM.ladoGrande, LIM.kbGrande), mini = await aWebp(bmp, LIM.ladoMini, LIM.kbMini);
    return { grande, mini };
  } finally { bmp.close?.(); }
}

// Sección «Fotos» dentro del formulario de un producto ya creado. onCambio(fotos) avisa para refrescar la lista.
export function seccionFotos(cont, productoId, { onCambio } = {}) {
  let fotos = [], ocupado = false;
  const url = `/productos/${productoId}/fotos`;

  const pintar = () => {
    const lleno = fotos.length >= LIM.max;
    cont.innerHTML = `<div class="fotos-head"><div><strong>Fotos</strong> <span class="muted">(${fotos.length} de ${LIM.max})</span>
        <p class="hint">La principal es la que se ve en el catálogo. Se quitan los datos ocultos de la foto (como la ubicación).</p></div>
        <button class="btn sm" type="button" data-f="subir" ${lleno || ocupado ? 'disabled' : ''}>${ocupado ? 'Subiendo…' : 'Agregar fotos'}</button>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden></div>
      ${fotos.length ? `<ul class="fotos-grid">${fotos.map(f => `<li class="${f.principal ? 'es-principal' : ''}">
          <img src="${esc(f.miniUrl)}" alt="" loading="lazy">
          ${f.principal ? '<span class="badge ok">Principal</span>' : ''}
          <div class="fotos-acts">${f.principal ? '' : `<button class="btn sm" type="button" data-f="principal" data-id="${f.id}">Principal</button>`}
            <button class="btn sm" type="button" data-f="quitar" data-id="${f.id}" aria-label="Quitar foto">Quitar</button></div></li>`).join('')}</ul>`
        : '<p class="fotos-vacio muted">Sin fotos: el catálogo muestra la imagen de la categoría.</p>'}`;
  };
  const actualizar = lista => { fotos = lista; pintar(); onCambio?.(fotos); };

  cont.addEventListener('click', async e => {
    const b = e.target.closest('[data-f]'); if (!b || ocupado) return;
    if (b.dataset.f === 'subir') return cont.querySelector('input[type=file]').click();
    try {
      if (b.dataset.f === 'principal') { actualizar(await api(`${url}/${b.dataset.id}/principal`, { method: 'PATCH' })); toast('Foto principal actualizada'); }
      if (b.dataset.f === 'quitar') {
        if (b.dataset.confirmar !== '1') { b.dataset.confirmar = '1'; b.textContent = '¿Quitar?'; b.classList.add('danger'); return; }   // segundo clic confirma
        actualizar(await api(`${url}/${b.dataset.id}`, { method: 'DELETE' })); toast('Foto quitada');
      }
    } catch (ex) { toast(ex.message, 'error'); }
  });

  cont.addEventListener('change', async e => {
    if (e.target.type !== 'file') return;
    const archivos = [...e.target.files].slice(0, LIM.max - fotos.length); e.target.value = '';
    if (!archivos.length) return;
    ocupado = true; pintar();
    let subidas = 0;
    for (const file of archivos) {
      try {
        const { grande, mini } = await prepararFoto(file);
        fotos = await api(url, { method: 'POST', blob: new Blob([mini, grande], { type: 'image/webp' }), headers: { 'X-Mini-Bytes': String(mini.size) } });
        subidas++;
      } catch (ex) { toast(ex.message, 'error'); }
    }
    ocupado = false; actualizar(fotos);
    if (subidas) toast(subidas === 1 ? 'Foto agregada' : `${subidas} fotos agregadas`);
  });

  cont.innerHTML = '<p class="muted">Cargando fotos…</p>';
  api(url).then(actualizar).catch(ex => { cont.innerHTML = `<p class="form-error">${esc(ex.message)}</p>`; });
}
