// "Mi empresa": el proveedor mantiene al día su contacto sin depender del administrador.
// 5B.4: la empresa tiene una cuenta de contacto y otra del titular. Las dos ven la persona de contacto actual;
// solo el titular la cambia y ve el historial de personas (nada se borra: las anteriores quedan inactivas).
import { api, ApiError } from '../api.js';
import { esc, fmtTel, urlWhatsapp, copiar, avatar, dialogo, toast, fechaHora, fechaDia, avisoDuplicados } from '../ui.js';
import { formularioProveedor } from '../proveedor-form.js';
export const title = 'Mi empresa';

export async function render(root, { alive }) {
  let p;
  try { p = await api('/mi-proveedor'); }
  catch (e) {
    if (!(e instanceof ApiError) || e.status !== 404) throw e;
    root.innerHTML = `<div class="page-head"><div><h1>Mi empresa</h1></div></div><div class="card empty"><h2>Tu cuenta aún no está vinculada a un proveedor</h2><p>${esc(e.message)}</p></div>`;
    return;
  }
  const titular = p.tipo_cuenta === 'titular';
  let historial = titular ? await api('/mi-proveedor/contactos').catch(() => []) : [];
  if (!alive()) return;
  const fila = (k, v) => `<div><dt>${k}</dt><dd>${v || '<span class="muted">Sin registrar</span>'}</dd></div>`;
  const nombre = c => esc(`${c.nombre} ${c.apellidos}`.trim());
  const seccionContacto = () => `<section class="card card-pad" style="margin-top:1rem">
      <div class="page-head" style="margin-bottom:.8rem"><div><h2>Persona de contacto</h2>
        <p class="muted" style="font-size:.85rem">${titular ? 'Quién atiende hoy por parte de tu empresa. Si cambia, regístrala aquí: quien atendía antes pierde el acceso.'
          : 'Quién atiende hoy por parte de la empresa. Si cambia, el titular de la empresa la actualiza.'}</p></div>
        ${titular ? `<button class="btn${p.contacto ? '' : ' primary'}" id="cambiar-contacto" type="button">${p.contacto ? 'Cambiar' : 'Agregar'} persona de contacto</button>` : ''}</div>
      ${p.contacto ? `<dl class="datos-lista">${fila('Nombre', nombre(p.contacto))}${fila('Teléfono', p.contacto.telefono ? esc(fmtTel(p.contacto.telefono)) : '')}</dl>`
        : `<p class="notice warn">Tu empresa aún no tiene persona de contacto.${titular ? ' Agrégala con «Agregar persona de contacto»: recibirá por correo su clave para entrar.' : ''}</p>`}
      ${titular && historial.length ? `<h3 style="margin:1.2rem 0 .5rem">Historial de personas</h3>
        <div class="table-wrap"><table><thead><tr><th>Persona</th><th>Papel</th><th>Desde</th><th>Hasta</th><th>Estado</th></tr></thead><tbody>
        ${historial.map(h => `<tr class="${h.vigente ? '' : 'row-off'}"><td><strong>${nombre(h)}</strong>${h.telefono || h.email ? `<small class="muted" style="display:block">${esc([h.telefono && fmtTel(h.telefono), h.email].filter(Boolean).join(' · '))}</small>` : ''}</td>
          <td>${h.tipo === 'titular' ? 'Titular' : 'Contacto'}</td><td class="nowrap" title="${esc(fechaHora(h.desde))}">${esc(fechaDia(h.desde))}</td><td class="nowrap" title="${h.hasta ? esc(fechaHora(h.hasta)) : ''}">${h.hasta ? esc(fechaDia(h.hasta)) : '—'}</td>
          <td><span class="badge ${h.vigente ? 'ok' : ''}">${h.vigente ? 'Vigente' : 'Inactiva'}</span></td></tr>`).join('')}</tbody></table></div>` : ''}
    </section>`;
  const pintar = () => {
    root.innerHTML = `<div class="page-head"><div><h1>Mi empresa</h1><p>Mantén tus datos de contacto y tu logo al día: así te ubican y te escriben sin perder tiempo.</p></div>
      <button class="btn primary" id="editar" type="button">Actualizar mis datos</button></div>
      <section class="card card-pad"><div class="dlg-prod perfil-foto" style="margin-bottom:1.2rem">${avatar(p.nombre, p.logo_url, 'xl logo')}
          <div><h2>${esc(p.nombre)}</h2><p class="muted" style="font-size:.85rem">${p.logo_url ? 'El logo' : 'Tu logo'} se cambia en «Actualizar mis datos».${titular ? ' Entraste como <b>titular</b> de la empresa.' : ''}</p></div></div>
        <dl class="datos-lista">
          ${fila('Categorías', esc((p.categorias || []).map(c => c.nombre).join(', ') || p.categoria || ''))}${fila('Documento', p.numero_doc ? esc(`${p.tipo_doc || ''} ${p.numero_doc}`.trim()) : '')}
          ${fila('Ciudad', esc([p.ciudad, p.pais].filter(Boolean).join(', ')))}${fila('Dirección', esc(p.direccion || ''))}
          ${fila('Teléfono', p.telefono ? `<button class="copiable" type="button" data-copiar="${esc(p.telefono)}" title="Copiar teléfono">${esc(fmtTel(p.telefono))}</button>` : '')}
          ${fila('WhatsApp', p.whatsapp ? `<a href="${esc(urlWhatsapp(p.whatsapp))}" target="_blank" rel="noopener noreferrer">${esc(fmtTel(p.whatsapp))}</a>` : '')}
          ${fila('Correo', esc(p.correo || ''))}
        </dl></section>${seccionContacto()}`;
    // 5B.1: el logo es la imagen de la empresa en el sistema (también la de su cuenta); se cambia en el formulario (5B.2)
    root.querySelector('#editar').onclick = () => formularioProveedor({ p, opciones: null, propio: true,
      alGuardar: fila => { const otroLogo = fila.logo_url !== p.logo_url; p = { ...p, ...fila }; pintar(); if (otroLogo) window.dispatchEvent(new Event('perfil:cambio')); } });
    root.querySelector('[data-copiar]')?.addEventListener('click', e => copiar(e.currentTarget.dataset.copiar, 'Teléfono copiado exitosamente'));
    root.querySelector('#cambiar-contacto')?.addEventListener('click', cambiarContacto);
  };

  // 5B.4: el titular registra a la nueva persona de contacto (o a la primera, si la empresa aún no tiene: se crea su cuenta)
  function cambiarContacto() {
    const nueva = !p.contacto;
    const d = dialogo(`<h2>${nueva ? 'Agregar' : 'Cambiar'} persona de contacto</h2>
      <p class="muted" style="margin:.4rem 0 1rem">${nueva ? 'Escribe los datos de quien atiende por parte de tu empresa. Se crea su cuenta y le llega por correo la clave para entrar.'
        : `Hoy atiende <b>${nombre(p.contacto)}</b>. Escribe los datos de la persona que atiende ahora.
        Los pedidos y el historial siguen en la empresa, y la persona anterior queda en el historial como inactiva.`}</p>
      <form class="form-grid" novalidate>
        <div class="form-error" role="alert" hidden></div>
        <div class="form-2">
          <div class="field"><label for="c-nom">Nombre</label><input class="input" id="c-nom" maxlength="80" required></div>
          <div class="field"><label for="c-ape">Apellidos</label><input class="input" id="c-ape" maxlength="80" required></div>
          <div class="field"><label for="c-tel">Teléfono</label><input class="input" id="c-tel" type="tel" maxlength="24" placeholder="+57 300 123 4567"></div>
          ${nueva ? '<div class="field"><label for="c-mail">Correo de la persona</label><input class="input" id="c-mail" type="email" maxlength="120" required placeholder="nombre@empresa.com"><span class="hint">Con este correo entra al sistema y recibe su clave.</span></div>'
            : `<div class="field"><label for="c-mail">Correo de la cuenta (opcional)</label><input class="input" id="c-mail" type="email" maxlength="120" placeholder="Déjalo vacío para no cambiarlo">
            <span class="hint">Si la cuenta usa un correo de la empresa (ej. ventas@…), déjalo vacío.</span></div>`}
        </div>
        <p class="notice${nueva ? '' : ' warn'}">${nueva ? 'La persona recibe una clave temporal y se avisa al administrador.' : 'Al confirmar, quien atendía antes pierde el acceso de inmediato. La persona nueva recibe una clave temporal y se avisa al administrador.'}</p>
        <div class="dlg-actions"><button class="btn" data-cancel type="button">Cancelar</button><button class="btn primary" type="submit">${nueva ? 'Agregar' : 'Cambiar'} persona de contacto</button></div>
      </form>`, { clase: 'wide' });
    const $ = s => d.querySelector(s), err = $('.form-error');
    avisoDuplicados($('#c-tel'), { para: 'usuario' });
    $('[data-cancel]').onclick = () => d.close();
    $('form').addEventListener('input', () => { err.hidden = true; });
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true; const btn = e.submitter; btn.disabled = true;
      const body = { nombre: $('#c-nom').value, apellidos: $('#c-ape').value, telefono: $('#c-tel').value };
      if ($('#c-mail').value.trim()) body.email = $('#c-mail').value;
      try {
        const r = await api('/mi-proveedor/contacto', { method: 'POST', body });
        d.close(true);
        [p, historial] = await Promise.all([api('/mi-proveedor'), api('/mi-proveedor/contactos').catch(() => historial)]);
        if (alive()) pintar();
        mostrarClave(r);
      } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; }
    });
    $('#c-nom').focus();
  }
  // La clave temporal le llega a la persona nueva por correo; si no se pudo enviar, el titular se la entrega
  function mostrarClave(r) {
    const enviado = r.correo === 'enviado';
    const d = dialogo(`<h2>Persona de contacto ${r.nueva ? 'agregada' : 'cambiada'}</h2>
      <p class="muted" style="margin:.4rem 0 1rem">Cuenta: <b>${esc(r.email)}</b></p>
      ${enviado ? '<p class="badge ok" style="display:inline-block">La clave temporal le llegó por correo a la persona nueva.</p>'
        : `<div class="code-box"><code>${esc(r.claveTemporal)}</code><button class="btn sm" id="copiar" type="button">Copiar</button></div>
          <p class="badge warn" style="margin-top:.8rem;display:inline-block">El correo de avisos no salió: entrégale esta clave a la persona nueva.</p>`}
      <p class="notice" style="margin-top:.8rem">La persona deberá crear su propia contraseña al entrar. Se avisó al administrador.</p>
      <div class="dlg-actions"><button class="btn primary" id="listo" type="button">Listo</button></div>`);
    d.querySelector('#listo').onclick = () => d.close();
    d.querySelector('#copiar')?.addEventListener('click', async e => { if (await copiar(r.claveTemporal, 'Clave temporal copiada')) e.target.textContent = 'Copiada ✓'; });
  }
  pintar();
}
