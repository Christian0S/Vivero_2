// Documentos de un usuario. Lo usan «Mi perfil» (los propios) y «Usuarios» (el administrador, los de cualquiera). Son
// privados: solo los ven su dueño y quien administra usuarios. Los PDF se descargan; las imágenes se abren aparte.
import { api } from './api.js';
import { esc, mostrarAviso, fechaHora, dialogo, botonIcono, enlaceIcono } from './ui.js';

const kb = n => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toLocaleString('es-CO', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const OFFICE = { 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOC', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLS' };
// El servidor aplica lo que permita el repositorio. | EN: The server enforces what the repository allows.
const TIPOS_MIME = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', ...Object.keys(OFFICE)];
const etiqueta = mime => mime === 'application/pdf' ? 'PDF' : OFFICE[mime] || 'IMG';

// Vista previa dentro de la app: el archivo se trae con la sesión y se muestra desde la memoria del navegador (blob),
// así el PDF se ve sin abrirlo como página de la aplicación. Desde ahí también se puede descargar, con su nombre.
// La usan también los pedidos (solicitud, cotización y el archivo que mandó el proveedor).
// EN: In-app preview from a blob (PDF or image); also used by orders. nombre = file name when downloading.
export async function verArchivo({ titulo, subtitulo = '', url, nombre = '', mime = '' }) {
  const v = dialogo(`<h2>${esc(titulo)}</h2>${subtitulo ? `<p class="muted" style="margin:.2rem 0 .8rem">${esc(subtitulo)}</p>` : ''}
    <div class="doc-visor"><p class="muted">Cargando…</p></div>
    <div class="dlg-actions"><a class="btn" href="${esc(url)}" download="${esc(nombre)}" data-descargar>Descargar</a><button class="btn primary" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide doc-dlg' });
  v.querySelector('[data-cerrar]').onclick = () => v.close();
  try {
    const r = await fetch(url, { credentials: 'same-origin' });
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || 'No se pudo abrir el documento');
    const blob = await r.blob(), tipo = mime || blob.type;
    const u = URL.createObjectURL(blob);
    v.addEventListener('close', () => URL.revokeObjectURL(u));
    if (nombre) v.querySelector('[data-descargar]').href = u;
    v.querySelector('.doc-visor').innerHTML = OFFICE[tipo] ? '<p class="muted">Los archivos de Word y Excel no se pueden ver aquí; usa «Descargar».</p>'
      : tipo === 'application/pdf' ? `<iframe src="${u}" title="${esc(titulo)}"></iframe>` : `<img src="${u}" alt="${esc(titulo)}">`;
  } catch (ex) { v.querySelector('.doc-visor').innerHTML = `<p class="form-error">${esc(ex.message)}</p>`; }
  return v;
}
const verDocumento = d => verArchivo({ titulo: d.titulo, subtitulo: d.tipoTexto || '', url: d.url, mime: d.mime });

// subir / quitar: false los oculta (los de otra persona piden usuarios.editar y usuarios.eliminar).
// EN: subir / quitar: false hides them (someone else's need usuarios.editar and usuarios.eliminar).
export async function seccionDocumentos(cont, cuentaId, { propios = true, subir: puedeSubir = true, quitar: puedeQuitar = true } = {}) {
  let docs, tipos;
  try { [docs, tipos] = await Promise.all([api(`/documentos/usuario/${cuentaId}`), api('/documentos/tipos')]); }
  catch (ex) { cont.innerHTML = `<p class="form-error">${esc(ex.message)}</p>`; return; }

  const pintar = () => {
    cont.innerHTML = `<p class="hint" style="margin-bottom:.8rem">${propios ? 'Solo tú y el administrador pueden ver estos documentos.' : 'Documentos privados de este usuario.'} El tamaño y los tipos permitidos los define el repositorio de documentos.</p>
      <form class="doc-subir" novalidate ${puedeSubir ? '' : 'hidden'}>
        <div class="form-2">
          <div class="field"><label for="d-tipo">Tipo</label><select class="input" id="d-tipo"><option value="">Elige…</option>${tipos.map(t => `<option value="${t.valor}">${esc(t.texto)}</option>`).join('')}</select></div>
          <div class="field"><label for="d-tit">Título</label><input class="input" id="d-tit" maxlength="80" placeholder="Ej. Hoja de vida 2026"></div>
        </div>
        <div class="doc-subir-fila"><input type="file" id="d-arch" accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx">
          <div class="doc-previa" id="d-previa" hidden></div>
          <button class="btn sm primary" type="submit">Subir documento</button></div>
        <div class="form-error" role="alert" hidden></div>
      </form>
      ${docs.length ? `<ul class="doc-lista">${docs.map(d => `<li>
          <span class="doc-ico">${etiqueta(d.mime)}</span>
          <div><strong>${esc(d.titulo)}</strong><small>${esc(d.tipoTexto)} · ${kb(d.bytes)} · ${esc(fechaHora(d.creado_en))}${d.subido_por_admin ? ' · lo subió el administrador' : ''}</small></div>
          <div class="acts">${botonIcono('eye', 'Ver', `data-ver="${d.id}"`, `Ver ${d.titulo}`)}${enlaceIcono('download', 'Descargar', d.url, 'download', `Descargar ${d.titulo}`)}
            ${puedeQuitar ? botonIcono('trash', 'Quitar', `data-quitar="${d.id}"`, `Quitar ${d.titulo}`) : ''}</div></li>`).join('')}</ul>`
        : '<p class="muted" style="margin-top:.8rem">Aún no hay documentos.</p>'}`;
    enlazar();
  };

  function enlazar() {
    const f = cont.querySelector('.doc-subir'), err = f.querySelector('.form-error');
    f.addEventListener('input', () => { err.hidden = true; });
    // «Subir documento» deshabilitado hasta elegir un archivo | EN: «Subir documento» disabled until a file is chosen
    const subir = f.querySelector('[type="submit"]');
    const revisar = () => { const hay = !!f.querySelector('#d-arch').files[0]; subir.disabled = !hay; subir.title = hay ? '' : 'Elige primero el archivo'; };
    f.addEventListener('change', revisar); revisar();
    // Vista previa del archivo elegido ANTES de subirlo (no se guarda nada hasta «Subir documento»)
    // EN: Preview of the chosen file BEFORE uploading (nothing is saved until «Subir documento»)
    let previa = null;
    f.querySelector('#d-arch').addEventListener('change', e => {
      const a = e.target.files[0], caja = f.querySelector('#d-previa');
      if (previa) URL.revokeObjectURL(previa); previa = null;
      if (!a || !TIPOS_MIME.includes(a.type)) { caja.hidden = true; caja.innerHTML = ''; return; }
      previa = URL.createObjectURL(a);
      caja.innerHTML = `${OFFICE[a.type] ? '<p class="muted">Vista previa no disponible para Word o Excel.</p>' : a.type === 'application/pdf' ? `<iframe src="${previa}" title="Vista previa"></iframe>` : `<img src="${previa}" alt="Vista previa">`}
        <p class="foto-nota">Vista previa: se guarda al pulsar «Subir documento».</p>`;
      caja.hidden = false;
      // Sugerencia de título. | EN: Title suggestion.
      if (!f.querySelector('#d-tit').value.trim()) f.querySelector('#d-tit').value = a.name.replace(/\.[^.]+$/, '').slice(0, 80);
    });
    cont.querySelectorAll('[data-ver]').forEach(b => b.addEventListener('click', () => verDocumento(docs.find(d => d.id === b.dataset.ver))));
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const archivo = f.querySelector('#d-arch').files[0], tipo = f.querySelector('#d-tipo').value, titulo = f.querySelector('#d-tit').value.trim();
      const falla = m => { err.textContent = m; err.hidden = false; };
      if (!tipo) return falla('Elige el tipo de documento');
      if (titulo.length < 2) return falla('Escribe un título (mínimo 2 caracteres)');
      if (!archivo) return falla('Elige el archivo');
      if (!TIPOS_MIME.includes(archivo.type)) return falla('Tipo de archivo no aceptado (sin macros: PDF, imágenes, Word docx o Excel xlsx)');
      const boton = e.submitter; boton.disabled = true; boton.textContent = 'Subiendo…';
      try {
        docs = await api(`/documentos/usuario/${cuentaId}?tipo=${encodeURIComponent(tipo)}&titulo=${encodeURIComponent(titulo)}`, { method: 'POST', blob: archivo });
        mostrarAviso('Documento subido'); pintar();
      } catch (ex) { falla(ex.message); boton.textContent = 'Subir documento'; revisar(); }
    });
    cont.querySelectorAll('[data-quitar]').forEach(b => b.addEventListener('click', async () => {
      // El segundo clic confirma. | EN: The second click confirms.
      if (b.dataset.confirmar !== '1') { b.dataset.confirmar = '1'; b.dataset.armado = Date.now(); b.dataset.tip = '¿Quitar? Pulsa de nuevo'; b.classList.add('danger'); b.focus(); return; }
      // Un doble clic no confirma: debe ser un segundo clic aparte.
      // EN: A double click does not confirm: it must be a separate second click.
      if (Date.now() - Number(b.dataset.armado) < 500) return;
      b.disabled = true;
      try { docs = await api(`/documentos/${b.dataset.quitar}`, { method: 'DELETE' }); mostrarAviso('Documento quitado'); pintar(); }
      catch (ex) { mostrarAviso(ex.message, 'error'); b.disabled = false; }
    }));
  }
  pintar();
}
