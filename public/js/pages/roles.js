// Roles y permisos. A la derecha, el listado de roles (con su jerarquía si la tienen); a la izquierda, el rol
// elegido: sus datos (nombre, descripción, tipo interno/externo y de quién es hijo, opcional) y la grilla con los
// permisos que tiene, con «Agregar permisos» y «Quitar» en cada fila. Cada acción pide su propio permiso. La pestaña
// «Vista general» pone todos los roles lado a lado (solo lectura). Lo que alguien pide para su propio rol
// (o «Aprobar permisos» para cualquiera) queda como solicitud: se ve en la grilla y en la pestaña «Solicitudes».
// EN: Roles and permissions. Right: role list (with hierarchy if any); left: chosen role data (name, description,
// internal/external type, optional parent) and a grid with its permissions, with «Agregar permisos» and «Quitar».
// Each action needs its own permission. The «Vista general» tab shows every role side by side (read-only).
// Self-requested permissions (or «Aprobar permisos» for any role) become requests («Solicitudes» tab).
import { api } from '../api.js';
import { filtroEstado } from '../filters.js';
import { esc, dialogo, mostrarAviso, confirmar, salirDePagina, marcarPaginaGuardada, guardarSoloConCambios, botonIcono, fechaDia } from '../ui.js';
export const titulo = 'Roles y permisos';

const ADMIN = 'administrador', EXTERNO = 'externo', APROBAR = 'permisos.aprobar';
// Un permiso aplica a un rol según su alcance: externo → portal; interno → apartado principal; ambos → todos.
// EN: A permission applies to a role by scope: external → portal; internal → main app; both → everyone.
const aplica = (externo, p) => p.alcance === 'ambos' || p.alcance === (externo ? 'portal' : 'interno');
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
// Nombre corto de una acción para «Incluye: …». | EN: Short action name for «Incluye: …».
const ACCION = { ver: 'ver', crear: 'crear', editar: 'editar', desactivar: 'desactivar', eliminar: 'eliminar', seguridad: 'clave y desbloqueo',
  permisos: 'asignar permisos', calificaciones: 'calificaciones', anular: 'anular contactos' };
const accion = p => ACCION[p.codigo.split('.').pop()] || p.descripcion;

