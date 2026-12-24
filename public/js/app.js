import { api } from './api.js';
import { esc, icon, mostrarAviso, dialogo, avatar, BOTON_TEMA, vigilarImagenes, marcarImagenesCargadas, esqIndicadores, esqBloques, esqEncabezado, salirDePagina, salirDePaginaSilencioso, ojosClave } from './ui.js';
import { aplicarMarca } from './brand.js';
import { responderPreguntas } from './security-questions.js';
import { vigilarInactividad } from './inactivity.js';

// El menú lo organiza el administrador (pantalla Menú) y llega del servidor ya filtrado por los permisos y el tipo
// de cuenta de cada persona: { arriba: [pantalla], grupos: [{ id, nombre, pantallas }] }. Aquí solo se carga cada
// pantalla.
// EN: The menu is organized by the admin and arrives already filtered by permissions and account type.
const PANTALLAS = {
  dashboard: () => import('./pages/dashboard.js'),
  inventario: () => import('./pages/inventory.js'),
  proveedores: () => import('./pages/suppliers.js'),
  categorias: () => import('./pages/categories.js'),
  usuarios: () => import('./pages/users.js'),
  roles: () => import('./pages/roles.js'),
  parametros: () => import('./pages/settings.js'),
  empresa: () => import('./pages/company.js'),
  unidades: () => import('./pages/units.js'),
  ordenes: () => import('./pages/orders.js'),
  correo: () => import('./pages/mail.js'),
  repositorios: () => import('./pages/repositories.js'),
  auditoria: () => import('./pages/audit.js'),
  menu: () => import('./pages/menu.js'),
  preguntas: () => import('./pages/questions.js'),
  plantillas: () => import('./pages/templates.js'),
  'mi-empresa': () => import('./pages/my-company.js'),
  'mis-articulos': () => import('./pages/my-items.js'),
  // Mi perfil: lo ve cualquier usuario con sesión. | EN: My profile: any logged-in user sees it.
  perfil: () => import('./pages/profile.js'),
};
const PRONTO = {
  ordenes: ['Órdenes de compra', 'Un solo flujo reemplaza los cuatro listados del prototipo: solicitar, cotizar con varios proveedores, comparar, aceptar, recibir y validar, y calificar. Cada orden cambia de estado en vez de copiarse a otra lista.'],
  recepcion: ['Recepción de pedidos', 'Registra lo que llega de cada orden: cantidades recibidas, novedades y fotos, y confirma la entrega al proveedor.'],
  pedidos: ['Mis pedidos', 'Las órdenes de compra que recibes, con su estado, fecha de entrega y la confirmación de despacho.'],
  cotizaciones: ['Cotizaciones', 'Responde las solicitudes de cotización con precios y plazos, y consulta cuáles fueron aceptadas o rechazadas y por qué.'],
};

const $ = s => document.querySelector(s);
const contenido = $('#main');
// Manejadores que una pantalla pone en el contenido: se quitan al pasar a otra (si no, se suman y guardan dos veces).
// EN: Listeners a screen puts on the content: removed when leaving it (otherwise they pile up and save twice).
let escuchas = new AbortController();
let token = 0, usuario, menuActual = { arriba: [], grupos: [] }, visibles = [];

// Las pantallas del menú de esta persona, en una lista. | EN: This person's menu screens, as one list.
const calcularVisibles = () => [...menuActual.arriba, ...menuActual.grupos.flatMap(g => g.pantallas)];
async function cargarMenu() { menuActual = await api('/menu'); visibles = calcularVisibles(); }

async function salir() { try { await api('/auth/logout', { method: 'POST' }); } finally { location.replace('/login.html'); } }

// Secciones del menú que cada persona dejó cerradas (se recuerda en este navegador).
// EN: Menu sections each person left closed (remembered in this browser).
const CLAVE_MENU = 'menu-cerradas';
const leerCerradas = () => { try { return new Set(JSON.parse(localStorage.getItem(CLAVE_MENU)) || []); } catch { return new Set(); } };
/* Sin almacenamiento: solo dura la visita. | EN: No storage: lasts only for the visit. */
const guardarCerradas = s => { try { localStorage.setItem(CLAVE_MENU, JSON.stringify([...s])); } catch { } };
function abrirSeccion(grupo, abierta) {
  grupo.querySelector('.nav-items').hidden = !abierta;
  grupo.querySelector('.nav-seccion').setAttribute('aria-expanded', String(abierta));
}

// La cuenta del Titular de una empresa proveedora ve «Titular» (sus datos son los del dueño).
// EN: A supplier's Titular account sees «Titular» (its data is the owner's).
const esTitular = () => usuario?.empresa?.tipo === 'titular';

