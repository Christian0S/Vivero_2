// Fotos de producto: el navegador prepara dos WebP (grande y miniatura) y los sube en un solo envío.
// El servidor revisa, quita metadatos (GPS…) y guarda. Aquí solo se reduce para que viaje liviano.
import { api } from './api.js';
import { esc, mostrarAviso, botonIcono } from './ui.js';

const LIM = { max: 6, ladoGrande: 1200, ladoMini: 400, kbGrande: 400, kbMini: 80 };

// Dibuja con el lado mayor en `lado` px (sin agrandar) y exporta WebP bajo `kb`, bajando calidad si hace falta.
// EN: Draws with the long side at `lado` px (no upscaling) and exports WebP under `kb`, lowering quality if needed.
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

export async function prepararFoto(archivo) {
  if (!/^image\/(jpeg|png|webp)$/.test(archivo.type)) throw new Error(`${archivo.name}: solo se aceptan fotos JPG, PNG o WebP`);
  if (archivo.size > 25 * 1024 * 1024) throw new Error(`${archivo.name}: la foto es demasiado grande (máximo 25 MB)`);
  let bmp;
  // Respeta si el celular la tomó girada. | EN: Honors the phone's rotation.
  try { bmp = await createImageBitmap(archivo, { imageOrientation: 'from-image' }); }
  catch { throw new Error(`${archivo.name}: no se pudo leer la imagen`); }
  try {
    const grande = await aWebp(bmp, LIM.ladoGrande, LIM.kbGrande), mini = await aWebp(bmp, LIM.ladoMini, LIM.kbMini);
    return { grande, mini };
  } finally { bmp.close?.(); }
}

