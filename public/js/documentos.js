// Documentos de un usuario (Fase 4D). Lo usan «Mi perfil» (los propios) y «Usuarios» (el administrador, los de cualquiera).
// Son privados: solo los ven su dueño y quien administra usuarios. Los PDF se descargan; las imágenes se abren aparte.
import { api } from './api.js';
import { esc, toast, fechaHora, dialogo, botonIcono, enlaceIcono } from './ui.js';

const kb = n => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toLocaleString('es-CO', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const TIPOS_MIME = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

// Vista previa dentro de la app: el archivo se trae con la sesión y se muestra desde la memoria del navegador (blob),
// así el PDF se ve sin abrirlo como página de la aplicación. Desde ahí también se puede descargar.
export async function verDocumento(d) {
  const v = dialogo(`<h2>${esc(d.titulo)}</h2><p class="muted" style="margin:.2rem 0 .8rem">${esc(d.tipoTexto || '')}</p>
    <div class="doc-visor"><p class="muted">Cargando…</p></div>
    <div class="dlg-actions"><a class="btn" href="${esc(d.url)}" download>Descargar</a><button class="btn primary" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide doc-dlg' });
  v.querySelector('[data-cerrar]').onclick = () => v.close();
  try {
    const r = await fetch(d.url, { credentials: 'same-origin' });
    if (!r.ok) throw new Error('No se pudo abrir el documento');
    const u = URL.createObjectURL(await r.blob());
    v.addEventListener('close', () => URL.revokeObjectURL(u));
    v.querySelector('.doc-visor').innerHTML = d.mime === 'application/pdf' ? `<iframe src="${u}" title="${esc(d.titulo)}"></iframe>` : `<img src="${u}" alt="${esc(d.titulo)}">`;
  } catch (ex) { v.querySelector('.doc-visor').innerHTML = `<p class="form-error">${esc(ex.message)}</p>`; }
}

export async function seccionDocumentos(cont, cuentaId, { propios = true } = {}) {
  let docs, tipos;
  try { [docs, tipos] = await Promise.all([api(`/documentos/usuario/${cuentaId}`), api('/documentos/tipos')]); }
  catch (ex) { cont.innerHTML = `<p class="form-error">${esc(ex.message)}</p>`; return; }

  const pintar = () => {
    cont.innerHTML = `<p class="hint" style="margin-bottom:.8rem">${propios ? 'Solo tú y el administrador pueden ver estos documentos.' : 'Documentos privados de este usuario.'} PDF o imagen, hasta 5 MB.</p>
      <form class="doc-subir" novalidate>
        <div class="form-2">
          <div class="field"><label for="d-tipo">Tipo</label><select class="input" id="d-tipo"><option value="">Elige…</option>${tipos.map(t => `<option value="${t.valor}">${esc(t.texto)}</option>`).join('')}</select></div>
          <div class="field"><label for="d-tit">Título</label><input class="input" id="d-tit" maxlength="80" placeholder="Ej. Hoja de vida 2026"></div>
        </div>
        <div class="doc-subir-fila"><input type="file" id="d-arch" accept="application/pdf,image/png,image/jpeg,image/webp">
          <div class="doc-previa" id="d-previa" hidden></div>
          <button class="btn sm primary" type="submit">Subir documento</button></div>
        <div class="form-error" role="alert" hidden></div>
      </form>
      ${docs.length ? `<ul class="doc-lista">${docs.map(d => `<li>
          <span class="doc-ico">${d.mime === 'application/pdf' ? 'PDF' : 'IMG'}</span>
          <div><strong>${esc(d.titulo)}</strong><small>${esc(d.tipoTexto)} · ${kb(d.bytes)} · ${esc(fechaHora(d.creado_en))}${d.subido_por_admin ? ' · lo subió el administrador' : ''}</small></div>
          <div class="acts">${botonIcono('eye', 'Ver', `data-ver="${d.id}"`, `Ver ${d.titulo}`)}${enlaceIcono('download', 'Descargar', d.url, 'download', `Descargar ${d.titulo}`)}
            ${botonIcono('trash', 'Quitar', `data-quitar="${d.id}"`, `Quitar ${d.titulo}`)}</div></li>`).join('')}</ul>`
        : '<p class="muted" style="margin-top:.8rem">Aún no hay documentos.</p>'}`;
    enlazar();
  };

  function enlazar() {
    const f = cont.querySelector('.doc-subir'), err = f.querySelector('.form-error');
    f.addEventListener('input', () => { err.hidden = true; });
    // Vista previa del archivo elegido ANTES de subirlo (no se guarda nada hasta «Subir documento»)
    let previa = null;
    f.querySelector('#d-arch').addEventListener('change', e => {
      const a = e.target.files[0], caja = f.querySelector('#d-previa');
      if (previa) URL.revokeObjectURL(previa); previa = null;
      if (!a || !TIPOS_MIME.includes(a.type)) { caja.hidden = true; caja.innerHTML = ''; return; }
      previa = URL.createObjectURL(a);
      caja.innerHTML = `${a.type === 'application/pdf' ? `<iframe src="${previa}" title="Vista previa"></iframe>` : `<img src="${previa}" alt="Vista previa">`}
        <p class="foto-nota">Vista previa: se guarda al pulsar «Subir documento».</p>`;
      caja.hidden = false;
      if (!f.querySelector('#d-tit').value.trim()) f.querySelector('#d-tit').value = a.name.replace(/\.[^.]+$/, '').slice(0, 80);   // sugerencia de título
    });
    cont.querySelectorAll('[data-ver]').forEach(b => b.addEventListener('click', () => verDocumento(docs.find(d => d.id === b.dataset.ver))));
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const archivo = f.querySelector('#d-arch').files[0], tipo = f.querySelector('#d-tipo').value, titulo = f.querySelector('#d-tit').value.trim();
      const falla = m => { err.textContent = m; err.hidden = false; };
      if (!tipo) return falla('Elige el tipo de documento');
      if (titulo.length < 2) return falla('Escribe un título (mínimo 2 caracteres)');
      if (!archivo) return falla('Elige el archivo');
      if (!TIPOS_MIME.includes(archivo.type)) return falla('Solo se aceptan PDF o imágenes JPG, PNG o WebP');
      if (archivo.size > 5 * 1024 * 1024) return falla('El archivo pesa más de 5 MB');
      const btn = e.submitter; btn.disabled = true; btn.textContent = 'Subiendo…';
      try {
        docs = await api(`/documentos/usuario/${cuentaId}?tipo=${encodeURIComponent(tipo)}&titulo=${encodeURIComponent(titulo)}`, { method: 'POST', blob: archivo });
        toast('Documento subido'); pintar();
      } catch (ex) { falla(ex.message); btn.disabled = false; btn.textContent = 'Subir documento'; }
    });
    cont.querySelectorAll('[data-quitar]').forEach(b => b.addEventListener('click', async () => {
      if (b.dataset.confirmar !== '1') { b.dataset.confirmar = '1'; b.dataset.tip = '¿Quitar? Pulsa de nuevo'; b.classList.add('danger'); b.focus(); return; }   // segundo clic confirma
      try { docs = await api(`/documentos/${b.dataset.quitar}`, { method: 'DELETE' }); toast('Documento quitado'); pintar(); }
      catch (ex) { toast(ex.message, 'error'); }
    }));
  }
  pintar();
}