function shell() {
  const cerradas = leerCerradas();
  const enlace = n => `<a href="#/${n.ruta}" data-r="${n.ruta}">${icon(n.icono)}<span>${esc(n.ruta === 'perfil' && esTitular() ? 'Titular' : n.titulo)}</span>${n.pronto ? '<span class="soon">Pronto</span>' : ''}</a>`;
  $('#sidebar').innerHTML = `
    <div class="brand"><img src="/api/catalogo/logo" alt="" data-marca-logo><span><span data-marca-nombre></span><small>Gestión de proveedores</small></span></div>
    <nav class="nav" aria-label="Principal">${menuActual.arriba.map(enlace).join('')}${menuActual.grupos.map(g => {
      // Inicio y lo que no tiene grupo van arriba, sin sección. | EN: Ungrouped screens go on top.
      const abierta = !cerradas.has(`g${g.id}`);
      return `<div class="nav-grupo" data-g="g${g.id}"><button class="nav-seccion" type="button" aria-expanded="${abierta}" aria-controls="nav-g${g.id}">
          <span>${esc(g.nombre)}</span>${icon('chevron')}</button>
        <div class="nav-items" id="nav-g${g.id}" ${abierta ? '' : 'hidden'}>${g.pantallas.map(enlace).join('')}</div></div>`;
    }).join('')}</nav>`;
  $('#sidebar').querySelectorAll('.nav-seccion').forEach(b => b.addEventListener('click', () => {
    const grupo = b.closest('.nav-grupo'), abrir = b.getAttribute('aria-expanded') !== 'true', s = leerCerradas();
    abrirSeccion(grupo, abrir);
    if (abrir) s.delete(grupo.dataset.g); else s.add(grupo.dataset.g);
    guardarCerradas(s);
  }));
}

// ── Encabezado: campana de notificaciones, tema y menú de usuario ──
// EN: ── Header: notification bell, theme and user menu ──
const cerrarMenus = () => document.querySelectorAll('.dd-panel').forEach(p => { p.hidden = true; document.getElementById(p.dataset.btn)?.setAttribute('aria-expanded', 'false'); });
function menu(btnId, panelId, alAbrir) {
  const b = document.getElementById(btnId), p = document.getElementById(panelId);
  p.dataset.btn = btnId;
  b.onclick = e => {
    e.stopPropagation();
    const abrir = p.hidden; cerrarMenus();
    if (abrir) { p.hidden = false; b.setAttribute('aria-expanded', 'true'); alAbrir?.(); }
  };
}
function cabecera() {
  const rol = usuario.rolNombre || usuario.rol;
  $('#appbar-actions').innerHTML = `
    <div class="dd"><button class="btn icon" id="btn-notif" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Notificaciones">${icon('bell')}<span class="dot" id="notif-n" hidden></span></button>
      <div class="dd-panel" id="panel-notif" hidden><div class="dd-head"><strong>Notificaciones</strong></div><div id="notif-lista"></div></div></div>
    ${BOTON_TEMA}
    <div class="dd"><button class="user-btn" id="btn-user" type="button" aria-haspopup="true" aria-expanded="false">${avatar(usuario.nombreCorto, usuario.fotoUrl, usuario.empresa ? 'logo' : '')}
        <span class="user-btn-txt"><strong>${esc(usuario.nombreCorto)}</strong><small>${esc(rol)}</small></span>${icon('chevron')}</button>
      <div class="dd-panel" id="panel-user" hidden>
        <div class="dd-head"><strong>${esc(usuario.nombreCorto)}</strong><small class="muted" style="display:block">${esc(usuario.email)}</small></div>
        <a class="dd-item" href="#/perfil">${!usuario.externo ? 'Mi perfil' : esTitular() ? 'Titular' : 'Personal'}</a>
        <button class="dd-item dd-sep" id="logout" type="button">Cerrar sesión</button></div></div>`;
  menu('btn-user', 'panel-user'); menu('btn-notif', 'panel-notif', notificaciones);
  // Con cambios sin guardar, pregunta primero. | EN: With unsaved changes, ask first.
  $('#logout').onclick = async () => { cerrarMenus(); if (await salirDePagina()) salir(); };
  document.querySelectorAll('#panel-user a').forEach(a => a.addEventListener('click', cerrarMenus));
}
async function notificaciones() {
  try {
    const n = await api('/notificaciones'), dot = $('#notif-n'), lista = $('#notif-lista');
    if (!dot) return;
    // Los avisos «descartables» (p. ej. contraseña cambiada) se pueden quitar. Lo recuerda la base (vale en cualquier
    // equipo y queda la traza); el servidor ya no envía los quitados.
    const entradas = n.items;
    dot.hidden = entradas.length === 0; dot.textContent = entradas.length;
    // Cada aviso es una tarjeta con color según su clase; los descartables llevan la «×» y se quitan al abrirlos.
    // Sin enlace (la pantalla no es para esta persona), la tarjeta solo informa.
    // EN: Each notice is a card colored by type; dismissible ones have the «×» and go away when opened. Without a
    // link (a screen this person cannot open), the card only informs.
    lista.innerHTML = entradas.length
      ? `<div class="notif-tarjetas">${entradas.map(i => `<div class="notif-card notif-${esc(i.tipo)}">${i.enlace ? `<a href="${esc(i.enlace)}" ${i.descartable ? `data-abrir="${esc(i.id)}"` : ''}>` : '<div class="notif-texto">'}
          <strong>${esc(i.titulo)}</strong><small>${esc(i.detalle)}</small>${i.enlace ? '</a>' : '</div>'}
          ${i.descartable ? `<button class="notif-x" type="button" data-descartar="${esc(i.id)}" data-tip="Eliminar" aria-label="Eliminar el aviso «${esc(i.titulo)}»">${icon('cerrar')}</button>` : ''}</div>`).join('')}</div>`
      : '<div class="notif-vacia">Todo al día ✓</div>';
    // Se quita de la vista al momento y se guarda en el servidor; si no responde, se avisa y el aviso vuelve a salir
    // EN: Hidden at once and saved on the server; if it fails, a notice says so and the item comes back
    const descartar = id => {
      lista.querySelector(`[data-descartar="${CSS.escape(id)}"]`)?.closest('.notif-card')?.remove();
      const quedan = lista.querySelectorAll('.notif-card').length;
      dot.hidden = quedan === 0; dot.textContent = quedan;
      if (!quedan) lista.innerHTML = '<div class="notif-vacia">Todo al día ✓</div>';
      return api('/notificaciones/quitar', { method: 'POST', body: { id } }).catch(ex => mostrarAviso(`No se pudo quitar el aviso: ${ex.message}`, 'error'));
    };
    try { localStorage.removeItem(`notif-vistas:${usuario.id}`); } catch { /* lo de antes ya no se usa | EN: no longer used */ }
    lista.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
      // ya lo vio: al abrirlo se quita | EN: already seen: opening it dismisses it
      if (a.dataset.abrir) descartar(a.dataset.abrir);
      cerrarMenus();
    }));
    lista.querySelectorAll('[data-descartar]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); descartar(b.dataset.descartar); }));
  } catch { /* la campana no debe romper la pantalla */ }
}

