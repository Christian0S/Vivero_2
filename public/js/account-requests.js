// Solicitudes de cuenta (6H): las que llegan desde «Solicita tu cuenta» en el ingreso. Se abren desde Usuarios ›
// «Solicitudes». Quien crea usuarios las aprueba (eligiendo un rol interno y, si quiere, el cargo) o las rechaza (con
// motivo). Nada se borra: las respondidas y las vencidas quedan para consulta.
// EN: Sign-up requests (6H), opened from Users › «Requests»: approve (internal role, optional job title) or reject.
import { api } from './api.js';
import { esc, dialogo, mostrarAviso, fechaHora, formatoTel } from './ui.js';

const ESTADOS = { pendiente: ['warn', 'Pendiente'], aprobada: ['ok', 'Aprobada'], rechazada: ['danger', 'Rechazada'], vencida: ['', 'Vencida'], sin_confirmar: ['', 'Sin confirmar'] };
const FILTROS = [['pendiente', 'Pendientes'], ['aprobada', 'Aprobadas'], ['rechazada', 'Rechazadas'], ['otras', 'Sin confirmar o vencidas'], ['', 'Todas']];
const CORREO = { enviado: 'Le avisamos por correo.', no_configurado: 'El correo no está configurado: avísale tú.', error: 'El correo no salió: avísale tú.' };

// Cuántas hay pendientes (para el número del botón). | EN: Pending count (for the button badge).
export const pendientes = async () => (await api('/admin/usuarios/solicitudes')).solicitudes.filter(s => s.estado === 'pendiente').length;

