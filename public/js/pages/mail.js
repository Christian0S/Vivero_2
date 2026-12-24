// Correo: el servidor por el que salen la clave temporal y los avisos de la cuenta. Se ve con correo.ver; se
// cambia con correo.editar (pide la contraseña propia y prueba la conexión antes de guardar) y se prueba con
// correo.probar. La clave del servidor nunca vuelve a la pantalla: solo se sabe si está guardada.
// EN: Mail: the server that sends temporary passwords and account notices. The password never comes back.
import { api } from '../api.js';
import { esc, mostrarAviso, fechaHora, icon, dialogo, ojosClave, guardarSoloConCambios } from '../ui.js';
export const titulo = 'Correo';

export async function mostrar(root, { usuario, vivo }) {
  const puede = p => usuario.permisos.includes(p);
  const editar = puede('correo.editar'), probar = puede('correo.probar');
  let c = await api('/admin/correo');
  // La prueba va por defecto a la misma cuenta que envía, no a la de quien está en la pantalla (puede ser de otra empresa).
  // EN: The test goes to the sending account by default, not to the signed-in person's address.
  const cuentaQueEnvia = () => [c.usuario, /<([^>]+)>/.exec(c.remitente || '')?.[1]].find(x => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(x || '')) || '';
  if (!vivo()) return;

  const estado = () => (c.configurado ? '<span class="badge ok">Configurado</span>' : '<span class="badge warn">Sin configurar</span>')
    + (c.claveIlegible ? ' <span class="badge danger">La clave guardada no se puede leer: escríbela de nuevo</span>' : '');
  const ultima = () => (c.actualizado_en ? `Última modificación: ${esc(fechaHora(c.actualizado_en))}${c.actualizadoPorNombre ? ` · ${esc(c.actualizadoPorNombre)}` : ''}` : '');
  const ayudaGmail = `<details class="correo-ayuda"><summary>¿Cómo se configura con Gmail?</summary>
      <ol><li>En la cuenta de Google, activa la verificación en dos pasos.</li>
        <li>Crea una «contraseña de aplicación» (Cuenta de Google → Seguridad → Contraseñas de aplicaciones).</li>
        <li>Aquí escribe: servidor <code>smtp.gmail.com</code>, puerto <code>465</code>, la cuenta (el correo) y esa contraseña de aplicación como clave.</li></ol></details>`;

  const pintar = () => {
    root.innerHTML = `<div class="page-head"><div><h1>Correo</h1>
        <p>Por este correo le llegan a cada persona su clave temporal y los avisos de su cuenta (contraseña cambiada, permisos…).</p></div></div>
      <section class="card correo-card">
        <div class="correo-head"><h2>Servidor de correo</h2><div>${estado()}</div></div>
        ${editar ? `<form id="form-correo" class="form-grid" novalidate>
            <div class="form-error" role="alert" hidden></div>
            <div class="correo-campos">
              <div class="field"><label for="c-servidor">Servidor</label><input class="input" id="c-servidor" name="servidor" maxlength="120" autocomplete="off" spellcheck="false"
                value="${esc(c.servidor)}" placeholder="smtp.gmail.com" required><span class="field-error" data-err="servidor" hidden></span></div>
              <div class="field"><label for="c-puerto">Puerto</label><input class="input" id="c-puerto" name="puerto" type="number" inputmode="numeric" min="1" max="65535" list="c-puertos"
                value="${esc(c.servidor ? c.puerto : 465)}" required><datalist id="c-puertos"><option value="465">Conexión segura directa</option><option value="587">STARTTLS</option></datalist>
                <span class="hint">465: segura desde el inicio · 587: STARTTLS.</span><span class="field-error" data-err="puerto" hidden></span></div>
              <div class="field"><label for="c-usuario">Cuenta</label><input class="input" id="c-usuario" name="usuario" maxlength="120" autocomplete="off" spellcheck="false"
                value="${esc(c.usuario)}" placeholder="cuenta@gmail.com" required><span class="hint">Con la que se entra al servidor; normalmente, el correo.</span><span class="field-error" data-err="usuario" hidden></span></div>
              <div class="field"><label for="c-clave">Clave</label><input class="input" id="c-clave" name="clave" type="password" maxlength="200" autocomplete="new-password"
                placeholder="${c.claveGuardada ? 'Guardada · escribe una nueva solo para cambiarla' : 'La clave de la cuenta'}">
                <span class="hint">${c.claveGuardada ? 'Se guarda cifrada y nunca se muestra. Déjala vacía para conservarla.' : 'En Gmail, una contraseña de aplicación.'}</span><span class="field-error" data-err="clave" hidden></span></div>
              <div class="field ancho"><label for="c-remitente">Remitente <span class="muted">(opcional)</span></label><input class="input" id="c-remitente" name="remitente" maxlength="160"
                value="${esc(c.remitente)}" placeholder="Mi Empresa &lt;cuenta@gmail.com&gt;"><span class="hint">Como lo ve quien recibe el correo. Vacío: la cuenta.</span><span class="field-error" data-err="remitente" hidden></span></div>
            </div>
            ${ayudaGmail}
            <div id="correo-res" class="notice warn" role="status" hidden></div>
            <div class="dlg-actions"><button class="btn primary" type="submit">${icon('shield')} Probar y guardar</button></div>
          </form>`
        : `<dl class="param-datos">
            <dt>Servidor</dt><dd>${c.servidor ? `<code>${esc(c.servidor)}</code> · puerto ${esc(c.puerto)}` : '<span class="muted">—</span>'}</dd>
            <dt>Cuenta</dt><dd>${esc(c.usuario) || '<span class="muted">—</span>'}</dd>
            <dt>Remitente</dt><dd>${esc(c.remitente) || '<span class="muted">—</span>'}</dd>
            <dt>Clave</dt><dd>${c.claveGuardada ? 'Guardada (nunca se muestra)' : '<span class="muted">—</span>'}</dd></dl>`}
        <p class="muted correo-ultima">${ultima()}</p>
      </section>
      ${probar ? `<section class="card correo-card">
        <h2>Correo de prueba</h2>
        <form id="form-prueba" class="con-boton" novalidate>
          <div class="field" style="flex:1"><label for="prueba-para">Enviar un correo de prueba a</label>
            <input class="input" id="prueba-para" type="email" maxlength="120" value="${esc(cuentaQueEnvia())}" required>
            <span class="hint">Viene con la cuenta que envía, así la prueba no le llega a nadie más. Llega en menos de un minuto; si no lo ves, revisa la carpeta de spam.</span></div>
          <button class="btn primary" type="submit" ${c.configurado ? '' : 'disabled title="Primero configura el servidor"'}>${icon('mail')} Enviar prueba</button>
        </form>
        <div id="prueba-res" class="notice" role="status" hidden></div>
      </section>` : ''}`;
    if (editar) formularioServidor();
    if (probar) formularioPrueba();
  };

  // Guardar: pide la contraseña propia; identidad prueba la conexión con los datos nuevos y solo si funciona, guarda.
  // EN: Save: asks for the user's own password; identity tests the new settings and saves only if they work.
  function formularioServidor() {
    const form = root.querySelector('#form-correo'), res = form.querySelector('#correo-res'), err = form.querySelector('.form-error');
    ojosClave(form);
    guardarSoloConCambios(form);
    const limpiar = () => { err.hidden = true; res.hidden = true; form.querySelectorAll('[data-err]').forEach(x => { x.hidden = true; }); };
    const marcar = (campo, mensaje) => {
      const e = campo && form.querySelector(`[data-err="${campo}"]`);
      if (e) { e.textContent = mensaje; e.hidden = false; form.querySelector(`[name="${campo}"]`)?.focus(); }
      else { res.textContent = mensaje; res.hidden = false; }
    };
    form.addEventListener('input', limpiar);
    form.addEventListener('submit', async e => {
      e.preventDefault(); limpiar();
      const v = n => form.querySelector(`[name="${n}"]`).value;
      if (!v('servidor').trim()) return marcar('servidor', 'Escribe el servidor de correo');
      if (!v('usuario').trim()) return marcar('usuario', 'Escribe la cuenta');
      if (!c.claveGuardada && !v('clave').trim()) return marcar('clave', 'Escribe la clave de la cuenta');
      const cuerpo = { servidor: v('servidor'), puerto: Number(v('puerto')), usuario: v('usuario'), remitente: v('remitente'), clave: v('clave') };
      const r = await confirmarConContrasena(cuerpo);
      if (!r) return;
      if (r.error) return marcar(r.campo === 'prueba' ? null : r.campo, r.error);
      c = r.datos; pintar();
      mostrarAviso('Servidor de correo guardado: la conexión funcionó');
    });
  }

  // Ventana que pide la contraseña y guarda. Devuelve { datos }, { error, campo } o null si se cancela.
  // EN: Dialog that asks for the password and saves. Returns { datos }, { error, campo } or null if cancelled.
  const confirmarConContrasena = cuerpo => new Promise(resolve => {
    const d = dialogo(`<h2>Confirma con tu contraseña</h2>
      <p class="muted" style="margin:.4rem 0 1rem">Para cambiar el servidor de correo escribe la contraseña con la que entras al sistema.
        Antes de guardar se prueba la conexión con los datos nuevos; si no funciona, no se guarda nada.</p>
      <form class="form-grid" novalidate><div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="c-contrasena">Tu contraseña</label><input class="input" id="c-contrasena" type="password" autocomplete="current-password" required></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">Probar y guardar</button></div>
      </form>`);
    let fin = null;
    d.addEventListener('close', () => resolve(fin));
    const err = d.querySelector('.form-error'), input = d.querySelector('#c-contrasena');
    ojosClave(d); input.focus();
    d.querySelector('[data-cancel]').onclick = () => d.close();
    d.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      if (!input.value) { err.textContent = 'Escribe tu contraseña'; err.hidden = false; input.focus(); return; }
      const boton = e.submitter || d.querySelector('[type=submit]'), txt = boton.textContent;
      if (boton.disabled) return;
      boton.disabled = true; boton.textContent = 'Probando la conexión…';
      try {
        fin = { datos: await api('/admin/correo', { method: 'PUT', body: { ...cuerpo, contrasena: input.value } }) };
        d.close(true);
      } catch (ex) {
        // Contraseña equivocada: se corrige aquí mismo; lo demás se muestra en el formulario.
        // EN: Wrong password: fixed right here; anything else is shown on the form.
        if (ex.datos?.campo === 'contrasena') {
          err.textContent = ex.message; err.hidden = false; input.select(); boton.disabled = false; boton.textContent = txt; return;
        }
        fin = { error: ex.message, campo: ex.datos?.campo }; d.close(true);
      }
    });
  });

  // Correo de prueba: dice en palabras sencillas qué falló (clave rechazada, servidor, sin configurar…).
  // EN: Test email: explains in plain words what failed.
  function formularioPrueba() {
    root.querySelector('#form-prueba').addEventListener('submit', async e => {
      e.preventDefault();
      const para = root.querySelector('#prueba-para'), res = root.querySelector('#prueba-res'), boton = e.submitter;
      if (!para.checkValidity()) { res.className = 'notice warn'; res.textContent = 'Escribe un correo válido.'; res.hidden = false; return; }
      boton.disabled = true; res.className = 'notice'; res.textContent = `Enviando a ${para.value.trim()}…`; res.hidden = false;
      try {
        const r = await api('/admin/correo/prueba', { method: 'POST', body: { para: para.value.trim() } });
        res.className = `notice ${r.estado === 'enviado' ? 'ok' : 'warn'}`; res.textContent = r.mensaje;
      } catch (ex) { res.className = 'notice warn'; res.textContent = ex.message; }
      finally { boton.disabled = false; }
    });
  }

  pintar();
}