// Cuentas nuevas o restablecidas: no se puede usar la app hasta cambiar la clave temporal
// EN: New or reset accounts: the app is blocked until the temporary password is changed
function exigirCambioDeClave() {
  return new Promise(resolve => {
    const d = dialogo(`<h2>Crea tu contraseña</h2>
      <p class="muted" style="margin:.4rem 0 1rem">Entraste con una clave temporal. Define una propia para continuar.</p>
      <form id="f-clave" class="form-grid" novalidate>
        <div class="form-error" id="e-clave" role="alert" hidden></div>
        <div class="field"><label for="c-act">Clave temporal</label><input class="input" id="c-act" type="password" autocomplete="current-password" required></div>
        <div class="field"><label for="c-new">Nueva contraseña (mínimo 10 caracteres)</label><input class="input" id="c-new" type="password" autocomplete="new-password" required></div>
        <div class="field"><label for="c-rep">Repite la nueva contraseña</label><input class="input" id="c-rep" type="password" autocomplete="new-password" required></div>
        <div class="dlg-actions"><button class="btn" type="button" id="c-salir">Cerrar sesión</button><button class="btn primary" type="submit">Guardar contraseña</button></div>
      </form>`, { cerrable: false });
    const err = d.querySelector('#e-clave');
    ojosClave(d);
    // El cursor empieza en la clave temporal, dentro del campo.
    // EN: The cursor starts in the temporary password field.
    d.querySelector('#c-act').focus();
    d.querySelector('#c-salir').onclick = salir;
    d.querySelector('#f-clave').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      const nueva = d.querySelector('#c-new').value;
      if (nueva !== d.querySelector('#c-rep').value) { err.textContent = 'Las contraseñas nuevas no coinciden'; err.hidden = false; return; }
      const boton = e.submitter || e.target.querySelector('[type="submit"]'), txt = boton.textContent;
      if (boton.disabled) return;   // Doble clic: ya se está cambiando. | EN: Double click: already changing.
      boton.disabled = true; boton.textContent = 'Cambiando…';
      try {
        const r =await api('/auth/cambiar-clave', { method: 'POST', body: { actual: d.querySelector('#c-act').value, nueva } });
        usuario = await api('/me'); d.close(); mostrarAviso(r.correo === 'enviado' ? 'Contraseña creada. Te enviamos un aviso a tu correo.' : 'Contraseña creada'); resolve();
      } catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; boton.textContent = txt; }
    });
  });
}

