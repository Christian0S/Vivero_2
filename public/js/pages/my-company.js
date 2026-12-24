// «Mi empresa»: el proveedor mantiene al día su contacto sin depender del administrador. La empresa tiene la cuenta del
// PERSONAL (quien usa el sistema en el día a día; en la base, «contacto») y la del TITULAR (persona responsable). Las
// dos ven al Personal actual; solo el Titular lo agrega o cambia y ve el historial de personas (nada se borra: las
// anteriores quedan inactivas).
import { api, ErrorApi } from '../api.js';
import { esc, formatoTel, urlWhatsapp, copiar, avatar, fechaHora, fechaDia, confirmar, mostrarAviso } from '../ui.js';
import { dialogoPersonal, mostrarClavePersonal } from '../staff.js';
import { formularioProveedor } from '../supplier-form.js';
export const titulo = 'Mi empresa';

export async function mostrar(root, { vivo }) {
  let p;
  try { p = await api('/mi-proveedor'); }
  catch (e) {
    if (!(e instanceof ErrorApi) || e.status !== 404) throw e;
    root.innerHTML = `<div class="page-head"><div><h1>Mi empresa</h1></div></div><div class="card empty"><h2>Tu cuenta aún no está vinculada a un proveedor</h2><p>${esc(e.message)}</p></div>`;
    return;
  }
  const titular = p.tipo_cuenta === 'titular';
  let historial = titular ? await api('/mi-proveedor/contactos').catch(() => []) : [];
  if (!vivo()) return;
  const fila = (k, v) => `<div><dt>${k}</dt><dd>${v || '<span class="muted">Sin registrar</span>'}</dd></div>`;
  const nombre = c => esc(`${c.nombre} ${c.apellidos}`.trim());
  const seccionContacto = () => `<section class="card card-pad" style="margin-top:1rem">
      <div class="page-head" style="margin-bottom:.8rem"><div><h2>Personal</h2>
        <p class="muted" style="font-size:.85rem">${titular ? 'Persona encargada de revisar el sistema por parte de tu empresa. Si cambia, regístrala aquí: la persona anterior pierde el acceso.'
          : 'Persona encargada de revisar el sistema por parte de la empresa. Si cambia, el titular la actualiza.'}</p></div>
        ${titular ? `<div class="acts-fila">${p.contacto ? '<button class="btn" id="restablecer-personal" type="button">Restablecer contraseña</button>' : ''}<button class="btn${p.contacto ? '' : ' primary'}" id="cambiar-contacto" type="button">${p.contacto ? 'Cambiar' : 'Agregar'} personal</button></div>` : ''}</div>
      ${p.contacto ? `<dl class="datos-lista">${fila('Nombre', nombre(p.contacto))}${fila('Teléfono', p.contacto.telefono ? esc(formatoTel(p.contacto.telefono)) : '')}</dl>`
        : `<p class="notice warn">Tu empresa aún no tiene personal.${titular ? ' Agrégalo con «Agregar personal»: la persona recibirá por correo su clave para entrar.' : ''}</p>`}
      ${titular && historial.length ? `<h3 style="margin:1.2rem 0 .5rem">Historial de personas</h3>
        <div class="table-wrap"><table><thead><tr><th>Persona</th><th>Papel</th><th>Desde</th><th>Hasta</th><th>Estado</th></tr></thead><tbody>
        ${historial.map(h => `<tr class="${h.vigente ? '' : 'row-off'}"><td><strong>${nombre(h)}</strong>${h.telefono || h.email ? `<small class="muted" style="display:block">${esc([h.telefono && formatoTel(h.telefono), h.email].filter(Boolean).join(' · '))}</small>` : ''}</td>
          <td>${h.tipo === 'titular' ? 'Titular' : 'Personal'}</td><td class="nowrap" title="${esc(fechaHora(h.desde))}">${esc(fechaDia(h.desde))}</td><td class="nowrap" title="${h.hasta ? esc(fechaHora(h.hasta)) : ''}">${h.hasta ? esc(fechaDia(h.hasta)) : '—'}</td>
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
          ${fila('Teléfono', p.telefono ? `<button class="copiable" type="button" data-copiar="${esc(p.telefono)}" title="Copiar teléfono">${esc(formatoTel(p.telefono))}</button>` : '')}
          ${fila('WhatsApp', p.whatsapp ? `<a href="${esc(urlWhatsapp(p.whatsapp))}" target="_blank" rel="noopener noreferrer">${esc(formatoTel(p.whatsapp))}</a>` : '')}
          ${fila('Correo', esc(p.correo || ''))}
        </dl></section>${seccionContacto()}`;
    // El logo es la imagen de la empresa en el sistema (también la de su cuenta); se cambia en el formulario
    // EN: The logo is the company image in the system (also its account image); it is changed in the form
    root.querySelector('#editar').onclick = () => formularioProveedor({ p, opciones: null, propio: true,
      alGuardar: fila => { const otroLogo = fila.logo_url !== p.logo_url; p = { ...p, ...fila }; pintar(); if (otroLogo) window.dispatchEvent(new Event('perfil:cambio')); } });
    root.querySelector('[data-copiar]')?.addEventListener('click', e => copiar(e.currentTarget.dataset.copiar, 'Teléfono copiado exitosamente'));
    root.querySelector('#cambiar-contacto')?.addEventListener('click', cambiarContacto);
    root.querySelector('#restablecer-personal')?.addEventListener('click', restablecerPersonal);
  };

  // Si el Personal olvidó su contraseña, el Titular le da una clave temporal (le llega por correo).
  // EN: If the Personal forgot their password, the Titular gives them a temporary one (by email).
  async function restablecerPersonal(e) {
    const quien = p.contacto ? `${p.contacto.nombre} ${p.contacto.apellidos}`.trim() : 'tu personal';
    const ok = await confirmar(`${quien} recibirá por correo una clave temporal y, al entrar, creará una contraseña propia. Sus sesiones abiertas se cerrarán.`,
      { titulo: '¿Restablecer la contraseña del personal?', aceptar: 'Restablecer' });
    if (!ok) return;
    const b = e.target; b.disabled = true;
    try {
      const r = await api('/mi-proveedor/personal/restablecer-clave', { method: 'POST' });
      mostrarClavePersonal(r, { titulo: 'Contraseña restablecida', nota: 'La persona deberá crear su propia contraseña al entrar.' });
    } catch (ex) { mostrarAviso(ex.message, 'error'); }
    finally { b.disabled = false; }
  }

  // El titular agrega al Personal (si la empresa no tiene: se crea su cuenta) o lo cambia
  // EN: The Titular adds the Personal (creating its account if there is none) or changes it
  async function cambiarContacto() {
    const r = await dialogoPersonal({ empresa: p.nombre, porTitular: true, url: '/mi-proveedor/contacto',
      actual: p.contacto ? { nombre: `${p.contacto.nombre} ${p.contacto.apellidos}`.trim() } : null });
    if (!r) return;
    [p, historial] = await Promise.all([api('/mi-proveedor'), api('/mi-proveedor/contactos').catch(() => historial)]);
    if (vivo()) pintar();
    mostrarClavePersonal(r);
  }
  pintar();
}