// Galería del producto (fotos adicionales; la principal se cambia desde «Editar»).
// Igual que en todo el sistema: agregar, quitar o hacer principal queda PENDIENTE (con vista previa) hasta
// «Guardar galería».
//   onVista(lista)  -> cómo quedaría la galería (para pintarla arriba mientras hay cambios pendientes)
//   onCambio(fotos) -> después de guardar, con las fotos ya guardadas
// quitar: false oculta «Quitar» (sin el permiso inventario.eliminar). | EN: quitar: false hides «Quitar».
export function seccionFotos(cont, productoId, { onCambio, onVista, inicial, quitar: puedeQuitar = true } = {}) {
  const url = `/productos/${productoId}/fotos`;
  let fotos = [], ocupado = false, sec = 0;
  const pend = { nuevas: [], quitar: new Set(), principal: null };
  const hayPendientes = () => pend.nuevas.length || pend.quitar.size || pend.principal;
  const limpiar = () => { pend.nuevas.forEach(n => URL.revokeObjectURL(n.miniUrl) || URL.revokeObjectURL(n.grandeUrl)); pend.nuevas = []; pend.quitar.clear(); pend.principal = null; };
  const total = () => fotos.length - pend.quitar.size + pend.nuevas.length;

  // Cómo quedaría: principal primero, luego las demás; sin las que se quitan; con las nuevas al final.
  // EN: Resulting gallery: main first, then the rest; minus removed ones; new ones at the end.
  const vista = () => {
    const quedan = fotos.filter(f => !pend.quitar.has(f.id)).map(f => ({ ...f, principal: pend.principal ? f.id === pend.principal : f.principal }));
    // Como hace el servidor. | EN: Same as the server.
    if (!quedan.some(f => f.principal) && quedan.length) quedan[0] = { ...quedan[0], principal: true };
    const lista = [...quedan.filter(f => f.principal), ...quedan.filter(f => !f.principal), ...pend.nuevas.map((n, i) => ({ ...n, principal: !quedan.length && i === 0 }))];
    return lista.map(f => ({ grande: f.grandeUrl, mini: f.miniUrl, principal: f.principal }));
  };

  const pintar = () => {
    const principalActual = pend.principal || fotos.find(f => f.principal)?.id;
    const extras = fotos.filter(f => f.id !== principalActual), lleno = total() >= LIM.max;
    const cuadro = (f, nueva) => {
      const quitada = !nueva && pend.quitar.has(f.id);
      const etiqueta = nueva ? '<span class="badge info">Nueva</span>' : quitada ? '<span class="badge danger">Se quitará</span>' : '';
      const acts = nueva ? botonIcono('trash', 'Descartar', `data-f="descartar" data-id="${f.id}"`, 'Descartar esta foto nueva')
        : quitada ? botonIcono('eye', 'Conservar', `data-f="conservar" data-id="${f.id}"`, 'Conservar esta foto')
        : `${botonIcono('star', 'Hacer principal', `data-f="principal" data-id="${f.id}"`, 'Hacer principal esta foto')}${puedeQuitar ? botonIcono('trash', 'Quitar', `data-f="quitar" data-id="${f.id}"`, 'Quitar esta foto de la galería') : ''}`;
      return `<li class="${quitada ? 'quitada' : ''}"><img src="${esc(f.miniUrl)}" alt="" loading="lazy">${etiqueta}<div class="fotos-acts">${acts}</div></li>`;
    };
    const cuadros = [...extras.map(f => cuadro(f, false)), ...pend.nuevas.map(n => cuadro(n, true))];
    cont.innerHTML = `<div class="fotos-head"><div><strong>Galería</strong> <span class="muted">(${total()} de ${LIM.max} fotos en total)</span>
        <p class="hint">Fotos extra que se ven en el detalle del producto. La foto principal se cambia desde «Editar».</p></div>
        ${botonIcono('plus', 'Agregar fotos', `data-f="subir" ${lleno || ocupado ? 'disabled' : ''}`, 'Agregar fotos a la galería')}
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden></div>
      ${pend.principal ? '<p class="foto-nota">La foto marcada pasará a ser la principal; la actual quedará en la galería.</p>' : ''}
      ${cuadros.length ? `<ul class="fotos-grid">${cuadros.join('')}</ul>` : `<p class="fotos-vacio muted">${fotos.length ? 'Aún no hay fotos adicionales.' : 'Sin fotos: la primera que agregues quedará como principal.'}</p>`}
      ${hayPendientes() ? `<div class="fotos-pend"><span class="foto-nota">Cambios pendientes: se guardan al pulsar «Guardar galería».</span>
        <button class="btn sm" type="button" data-f="deshacer" ${ocupado ? 'disabled' : ''}>Deshacer</button>
        <button class="btn sm primary" type="button" data-f="guardar" ${ocupado ? 'disabled' : ''}>${ocupado ? 'Guardando…' : 'Guardar galería'}</button></div>` : ''}`;
    // La foto que será principal se resalta. | EN: The future main photo is highlighted.
    if (pend.principal) cont.querySelector(`[data-f="principal"][data-id="${pend.principal}"]`)?.closest('li')?.classList.add('es-principal');
    onVista?.(vista());
  };

  cont.addEventListener('click', async e => {
    const b = e.target.closest('[data-f]'); if (!b || ocupado || b.disabled) return;
    const id = b.dataset.id;
    switch (b.dataset.f) {
      case 'subir': return cont.querySelector('input[type=file]').click();
      case 'quitar': pend.quitar.add(id); if (pend.principal === id) pend.principal = null; break;
      case 'conservar': pend.quitar.delete(id); break;
      case 'descartar': { const n = pend.nuevas.find(x => x.id === id); if (n) { URL.revokeObjectURL(n.miniUrl); URL.revokeObjectURL(n.grandeUrl); } pend.nuevas = pend.nuevas.filter(x => x.id !== id); break; }
      case 'principal': pend.principal = pend.principal === id ? null : id; pend.quitar.delete(id); break;
      case 'deshacer': limpiar(); break;
      case 'guardar': return guardar();
    }
    pintar();
  });

  cont.addEventListener('change', async e => {
    if (e.target.type !== 'file') return;
    const elegidos = [...e.target.files], cupo = LIM.max - total(); e.target.value = '';
    if (elegidos.length > cupo) mostrarAviso(`Solo ${cupo === 1 ? 'cabe 1 foto' : `caben ${cupo} fotos`} más (máximo ${LIM.max} por producto)`, 'error');
    ocupado = true; pintar();
    for (const archivo of elegidos.slice(0, cupo)) {
      try { const { grande, mini } = await prepararFoto(archivo); pend.nuevas.push({ id: `n${++sec}`, grande, mini, miniUrl: URL.createObjectURL(mini), grandeUrl: URL.createObjectURL(grande) }); }
      catch (ex) { mostrarAviso(ex.message, 'error'); }
    }
    ocupado = false; pintar();
  });

  async function guardar() {
    ocupado = true; pintar();
    const errores = [];
    try {
      for (const fid of pend.quitar) { try { await api(`${url}/${fid}`, { method: 'DELETE' }); } catch (ex) { errores.push(ex.message); } }
      for (const n of pend.nuevas) {
        try { await api(url, { method: 'POST', blob: new Blob([n.mini, n.grande], { type: 'image/webp' }), headers: { 'X-Mini-Bytes': String(n.mini.size) } }); }
        catch (ex) { errores.push(ex.message); }
      }
      if (pend.principal) { try { await api(`${url}/${pend.principal}/principal`, { method: 'PATCH' }); } catch (ex) { errores.push(ex.message); } }
      fotos = await api(url);
    } finally { limpiar(); ocupado = false; }
    pintar(); onCambio?.(fotos);
    if (errores.length) mostrarAviso(`Algunos cambios no se guardaron: ${errores[0]}`, 'error'); else mostrarAviso('Galería guardada');
  }

  // Quien abre la galería puede preguntar antes de cerrar. | EN: Whoever opens the gallery can ask before closing.
  const control = { pendientes: () => !!hayPendientes() };
  if (inicial) { fotos = inicial; pintar(); return control; }   // Ya cargadas. | EN: Already loaded.
  cont.innerHTML = '<p class="muted">Cargando fotos…</p>';
  api(url).then(lista => { fotos = lista; pintar(); }).catch(ex => { cont.innerHTML = `<p class="form-error">${esc(ex.message)}</p>`; });
  return control;
}