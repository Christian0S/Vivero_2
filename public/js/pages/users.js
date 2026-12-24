import { api } from '../api.js';
import { filtroEstado } from '../filters.js';
import { esc, icon, dialogo, mostrarAviso, confirmar, norm, conPausa, avatar, fechaHora, formatoTel, copiar, botonIcono, urlWhatsapp, guardarSoloConCambios, avisoDuplicados, plural } from '../ui.js';
import { seccionDocumentos } from '../documents.js';
import { dialogoPersonal } from '../staff.js';
import { abrirSolicitudes, pendientes } from '../account-requests.js';
export const titulo = 'Usuarios';
const hora = s => new Date(s).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
const TIPOS_DOC = ['Cédula', 'Cédula de extranjería', 'NIT', 'Pasaporte', 'Otro'];

export async function mostrar(root, { usuario, parametros, vivo }) {
  // Un permiso por acción: cada botón se muestra solo con el suyo.
  // EN: One permission per action: each button needs its own.
  const puede = p => usuario.permisos.includes(p);
  const crear = puede('usuarios.crear'), editar = puede('usuarios.editar'), desactivar = puede('usuarios.desactivar'), seguridad = puede('usuarios.seguridad'), reiniciar2fa = puede('usuarios.reiniciar_2fa');
  // Quien solo desbloquea (p. ej. el gerente) ve la lista y el botón de desbloquear. | EN: Unlock-only access.
  const ver = puede('usuarios.ver'), desbloquear = seguridad || puede('usuarios.desbloquear');
  const [matriz, inicial, info, empresasIni] = await Promise.all([api('/admin/permisos').catch(() => ({ roles: [] })), api('/admin/usuarios'), api('/catalogo/info').catch(() => ({})),
    crear || editar ? api('/admin/usuarios/empresas').catch(() => []) : []]);
  // Empresas proveedoras: la cuenta de un proveedor es de la empresa.
  // EN: Supplier companies: a supplier account belongs to the company.
  let empresas = empresasIni;
  if (!vivo()) return;
  // Nombre de la empresa desde Parámetros (no escrito en el código). | EN: Company name from Settings (not hardcoded).
  const empresa = info.nombre || '';
  // Roles desde identidad (nombre visible y tipo), ya en el orden de la cadena: internos y luego externos.
  // EN: Roles from identity (visible name and type), already in chain order: internal, then external.
  const rolPor = new Map(matriz.roles.map(r => [r.nombre, r]));
  const nombreRol = n => rolPor.get(n)?.etiqueta || n, esExterno = n => !!rolPor.get(n)?.externo;
  let lista = inicial;
  // Se ofrecen los roles activos (Externo solo agrupa); el actual se muestra aunque esté desactivado.
  // EN: Active roles are offered (Externo only groups); the current one shows even if deactivated.
  const opcionesRol = sel => ['Internos', 'Externos'].map((g, i) => {
    const op = matriz.roles.filter(r => r.externo === !!i && r.nombre !== 'externo' && (r.activo || r.nombre === sel));
    return op.length ? `<optgroup label="${g}">${op.map(r => `<option value="${esc(r.nombre)}" ${r.nombre === sel ? 'selected' : ''}>${esc(r.etiqueta)}${r.activo ? '' : ' (desactivado)'}</option>`).join('')}</optgroup>` : '';
  }).join('');
  const opcionesDoc = sel => `<option value="">Sin especificar</option>${TIPOS_DOC.map(t => `<option ${t === sel ? 'selected' : ''}>${t}</option>`).join('')}`;

  root.innerHTML = `<div class="page-head"><div><h1>Usuarios</h1><p id="count"></p></div>${crear ? '<div class="acts-fila"><button class="btn" id="solicitudes" type="button">Solicitudes <span class="cuentas-n" id="sol-n" hidden></span></button><button class="btn primary" id="nuevo" type="button">Nuevo usuario</button></div>' : ''}</div>
    <div class="toolbar"><input class="input" id="q" type="search" placeholder="Buscar por nombre, cargo, empresa, correo o teléfono…" aria-label="Buscar usuarios">
      <div id="estados"></div></div>
    <div class="card"><div class="table-wrap"><table><thead><tr><th class="acts-col"><span class="sr-only">Acciones</span></th><th>Usuario</th><th>Rol</th><th>Estado</th><th>Preguntas</th><th>Dos pasos</th><th>Último acceso</th></tr></thead><tbody id="rows"></tbody></table></div></div>`;
  const cuerpoTabla = root.querySelector('#rows'), q = root.querySelector('#q'), contador = root.querySelector('#count');
  // Las cuentas no se borran (queda la traza): se desactivan. Por defecto se ven las activas.
  // Estado como lista desplegable (Activas / Inactivas / Todas), igual que en las demás pantallas.
  const fEstado = filtroEstado(root.querySelector('#estados'), { pantalla: 'usuarios', femenino: true, alCambiar: () => dibujar() });

  // Acciones de UNA cuenta (íconos a la izquierda): se usan en la lista y en «Cuentas de la empresa».
  // EN: Actions for ONE account (icons on the left): used in the list and in «Cuentas de la empresa».
  const accionesCuenta = u => `${editar ? botonIcono('edit', 'Editar', 'data-acc="editar"', `Editar a ${u.nombreCorto}`) : ''}${
    seguridad ? botonIcono('key', 'Restablecer clave', 'data-acc="reset"', `Restablecer la clave de ${u.nombreCorto}`) : ''}${seguridad && u.preguntasCompletas ? botonIcono('shield', 'Reiniciar preguntas', 'data-acc="preguntas"', `Reiniciar las preguntas de seguridad de ${u.nombreCorto}`) : ''}${reiniciar2fa && u.dosPasos === 'activa' && u.id !== usuario.id ? botonIcono('movil', 'Reiniciar dos pasos', 'data-acc="dos-pasos"', `Reiniciar la verificación en dos pasos de ${u.nombreCorto}`) : ''}${u.externo || !ver ? '' : botonIcono('file', 'Documentos', 'data-acc="docs"', `Documentos de ${u.nombreCorto}`)}${u.empresa?.tipo === 'contacto' && editar ? botonIcono('users', 'Cambiar personal', 'data-acc="contacto"', `Cambiar el personal de ${u.empresa.nombre}`) : ''}${(u.bloqueadaHasta || u.recuperacionBloqueada) && desbloquear ? botonIcono('unlock', 'Desbloquear', 'data-acc="desbloquear"', `Desbloquear la cuenta de ${u.nombreCorto}`) : ''}${u.id === usuario.id || !desactivar ? ''
    : u.activo ? botonIcono('eyeOff', 'Desactivar', 'data-acc="estado" data-peligro', `Desactivar la cuenta de ${u.nombreCorto}`)
    : botonIcono('eye', 'Activar', 'data-acc="estado"', `Activar la cuenta de ${u.nombreCorto}`)}`;
  const estadoCuenta = u => `<span class="badge ${u.activo ? 'ok' : 'danger'}">${u.activo ? 'Activo' : 'Inactivo'}</span> ${u.debeCambiarClave ? '<span class="badge warn">Clave pendiente</span>' : ''}${u.bloqueadaHasta ? ` <span class="badge danger" title="Demasiados intentos fallidos al entrar">Bloqueada hasta las ${esc(hora(u.bloqueadaHasta))}</span>` : ''}${u.recuperacionBloqueada ? ' <span class="badge danger" title="5 intentos fallidos de recuperar la contraseña: se desbloquea aquí">Recuperación bloqueada</span>' : ''}`;
  // Si ya respondió sus 5 preguntas de seguridad. | EN: Whether the 5 security questions are answered.
  const preguntasCuenta = u => (u.preguntasCompletas ? '<span class="badge ok">Completas</span>'
    : '<span class="badge warn" title="Las responderá en su próximo ingreso">Pendientes</span>');
  // Verificación en dos pasos: activa, pendiente (su rol la exige y aún no la configura) o no.
  // EN: Two-step verification: active, pending (required, not set up) or none.
  const dosPasosCuenta = u => (u.dosPasos === 'activa' ? '<span class="badge ok">Activa</span>'
    : u.dosPasos === 'pendiente' ? '<span class="badge warn" title="Su rol la exige: la configurará en su próximo ingreso">Pendiente</span>'
    : '<span class="badge" title="Opcional para su rol">No</span>');
  const PAPEL = { titular: 'Titular', contacto: 'Personal' };
  const nombreDe = u => esc(`${u.nombre} ${u.apellidos}`.trim());

  // Las cuentas de una empresa proveedora (Titular y Personal) van en UNA fila, la de la empresa; sus cuentas se ven y
  // se manejan en «Cuentas de la empresa». Las demás cuentas, una por fila.
  function filas() {
    const salida = [], grupos = new Map();
    for (const u of lista) {
      if (!u.empresa) { salida.push({ u }); continue; }
      let g = grupos.get(u.empresa.id);
      if (!g) { g = { empresa: { id: u.empresa.id, nombre: u.empresa.nombre }, cuentas: [] }; grupos.set(u.empresa.id, g); salida.push(g); }
      g.cuentas.push(u);
    }
    for (const g of grupos.values()) {
      g.cuentas.sort((a, b) => (a.empresa.tipo === 'titular' ? -1 : 1) - (b.empresa.tipo === 'titular' ? -1 : 1));
      g.titular = g.cuentas.find(c => c.empresa.tipo === 'titular'); g.personal = g.cuentas.find(c => c.empresa.tipo === 'contacto');
    }
    return salida;
  }
  const pasaEstado = u => fEstado.coincide(u.activo);
  // Teléfono que también tiene otra persona o un proveedor (de otra empresa): solo es un aviso.
  // EN: Phone also held by someone else or by a supplier (of another company): just a warning.
  const repetido = u => (u.telefonoRepetido ? ' <span class="badge warn" title="Otro usuario o un proveedor de otra empresa tiene el mismo número. Revisa que no sea un duplicado.">Teléfono repetido</span>' : '');
  const texto = u => `${u.nombre} ${u.apellidos} ${u.email} ${u.cargo} ${u.telefono} ${u.empresa?.nombre ?? ''}`;

  function dibujar() {
    const t = norm(q.value);
    const ver = filas().filter(f => f.u ? pasaEstado(f.u) && (!t || norm(texto(f.u)).includes(t))
      : f.cuentas.some(pasaEstado) && (!t || f.cuentas.some(c => norm(texto(c)).includes(t))));
    const inactivas = lista.filter(u => !u.activo).length, empresasVistas = ver.filter(f => f.empresa).length;
    contador.textContent = `${lista.length} cuentas${inactivas ? ` · ${plural(inactivas, 'inactiva', 'inactivas')}` : ''}${empresasVistas ? ` · las de cada empresa proveedora van en una sola fila` : ''}`;
    fEstado.contar(inactivas);
    cuerpoTabla.innerHTML = ver.map(f => f.u ? `<tr data-id="${esc(f.u.id)}"><td class="acts-col"><div class="acts">${accionesCuenta(f.u)}</div></td>
      <td><div class="prod">${avatar(f.u.nombreCorto, f.u.fotoUrl)}<div><strong>${nombreDe(f.u)}</strong><small>${esc(f.u.email)}</small>
        <small>${[f.u.cargo, f.u.telefono ? formatoTel(f.u.telefono) : ''].filter(Boolean).map(esc).join(' · ') || '<span class="muted">Sin cargo ni teléfono</span>'}${repetido(f.u)}</small></div></div></td>
      <td><span class="badge info">${esc(f.u.rolNombre || nombreRol(f.u.rol))}</span>${f.u.externo && !f.u.empresa ? ' <span class="badge warn" title="Edítala y elige su empresa proveedora">Sin empresa</span>' : ''}</td>
      <td>${estadoCuenta(f.u)}</td><td data-et="Preguntas">${preguntasCuenta(f.u)}</td><td data-et="Dos pasos">${dosPasosCuenta(f.u)}</td><td>${esc(fechaHora(f.u.ultimoAcceso))}</td></tr>`
      : filaEmpresa(f)).join('')
      || `<tr><td colspan="7" class="empty">${fEstado.valor() === 'inactivos' && !t ? 'No hay cuentas inactivas.' : 'Sin resultados.'}</td></tr>`;
    if (abierta?.d.open) pintarEmpresa();
  }
  function filaEmpresa(g) {
    const n = g.cuentas.length, inact = g.cuentas.filter(c => !c.activo).length, ultimo = g.cuentas.map(c => c.ultimoAcceso).filter(Boolean).sort().pop();
    const linea = (c, papel) => c ? `<small>${papel}: ${nombreDe(c)}${c.activo ? '' : ' <span class="badge danger">Inactiva</span>'}</small>` : `<small><span class="badge warn">Sin ${papel.toLowerCase()}</span></small>`;
    return `<tr data-empresa="${g.empresa.id}"><td class="acts-col"><div class="acts"><button class="btn sm btn-cuentas" type="button" data-acc="empresa" aria-label="Ver y manejar las cuentas de ${esc(g.empresa.nombre)} (titular y personal)">${icon('users')}<span>Cuentas</span><span class="cuentas-n">${n}</span></button>${!g.personal && editar ? botonIcono('userPlus', 'Agregar personal', `data-acc="personal" data-empresa-id="${g.empresa.id}"`, `Agregar el personal de ${g.empresa.nombre}`) : ''}</div></td>
      <td><div class="prod">${avatar(g.empresa.nombre, g.cuentas.find(c => c.fotoUrl)?.fotoUrl)}<div><strong>${esc(g.empresa.nombre)}</strong>
        ${linea(g.titular, 'Titular')}${linea(g.personal, 'Personal')}</div></div></td>
      <td><span class="badge info">Proveedor</span></td>
      <td><span class="badge ${inact === n ? 'danger' : 'ok'}">${inact === n ? 'Inactivas' : inact ? plural(n - inact, 'activa', 'activas') : 'Activas'}</span>${g.cuentas.some(c => c.debeCambiarClave) ? ' <span class="badge warn">Clave pendiente</span>' : ''}${g.cuentas.some(c => c.bloqueadaHasta) ? ' <span class="badge danger">Bloqueada</span>' : ''}${g.cuentas.some(c => c.recuperacionBloqueada) ? ' <span class="badge danger">Recuperación bloqueada</span>' : ''}</td>
      <td>${g.cuentas.every(c => c.preguntasCompletas) ? '<span class="badge ok">Completas</span>' : '<span class="badge warn">Pendientes</span>'}</td>
      <td>${dosPasosCuenta({ dosPasos: g.cuentas.some(c => c.dosPasos === 'pendiente') ? 'pendiente' : g.cuentas.every(c => c.dosPasos === 'activa') ? 'activa' : 'no' })}</td>
      <td>${esc(fechaHora(ultimo))}</td></tr>`;
  }

  // «Cuentas de la empresa»: cada cuenta con su papel y acciones; se repinta al recargar la lista.
  // EN: «Cuentas de la empresa»: each account with its role and actions; repaints when the list reloads.
  let abierta = null;
  function pintarEmpresa() {
    const g = filas().find(f => f.empresa?.id === abierta.id);
    const cuerpo = abierta.d.querySelector('#cuentas-empresa');
    if (!g) { cuerpo.innerHTML = '<p class="muted">Esta empresa ya no tiene cuentas vinculadas.</p>'; return; }
    cuerpo.innerHTML = `${!g.personal ? `<div class="notice warn" style="display:flex;gap:1rem;align-items:center;justify-content:space-between;margin-bottom:.8rem">Esta empresa aún no tiene personal (la persona encargada de revisar el sistema).
        ${editar ? `<button class="btn sm primary nowrap" type="button" data-acc="personal" data-empresa-id="${g.empresa.id}">Agregar personal</button>` : ''}</div>` : ''}
      <div class="table-wrap"><table><thead><tr><th class="acts-col"><span class="sr-only">Acciones</span></th><th>Persona</th><th>Estado</th></tr></thead><tbody>
      ${g.cuentas.map(c => `<tr data-id="${esc(c.id)}"><td class="acts-col"><div class="acts">${accionesCuenta(c)}</div></td>
        <td><strong>${nombreDe(c)}</strong> <span class="badge info">${PAPEL[c.empresa.tipo]}</span><small class="muted" style="display:block">${esc(c.email)}${c.telefono ? ` · ${esc(formatoTel(c.telefono))}` : ''}${repetido(c)}</small></td><td>${estadoCuenta(c)} ${preguntasCuenta(c)}<small class="muted" style="display:block;margin-top:.2rem">Último acceso: ${esc(fechaHora(c.ultimoAcceso))}</small></td></tr>`).join('')}</tbody></table></div>`;
  }
  function abrirEmpresa(id) {
    const g = filas().find(f => f.empresa?.id === id); if (!g) return;
    const d = dialogo(`<h2>Cuentas de ${esc(g.empresa.nombre)}</h2>
      <p class="muted" style="margin:.4rem 0 1rem">El <b>titular</b> es la persona responsable (dueño o representante); el <b>personal</b>, la persona encargada de revisar el sistema por parte de la empresa.</p>
      <div id="cuentas-empresa"></div><div class="dlg-actions"><button class="btn primary" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide' });
    abierta = { d, id };
    d.addEventListener('close', () => { if (abierta?.d === d) abierta = null; });
    d.querySelector('[data-cerrar]').onclick = () => d.close();
    d.querySelector('#cuentas-empresa').addEventListener('click', accion);
    pintarEmpresa();
  }
  const recargar = async () => { [lista, empresas] = await Promise.all([api('/admin/usuarios'), api('/admin/usuarios/empresas').catch(() => empresas)]); dibujar(); };

  // La clave temporal le llega a la persona por CORREO automáticamente (si el correo está configurado). El
  // administrador también la ve, por si hace falta entregarla rápido, y puede mandarla por WhatsApp con el mensaje ya
  // escrito.
  const ESTADO_CORREO = {
    enviado: ['ok', 'Se envió por correo a la persona.'],
    no_configurado: ['warn', 'El correo de avisos no está configurado: entrégala tú (por ejemplo por WhatsApp).'],
    fallo: ['danger', 'No se pudo enviar el correo: entrégala tú (por ejemplo por WhatsApp).'],
  };
  function mostrarClave(titulo, email, clave, estadoCorreo, telefono) {
    const [cls, txt] = ESTADO_CORREO[estadoCorreo] || ESTADO_CORREO.no_configurado;
    // Mensaje de WhatsApp con el contenido del correo (negritas y monoespacio con formato de WhatsApp).
    // EN: WhatsApp message with the email content (bold and monospace in WhatsApp format).
    const cuenta = lista.find(x => x.email === email), nueva = titulo === 'Usuario creado', persona = cuenta?.nombre?.split(' ')[0];
    const quien = empresa ? `*${empresa}*` : 'El administrador';
    const mensaje = [`Hola${persona ? ` ${persona}` : ''} 👋`, '',
      /^Personal /.test(titulo) ? `${quien} te dio acceso al sistema de gestión como personal de ${cuenta?.empresa?.nombre ?? 'tu empresa'}.`
        : nueva ? `${quien} creó tu cuenta en el sistema de gestión.` : `${quien} restableció tu contraseña del sistema de gestión.`, '',
      '🔐 *Tus datos para entrar*', `• Correo: ${email}`, `• Clave temporal: \`\`\`${clave}\`\`\``, '',
      `👉 Entra aquí: ${location.origin}/login.html`, '',
      '*Qué sigue*', '1. Entra con tu correo y la clave temporal.', '2. El sistema te pedirá crear una contraseña nueva, solo tuya.',
      '3. Desde ese momento la clave temporal deja de servir.', '',
      '⚠️ No compartas esta clave con nadie. Si no esperabas este mensaje, avísale al administrador.'].join('\n');
    const d = dialogo(`<h2>${esc(titulo)}</h2>
      <p class="muted" style="margin:.4rem 0 1rem">Cuenta: <b>${esc(email)}</b></p>
      <div class="code-box"><code>${esc(clave)}</code><button class="btn sm" id="copiar" type="button">Copiar</button></div>
      <p class="badge ${cls}" style="margin-top:.8rem;display:inline-block">${esc(txt)}</p>
      <p class="notice" style="margin-top:.8rem"><b>Solo se muestra esta vez</b>. La persona deberá cambiarla al ingresar.</p>
      <div class="dlg-actions">${telefono ? `<a class="btn" href="${esc(urlWhatsapp(telefono, mensaje))}" target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>` : '<span class="muted" style="margin-right:auto;font-size:.85rem">Sin teléfono registrado para WhatsApp</span>'}
        <button class="btn primary" id="listo" type="button">Listo</button></div>`);
    d.querySelector('#listo').onclick = () => d.close();
    d.querySelector('#copiar').onclick = async e => { if (await copiar(clave, 'Clave temporal copiada')) e.target.textContent = 'Copiada ✓'; };
  }
  // Un solo formulario para crear y para editar: datos personales + cuenta
  // EN: One form to create and edit: personal data + account
  function formulario(titulo, u, onOk) {
    const nuevo = !u, propio = u?.id === usuario.id, v = k => esc(u?.[k] ?? '');
    const d = dialogo(`<h2>${esc(titulo)}</h2>
      <form class="form-grid" novalidate style="margin-top:1rem">
        <div class="form-error" role="alert" hidden></div>
        <p class="form-section" id="u-sec-persona">Datos personales</p>
        <p class="muted" id="u-nota-empresa" style="font-size:.85rem;margin-top:-.4rem" hidden>Es la cuenta de una empresa proveedora: aquí van los datos del personal (la persona encargada de revisar el sistema por parte de la empresa). Si cambia la persona, usa «Cambiar personal».</p>
        <div class="form-2">
          <div class="field"><label for="u-nom">Nombre</label><input class="input" id="u-nom" maxlength="80" value="${v('nombre')}" required></div>
          <div class="field"><label for="u-ape">Apellidos</label><input class="input" id="u-ape" maxlength="80" value="${v('apellidos')}" required></div>
          <div class="field"><label for="u-tdoc">Tipo de documento</label><select class="input" id="u-tdoc">${opcionesDoc(u?.tipoDoc)}</select></div>
          <div class="field"><label for="u-ndoc">Número de documento</label><input class="input" id="u-ndoc" maxlength="30" value="${v('numeroDoc')}"></div>
        </div>
        <p class="form-section">Contacto</p>
        <div class="form-2">
          <div class="field"><label for="u-tel">Teléfono</label><input class="input" id="u-tel" type="tel" maxlength="18" value="${esc(formatoTel(u?.telefono))}" placeholder="+57 300 123 4567"></div>
          <div class="field"><label for="u-ciu">Ciudad</label><input class="input" id="u-ciu" maxlength="80" value="${v('ciudad')}"></div>
        </div>
        <div class="field"><label for="u-dir">Dirección</label><input class="input" id="u-dir" maxlength="160" value="${v('direccion')}"></div>
        <p class="form-section">Cuenta y cargo</p>
        <div class="form-2">
          <div class="field"><label for="u-mail">Correo electrónico</label><input class="input" id="u-mail" type="email" maxlength="120" value="${v('email')}" ${propio ? 'disabled' : ''} required><span class="hint">Con él inicia sesión.</span></div>
          <div class="field"><label for="u-rol">Rol</label><select class="input" id="u-rol" ${propio ? 'disabled' : ''}>${opcionesRol(u?.rol || 'empleado')}</select></div>
          <div class="field" id="u-emp-campo" hidden><label for="u-emp">Empresa proveedora</label><select class="input" id="u-emp"></select>
            <span class="hint" id="u-emp-hint"></span></div>
          <div class="field" id="u-tipo-campo" hidden><label for="u-tipo">Tipo de cuenta</label><select class="input" id="u-tipo">
            <option value="contacto" ${u?.empresa?.tipo !== 'titular' ? 'selected' : ''}>Personal</option>
            <option value="titular" ${u?.empresa?.tipo === 'titular' ? 'selected' : ''}>Titular</option></select>
            <span class="hint" id="u-tipo-hint"></span></div>
          <div class="field"><label for="u-cargo">Cargo</label><input class="input" id="u-cargo" maxlength="80" value="${v('cargo')}"></div>
          ${nuevo || !desactivar ? '' : `<div class="field"><span class="field-label">Estado</span><label class="check check-campo"><input type="checkbox" id="u-act" ${u.activo ? 'checked' : ''} ${propio ? 'disabled' : ''}> Cuenta activa</label></div>`}
        </div>
        ${propio || !nuevo ? `<div class="form-notas">
          ${propio ? '<p>Es tu propia cuenta: por seguridad no puedes cambiar tu rol, tu correo ni desactivarte. Otro administrador puede hacerlo.</p>' : ''}
          ${!nuevo && !propio ? '<p>Cambiar el rol, el correo o el estado cierra sus sesiones abiertas.</p>' : ''}
          ${nuevo ? '' : `<p>Cuenta creada: ${esc(fechaHora(u.creadaEn))} · Último acceso: ${esc(fechaHora(u.ultimoAcceso))}</p>`}</div>` : ''}
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${nuevo ? 'Crear usuario' : 'Guardar cambios'}</button></div>
      </form>`, { clase: 'wide' });
    const err = d.querySelector('.form-error'), g = id => d.querySelector(id).value;
    // Rol Proveedor: se elige la empresa. La empresa puede tener una cuenta del Personal (en la base, «contacto») y una
    // del Titular; solo aparecen las que no tienen cuenta de ese tipo.
    const empresasLibres = () => {
      const tipo = g('#u-tipo'), elegida = d.querySelector('#u-emp').value || String(u?.empresa?.id ?? '');
      const libre = x => { const ocupada = tipo === 'titular' ? x.titularId : x.cuentaId; return !ocupada || ocupada === u?.id; };
      d.querySelector('#u-emp').innerHTML = '<option value="">Sin empresa vinculada</option>' + empresas.filter(libre)
        .map(x => `<option value="${x.id}" ${String(x.id) === elegida ? 'selected' : ''}>${esc(x.nombre)}${x.activo === false ? ' (inactivo)' : ''}</option>`).join('');
      d.querySelector('#u-emp-hint').textContent = tipo === 'titular' ? 'Solo aparecen las que aún no tienen titular.' : 'La cuenta es de la empresa. Solo aparecen las que aún no tienen personal.';
    };
    const porRol = () => { const prv = esExterno(g('#u-rol')), tit = g('#u-tipo') === 'titular';
      d.querySelector('#u-emp-campo').hidden = !prv; d.querySelector('#u-tipo-campo').hidden = !prv; d.querySelector('#u-nota-empresa').hidden = !prv || tit;
      d.querySelector('#u-sec-persona').textContent = !prv ? 'Datos personales' : tit ? 'Datos del titular' : 'Datos del personal';
      // Opciones cortas; la explicación va debajo y cambia con la elección.
      // EN: Short options; the explanation sits below and follows the choice.
      d.querySelector('#u-tipo-hint').textContent = tit ? 'Dueño o representante de la empresa. Agrega o cambia al personal desde «Mi empresa».'
        : 'Persona encargada de revisar el sistema por parte de la empresa.'; };
    d.querySelector('#u-tipo').addEventListener('change', () => { empresasLibres(); porRol(); });
    d.querySelector('#u-rol').addEventListener('change', porRol); empresasLibres(); porRol();
    // Solo avisa si el número ya está registrado. | EN: Only warns if the number is already registered.
    avisoDuplicados(d.querySelector('#u-tel'), { para: 'usuario', cuenta: u?.id });
    d.querySelector('[data-cancel]').onclick = () => d.close();
    d.querySelector('form').addEventListener('input', () => { err.hidden = true; });
    // «Guardar cambios» deshabilitado mientras no cambie nada.
    // EN: «Guardar cambios» disabled until something changes.
    if (!nuevo) guardarSoloConCambios(d.querySelector('form'));
    d.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true; const boton = e.submitter; boton.disabled = true;
      try { await onOk({ nombre: g('#u-nom'), apellidos: g('#u-ape'), tipo_doc: g('#u-tdoc'), numero_doc: g('#u-ndoc'), telefono: g('#u-tel'), cargo: g('#u-cargo'), ciudad: g('#u-ciu'), direccion: g('#u-dir'),
        email: g('#u-mail'), rol: g('#u-rol'), activo: d.querySelector('#u-act')?.checked, empresa_id: esExterno(g('#u-rol')) && g('#u-emp') ? Number(g('#u-emp')) : null, empresa_tipo: g('#u-tipo') }); d.close(); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; }
    });
    d.querySelector('#u-nom').focus();
  }

  if (crear) root.querySelector('#nuevo').onclick = () => formulario('Nuevo usuario', null, async f => {
    const datosEnvio = { nombre: f.nombre, apellidos: f.apellidos, email: f.email, rol: f.rol };
    for (const k of ['tipo_doc', 'numero_doc', 'telefono', 'cargo', 'ciudad', 'direccion']) if (f[k].trim()) datosEnvio[k] = f[k];
    if (f.empresa_id) Object.assign(datosEnvio, { empresa_id: f.empresa_id, empresa_tipo: f.empresa_tipo });
    const r = await api('/admin/usuarios', { method: 'POST', body: datosEnvio });
    await recargar(); mostrarClave('Usuario creado', r.email, r.claveTemporal, r.correo, lista.find(x => x.id === r.id)?.telefono);
  });

  // Solicitudes de cuenta desde el ingreso; el número dice cuántas esperan respuesta. | EN: Sign-up requests.
  if (crear) {
    const numero = async () => { const n = await pendientes().catch(() => 0), el = root.querySelector('#sol-n'); if (!el) return; el.textContent = n; el.hidden = !n; };
    const abrir = () => abrirSolicitudes({ alCambiar: async () => { await recargar(); await numero(); } }).catch(ex => mostrarAviso(ex.message, 'error'));
    root.querySelector('#solicitudes').onclick = abrir;
    numero();
    if (parametros?.has('solicitudes')) abrir();
  }

  cuerpoTabla.addEventListener('click', accion);
  function accion(e) {
    const b = e.target.closest('[data-acc]'); if (!b) return;
    if (b.dataset.acc === 'empresa') return abrirEmpresa(Number(b.closest('tr').dataset.empresa));
    // Agregar el Personal de una empresa que no lo tiene. | EN: Add the Personal of a company that has none.
    if (b.dataset.acc === 'personal') {
      const id = Number(b.dataset.empresaId), g = filas().find(f => f.empresa?.id === id); if (!g) return;
      (async () => {
        const r = await dialogoPersonal({ empresa: g.empresa.nombre, actual: null, url: `/admin/usuarios/empresas/${id}/personal` });
        if (!r) return;
        await recargar();
        mostrarClave('Personal agregado', r.email, r.claveTemporal, r.correo, lista.find(x => x.email === r.email)?.telefono);
      })();
      return;
    }
    const u = lista.find(x => x.id === b.closest('tr')?.dataset.id); if (!u) return;
    if (b.dataset.acc === 'docs') {
      // Trae un formulario de subida. | EN: Includes an upload form.
      const d = dialogo(`<h2>Documentos de ${esc(u.nombreCorto)}</h2><div id="docs-u" style="margin-top:1rem"></div>`, { clase: 'wide', protegido: true });
      return seccionDocumentos(d.querySelector('#docs-u'), u.id, { propios: false, subir: editar, quitar: puede('usuarios.eliminar') });
    }
    // Cambiar el Personal (desde su cuenta, en «Cuentas de la empresa»).
    // EN: Change the Personal (from its account, in «Cuentas de la empresa»).
    if (b.dataset.acc === 'contacto') {
      (async () => {
        const r = await dialogoPersonal({ empresa: u.empresa.nombre, cuenta: u.id, actual: { nombre: `${u.nombre} ${u.apellidos}`.trim(), email: u.email },
          url: `/admin/usuarios/${u.id}/cambiar-contacto` });
        if (!r) return;
        await recargar();
        mostrarClave('Personal cambiado', r.email, r.claveTemporal, r.correo, lista.find(x => x.email === r.email)?.telefono);
      })();
      return;
    }
    // Desactivar no borra: la cuenta no entra, pero sus datos y su historia quedan.
    // EN: Deactivating deletes nothing: the account cannot log in, but its data and history remain.
    if (b.dataset.acc === 'estado') {
      (async () => {
        const quien = u.empresa ? `la cuenta de ${u.empresa.nombre}` : `la cuenta de ${u.nombreCorto}`;
        const ok = await confirmar(u.activo
          ? 'No podrá entrar y se cerrarán sus sesiones abiertas. No se borra nada: sus datos y su historia se conservan y puedes activarla de nuevo cuando quieras.'
          : 'Podrá volver a entrar con su correo y su contraseña de siempre.',
        { titulo: u.activo ? `¿Desactivar ${quien}?` : `¿Activar ${quien}?`, aceptar: u.activo ? 'Desactivar' : 'Activar', peligro: u.activo });
        if (!ok) return;
        try {
          await api(`/admin/usuarios/${u.id}`, { method: 'PATCH', body: { activo: !u.activo } });
          mostrarAviso(u.activo ? 'Cuenta desactivada. Sus sesiones abiertas se cerraron.' : 'Cuenta activada'); await recargar();
        } catch (ex) { mostrarAviso(ex.message, 'error'); }
      })();
      return;
    }
    if (b.dataset.acc === 'dos-pasos') {
      (async () => {
        const ok = await confirmar(`Su aplicación y sus códigos de respaldo dejan de servir, se olvidan sus equipos de confianza y se cierran sus sesiones. Si su rol la exige, la configurará de nuevo al entrar. Hazlo solo si confirmaste que es la persona quien perdió el celular.`,
          { titulo: `¿Reiniciar la verificación en dos pasos de ${u.nombreCorto}?`, aceptar: 'Reiniciar', peligro: true });
        if (!ok) return;
        try { await api(`/admin/usuarios/${u.id}/reiniciar-dos-pasos`, { method: 'POST' }); mostrarAviso('Verificación en dos pasos reiniciada. Sus sesiones se cerraron.'); }
        catch (ex) { mostrarAviso(ex.message, 'error'); }
        await recargar();
      })();
      return;
    }
    if (b.dataset.acc === 'preguntas') {
      (async () => {
        const ok = await confirmar(`Sus 5 preguntas de seguridad dejan de servir. En su próximo ingreso tendrá que responder otras. Hazlo si la persona olvidó sus respuestas o crees que alguien más las conoce.`,
          { titulo: `¿Reiniciar las preguntas de ${u.nombreCorto}?`, aceptar: 'Reiniciar', peligro: true });
        if (!ok) return;
        try { await api(`/admin/usuarios/${u.id}/reiniciar-preguntas`, { method: 'POST' }); mostrarAviso('Preguntas reiniciadas. Las responderá en su próximo ingreso.'); }
        catch (ex) { mostrarAviso(ex.message, 'error'); }
        await recargar();
      })();
      return;
    }
    if (b.dataset.acc === 'desbloquear') {
      // Puede estar bloqueado el ingreso (se libera solo), la recuperación (solo aquí) o los dos.
      // EN: Login, recovery or both.
      const partes = [u.bloqueadaHasta && `el ingreso, por intentos fallidos al entrar (se desbloquea solo a las ${esc(hora(u.bloqueadaHasta))})`,
        u.recuperacionBloqueada && 'la recuperación de contraseña, por 5 intentos fallidos al responder sus preguntas de seguridad (solo se desbloquea aquí)'].filter(Boolean);
      const d = dialogo(`<h2>¿Desbloquear la cuenta?</h2><p class="muted" style="margin:.4rem 0 1rem">De <b>${esc(u.nombreCorto)}</b> (${esc(u.email)}) quedó bloqueado ${partes.join(' y ')}.
        Si la desbloqueas podrá intentarlo de nuevo de inmediato.</p>
        <p class="notice" style="margin-bottom:1rem">Hazlo solo si confirmaste que fue la persona quien se equivocó.${seguridad ? ' Si no recuerda la clave, usa «Restablecer clave».' : ''}</p>
        <div class="dlg-actions"><button class="btn" data-cancel type="button">Cancelar</button><button class="btn primary" id="ok" type="button">Desbloquear</button></div>`);
      d.querySelector('[data-cancel]').onclick = () => d.close();
      d.querySelector('#ok').onclick = async e => {
        e.currentTarget.disabled = true;   // Una sola vez. | EN: Only once.
        try { await api(`/admin/usuarios/${u.id}/desbloquear`, { method: 'POST' }); d.close(); mostrarAviso('Cuenta desbloqueada'); }
        catch (ex) { d.close(); mostrarAviso(ex.message, 'error'); }
        await recargar();
      };
      return;
    }
    if (b.dataset.acc === 'editar') {
      formulario(`Editar a ${u.nombreCorto}`, u, async f => {
        // Solo se envía lo que cambió. | EN: Only changes are sent.
        const cambios = {}, orig = { nombre: u.nombre, apellidos: u.apellidos, tipo_doc: u.tipoDoc, numero_doc: u.numeroDoc, telefono: formatoTel(u.telefono), cargo: u.cargo, ciudad: u.ciudad, direccion: u.direccion, email: u.email, rol: u.rol, activo: u.activo };
        for (const k of Object.keys(orig)) if (f[k] !== undefined && (typeof f[k] === 'boolean' ? f[k] !== orig[k] : f[k].trim() !== String(orig[k] ?? ''))) cambios[k] = f[k];
        // Tipo y número de documento van juntos: el número se valida según el tipo.
        // EN: Type and number travel together.
        if ('tipo_doc' in cambios || 'numero_doc' in cambios) Object.assign(cambios, { tipo_doc: f.tipo_doc, numero_doc: f.numero_doc });
        if (((f.empresa_id ?? null) !== (u.empresa?.id ?? null) || (f.empresa_id && f.empresa_tipo !== u.empresa?.tipo)) && !(!esExterno(f.rol) && !u.empresa))
          Object.assign(cambios, { empresa_id: f.empresa_id ?? null, ...(f.empresa_id ? { empresa_tipo: f.empresa_tipo } : {}) });
        if (u.id === usuario.id) { delete cambios.rol; delete cambios.email; delete cambios.activo; delete cambios.empresa_id; delete cambios.empresa_tipo; }
        if (!Object.keys(cambios).length) return;
        await api(`/admin/usuarios/${u.id}`, { method: 'PATCH', body: cambios });
        mostrarAviso('rol' in cambios || 'email' in cambios || cambios.activo === false ? 'Guardado. Sus sesiones abiertas se cerraron.' : 'Cambios guardados'); await recargar();
      });
    } else {
      const d = dialogo(`<h2>¿Restablecer la clave?</h2><p class="muted" style="margin:.4rem 0 1rem">Se generará una clave temporal para <b>${esc(u.nombreCorto)}</b> y se cerrarán sus sesiones abiertas.</p>
        <div class="dlg-actions"><button class="btn" data-cancel type="button">Cancelar</button><button class="btn primary" id="ok" type="button">Restablecer</button></div>`);
      d.querySelector('[data-cancel]').onclick = () => d.close();
      d.querySelector('#ok').onclick = async e => {
        e.currentTarget.disabled = true;   // Una sola vez. | EN: Only once.
        try { const r = await api(`/admin/usuarios/${u.id}/reset-clave`, { method: 'POST' }); d.close(); await recargar(); mostrarClave('Clave restablecida', u.email, r.claveTemporal, r.correo, u.telefono); }
        catch (ex) { d.close(); mostrarAviso(ex.message, 'error'); }
      };
    }
  }
  q.addEventListener('input', conPausa(dibujar));
  dibujar();
}
