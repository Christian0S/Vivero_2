import { api } from '../api.js';
import { esc, avatar, mostrarAviso, confirmar, formatoTel, botonIcono, marcarPaginaConCambios, marcarPaginaGuardada, ojosClave, guardarSoloConCambios } from '../ui.js';
import { seccionDocumentos } from '../documents.js';
import { reducirImagen } from '../image.js';
import { responderPreguntas } from '../security-questions.js';
import { abrirActivar, abrirCodigosNuevos, abrirDesactivar } from '../two-factor.js';
// La cuenta de un proveedor es la de su EMPRESA; su «perfil» es el de la persona que hoy la atiende.
// EN: A supplier account belongs to its COMPANY; its «profile» is the person currently using it.
export const titulo = u => (!u?.externo ? 'Mi perfil' : u?.empresa?.tipo === 'titular' ? 'Titular' : 'Personal');

// La foto se reduce en el navegador (cuadrada de 256 px); el servidor solo valida y guarda.
// EN: The photo is shrunk in the browser (256 px square); the server only validates and saves.
const reducir = file => reducirImagen(file, { lado: 256, cuadrada: true });

export async function mostrar(root, { usuario, vivo }) {
  let yo = await api('/me');
  // Subir archivos es solo para el personal interno. | EN: File upload is for internal staff only.
  const proveedor = !!yo.externo, puedeSubir = !proveedor;
  // El Titular ve sus propios datos (no los del Personal). | EN: The Titular sees its own data (not the Personal's).
  const titular = yo.empresa?.tipo === 'titular';
  if (!vivo()) return;

  const pintar = () => {
    const empresa = yo.empresa?.nombre;
    root.innerHTML = `<div class="page-head"><div><h1>${titular ? 'Titular' : proveedor ? 'Personal' : 'Mi perfil'}</h1>
      <p>${titular ? `Tus datos como titular de ${esc(empresa)} y tu seguridad. El personal se agrega o cambia en Mi empresa.` : proveedor ? (empresa ? `Tus datos como personal de ${esc(empresa)} (la persona encargada de revisar el sistema) y tu seguridad.` : 'Tus datos como personal de tu empresa y tu seguridad.') : 'Tus datos personales y tu seguridad.'}</p></div></div>
    <div class="grid two">
      <section class="card card-pad">
        <h2 style="margin-bottom:1rem">${titular ? 'Datos del titular' : proveedor ? 'Datos del personal' : 'Datos personales'}</h2>
        <div class="dlg-prod perfil-foto"><div class="foto-editable">${avatar(proveedor ? (empresa || yo.nombreCorto) : yo.nombreCorto, yo.fotoUrl, proveedor ? 'xl logo' : 'xl')}
            ${!puedeSubir ? '' : botonIcono('camera', yo.fotoUrl ? 'Cambiar foto' : 'Agregar foto', 'id="foto-elegir"', yo.fotoUrl ? 'Cambiar mi foto' : 'Agregar mi foto')}
            ${puedeSubir && yo.fotoUrl ? botonIcono('trash', 'Quitar foto', 'id="foto-quitar" data-foto="quitar"', 'Quitar mi foto') : ''}
            <input type="file" id="foto-input" accept="image/jpeg,image/png,image/webp" hidden></div>
          <div><strong>${esc(yo.nombreCorto)}</strong><p class="muted">${puedeSubir ? 'JPG, PNG o WebP. Se recorta en cuadrado.'
            : `${empresa ? `${titular ? 'Titular' : 'Personal'} de ${esc(empresa)}${/[.!?]$/.test(empresa) ? '' : '.'} ` : ''}La imagen de tu empresa se cambia en <a href="#/mi-empresa">Mi empresa</a>.`}</p>
            <p class="foto-nota" id="foto-nota" hidden><span></span> <button type="button" class="btn sm" id="foto-deshacer">Deshacer</button></p></div></div>
        <form id="f-datos" class="form-grid" novalidate>
          <div class="form-error" id="e-datos" role="alert" hidden></div>
          <div class="form-2">
            <div class="field"><label for="p-nom">Nombre</label><input class="input" id="p-nom" maxlength="80" value="${esc(yo.nombre)}" required></div>
            <div class="field"><label for="p-ape">Apellidos</label><input class="input" id="p-ape" maxlength="80" value="${esc(yo.apellidos)}" required></div>
            <div class="field"><label for="p-tel">Teléfono</label><input class="input" id="p-tel" type="tel" maxlength="18" value="${esc(formatoTel(yo.telefono))}" placeholder="+57 300 123 4567"><span class="hint">Con o sin el +57.</span></div>
            <div class="field"><label for="p-ciu">Ciudad</label><input class="input" id="p-ciu" maxlength="80" value="${esc(yo.ciudad)}"></div>
          </div>
          <div class="field"><label for="p-dir">Dirección</label><input class="input" id="p-dir" maxlength="160" value="${esc(yo.direccion)}"></div>
          <p class="form-section">Los define el administrador</p>
          <div class="form-2">
            <div class="field ancho"><label>Correo electrónico</label><input class="input" value="${esc(yo.email)}" title="${esc(yo.email)}" disabled></div>
            <div class="field"><label>Rol</label><input class="input" value="${esc(yo.rolNombre || yo.rol)}" disabled></div>
            <div class="field"><label>Documento</label><input class="input" value="${esc(`${yo.tipoDoc} ${yo.numeroDoc}`.trim() || 'Sin registrar')}" disabled></div>
            <div class="field"><label>Cargo</label><input class="input" value="${esc(yo.cargo || 'Sin registrar')}" disabled></div>
          </div>
          <span class="hint">Si alguno de estos datos está mal, pídele al administrador que lo corrija.</span>
          <div class="dlg-actions"><button class="btn primary" type="submit">Guardar cambios</button></div>
        </form>
      </section>
      <div class="perfil-col"><section class="card card-pad">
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
    <section class="card card-pad" id="preguntas">
      <div class="preg-perfil-cab"><div><h2 style="margin-bottom:.4rem">Preguntas de seguridad</h2>
        <p class="muted" style="font-size:.9rem">Sirven para confirmar que eres tú si olvidas la contraseña. Las respuestas no se muestran nunca.</p></div>
        <button class="btn" type="button" id="preg-cambiar">Cambiar</button></div>
      <ol class="preg-perfil" id="preg-lista"><li class="muted">Cargando…</li></ol>
    </section>
    <section class="card card-pad" id="dos-pasos">
      <h2 style="margin-bottom:.4rem">Verificación en dos pasos</h2>
      <p class="muted" style="font-size:.9rem">Al entrar, además de la contraseña, se pide un código de 6 dígitos de una aplicación de tu celular.</p>
      <div class="dp-estado" id="dp-estado"><p class="muted">Cargando…</p></div>
    </section>
      </div>
    </div>
    ${puedeSubir ? '<section class="card card-pad" style="margin-top:1rem"><h2 style="margin-bottom:.4rem">Mis documentos</h2><div id="docs"></div></section>' : ''}`;
    enlazar();
    cargarPreguntas();
    cargarDosPasos();
    if (puedeSubir) seccionDocumentos(root.querySelector('#docs'), yo.id);
  };

  // Las 5 preguntas propias (solo el texto). «Cambiar» abre el formulario y pide la contraseña.
  // EN: Own 5 questions (text only). «Cambiar» opens the form and asks for the password.
  async function cargarPreguntas() {
    const ol = root.querySelector('#preg-lista');
    let actuales = [];
    try {
      const e = await api('/mis-preguntas');
      actuales = e.preguntas.filter(p => p.activa).map(p => p.id);
      if (!vivo() || !ol.isConnected) return;
      ol.innerHTML = e.preguntas.length ? e.preguntas.map(p => `<li>${esc(p.texto)}${p.activa ? '' : ' <span class="badge warn">Ya no se usa</span>'}</li>`).join('')
        : '<li class="muted">Aún no las has respondido.</li>';
      root.querySelector('#preg-cambiar').textContent = e.preguntas.length ? 'Cambiar' : 'Responder';
    } catch (ex) { ol.innerHTML = `<li class="muted">${esc(ex.message)}</li>`; }
    root.querySelector('#preg-cambiar').onclick = async () => {
      try { if (await responderPreguntas({ actuales })) cargarPreguntas(); } catch (ex) { mostrarAviso(ex.message, 'error'); }
    };
  }

  // La verificación en dos pasos propia: activarla, códigos de respaldo nuevos, olvidar los equipos de confianza y
  // desactivarla (si el rol no la exige). | EN: Own two-step verification.
  async function cargarDosPasos(e = null) {
    const caja = root.querySelector('#dp-estado');
    try { e ??= await api('/mis-dos-pasos'); } catch (ex) { caja.innerHTML = `<p class="muted">${esc(ex.message)}</p>`; return; }
    if (!vivo() || !caja.isConnected) return;
    const fecha = e.activadaEn ? new Date(e.activadaEn).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    caja.innerHTML = e.activa ? `<p><span class="badge ok">Activa</span> <span class="muted">desde el ${esc(fecha)}</span></p>
        <ul class="dp-datos"><li id="dp-restantes">${e.codigosRestantes === 0 ? '<span class="badge danger">Sin códigos de respaldo</span> Genera otros.'
          : `Te ${e.codigosRestantes === 1 ? 'queda 1 código' : `quedan ${e.codigosRestantes} códigos`} de respaldo${e.codigosRestantes <= 3 ? ' <span class="badge warn">Quedan pocos</span>' : ''}.`}</li>
          <li id="dp-equipos">${e.equipos ? `${e.equipos === 1 ? '1 equipo de confianza' : `${e.equipos} equipos de confianza`} (no piden el código por ${e.diasEquipo} días).` : 'Ningún equipo de confianza.'}</li></ul>
        ${e.exigida ? '<p class="hint">Tu rol la exige: no se puede desactivar.</p>' : ''}
        <div class="dp-acciones"><button class="btn" type="button" id="dp-codigos">Códigos de respaldo nuevos</button>${e.equipos ? '<button class="btn" type="button" id="dp-olvidar">Olvidar equipos</button>' : ''}${e.exigida ? '' : '<button class="btn danger" type="button" id="dp-desactivar">Desactivar</button>'}</div>`
      : `<p><span class="badge">No activa</span></p>
        <p class="muted">${e.exigida ? 'Tu rol la exige: actívala ahora (si no, se te pedirá al entrar).' : 'Es opcional para tu rol, pero protege tu cuenta aunque alguien conozca tu contraseña.'}</p>
        <div class="dp-acciones"><button class="btn primary" type="button" id="dp-activar">Activar</button></div>`;
    const accion = (id, fn) => root.querySelector(id)?.addEventListener('click', async () => {
      try { const r = await fn(); if (r) { if (r.activa !== undefined) cargarDosPasos(r); else cargarDosPasos(); } } catch (ex) { mostrarAviso(ex.message, 'error'); }
    });
    accion('#dp-activar', async () => { const r = await abrirActivar(yo.email); if (r) mostrarAviso('Verificación en dos pasos activada'); return r; });
    accion('#dp-codigos', async () => { const r = await abrirCodigosNuevos(yo.email); if (r) mostrarAviso('Códigos de respaldo nuevos listos'); return r; });
    accion('#dp-desactivar', async () => { const r = await abrirDesactivar(); if (r) mostrarAviso('Verificación en dos pasos desactivada'); return r; });
    accion('#dp-olvidar', async () => {
      if (!(await confirmar('En esos equipos se volverá a pedir el código al entrar.', { titulo: '¿Olvidar tus equipos de confianza?', aceptar: 'Olvidar' }))) return null;
      const r = await api('/mis-dos-pasos/olvidar-equipos', { method: 'POST' }); mostrarAviso('Equipos de confianza olvidados'); return r;
    });
  }

  let fotoPendiente = null, quitarFoto = false;
  // repinta el encabezado | EN: repaints the header
  const avisar = () => window.dispatchEvent(new Event('perfil:cambio'));
  function enlazar() {
    // Igual que la foto del producto: cambiar o quitar la foto queda PENDIENTE (vista previa) hasta «Guardar cambios»
    // EN: Like the product photo: changing or removing it stays PENDING (preview) until «Guardar cambios»
    const entrada = root.querySelector('#foto-input'), caja = root.querySelector('.foto-editable');
    const nota = texto => { root.querySelector('#foto-nota span').textContent = texto; root.querySelector('#foto-nota').hidden = !texto; };
    const verAvatar = src => { const a = caja.querySelector('.avatar'); a.innerHTML = src ? `<img src="${esc(src)}" alt="">` : esc(a.dataset.ini); };
    fotoPendiente = null; quitarFoto = false;
    ojosClave(root);
    // «Guardar» deshabilitado mientras no haya cambios (campos o foto pendiente); el de la contraseña, hasta escribirla
    // EN: «Guardar» disabled until something changes; the password one, until it is typed
    const datos = guardarSoloConCambios(root.querySelector('#f-datos'), { extra: () => fotoPendiente || quitarFoto });
    const clave = guardarSoloConCambios(root.querySelector('#f-clave'));
    if (puedeSubir) {   // los proveedores no suben archivos: para ellos la foto solo se muestra
      root.querySelector('#foto-elegir').onclick = () => entrada.click();
      entrada.onchange = async () => {
        const f = entrada.files[0]; entrada.value = ''; if (!f) return;
        try { fotoPendiente = await reducir(f); quitarFoto = false; marcarPaginaConCambios(); verAvatar(URL.createObjectURL(fotoPendiente)); nota('Foto nueva: se guarda al pulsar «Guardar cambios».'); datos.revisar(); }
        catch (ex) { mostrarAviso(ex.message, 'error'); }
      };
      root.querySelector('#foto-quitar')?.addEventListener('click', () => { fotoPendiente = null; quitarFoto = true; marcarPaginaConCambios(); verAvatar(null); nota('Tu foto se quitará al pulsar «Guardar cambios».'); datos.revisar(); });
      root.querySelector('#foto-deshacer').onclick = () => { fotoPendiente = null; quitarFoto = false; marcarPaginaGuardada(); verAvatar(yo.fotoUrl); nota(''); datos.revisar(); };
    }

    root.querySelector('#f-datos').addEventListener('input', e => e.target.removeAttribute('aria-invalid'));
    root.querySelector('#f-datos').addEventListener('submit', async e => {
      e.preventDefault();
      const err = root.querySelector('#e-datos'); err.hidden = true;
      const cambios = {}, v = id => root.querySelector(id).value.trim();
      if (v('#p-nom') !== yo.nombre) cambios.nombre = v('#p-nom');
      if (v('#p-ape') !== yo.apellidos) cambios.apellidos = v('#p-ape');
      if (v('#p-tel') !== formatoTel(yo.telefono)) cambios.telefono = v('#p-tel');
      if (v('#p-ciu') !== yo.ciudad) cambios.ciudad = v('#p-ciu');
      if (v('#p-dir') !== yo.direccion) cambios.direccion = v('#p-dir');
      if (!Object.keys(cambios).length && !fotoPendiente && !quitarFoto) { mostrarAviso('No hay cambios para guardar'); return; }
      const boton = e.submitter || e.target.querySelector('[type="submit"]');
      // (un doble clic lo ignora ui.js) | EN: (ui.js ignores a double click)
      boton.disabled = true; boton.textContent = 'Guardando…';
      try {
        if (Object.keys(cambios).length) yo = await api('/me', { method: 'PATCH', body: cambios });
        if (fotoPendiente) yo = await api('/me/foto', { method: 'PUT', blob: fotoPendiente });
        else if (quitarFoto) yo = await api('/me/foto', { method: 'DELETE' });
        mostrarAviso('Cambios guardados'); pintar(); avisar();
      }
      // No se guardó: lo escrito sigue pendiente (avisa al salir) y el foco va al campo con el error, o al mensaje.
      // EN: Not saved: the input is still pending (warns on leave) and focus goes to the failing field or the message.
      catch (ex) {
        boton.textContent = 'Guardar cambios'; datos.revisar(); err.textContent = ex.message; err.hidden = false; marcarPaginaConCambios();
        const campo = { nombre: '#p-nom', apellidos: '#p-ape', telefono: '#p-tel', ciudad: '#p-ciu', direccion: '#p-dir' }[ex.datos?.campo];
        err.scrollIntoView({ block: 'nearest' });
        if (campo) { root.querySelector(campo).setAttribute('aria-invalid', 'true'); root.querySelector(campo).focus(); }
        else { err.tabIndex = -1; err.focus({ preventScroll: true }); }
      }
    });

    root.querySelector('#f-clave').addEventListener('submit', async e => {
      e.preventDefault();
      const err = root.querySelector('#e-clave'); err.hidden = true;
      const nueva = root.querySelector('#k-new').value;
      if (nueva !== root.querySelector('#k-rep').value) { err.textContent = 'Las contraseñas nuevas no coinciden'; err.hidden = false; return; }
      const boton = e.submitter || e.target.querySelector('[type="submit"]');
      boton.disabled = true; boton.textContent = 'Cambiando…';
      try { const r = await api('/auth/cambiar-clave', { method: 'POST', body: { actual: root.querySelector('#k-act').value, nueva } }); mostrarAviso(r.correo === 'enviado' ? 'Contraseña actualizada. Te enviamos un aviso a tu correo.' : 'Contraseña actualizada'); e.target.reset();
        window.dispatchEvent(new Event('notificaciones:cambio')); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; marcarPaginaConCambios(); err.scrollIntoView({ block: 'nearest' }); }
      finally { boton.textContent = 'Cambiar contraseña'; clave.revisar(); }
    });
  }
  pintar();
}
