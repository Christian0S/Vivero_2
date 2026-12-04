import { api } from '../api.js';
import { esc, avatar, toast, fmtTel, botonIcono, marcarPaginaConCambios, marcarPaginaGuardada, ojosClave, guardarSoloConCambios } from '../ui.js';
import { seccionDocumentos } from '../documentos.js';
export const title = 'Mi perfil';
const ROL = { administrador: 'Administrador', gerente: 'Gerente', empleado: 'Empleado', proveedor: 'Proveedor' };

// La foto se reduce en el navegador (cuadrada de 256 px): se sube liviana y el servidor solo valida y guarda
async function reducir(file) {
  if (file.size > 15 * 1024 * 1024) throw new Error('La imagen es demasiado grande (máximo 15 MB)');
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('No se pudo leer esa imagen. Prueba con JPG, PNG o WebP'); }
  const lado = Math.min(bmp.width, bmp.height), c = document.createElement('canvas');
  c.width = c.height = 256;
  c.getContext('2d').drawImage(bmp, (bmp.width - lado) / 2, (bmp.height - lado) / 2, lado, lado, 0, 0, 256, 256);
  for (const tipo of ['image/webp', 'image/jpeg']) {
    const blob = await new Promise(r => c.toBlob(r, tipo, 0.85));
    if (blob && blob.type === tipo) return blob;
  }
  throw new Error('No se pudo preparar la imagen');
}