// Toda cuenta tiene sus 5 preguntas de seguridad. Si faltan (cuenta nueva, reiniciadas) o alguna se desactivó en el
// banco, no se puede seguir sin responderlas. Si la consulta falla, se deja pasar: se pedirán en el próximo ingreso.
// EN: Every account has its 5 security questions; missing or retired ones must be answered before going on.
async function exigirPreguntas() {
  let e;
  try { e = await api('/mis-preguntas'); } catch { return; }
  if (e.completas) return;
  const retirada = e.preguntas.some(p => !p.activa);
  await responderPreguntas({ obligatorio: true, salir, actuales: e.preguntas.filter(p => p.activa).map(p => p.id),
    motivo: retirada ? 'Una de tus preguntas de seguridad ya no se usa. Elige otra en su lugar y responde de nuevo las 5 para seguir.' : '' });
}

async function navegar() {
  const turno = ++token;
  escuchas.abort(); escuchas = new AbortController();
  const senal = escuchas.signal;
  document.body.classList.remove('nav-open');
  let [raw, qs] = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('?');
  if (raw === 'permisos') raw = 'roles';   // Dirección anterior. | EN: Old address.
  const permitidas = [...visibles.map(n => n.ruta), 'perfil'];
  const pantalla = permitidas.includes(raw) ? raw : (permitidas.includes('dashboard') ? 'dashboard' : permitidas[0]);
  // Una dirección que no puede abrir (escrita a mano o de un enlace viejo): se avisa y la dirección se corrige.
  // EN: An address the person cannot open (typed or from an old link): warn and fix the address.
  if (raw !== pantalla && location.hash.replace(/^#\/?/, '')) {
    mostrarAviso(PANTALLAS[raw] || PRONTO[raw] ? 'No tienes permiso para abrir esa pantalla' : 'Esa pantalla no existe', 'error');
    history.replaceState(null, '', `#/${pantalla}`);
  }
  document.querySelectorAll('.nav a').forEach(a => (a.dataset.r === pantalla ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  // Si se llega a una pantalla de una sección cerrada (p. ej. desde un aviso), la sección se abre.
  // EN: Reaching a screen in a closed section (e.g. from a notice) opens that section.
  const grupoActual = document.querySelector('.nav a[aria-current]')?.closest('.nav-grupo');
  if (grupoActual?.querySelector('.nav-items').hidden) abrirSeccion(grupoActual, true);

  if (!PANTALLAS[pantalla]) {
    const [t, d] = PRONTO[pantalla] || [pantalla, ''];
    aplicarMarca(t);
    contenido.innerHTML = `<div class="page-head"><div><h1>${esc(t)}</h1></div></div>
      <div class="card empty"><h2>Este módulo llega en la siguiente fase</h2><p>${esc(d)}</p></div>`;
    return;
  }
  contenido.innerHTML = esqEncabezado() + (pantalla === 'dashboard' ? esqIndicadores() + esqBloques() : '<div class="sk sk-block"></div>');
  try {
    const mod = await PANTALLAS[pantalla]();
    if (turno !== token) return;
    // Sin título propio, el del menú: la pestaña nunca se queda con el de la pantalla anterior.
    // EN: Without its own title, the menu's: the tab never keeps the previous screen's title.
    const titulo = (typeof mod.titulo === 'function' ? mod.titulo(usuario) : mod.titulo) ?? visibles.find(n => n.ruta === pantalla)?.titulo ?? '';
    // Pestaña: «Pantalla · Empresa» (el nombre sale de la pantalla Empresa).
    // EN: Tab: «Screen · Company» (the name comes from Settings).
    aplicarMarca(titulo);
    await mod.mostrar(contenido, { usuario, parametros: new URLSearchParams(qs || ''), vivo: () => turno === token, senal });
    if (turno === token) marcarImagenesCargadas(contenido);
  } catch (e) {
    if (turno !== token) return;
    contenido.innerHTML = `<div class="card empty"><h2>No pudimos cargar esta pantalla</h2><p>${esc(e.message)}</p>
      <p style="margin-top:1rem"><button class="btn primary" id="retry" type="button">Reintentar</button></p></div>`;
    $('#retry').onclick = navegar;
  }
  // Si la pantalla ya puso el foco en algo suyo (p. ej. un panel pedido por el aviso), se respeta.
  // EN: If the screen already focused something of its own (e.g. a panel a notice asked for), keep it.
  if (!contenido.contains(document.activeElement) || document.activeElement === contenido) contenido.focus({ preventScroll: true });
}

(async () => {
  vigilarImagenes();
  $('#menu').onclick = () => document.body.classList.toggle('nav-open');
  document.addEventListener('click', e => {
    if (!e.target.closest('.dd')) cerrarMenus();
    if (document.body.classList.contains('nav-open') && !e.target.closest('.sidebar, #menu')) document.body.classList.remove('nav-open');
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { cerrarMenus(); document.body.classList.remove('nav-open'); } });
  // Las pantallas avisan cuando cambia el perfil (foto, nombre) para repintar el encabezado.
  // Screens announce profile changes (photo, name) so the header repaints.
  /* Se reintenta en la siguiente acción. | EN: Retried on the next action. */
  window.addEventListener('perfil:cambio', async () => { try { usuario = await api('/me'); cabecera(); } catch { } });
  // La pantalla Empresa avisa cuando cambian el nombre o el logo.
  // EN: The Company screen announces changes to the company name or logo.
  window.addEventListener('marca:cambio', () => aplicarMarca(undefined, true));
  // La pantalla Menú avisa al guardar: el menú se vuelve a pintar sin recargar. | EN: The Menu screen announces saves.
  window.addEventListener('menu:cambio', async () => {
    try { await cargarMenu(); shell(); aplicarMarca(); const r = location.hash.replace(/^#\/?/, '').split('?')[0] || 'dashboard';
      document.querySelectorAll('.nav a').forEach(a => (a.dataset.r === r ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'))); } catch { /* sigue el anterior | EN: keeps the previous one */ }
  });
  // Un 401 ya redirige al ingreso. | EN: A 401 already redirects to login.
  try { usuario = await api('/me'); } catch { return; }
  try { await cargarMenu(); } catch (e) { mostrarAviso(e.message, 'error'); }
  shell(); aplicarMarca(); cabecera(); notificaciones(); setInterval(notificaciones, 5 * 60 * 1000);
  // La sesión se cierra por inactividad, con aviso un minuto antes. | EN: Inactivity timeout with a warning.
  vigilarInactividad();
  // Un aviso que dejó el ingreso (p. ej. se entró con un código de respaldo). | EN: A notice left by the login page.
  try { const a = sessionStorage.getItem('aviso:ingreso'); if (a) { sessionStorage.removeItem('aviso:ingreso'); mostrarAviso(a); } } catch {   /* Sin almacenamiento. | EN: No storage. */ }
  // P. ej. tras cambiar la contraseña, el aviso sale enseguida.
  // EN: E.g. after a password change, the notice shows at once.
  window.addEventListener('notificaciones:cambio', notificaciones);
  if (usuario.debeCambiarClave) await exigirCambioDeClave();
  await exigirPreguntas();
  // Cambios sin guardar en la página actual: antes de cambiar de sección se pregunta con la ventana del sistema.
  // Mientras se responde, la dirección vuelve a la pantalla actual; si acepta salir, se va al destino.
  let hashActual = location.hash;
  window.addEventListener('hashchange', async () => {
    // Al terminar se vuelve a leer: navegar() puede corregir una dirección prohibida.
    // EN: Read again afterwards: navegar() may fix a forbidden address.
    if (salirDePaginaSilencioso()) { hashActual = location.hash; return navegar().finally(() => { hashActual = location.hash; }); }
    const destino = location.hash;
    history.replaceState(null, '', hashActual);
    // Ya sin cambios pendientes: vuelve a entrar aquí y navega.
    // EN: No pending changes now: re-enter here and navigate.
    if (await salirDePagina()) location.hash = destino;
  });
  // Cerrar la pestaña o recargar: el navegador solo permite su propio aviso.
  // EN: Closing the tab or reloading: the browser only allows its own prompt.
  // Si la sesión se cerró, se sale sin preguntar. | EN: If the session closed, leave without asking.
  let sesionCerrada = false;
  window.addEventListener('sesion:cerrada', () => { sesionCerrada = true; });
  window.addEventListener('beforeunload', e => { if (!sesionCerrada && !salirDePaginaSilencioso()) { e.preventDefault(); e.returnValue = ''; } });
  navegar().finally(() => { hashActual = location.hash; });
})();