// Abre la lista. alCambiar() se llama tras aprobar o rechazar (para recargar Usuarios). | EN: Opens the list.
export async function abrirSolicitudes({ alCambiar } = {}) {
  let datos = await api('/admin/usuarios/solicitudes'), filtro = 'pendiente';
  const d = dialogo(`<h2>Solicitudes de cuenta</h2>
    <p class="muted" style="margin:.3rem 0 .9rem">Las piden los empleados nuevos desde «Solicita tu cuenta» en el ingreso, y llegan aquí cuando confirman su correo.</p>
    <div class="toolbar"><label class="sr-only" for="sol-filtro">Estado</label><select class="input" id="sol-filtro">${FILTROS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>
    <ul class="sol-lista" id="sol-lista"></ul>
    <div class="dlg-actions"><button class="btn" data-cancel type="button">Cerrar</button></div>`, { clase: 'wide' });
  d.querySelector('[data-cancel]').onclick = () => d.close();
  const lista = d.querySelector('#sol-lista');
  d.querySelector('#sol-filtro').onchange = e => { filtro = e.target.value; pintar(); };

  // Las otras solicitudes del mismo correo (el historial). | EN: The same email's other requests (history).
  const historial = s => datos.solicitudes.filter(o => o.email === s.email && o.id !== s.id);
  function pintar() {
    const ver = datos.solicitudes.filter(s => !filtro || (filtro === 'otras' ? ['vencida', 'sin_confirmar'].includes(s.estado) : s.estado === filtro));
    lista.innerHTML = ver.length ? ver.map(s => {
      const [clase, texto] = ESTADOS[s.estado] || ['', s.estado], otras = historial(s);
      return `<li class="sol-item" data-id="${s.id}">
        <div class="sol-cab"><strong>${esc(s.nombre)} ${esc(s.apellidos)}</strong> <span class="badge ${clase}">${texto}</span></div>
        <dl class="sol-datos">
          <div><dt>Correo</dt><dd>${esc(s.email)}</dd></div>
          <div><dt>Documento</dt><dd>${esc(s.tipo_doc)} ${esc(s.numero_doc)}</dd></div>
          <div><dt>Teléfono</dt><dd>${esc(formatoTel(s.telefono))}</dd></div>
          <div><dt>Pedida</dt><dd>${esc(fechaHora(s.creada_en))}</dd></div>
          ${s.respondida_en ? `<div><dt>${s.estado === 'aprobada' ? 'Aprobada' : 'Rechazada'}</dt><dd>${esc(fechaHora(s.respondida_en))}${s.respondidaPorEmail ? ` · ${esc(s.respondidaPorEmail)}` : ''}</dd></div>` : ''}
          ${s.estado === 'aprobada' ? `<div><dt>Rol</dt><dd>${esc(s.rolNombre || s.rol)}</dd></div>` : ''}
          ${s.motivo ? `<div><dt>Motivo</dt><dd>${esc(s.motivo)}</dd></div>` : ''}
        </dl>
        ${(s.coincidencias || []).map(c => `<p class="badge warn sol-aviso">${esc(c)}</p>`).join('')}
        ${otras.length ? `<p class="muted sol-hist">Otras solicitudes de este correo: ${otras.map(o => `${esc((ESTADOS[o.estado] || ['', o.estado])[1])} (${esc(fechaHora(o.creada_en))}${o.motivo ? `: ${esc(o.motivo)}` : ''})`).join('; ')}</p>` : ''}
        ${s.estado === 'pendiente' ? `<div class="acts-fila"><button class="btn" type="button" data-sol="rechazar">Rechazar</button><button class="btn primary" type="button" data-sol="aprobar">Aprobar</button></div>` : ''}
      </li>`;
    }).join('') : `<li class="muted sol-vacia">${filtro === 'pendiente' ? 'No hay solicitudes pendientes.' : 'No hay solicitudes en este estado.'}</li>`;
  }
  pintar();

  const recargar = async () => { datos = await api('/admin/usuarios/solicitudes'); pintar(); await alCambiar?.(); };
  lista.addEventListener('click', e => {
    const b = e.target.closest('[data-sol]'); if (!b) return;
    const s = datos.solicitudes.find(x => x.id === Number(b.closest('[data-id]').dataset.id)); if (!s) return;
    (b.dataset.sol === 'aprobar' ? aprobar : rechazar)(s, recargar);
  });
  return d;

  function aprobar(s, listo) {
    const roles = datos.roles;
    const a = dialogo(`<h2>Aprobar la solicitud</h2>
      <p class="muted" style="margin:.4rem 0 1rem">Se crea la cuenta de <b>${esc(s.nombre)} ${esc(s.apellidos)}</b> (${esc(s.email)}) con la contraseña que eligió. Al entrar, se le pedirán sus preguntas de seguridad.</p>
      <form novalidate><div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="sol-rol">Rol</label><select class="input" id="sol-rol" required><option value="">Elige el rol</option>${roles.map(r => `<option value="${esc(r.nombre)}">${esc(r.etiqueta)}</option>`).join('')}</select>
          <span class="hint">Solo roles internos: los proveedores no se registran por aquí.</span></div>
        <div class="field"><label for="sol-cargo">Cargo (opcional)</label><input class="input" id="sol-cargo" maxlength="80"></div>
        <div class="dlg-actions"><button class="btn" data-cancel type="button">Cancelar</button><button class="btn primary" type="submit">Aprobar y crear la cuenta</button></div></form>`);
    a.querySelector('[data-cancel]').onclick = () => a.close();
    const err = a.querySelector('.form-error'), rol = a.querySelector('#sol-rol');
    rol.focus();
    a.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      if (!rol.value) { err.textContent = 'Elige el rol'; err.hidden = false; rol.setAttribute('aria-invalid', 'true'); return rol.focus(); }
      const boton = e.submitter || e.target.querySelector('[type=submit]'); boton.disabled = true;
      try {
        const r = await api(`/admin/usuarios/solicitudes/${s.id}/aprobar`, { method: 'POST', body: { rol: rol.value, cargo: a.querySelector('#sol-cargo').value } });
        a.close(); mostrarAviso(`Cuenta creada para ${r.email} (${r.rolNombre}). ${CORREO[r.correo] || ''}`.trim());
        await listo();
      } catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
    });
  }

  function rechazar(s, listo) {
    const a = dialogo(`<h2>Rechazar la solicitud</h2>
      <p class="muted" style="margin:.4rem 0 1rem">A <b>${esc(s.nombre)} ${esc(s.apellidos)}</b> (${esc(s.email)}) le llegará el motivo por correo. Podrá pedir una cuenta de nuevo en 7 días.</p>
      <form novalidate><div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="sol-motivo">Motivo</label><textarea class="input" id="sol-motivo" rows="3" maxlength="300" required></textarea></div>
        <div class="dlg-actions"><button class="btn" data-cancel type="button">Cancelar</button><button class="btn danger-solid" type="submit">Rechazar</button></div></form>`);
    a.querySelector('[data-cancel]').onclick = () => a.close();
    const err = a.querySelector('.form-error'), motivo = a.querySelector('#sol-motivo');
    motivo.focus();
    a.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      if (motivo.value.trim().length < 3) { err.textContent = 'Escribe el motivo (al menos 3 caracteres)'; err.hidden = false; motivo.setAttribute('aria-invalid', 'true'); return motivo.focus(); }
      const boton = e.submitter || e.target.querySelector('[type=submit]'); boton.disabled = true;
      try {
        const r = await api(`/admin/usuarios/solicitudes/${s.id}/rechazar`, { method: 'POST', body: { motivo: motivo.value } });
        a.close(); mostrarAviso(`Solicitud rechazada. ${CORREO[r.correo] || ''}`.trim());
        await listo();
      } catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
    });
  }
}