export async function render(root, { user, alive }) {
  let yo = await api('/me');
  const puedeSubir = yo.rol !== 'proveedor';   // subir archivos es solo para el personal del vivero
  if (!alive()) return;

  const pintar = () => {
    root.innerHTML = `<div class="page-head"><div><h1>Mi perfil</h1><p>Tus datos personales y tu seguridad.</p></div></div>
    <div class="grid two">
      <section class="card card-pad">
        <h2 style="margin-bottom:1rem">Datos personales</h2>
        <div class="dlg-prod perfil-foto"><div class="foto-editable">${avatar(yo.nombreCorto, yo.fotoUrl, 'xl')}
            ${!puedeSubir ? '' : botonIcono('camera', yo.fotoUrl ? 'Cambiar foto' : 'Agregar foto', 'id="foto-elegir"', yo.fotoUrl ? 'Cambiar mi foto' : 'Agregar mi foto')}
            ${puedeSubir && yo.fotoUrl ? botonIcono('trash', 'Quitar foto', 'id="foto-quitar" data-foto="quitar"', 'Quitar mi foto') : ''}
            <input type="file" id="foto-input" accept="image/jpeg,image/png,image/webp" hidden></div>
          <div><strong>${esc(yo.nombreCorto)}</strong><p class="muted">${puedeSubir ? 'JPG, PNG o WebP. Se recorta en cuadrado.' : 'La foto la gestiona el vivero.'}</p>
            <p class="foto-nota" id="foto-nota" hidden><span></span> <button type="button" class="btn sm" id="foto-deshacer">Deshacer</button></p></div></div>
        <form id="f-datos" class="form-grid" novalidate>
          <div class="form-error" id="e-datos" role="alert" hidden></div>
          <div class="form-2">
            <div class="field"><label for="p-nom">Nombre</label><input class="input" id="p-nom" maxlength="80" value="${esc(yo.nombre)}" required></div>
            <div class="field"><label for="p-ape">Apellidos</label><input class="input" id="p-ape" maxlength="80" value="${esc(yo.apellidos)}" required></div>
            <div class="field"><label for="p-tel">Teléfono</label><input class="input" id="p-tel" type="tel" maxlength="24" value="${esc(fmtTel(yo.telefono))}" placeholder="+57 300 123 4567"><span class="hint">Con o sin el +57.</span></div>
            <div class="field"><label for="p-ciu">Ciudad</label><input class="input" id="p-ciu" maxlength="80" value="${esc(yo.ciudad)}"></div>
          </div>
          <div class="field"><label for="p-dir">Dirección</label><input class="input" id="p-dir" maxlength="160" value="${esc(yo.direccion)}"></div>
          <p class="form-section">Los define el administrador</p>
          <div class="form-2">
            <div class="field"><label>Correo electrónico</label><input class="input" value="${esc(yo.email)}" disabled></div>
            <div class="field"><label>Rol</label><input class="input" value="${esc(ROL[yo.rol] || yo.rol)}" disabled></div>
            <div class="field"><label>Documento</label><input class="input" value="${esc(`${yo.tipoDoc} ${yo.numeroDoc}`.trim() || 'Sin registrar')}" disabled></div>
            <div class="field"><label>Cargo</label><input class="input" value="${esc(yo.cargo || 'Sin registrar')}" disabled></div>
          </div>
          <span class="hint">Si alguno de estos datos está mal, pídele al administrador que lo corrija.</span>
          <div class="dlg-actions"><button class="btn primary" type="submit">Guardar cambios</button></div>
        </form>
      </section>
      <section class="card card-pad">
        <h2 style="margin-bottom:.4rem">Cambiar contraseña</h2>
        <p class="muted" style="margin-bottom:1rem;font-size:.9rem">Al cambiarla se cierran tus sesiones en otros dispositivos.</p>
        <form id="f-clave" class="form-grid" novalidate>
          <div class="form-error" id="e-clave" role="alert" hidden></div>
          <div class="field"><label for="k-act">Contraseña actual</label><input class="input" id="k-act" type="password" autocomplete="current-password" required></div>
          <div class="field"><label for="k-new">Nueva contraseña</label><input class="input" id="k-new" type="password" autocomplete="new-password" required><span class="hint">Mínimo 10 caracteres. No incluyas tu correo.</span></div>
          <div class="field"><label for="k-rep">Repite la nueva contraseña</label><input class="input" id="k-rep" type="password" autocomplete="new-password" required></div>
          <div class="dlg-actions"><button class="btn primary" type="submit">Cambiar contraseña</button></div>
        </form>
      </section>
    </div>
    ${puedeSubir ? '<section class="card card-pad" style="margin-top:1rem"><h2 style="margin-bottom:.4rem">Mis documentos</h2><div id="docs"></div></section>' : ''}`;
    enlazar();
    if (puedeSubir) seccionDocumentos(root.querySelector('#docs'), yo.id);
  };

  let fotoPendiente = null, quitarFoto = false;
  const avisar = () => window.dispatchEvent(new Event('perfil:cambio'));   // repinta el encabezado
  function enlazar() {
    // Igual que la foto del producto: cambiar o quitar la foto queda PENDIENTE (vista previa) hasta «Guardar cambios»
    const input = root.querySelector('#foto-input'), caja = root.querySelector('.foto-editable');
    const nota = texto => { root.querySelector('#foto-nota span').textContent = texto; root.querySelector('#foto-nota').hidden = !texto; };
    const verAvatar = src => { const a = caja.querySelector('.avatar'); a.innerHTML = src ? `<img src="${esc(src)}" alt="">` : esc(a.dataset.ini); };
    fotoPendiente = null; quitarFoto = false;
    ojosClave(root);
    // «Guardar» deshabilitado mientras no haya cambios (campos o foto pendiente); el de la contraseña, hasta escribirla
    const datos = guardarSoloConCambios(root.querySelector('#f-datos'), { extra: () => fotoPendiente || quitarFoto });
    const clave = guardarSoloConCambios(root.querySelector('#f-clave'));
    if (puedeSubir) {   // los proveedores no suben archivos: para ellos la foto solo se muestra
      root.querySelector('#foto-elegir').onclick = () => input.click();
      input.onchange = async () => {
        const f = input.files[0]; input.value = ''; if (!f) return;
        try { fotoPendiente = await reducir(f); quitarFoto = false; marcarPaginaConCambios(); verAvatar(URL.createObjectURL(fotoPendiente)); nota('Foto nueva: se guarda al pulsar «Guardar cambios».'); datos.revisar(); }
        catch (ex) { toast(ex.message, 'error'); }
      };
      root.querySelector('#foto-quitar')?.addEventListener('click', () => { fotoPendiente = null; quitarFoto = true; marcarPaginaConCambios(); verAvatar(null); nota('Tu foto se quitará al pulsar «Guardar cambios».'); datos.revisar(); });
      root.querySelector('#foto-deshacer').onclick = () => { fotoPendiente = null; quitarFoto = false; marcarPaginaGuardada(); verAvatar(yo.fotoUrl); nota(''); datos.revisar(); };
    }

    root.querySelector('#f-datos').addEventListener('submit', async e => {
      e.preventDefault();
      const err = root.querySelector('#e-datos'); err.hidden = true;
      const cambios = {}, v = id => root.querySelector(id).value.trim();
      if (v('#p-nom') !== yo.nombre) cambios.nombre = v('#p-nom');
      if (v('#p-ape') !== yo.apellidos) cambios.apellidos = v('#p-ape');
      if (v('#p-tel') !== fmtTel(yo.telefono)) cambios.telefono = v('#p-tel');
      if (v('#p-ciu') !== yo.ciudad) cambios.ciudad = v('#p-ciu');
      if (v('#p-dir') !== yo.direccion) cambios.direccion = v('#p-dir');
      if (!Object.keys(cambios).length && !fotoPendiente && !quitarFoto) { toast('No hay cambios para guardar'); return; }
      const btn = e.submitter || e.target.querySelector('[type="submit"]');
      btn.disabled = true; btn.textContent = 'Guardando…';   // (un doble clic lo ignora ui.js)
      try {
        if (Object.keys(cambios).length) yo = await api('/me', { method: 'PATCH', body: cambios });
        if (fotoPendiente) yo = await api('/me/foto', { method: 'PUT', blob: fotoPendiente });
        else if (quitarFoto) yo = await api('/me/foto', { method: 'DELETE' });
        toast('Cambios guardados'); pintar(); avisar();
      }
      catch (ex) { btn.textContent = 'Guardar cambios'; datos.revisar(); err.textContent = ex.message; err.hidden = false; }
    });

    root.querySelector('#f-clave').addEventListener('submit', async e => {
      e.preventDefault();
      const err = root.querySelector('#e-clave'); err.hidden = true;
      const nueva = root.querySelector('#k-new').value;
      if (nueva !== root.querySelector('#k-rep').value) { err.textContent = 'Las contraseñas nuevas no coinciden'; err.hidden = false; return; }
      const btn = e.submitter || e.target.querySelector('[type="submit"]');
      btn.disabled = true; btn.textContent = 'Cambiando…';
      try { const r = await api('/auth/cambiar-clave', { method: 'POST', body: { actual: root.querySelector('#k-act').value, nueva } }); toast(r.correo === 'enviado' ? 'Contraseña actualizada. Te enviamos un aviso a tu correo.' : 'Contraseña actualizada'); e.target.reset(); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; }
      finally { btn.textContent = 'Cambiar contraseña'; clave.revisar(); }
    });
  }
  pintar();
}
