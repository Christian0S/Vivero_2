// Cada empresa proveedora tiene dos cuentas: el TITULAR (persona responsable: dueño o representante) y el PERSONAL
// (persona encargada de revisar el sistema por parte de la empresa; en la base se llama «contacto»). Este diálogo
// agrega al Personal cuando la empresa no lo tiene, o lo cambia cuando cambió la persona. Lo usan el Titular (Mi
// empresa) y el administrador (Usuarios y Proveedores).
import { api } from './api.js';
import { esc, dialogo, copiar, avisoDuplicados } from './ui.js';

// Devuelve la respuesta del servidor ({ email, claveTemporal, correo, nueva? }) o null si se cancela.
//   actual: { nombre, email? } de quien está hoy (null = la empresa aún no tiene Personal: se agrega)
//   url: a dónde se envía. cuenta: id de la cuenta actual (para no avisar de su propio teléfono como repetido)
export function dialogoPersonal({ empresa, actual, url, cuenta, porTitular = false }) {
  const nueva = !actual;
  return new Promise(resolve => {
    let resultado = null;
    const d = dialogo(`<h2>${nueva ? 'Agregar' : 'Cambiar'} personal</h2>
      <p class="muted" style="margin:.4rem 0 1rem">${nueva
        ? `Escribe los datos de la persona encargada de revisar el sistema por parte de ${porTitular ? 'tu empresa' : `<b>${esc(empresa)}</b>`}. Se crea su cuenta y le llega por correo la clave para entrar.`
        : `Hoy es <b>${esc(actual.nombre)}</b>. Escribe los datos de la persona que lo usa ahora: los pedidos y el historial siguen en la empresa, y la persona anterior queda en el historial como inactiva.`}</p>
      <form class="form-grid" novalidate>
        <div class="form-error" role="alert" hidden></div>
        <div class="form-2">
          <div class="field"><label for="c-nom">Nombre</label><input class="input" id="c-nom" maxlength="80" required></div>
          <div class="field"><label for="c-ape">Apellidos</label><input class="input" id="c-ape" maxlength="80" required></div>
          <div class="field"><label for="c-tel">Teléfono</label><input class="input" id="c-tel" type="tel" maxlength="18" placeholder="+57 300 123 4567"></div>
          ${nueva ? '<div class="field"><label for="c-mail">Correo de la persona</label><input class="input" id="c-mail" type="email" maxlength="120" required placeholder="nombre@empresa.com"><span class="hint">Con este correo entra al sistema y recibe su clave.</span></div>'
            : `<div class="field"><label for="c-mail">Correo de la cuenta${actual.email ? '' : ' (opcional)'}</label><input class="input" id="c-mail" type="email" maxlength="120" value="${esc(actual.email || '')}" placeholder="Déjalo vacío para no cambiarlo">
            <span class="hint">Si la cuenta usa un correo de la empresa (ej. ventas@…), déjalo igual.</span></div>`}
        </div>
        <p class="notice${nueva ? '' : ' warn'}">${nueva ? 'La persona recibe una clave temporal y se avisa al administrador.'
          : 'Al confirmar, la persona anterior pierde el acceso de inmediato. La persona nueva recibe una clave temporal y se avisa al administrador.'}</p>
        <div class="dlg-actions"><button class="btn" data-cancel type="button">Cancelar</button><button class="btn primary" type="submit">${nueva ? 'Agregar' : 'Cambiar'} personal</button></div>
      </form>`, { clase: 'wide' });
    d.addEventListener('close', () => resolve(resultado));
    const $ = s => d.querySelector(s), err = $('.form-error');
    avisoDuplicados($('#c-tel'), { para: 'usuario', ...(cuenta ? { cuenta } : {}) });
    $('[data-cancel]').onclick = () => d.close();
    $('form').addEventListener('input', () => { err.hidden = true; });
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true; const boton = e.submitter; boton.disabled = true;
      const cuerpo = { nombre: $('#c-nom').value, apellidos: $('#c-ape').value, telefono: $('#c-tel').value };
      const correo = $('#c-mail').value.trim();
      if (correo && correo.toLowerCase() !== (actual?.email || '').toLowerCase()) cuerpo.email = correo;
      try { resultado = { ...await api(url, { method: 'POST', body: cuerpo }), nueva }; d.close(true); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
    });
    $('#c-nom').focus();
  });
}

// La clave temporal llega por correo; si no salió, quien hizo el cambio la ve para entregarla.
// EN: The temporary password is emailed; if that failed, whoever made the change sees it to hand over.
// titulo y nota (6G): para «Restablecer contraseña» del Personal. | EN: titulo/nota for the Personal's password reset.
export function mostrarClavePersonal(r, { titulo, nota } = {}) {
  const enviado = r.correo === 'enviado';
  const d = dialogo(`<h2>${esc(titulo || `Personal ${r.nueva ? 'agregado' : 'cambiado'}`)}</h2>
    <p class="muted" style="margin:.4rem 0 1rem">Cuenta: <b>${esc(r.email)}</b></p>
    ${enviado || !r.claveTemporal ? '<p class="badge ok" style="display:inline-block">La clave temporal le llegó por correo a la persona.</p>'
      : `<div class="code-box"><code>${esc(r.claveTemporal)}</code><button class="btn sm" id="copiar" type="button">Copiar</button></div>
        <p class="badge warn" style="margin-top:.8rem;display:inline-block">El correo de avisos no salió: entrégale esta clave a la persona.</p>`}
    <p class="notice" style="margin-top:.8rem">${esc(nota || 'La persona deberá crear su propia contraseña al entrar. Se avisó al administrador.')}</p>
    <div class="dlg-actions"><button class="btn primary" id="listo" type="button">Listo</button></div>`);
  d.querySelector('#listo').onclick = () => d.close();
  d.querySelector('#copiar')?.addEventListener('click', async e => { if (await copiar(r.claveTemporal, 'Clave temporal copiada')) e.target.textContent = 'Copiada ✓'; });
  return d;
}
