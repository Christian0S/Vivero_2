import { api } from '../api.js';
import { esc, mostrarAviso } from '../ui.js';
export const titulo = 'Permisos';

export async function mostrar(root, { usuario, vivo }) {
  // Columnas: los roles activos (Externo solo agrupa), en el orden de la cadena. La pantalla «Roles» llega en la 6A.2.
  // EN: Columns: active roles (Externo only groups), in chain order. The «Roles» screen comes in 6A.2.
  const m = await api('/admin/permisos');
  if (!vivo()) return;
  m.roles = m.roles.filter(r => r.activo && r.nombre !== 'externo');
  const editable = usuario.permisos.includes('permisos.admin');
  const dado = new Set(m.asignados.map(a => `${a.rol}|${a.permiso}`));
  // Regla fija: un rol externo solo recibe permisos del portal, y uno interno solo del apartado principal.
  // EN: Fixed rule: external roles only get portal permissions, internal ones only main-app ones.
  const noAplica = (r, p) => r.nombre !== 'administrador' && p.alcance !== 'ambos' && p.alcance !== (r.externo ? 'portal' : 'interno');
  const ayuda = r => (r.externo ? 'Un rol externo solo recibe permisos del portal: los del apartado principal darían acceso a lo de todos los proveedores' : 'Permiso del portal de proveedores');

  root.innerHTML = `<div class="page-head"><div><h1>Permisos por rol</h1><p>Define qué puede hacer cada rol. El administrador siempre tiene todos.</p></div></div>
    <div class="notice">Los roles externos (como Proveedor) solo reciben permisos del portal: los del apartado principal darían acceso a los productos, las categorías y los datos de <b>todos</b> los proveedores. Por eso esas casillas dicen «No aplica». Los cambios rigen desde el próximo inicio de sesión de cada persona o cuando su sesión se renueve (máximo 10 minutos).</div>
    <div class="card"><div class="table-wrap"><table class="matrix"><thead><tr><th>Permiso</th>${m.roles.map(r => `<th>${esc(r.etiqueta)}<small>${esc(r.descripcion)}</small></th>`).join('')}</tr></thead>
      <tbody>${m.permisos.map(p => `<tr><td><strong>${esc(p.descripcion)}</strong><small>${esc(p.pantalla)} · <code>${esc(p.codigo)}</code></small></td>${m.roles.map(r => {
        const fijo = r.nombre === 'administrador', nunca = noAplica(r, p);
        return `<td class="chk"${nunca ? ` title="${esc(ayuda(r))}"` : ''}><input type="checkbox" aria-label="${esc(r.etiqueta)}: ${esc(p.descripcion)}" data-rol="${esc(r.nombre)}" data-permiso="${esc(p.codigo)}" ${!nunca && (fijo || dado.has(`${r.nombre}|${p.codigo}`)) ? 'checked' : ''} ${fijo || nunca || !editable ? 'disabled' : ''}>${nunca ? '<small class="nunca">No aplica</small>' : ''}</td>`;
      }).join('')}</tr>`).join('')}</tbody></table></div></div>`;

  root.querySelector('tbody').addEventListener('change', async e => {
    const c = e.target.closest('input[type=checkbox]'); if (!c) return;
    c.disabled = true;
    try { await api('/admin/permisos', { method: 'PUT', body: { rol: c.dataset.rol, permiso: c.dataset.permiso, otorgado: c.checked } }); mostrarAviso('Permiso actualizado'); }
    // Si falla, vuelve a como estaba. | EN: On failure, revert.
    catch (ex) { c.checked = !c.checked; mostrarAviso(ex.message, 'error'); }
    finally { c.disabled = false; }
  });
}