export async function mostrar(root, { usuario, parametros, vivo }) {
  const puede = p => usuario.permisos.includes(p);
  const P = { crear: puede('roles.crear'), editar: puede('roles.editar'), desactivar: puede('roles.desactivar'), permisos: puede('roles.permisos'), aprobar: puede(APROBAR) };
  // ¿Darle este permiso a este rol queda como solicitud? (mismo criterio que el servidor)
  // EN: Same rule as the server.
  const pideAprobacion = (r, codigo) => usuario.rol !== ADMIN && (r.nombre === usuario.rol || codigo === APROBAR);
  let datos = await api('/admin/permisos');
  if (!vivo()) return;
  let elegido = parametros.get('rol') || ADMIN, pestana = parametros.get('solicitudes') ? 'solicitudes' : 'roles';

  root.innerHTML = `<div class="page-head"><div><h1>Roles y permisos</h1>
      <p>Cada rol tiene sus propios permisos: un rol hijo no hereda los del padre. La jerarquía es opcional y la decides tú.</p></div>
      ${P.crear ? '<button class="btn primary" id="nuevo-rol" type="button">Nuevo rol</button>' : ''}</div>
    ${P.crear || P.editar || P.desactivar || P.permisos ? '' : `<div class="notice">Puedes ver los roles y sus permisos${P.aprobar ? ' y responder las solicitudes de permisos' : ''}; para cambiarlos se necesitan los permisos de «Roles y permisos».</div>`}
    <div class="card param-card">
      <div class="param-tabs" role="tablist" aria-label="Secciones de roles">
        <button class="param-tab" type="button" role="tab" id="tab-roles" aria-controls="panel-roles" data-tab="roles">Roles</button>
        <button class="param-tab" type="button" role="tab" id="tab-general" aria-controls="panel-general" data-tab="general">Vista general</button>
        <button class="param-tab" type="button" role="tab" id="tab-solicitudes" aria-controls="panel-solicitudes" data-tab="solicitudes">Solicitudes <span class="param-tab-aviso" id="n-solicitudes" title="Por responder" hidden></span></button>
      </div>
      <section class="param-panel" role="tabpanel" id="panel-roles" aria-labelledby="tab-roles">
        <div class="roles-layout">
          <div class="roles-detalle" id="detalle" aria-live="polite"></div>
          <aside class="roles-arbol" aria-label="Roles"><div id="filtro-roles"></div><nav id="arbol"></nav></aside>
        </div>
      </section>
      <section class="param-panel" role="tabpanel" id="panel-general" aria-labelledby="tab-general" hidden></section>
      <section class="param-panel" role="tabpanel" id="panel-solicitudes" aria-labelledby="tab-solicitudes" hidden></section>
    </div>`;
  const $ = s => root.querySelector(s);
  const rolDe = n => datos.roles.find(r => r.nombre === n);
  const hijosDe = n => datos.roles.filter(r => r.padre === n);
  const permiso = c => datos.permisos.find(p => p.codigo === c);
  const delGrupo = g => datos.permisos.filter(p => p.grupo === g && !p.total);
  // Asignaciones directas del rol (lo que muestra la grilla). | EN: The role's direct grants (what the grid shows).
  const asignados = r => datos.asignados.filter(a => a.rol === r.nombre && permiso(a.permiso));
  // Permisos que de verdad tiene: los directos más las acciones de cada control total. El Administrador, todos.
  // EN: Effective permissions: direct ones plus each full-control's actions. Administrador: all.
  const efectivos = r => {
    if (r.nombre === ADMIN) return new Set(datos.permisos.map(p => p.codigo));
    const s = new Set();
    for (const a of asignados(r)) { const p = permiso(a.permiso); if (!aplica(r.externo, p)) continue; s.add(p.codigo); if (p.total) delGrupo(p.grupo).forEach(x => s.add(x.codigo)); }
    return s;
  };

  // ── Listado (derecha) ── | EN: ── List (right) ──
  const filtro = filtroEstado($('#filtro-roles'), { pantalla: 'roles', etiquetas: ['Activos', 'Desactivados', 'Todos'], alCambiar: () => pintarArbol() });
  const item = r => `<button class="rol-item${r.nombre === elegido ? ' sel' : ''}${r.activo ? '' : ' inactivo'}" type="button" data-rol="${esc(r.nombre)}" ${r.nombre === elegido ? 'aria-current="true"' : ''}>
      <span class="rol-nom">${esc(r.etiqueta)}</span>
      ${r.nombre === EXTERNO ? '<small class="muted">agrupa</small>' : `<small class="rol-n" title="Cuentas activas">${r.cuentas}</small>`}
      ${r.activo ? '' : '<span class="badge">Desactivado</span>'}</button>`;
  const rama = n => {
    const hijos = hijosDe(n).filter(h => filtro.coincide(h.activo));
    return hijos.length ? `<ul>${hijos.map(h => `<li>${item(h)}${rama(h.nombre)}</li>`).join('')}</ul>` : '';
  };
  function pintarArbol() {
    filtro.contar(datos.roles.filter(r => !r.activo).length);
    // Raíz: sin padre, o con un padre que el filtro oculta. | EN: Root: no parent, or a parent hidden by the filter.
    const raiz = r => filtro.coincide(r.activo) && (!r.padre || !filtro.coincide(rolDe(r.padre)?.activo));
    $('#arbol').innerHTML = [['Internos', false], ['Externos (portal de proveedores)', true]].map(([t, ext]) => {
      const raices = datos.roles.filter(r => r.externo === ext && raiz(r));
      return raices.length ? `<div class="rol-grupo"><p class="rol-grupo-t">${t}</p><ul class="rol-arbol">${raices.map(r => `<li>${item(r)}${rama(r.nombre)}</li>`).join('')}</ul></div>` : '';
    }).join('') || '<p class="muted">No hay roles con este filtro.</p>';
  }
  $('#arbol').addEventListener('click', async e => {
    const b = e.target.closest('[data-rol]'); if (!b || b.dataset.rol === elegido) return;
    if (!(await salirDePagina())) return;
    elegir(b.dataset.rol);
  });
  function elegir(nombre) {
    elegido = nombre; pintarArbol(); pintarDetalle();
    history.replaceState(null, '', `#/roles?rol=${encodeURIComponent(elegido)}`);
  }

  // ── Detalle (izquierda) ── | EN: ── Detail (left) ──
  // Por qué no se puede desactivar o activar (o null si se puede). | EN: Why it cannot be (de)activated (or null).
  const noDesactivable = r => r.base ? 'Es un rol de base: no se desactiva'
    : r.cuentas ? `Tiene ${plural(r.cuentas, 'cuenta activa', 'cuentas activas')}: cámbiales el rol o desactívalas primero`
    : r.hijos ? `Tiene ${plural(r.hijos, 'rol hijo activo', 'roles hijos activos')}: quítalos de la jerarquía o desactívalos primero` : null;
  const noActivable = r => { const p = rolDe(r.padre); return p && !p.activo ? `Su rol padre «${p.etiqueta}» está desactivado: actívalo primero o quítale el padre` : null; };
  const descendientes = n => hijosDe(n).flatMap(h => [h.nombre, ...descendientes(h.nombre)]);
  // Padres posibles: activos, del tipo pedido, sin el propio rol ni sus descendientes; «Ninguno» siempre.
  // EN: Possible parents: active, of the given type, not itself nor its descendants; «Ninguno» always.
  const opcionesPadre = (r, externo, sel) => {
    const fuera = r ? new Set([r.nombre, ...descendientes(r.nombre)]) : new Set();
    const op = datos.roles.filter(x => x.activo && x.externo === externo && !fuera.has(x.nombre));
    return `<option value="">Ninguno (sin jerarquía)</option>${op.map(x => `<option value="${esc(x.nombre)}" ${x.nombre === sel ? 'selected' : ''}>${esc(x.etiqueta)}</option>`).join('')}`;
  };
  // Tipo interno/externo. motivo: por qué no se puede cambiar (se muestra); fijo: deshabilitado sin explicación.
  // EN: Internal/external type. motivo: why it cannot change (shown); fijo: disabled without explanation.
  const campoTipo = (externo, { motivo = null, fijo = false } = {}) => `<fieldset class="field rol-tipo"><legend class="field-label">Tipo</legend>
      <div class="rol-tipo-op"><label class="check"><input type="radio" name="r-tipo" value="interno" ${externo ? '' : 'checked'} ${motivo || fijo ? 'disabled' : ''}> Interno <small class="muted">(personal del vivero)</small></label>
      <label class="check"><input type="radio" name="r-tipo" value="externo" ${externo ? 'checked' : ''} ${motivo || fijo ? 'disabled' : ''}> Externo <small class="muted">(portal de proveedores)</small></label></div>
      ${motivo ? `<span class="hint">${esc(motivo)}</span>` : ''}</fieldset>`;

  function pintarDetalle() {
    const r = rolDe(elegido) || rolDe(ADMIN);
    elegido = r.nombre;
    const admin = r.nombre === ADMIN, padre = rolDe(r.padre);
    const bloqueo = r.activo ? noDesactivable(r) : noActivable(r);
    // El tipo no cambia en los de base, ni con cuentas o hijos activos.
    // EN: Type is fixed for base roles, or with accounts/children.
    const tipoFijo = r.base ? 'Es un rol de base: su tipo no cambia' : r.cuentas ? 'Tiene cuentas activas: su tipo no cambia' : r.hijos ? 'Tiene roles hijos: su tipo no cambia' : null;
    const editable = P.editar;

    $('#detalle').innerHTML = `<div class="rol-cab">
        <div><h2>${esc(r.etiqueta)}</h2>
          <p class="rol-badges"><span class="badge ${r.externo ? 'warn' : 'info'}">${r.externo ? 'Externo' : 'Interno'}</span>${r.base ? '<span class="badge">De base</span>' : ''}${r.exige_dos_pasos ? '<span class="badge ok">Exige dos pasos</span>' : ''}${r.activo ? '' : '<span class="badge danger">Desactivado</span>'}</p></div>
        ${P.desactivar && !r.base ? `<div class="rol-acciones"><button class="btn ${r.activo ? 'danger' : ''}" type="button" id="estado-rol" ${bloqueo ? `disabled title="${esc(bloqueo)}"` : ''}>${r.activo ? 'Desactivar rol' : 'Activar rol'}</button></div>` : ''}
      </div>
      ${bloqueo && P.desactivar && !r.base ? `<p class="hint muted" id="por-que">${esc(bloqueo)}.</p>` : ''}
      <form class="rol-form" id="rol-datos" novalidate>
        <div class="form-error" role="alert" hidden></div>
        <div class="form-2">
          <div class="field"><label for="d-eti">Nombre</label><input class="input" id="d-eti" maxlength="40" required value="${esc(r.etiqueta)}" autocomplete="off" ${editable ? '' : 'disabled'}></div>
          <div class="field"><label for="d-pad">Hijo de</label>${admin
            ? '<input class="input" id="d-pad" value="Está arriba de todos (sin padre)" disabled>'
            : `<select class="input" id="d-pad" ${editable ? '' : 'disabled'}>${opcionesPadre(r, r.externo, r.padre)}</select>`}
            <span class="hint">${admin ? 'El Administrador nunca tiene rol padre.' : 'Opcional: define quién responde por quién. El hijo no hereda permisos.'}</span></div>
        </div>
        <div class="field"><label for="d-des">Descripción</label><textarea class="input" id="d-des" maxlength="200" rows="2" ${editable ? '' : 'disabled'}>${esc(r.descripcion || '')}</textarea></div>
        ${campoTipo(r.externo, editable ? { motivo: tipoFijo } : { fijo: true })}
        ${r.nombre === EXTERNO ? '' : `<div class="field"><label class="check"><input type="checkbox" id="d-2p" ${r.exige_dos_pasos ? 'checked' : ''} ${editable ? '' : 'disabled'}> Exige verificación en dos pasos</label>
          <span class="hint">Al entrar, además de la contraseña, pide un código del celular. Quien aún no la tenga la configura en su próximo ingreso.</span></div>`}
        <dl class="rol-datos"><div><dt>Nivel en la jerarquía</dt><dd>${r.nivel}${padre ? ` (bajo ${esc(padre.etiqueta)})` : ''}</dd></div>
          <div><dt>Cuentas activas</dt><dd>${r.nombre === EXTERNO ? 'No se asigna a cuentas' : r.cuentas}</dd></div>
          <div><dt>Identificador</dt><dd><code>${esc(r.nombre)}</code></dd></div></dl>
        ${editable ? '<div class="form-acciones"><button class="btn primary" type="submit" id="guardar-datos">Guardar datos</button><button class="btn" type="button" id="descartar-datos">Descartar</button></div>' : ''}
      </form>
      ${seccionPermisos(r)}`;

    $('#estado-rol')?.addEventListener('click', () => cambiarEstado(r));
    if (editable) enlazarDatos(r);
    $('#agregar-permisos')?.addEventListener('click', () => dialogoAgregar(r));
    $('#perm-tabla')?.addEventListener('click', e => {
      const b = e.target.closest('[data-quitar]'); if (b) return quitar(r, b.dataset.quitar);
      responderDesde(e);
    });
  }

  // Datos del rol: «Hijo de» se llena según el tipo elegido. | EN: Role data: «Hijo de» follows the chosen type.
  function enlazarDatos(r) {
    const f = $('#rol-datos'), err = f.querySelector('.form-error');
    const ctl = guardarSoloConCambios(f, { boton: $('#guardar-datos') });
    // «Descartar» sigue a «Guardar datos»: solo con cambios.
    // EN: «Descartar» follows «Guardar datos»: only with changes.
    const igualar = () => { $('#descartar-datos').disabled = $('#guardar-datos').disabled; };
    f.addEventListener('input', igualar); f.addEventListener('change', igualar); igualar();
    const tipo = () => f.querySelector('[name="r-tipo"]:checked')?.value === 'externo';
    f.addEventListener('change', e => {
      if (e.target.name !== 'r-tipo' || r.nombre === ADMIN) return;
      const sel = f.querySelector('#d-pad'), antes = sel.value;
      sel.innerHTML = opcionesPadre(r, tipo(), antes);
      ctl.revisar(); igualar();
    });
    f.addEventListener('input', () => { err.hidden = true; });
    $('#descartar-datos').addEventListener('click', () => { marcarPaginaGuardada(); pintarDetalle(); });
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const cuerpo = { etiqueta: f.querySelector('#d-eti').value.trim(), descripcion: f.querySelector('#d-des').value.trim(), externo: tipo() };
      if (r.nombre !== ADMIN) cuerpo.padre = f.querySelector('#d-pad').value || null;
      // Si el rol exige la verificación en dos pasos. | EN: Whether the role requires two-step verification.
      if (f.querySelector('#d-2p')) cuerpo.exige_dos_pasos = f.querySelector('#d-2p').checked;
      const antes = { etiqueta: r.etiqueta, descripcion: r.descripcion || '', externo: r.externo, padre: r.padre ?? null, exige_dos_pasos: !!r.exige_dos_pasos };
      for (const k of Object.keys(cuerpo)) if (cuerpo[k] === antes[k]) delete cuerpo[k];
      if (!Object.keys(cuerpo).length) return;
      const boton = $('#guardar-datos'); boton.disabled = true;
      try {
        await api(`/admin/roles/${encodeURIComponent(r.nombre)}`, { method: 'PATCH', body: cuerpo });
        marcarPaginaGuardada(); mostrarAviso('Datos del rol guardados'); await recargar();
      } catch (ex) { err.textContent = ex.message; err.hidden = false; ctl.revisar(); igualar(); }
    });
  }

  // Grilla con los permisos que tiene el rol y, aparte, los pedidos que esperan aprobación.
  // EN: Grid with the role's permissions and, below, requests awaiting approval.
  const pendientesDe = r => datos.solicitudes.filter(x => x.rol === r.nombre && x.estado === 'pendiente' && permiso(x.permiso));
  function seccionPermisos(r) {
    if (r.nombre === EXTERNO) return '<h3 class="perm-titulo">Permisos</h3><div class="notice">Externo solo agrupa a los roles externos: no se asigna a cuentas y no tiene permisos.</div>';
    if (r.nombre === ADMIN) return `<h3 class="perm-titulo">Permisos</h3><div class="notice">El Administrador siempre tiene todos los permisos (${datos.permisos.length}), también los que se creen después. No se le pueden quitar: es la cuenta principal del sistema.</div>`;
    const puedeCambiar = P.permisos && r.activo, propio = pideAprobacion(r, '');
    const filas = asignados(r).map(a => ({ ...a, p: permiso(a.permiso) })).sort((x, y) => x.p.orden - y.p.orden);
    const pedidos = pendientesDe(r).map(x => ({ ...x, p: permiso(x.permiso) }));
    const totales = new Set(filas.filter(f => f.p.total).map(f => f.p.grupo));
    const porAgregar = disponibles(r).length;
    const conAcciones = puedeCambiar || pedidos.some(x => x.mia || x.puedoAprobar);
    // Tabla compacta: pantalla, clase y fecha van debajo del nombre, así cabe en el panel sin desplazarse de lado.
    // EN: Compact table: screen, class and date go under the name, so it fits without horizontal scrolling.
    const datosDe = (p, fecha) => `<small class="muted perm-datos">${esc([p.pantalla, p.clase === 'plataforma' ? 'Plataforma' : 'Operación', fecha].join(' · '))}</small>`;
    const fila = ({ p, desde }) => `<tr data-permiso="${esc(p.codigo)}"${aplica(r.externo, p) ? '' : ' class="row-off"'}>
        <td><strong>${esc(p.descripcion)}</strong>
          ${p.total ? `<small class="muted perm-incluye">Incluye: ${esc(delGrupo(p.grupo).map(accion).join(', '))}</small>` : ''}
          ${!p.total && totales.has(p.grupo) ? '<small><span class="badge">Ya incluido en el control total</span></small>' : ''}
          ${aplica(r.externo, p) ? '' : `<small><span class="badge warn">No aplica a un rol ${r.externo ? 'externo' : 'interno'}</span></small>`}
          ${datosDe(p, `desde ${fechaDia(desde)}`)}</td>
        ${conAcciones ? `<td class="acts-col"><div class="acts">${puedeCambiar ? botonIcono('cerrar', 'Quitar', `data-quitar="${esc(p.codigo)}"`, `Quitar el permiso «${p.descripcion}» a ${r.etiqueta}`) : ''}</div></td>` : ''}</tr>`;
    const filaPedido = x => `<tr class="row-pend" data-pendiente="${x.id}">
        <td><strong>${esc(x.p.descripcion)}</strong><small><span class="badge warn">Pendiente de aprobación</span> ${x.mia ? 'Lo pediste tú' : `Lo pidió ${esc(x.pedidaPorNombre)}`}</small>
          ${datosDe(x.p, `pedido el ${fechaDia(x.pedida_en)}`)}</td>
        ${conAcciones ? `<td class="acts-col"><div class="acts">${botonesSolicitud(x)}</div></td>` : ''}</tr>`;
    return `<div class="perm-cab"><h3 class="perm-titulo">Permisos <span class="muted">(${filas.length})</span></h3>
        ${puedeCambiar ? `<button class="btn primary sm" type="button" id="agregar-permisos" ${porAgregar ? '' : 'disabled title="Ya tiene todos los permisos que aplican"'}>${propio ? 'Pedir permisos' : 'Agregar permisos'}</button>` : ''}</div>
      ${!r.activo ? '<div class="notice warn">El rol está desactivado: actívalo para cambiar sus permisos.</div>' : ''}
      ${puedeCambiar && propio ? '<div class="notice" id="aviso-propio">Es tu propio rol: lo que pidas queda como solicitud hasta que otra persona con «Aprobar permisos» lo apruebe.</div>' : ''}
      ${filas.length || pedidos.length ? `<div class="table-wrap"><table class="perm-tabla" id="perm-tabla"><thead><tr><th>Permiso</th>${conAcciones ? '<th class="acts-col"><span class="sr-only">Acciones</span></th>' : ''}</tr></thead>
        <tbody>${filas.map(fila).join('')}${pedidos.map(filaPedido).join('')}</tbody></table></div>`
        : `<div class="card empty"><h2>Sin permisos</h2><p>${puedeCambiar ? 'Usa «Agregar permisos» para darle acceso a las pantallas que necesita.' : 'Este rol aún no tiene permisos.'}</p></div>`}`;
  }
  // Botones de una solicitud pendiente: responderla (quien puede aprobar) o retirarla (quien la pidió).
  // EN: Buttons for a pending request: answer it (eligible approver) or withdraw it (requester).
  const botonesSolicitud = x => x.mia ? `<button class="btn sm" type="button" data-retirar="${x.id}">Retirar</button>`
    : x.puedoAprobar ? `<button class="btn primary sm" type="button" data-aprobar="${x.id}">Aprobar</button><button class="btn sm danger" type="button" data-rechazar="${x.id}">Rechazar</button>` : '';
  // Permisos que se le pueden agregar: los que aplican a su tipo, no tiene ni están pedidos.
  // EN: Grantable: applicable, not held and not already requested.
  const disponibles = r => {
    const ya = new Set([...asignados(r).map(a => a.permiso), ...pendientesDe(r).map(x => x.permiso)]);
    return datos.permisos.filter(p => aplica(r.externo, p) && !ya.has(p.codigo));
  };

  function dialogoAgregar(r) {
    const lista = disponibles(r), ya = efectivos(r), propio = pideAprobacion(r, '');
    const grupos = new Map();
    for (const p of lista) { if (!grupos.has(p.pantalla)) grupos.set(p.pantalla, []); grupos.get(p.pantalla).push(p); }
    const d = dialogo(`<h2 id="ap-t">${propio ? 'Pedir permisos para' : 'Agregar permisos a'} «${esc(r.etiqueta)}»</h2>
      <p class="muted" style="margin:.3rem 0 1rem">Marca los que necesita. «Control total» da todas las acciones de esa pantalla, también las que se agreguen después.</p>
      ${propio ? '<div class="notice warn" id="ap-propio">Es tu propio rol: nada se aplica todavía. Cada permiso queda como solicitud hasta que otra persona con «Aprobar permisos» lo apruebe.</div>' : ''}
      <form id="ap-form" novalidate>
        <div class="ap-lista">${[...grupos].map(([pantalla, ps]) => `<fieldset class="perm-grupo"><legend><span>${esc(pantalla)}</span></legend>
          ${ps.map(p => `<label class="perm-item${p.total ? ' perm-total-item' : ''}"><input type="checkbox" value="${esc(p.codigo)}" ${p.total ? `data-total="${esc(p.grupo)}"` : p.grupo ? `data-grupo="${esc(p.grupo)}"` : ''} ${ya.has(p.codigo) ? 'checked disabled' : ''}>
            <span>${esc(p.descripcion)}${p.total ? `<small class="muted">Incluye: ${esc(delGrupo(p.grupo).map(accion).join(', '))}</small>` : ''}${ya.has(p.codigo) ? '<small class="muted">Ya lo tiene por el control total</small>' : ''}${!propio && pideAprobacion(r, p.codigo) ? '<small class="muted">Pasa por aprobación: lo aprueba otra persona con este mismo permiso</small>' : ''}</span></label>`).join('')}</fieldset>`).join('')}</div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit" id="ap-ok" disabled>${propio ? 'Pedir' : 'Agregar'}</button></div>
      </form>`, { clase: 'wide' });
    d.setAttribute('aria-labelledby', 'ap-t');
    const f = d.querySelector('#ap-form'), ok = d.querySelector('#ap-ok'), verbo = propio ? 'Pedir' : 'Agregar';
    const marcados = () => [...f.querySelectorAll('input:checked:not(:disabled)')].map(c => c.value);
    f.addEventListener('change', e => {
      // Con el control total marcado, las acciones sueltas de esa pantalla sobran.
      // EN: With full control, single actions are redundant.
      if (e.target.dataset.total) f.querySelectorAll(`[data-grupo="${CSS.escape(e.target.dataset.total)}"]`).forEach(c => {
        if (ya.has(c.value)) return;
        c.disabled = e.target.checked; if (e.target.checked) c.checked = false;
      });
      const n = marcados().length;
      ok.disabled = !n; ok.textContent = n ? `${verbo} (${n})` : verbo;
    });
    d.querySelector('[data-cancel]').addEventListener('click', () => d.close(true));
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const otorgar = marcados(); if (!otorgar.length) return;
      ok.disabled = true; ok.textContent = propio ? 'Pidiendo…' : 'Agregando…';
      try {
        const x = await api('/admin/permisos', { method: 'PUT', body: { rol: r.nombre, otorgar } });
        d.close(true);
        const partes = [];
        if (x.otorgados.length) partes.push(`${plural(x.otorgados.length, 'permiso agregado', 'permisos agregados')}. Rige en el próximo ingreso de cada persona con este rol (máximo 10 minutos)`);
        if (x.solicitados.length) partes.push(`${plural(x.solicitados.length, 'permiso quedó', 'permisos quedaron')} como solicitud: se aplica cuando otra persona con «Aprobar permisos» lo apruebe`);
        if (x.yaPedidos.length) partes.push(plural(x.yaPedidos.length, 'ya estaba pedido', 'ya estaban pedidos'));
        mostrarAviso(`${partes.join('. ')}.`);
        await recargar();
      } catch (ex) { mostrarAviso(ex.message, 'error'); ok.disabled = false; ok.textContent = `${verbo} (${otorgar.length})`; }
    });
  }

  async function quitar(r, codigo) {
    const p = permiso(codigo);
    if (!(await confirmar(`«${r.etiqueta}» dejará de tener: ${p.descripcion}${p.total ? ` (incluye ${delGrupo(p.grupo).map(accion).join(', ')})` : ''}. No se borra: queda en el historial y se puede volver a agregar. Rige en el próximo ingreso de cada persona con este rol (máximo 10 minutos).`,
      { titulo: '¿Quitar el permiso?', aceptar: 'Quitar', peligro: true }))) return;
    try {
      await api('/admin/permisos', { method: 'PUT', body: { rol: r.nombre, quitar: [codigo] } });
      mostrarAviso('Permiso quitado'); await recargar();
    } catch (ex) { mostrarAviso(ex.message, 'error'); }
  }

  async function recargar() { datos = await api('/admin/permisos'); pintarArbol(); pintarDetalle(); contarSolicitudes(); if (pestana === 'general') pintarGeneral(); if (pestana === 'solicitudes') pintarSolicitudes(); }

  // ── Solicitudes: pendientes primero, luego las respondidas en los últimos 30 días ──
  // EN: ── Requests: pending first, then those answered in the last 30 days ──
  const ESTADO = { pendiente: ['warn', 'Pendiente'], aprobada: ['ok', 'Aprobada'], rechazada: ['danger', 'Rechazada'], retirada: ['', 'Retirada'] };
  function contarSolicitudes() {
    const n = datos.solicitudes.filter(x => x.puedoAprobar).length, b = $('#n-solicitudes');
    b.textContent = n; b.hidden = !n;
  }
  function pintarSolicitudes() {
    const pend = datos.solicitudes.filter(x => x.estado === 'pendiente'), resp = datos.solicitudes.filter(x => x.estado !== 'pendiente');
    const fila = x => {
      const p = permiso(x.permiso), [cl, txt] = ESTADO[x.estado];
      return `<tr data-solicitud="${x.id}"><td><strong>${esc(p?.descripcion || x.permisoNombre)}</strong><small class="muted">${esc(p?.pantalla || '')}</small></td>
        <td><a href="#/roles?rol=${esc(x.rol)}" data-ir="${esc(x.rol)}">${esc(x.rolNombre)}</a></td>
        <td>${x.mia ? 'Tú' : esc(x.pedidaPorNombre)}<small class="muted">${esc(fechaDia(x.pedida_en))}</small></td>
        <td><span class="badge ${cl}">${txt}</span>${x.estado !== 'pendiente' && x.estado !== 'retirada' ? `<small class="muted">${esc(x.respondidaPorNombre || '')} · ${esc(fechaDia(x.respondida_en))}</small>` : ''}${x.motivo ? `<small class="muted">Motivo: ${esc(x.motivo)}</small>` : ''}</td>
        ${x.estado === 'pendiente' ? `<td class="acts-col"><div class="acts">${botonesSolicitud(x)}</div></td>` : '<td></td>'}</tr>`;
    };
    const tabla = (lista, vacio) => lista.length ? `<div class="table-wrap"><table class="perm-tabla"><thead><tr><th>Permiso</th><th>Rol</th><th>Lo pidió</th><th>Estado</th><th class="acts-col"><span class="sr-only">Acciones</span></th></tr></thead>
      <tbody>${lista.map(fila).join('')}</tbody></table></div>` : `<p class="muted">${vacio}</p>`;
    $('#panel-solicitudes').innerHTML = `<p class="muted" style="margin-bottom:1rem">Lo que alguien pide para su propio rol, o «Aprobar permisos» para cualquier rol, espera aquí a que otra persona lo apruebe.
        Responde quien tiene «Aprobar permisos» desde hace al menos ${datos.diasParaAprobar} días sin cambiar de rol (si nadie cumple, quien lo tiene hace más tiempo); nunca quien lo pidió.</p>
      <h3 class="perm-titulo">Pendientes <span class="muted">(${pend.length})</span></h3>${tabla(pend, 'No hay solicitudes pendientes.')}
      <h3 class="perm-titulo" style="margin-top:1.5rem">Respondidas en los últimos 30 días</h3>${tabla(resp, 'Ninguna en los últimos 30 días.')}`;
  }
  $('#panel-solicitudes').addEventListener('click', e => {
    const a = e.target.closest('[data-ir]');
    if (a) { e.preventDefault(); if (!filtro.coincide(rolDe(a.dataset.ir)?.activo)) filtro.poner('todos'); ponerPestana('roles'); elegir(a.dataset.ir); return; }
    responderDesde(e);
  });
  // Aprobar, rechazar (con motivo opcional) o retirar. | EN: Approve, reject (optional reason) or withdraw.
  async function responderDesde(e) {
    const b = e.target.closest('[data-aprobar],[data-rechazar],[data-retirar]'); if (!b) return;
    const accion = b.dataset.aprobar ? 'aprobar' : b.dataset.rechazar ? 'rechazar' : 'retirar';
    const x = datos.solicitudes.find(s => String(s.id) === (b.dataset.aprobar || b.dataset.rechazar || b.dataset.retirar)); if (!x) return;
    const que = `«${x.permisoNombre}» para el rol «${x.rolNombre}»`;
    let cuerpo = {};
    if (accion === 'aprobar' && !(await confirmar(`El rol tendrá ${que}. Rige en el próximo ingreso de cada persona con ese rol (máximo 10 minutos).`, { titulo: '¿Aprobar la solicitud?', aceptar: 'Aprobar' }))) return;
    if (accion === 'retirar' && !(await confirmar(`Se retira tu solicitud de ${que}. Queda en el historial.`, { titulo: '¿Retirar la solicitud?', aceptar: 'Retirar' }))) return;
    if (accion === 'rechazar') {
      const motivo = await pedirMotivo(que); if (motivo === null) return;
      cuerpo = { motivo };
    }
    b.disabled = true;
    try {
      await api(`/admin/solicitudes/${x.id}/${accion}`, { method: 'POST', body: cuerpo });
      mostrarAviso(accion === 'aprobar' ? 'Solicitud aprobada: el rol ya tiene el permiso' : accion === 'rechazar' ? 'Solicitud rechazada' : 'Solicitud retirada');
      await recargar();
    } catch (ex) { mostrarAviso(ex.message, 'error'); b.disabled = false; }
  }
  // Motivo del rechazo (opcional); null si se cancela. | EN: Rejection reason (optional); null if cancelled.
  function pedirMotivo(que) {
    return new Promise(listo => {
      const d = dialogo(`<h2 id="rz-t">¿Rechazar la solicitud?</h2>
        <form id="rz-form" class="form-grid" novalidate>
          <p class="muted">${esc(que)} no se aplica. Queda en el historial y se avisa a quien la pidió.</p>
          <div class="field"><label for="rz-mot">Motivo <span class="muted">(opcional)</span></label><textarea class="input" id="rz-mot" maxlength="300" rows="3"></textarea></div>
          <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn danger-solid" type="submit" id="rz-ok">Rechazar</button></div>
        </form>`);
      d.setAttribute('aria-labelledby', 'rz-t');
      let valor = null;
      d.querySelector('[data-cancel]').addEventListener('click', () => d.close());
      d.querySelector('#rz-form').addEventListener('submit', e => { e.preventDefault(); valor = d.querySelector('#rz-mot').value.trim(); d.close(); });
      d.addEventListener('close', () => listo(valor), { once: true });
      d.querySelector('#rz-mot').focus();
    });
  }

  async function cambiarEstado(r) {
    if (!(await salirDePagina())) return;
    if (r.activo && !(await confirmar(`«${r.etiqueta}» no se podrá asignar a cuentas nuevas. No se borra: se puede volver a activar.`,
      { titulo: '¿Desactivar el rol?', aceptar: 'Desactivar', peligro: true }))) return;
    try {
      await api(`/admin/roles/${encodeURIComponent(r.nombre)}`, { method: 'PATCH', body: { activo: !r.activo } });
      mostrarAviso(r.activo ? 'Rol desactivado' : 'Rol activado');
      // Si el filtro ya no lo muestra, pasa a «Todos» para no perderlo de vista.
      // EN: If the filter no longer shows it, switch to «Todos» so it stays in view.
      if (!filtro.coincide(!r.activo)) filtro.poner('todos');
      await recargar();
    } catch (ex) { mostrarAviso(ex.message, 'error'); }
  }

  // Nuevo rol: nace sin padre y sin permisos, salvo que se elija otra cosa aquí.
  // EN: New role: no parent and no permissions unless chosen here.
  function dialogoNuevo() {
    const d = dialogo(`<h2 id="rn-t">Nuevo rol</h2>
      <form id="rol-form" class="form-grid" novalidate>
        <div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="r-eti">Nombre</label><input class="input" id="r-eti" maxlength="40" required autocomplete="off">
          <span class="hint">Entre 2 y 40 caracteres; no se repite con otro rol.</span></div>
        <div class="field"><label for="r-des">Descripción</label><textarea class="input" id="r-des" maxlength="200" rows="2"></textarea></div>
        ${campoTipo(false)}
        <div class="field"><label for="r-pad">Hijo de</label><select class="input" id="r-pad">${opcionesPadre(null, false, '')}</select>
          <span class="hint">Opcional. Sin padre, el rol queda suelto, al mismo nivel que los demás; lo puedes cambiar después.</span></div>
        <p class="hint muted">Nace sin permisos: después de crearlo, agrégale los que necesita.</p>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">Crear rol</button></div>
      </form>`);
    d.setAttribute('aria-labelledby', 'rn-t');
    const f = d.querySelector('#rol-form'), externo = () => f.querySelector('[name="r-tipo"]:checked').value === 'externo';
    f.addEventListener('change', e => { if (e.target.name === 'r-tipo') f.querySelector('#r-pad').innerHTML = opcionesPadre(null, externo(), ''); });
    d.querySelector('[data-cancel]').addEventListener('click', () => d.close());
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const err = f.querySelector('.form-error'), boton = f.querySelector('[type=submit]');
      const cuerpo = { etiqueta: f.querySelector('#r-eti').value.trim(), descripcion: f.querySelector('#r-des').value.trim(), externo: externo(), padre: f.querySelector('#r-pad').value || null };
      boton.disabled = true;
      try {
        const x = await api('/admin/roles', { method: 'POST', body: cuerpo });
        d.close(true);
        mostrarAviso(`Rol «${x.etiqueta}» creado. Ahora agrégale sus permisos.`);
        if (!filtro.coincide(true)) filtro.poner('activos');
        datos = await api('/admin/permisos'); elegir(x.nombre);
      } catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
    });
    f.querySelector('#r-eti').focus();
  }
  $('#nuevo-rol')?.addEventListener('click', async () => { if (await salirDePagina()) { pintarDetalle(); dialogoNuevo(); } });

  // ── Vista general: matriz de solo lectura con lo que cada rol tiene de verdad ──
  // EN: ── Overview: read-only effective matrix ──
  function pintarGeneral() {
    const roles = datos.roles.filter(r => r.activo && r.nombre !== EXTERNO);
    const efec = new Map(roles.map(r => [r.nombre, efectivos(r)]));
    const directo = new Map(roles.map(r => [r.nombre, new Set(asignados(r).map(a => a.permiso))]));
    const celda = (r, p) => r.nombre !== ADMIN && !aplica(r.externo, p) ? '<td class="chk na"><small class="nunca">No aplica</small></td>'
      : efec.get(r.nombre).has(p.codigo) ? `<td class="chk si"><span aria-label="Sí"${r.nombre !== ADMIN && !directo.get(r.nombre).has(p.codigo) ? ' title="Por el control total de la pantalla"' : ''}>✓</span></td>`
      : '<td class="chk no"><span aria-label="No">—</span></td>';
    const porPantalla = new Map();
    for (const p of datos.permisos) { if (!porPantalla.has(p.pantalla)) porPantalla.set(p.pantalla, []); porPantalla.get(p.pantalla).push(p); }
    $('#panel-general').innerHTML = `<p class="muted" style="margin-bottom:1rem">Todos los roles activos lado a lado, con lo que cada uno tiene de verdad (también lo que le da un control total). Para cambiar algo, elige el rol en la pestaña «Roles».</p>
      <div class="table-wrap"><table class="matrix matrix-ro"><thead><tr><th>Permiso</th>${roles.map(r => `<th><a href="#/roles?rol=${esc(r.nombre)}" data-ir="${esc(r.nombre)}">${esc(r.etiqueta)}</a><small>${r.externo ? 'Externo' : 'Interno'}</small></th>`).join('')}</tr></thead>
      <tbody>${[...porPantalla].map(([pantalla, lista]) => `<tr class="matrix-grupo"><th colspan="${roles.length + 1}" scope="colgroup">${esc(pantalla)}</th></tr>
        ${lista.map(p => `<tr><td><strong>${esc(p.descripcion)}</strong><small><code>${esc(p.codigo)}</code></small></td>${roles.map(r => celda(r, p)).join('')}</tr>`).join('')}`).join('')}</tbody></table></div>`;
  }
  $('#panel-general').addEventListener('click', e => {
    const a = e.target.closest('[data-ir]'); if (!a) return;
    e.preventDefault();
    if (!filtro.coincide(rolDe(a.dataset.ir)?.activo)) filtro.poner('todos');
    ponerPestana('roles'); elegir(a.dataset.ir);
  });

  // ── Pestañas ── | EN: ── Tabs ──
  function ponerPestana(t) {
    pestana = t;
    root.querySelectorAll('.param-tab').forEach(b => { const si = b.dataset.tab === t; b.setAttribute('aria-selected', String(si)); b.tabIndex = si ? 0 : -1; });
    $('#panel-roles').hidden = t !== 'roles'; $('#panel-general').hidden = t !== 'general'; $('#panel-solicitudes').hidden = t !== 'solicitudes';
    if (t === 'general') pintarGeneral();
    if (t === 'solicitudes') pintarSolicitudes();
  }
  root.querySelector('.param-tabs').addEventListener('click', async e => {
    const b = e.target.closest('[data-tab]'); if (!b || b.dataset.tab === pestana) return;
    if (!(await salirDePagina())) return;
    pintarDetalle(); ponerPestana(b.dataset.tab);
  });
  root.querySelector('.param-tabs').addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const orden = ['roles', 'general', 'solicitudes'], i = orden.indexOf(pestana);
    const otra = orden[(i + (e.key === 'ArrowRight' ? 1 : orden.length - 1)) % orden.length]; ponerPestana(otra); root.querySelector(`#tab-${otra}`).focus();
  });

  // El rol pedido en la dirección: si el filtro lo oculta, se muestran todos.
  // EN: The role in the URL: if the filter hides it, show all.
  if (!rolDe(elegido)) elegido = ADMIN;
  if (!filtro.coincide(rolDe(elegido).activo)) filtro.poner('todos');
  pintarArbol(); pintarDetalle(); contarSolicitudes(); ponerPestana(pestana);
}
