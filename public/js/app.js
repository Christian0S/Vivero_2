import { api } from './api.js';
import { esc, icon, toast, dialogo, avatar, BOTON_TEMA, watchImages, settleImages, skKpis, skBlocks, skHead, salirDePagina, salirDePaginaSilencioso, ojosClave } from './ui.js';
import { aplicarMarca } from './marca.js';

// Un solo menú para todos los roles, agrupado por secciones (g). Las pantallas reales se muestran según PERMISOS; las "pronto",
// según rol. Una sección sin opciones visibles no se muestra.
const SECCIONES = { '': '', op: 'Operación', personal: 'Personal', config: 'Configuración', control: 'Control', empresa: 'Mi empresa' };
const NAV = [
  { g: '', r: 'dashboard', t: 'Inicio', i: 'home', perm: 'dashboard.ver' },
  { g: 'op', r: 'inventario', t: 'Inventario', i: 'box', perm: 'inventario.ver' },
  { g: 'op', r: 'proveedores', t: 'Proveedores', i: 'truck', perm: 'proveedores.ver' },
  { g: 'op', r: 'ordenes', t: 'Órdenes de compra', i: 'cart', soon: 1, roles: ['administrador', 'gerente'] },
  { g: 'op', r: 'ordenes', t: 'Recepción de pedidos', i: 'cart', soon: 1, roles: ['empleado'] },
  { g: 'personal', r: 'usuarios', t: 'Usuarios', i: 'users', perm: 'usuarios.admin' },
  { g: 'personal', r: 'empleados', t: 'Empleados', i: 'users', soon: 1, roles: ['administrador', 'gerente'] },
  { g: 'config', r: 'categorias', t: 'Categorías', i: 'tag', perm: 'categorias.admin' },
  { g: 'config', r: 'parametros', t: 'Parámetros', i: 'settings', perm: 'parametros.admin' },
  { g: 'config', r: 'permisos', t: 'Permisos', i: 'shield', perm: 'permisos.admin' },
  { g: 'config', r: 'repositorios', t: 'Repositorios', i: 'folder', perm: 'repositorios.admin' },
  { g: 'control', r: 'auditoria', t: 'Auditoría', i: 'clipboard', soon: 1, roles: ['administrador', 'gerente'] },
  { g: 'empresa', r: 'mi-empresa', t: 'Mi empresa', i: 'truck', perm: 'proveedor.editar_propio', roles: ['proveedor'] },
  { g: 'empresa', r: 'mis-articulos', t: 'Mis artículos', i: 'box', perm: 'proveedor.catalogo', roles: ['proveedor'] },   // 5B.14: catálogo de la empresa
  { g: 'empresa', r: 'perfil', t: 'Personal', i: 'users', roles: ['proveedor'] },   // la cuenta es de la empresa; el perfil es de quien la usa (5B.10: «Personal»)
  { g: 'empresa', r: 'pedidos', t: 'Mis pedidos', i: 'cart', soon: 1, roles: ['proveedor'] },
  { g: 'empresa', r: 'cotizaciones', t: 'Cotizaciones', i: 'file', soon: 1, roles: ['proveedor'] },
];const PAGES = {
  dashboard: () => import('./pages/dashboard.js'),
  inventario: () => import('./pages/inventario.js'),
  proveedores: () => import('./pages/proveedores.js'),
  categorias: () => import('./pages/categorias.js'),
  usuarios: () => import('./pages/usuarios.js'),
  permisos: () => import('./pages/permisos.js'),
  parametros: () => import('./pages/parametros.js'),
  repositorios: () => import('./pages/repositorios.js'),
  'mi-empresa': () => import('./pages/mi-empresa.js'),
  'mis-articulos': () => import('./pages/mis-articulos.js'),
  perfil: () => import('./pages/perfil.js'),       // Mi perfil: lo ve cualquier usuario con sesión
};
const SOON = {
  ordenes: ['Órdenes de compra', 'Un solo flujo reemplaza los cuatro listados del prototipo: solicitar, cotizar con varios proveedores, comparar, aceptar, recibir y validar, y calificar. Cada orden cambia de estado en vez de copiarse a otra lista.'],
  empleados: ['Empleados', 'Alta, edición y baja lógica del personal, con su hoja de vida y sus permisos por rol.'],
  auditoria: ['Auditoría', 'Quién cambió qué y cuándo, con un catálogo corto de acciones (crear, editar, cotizar, aceptar, validar, calificar).'],
  pedidos: ['Mis pedidos', 'Las órdenes de compra que recibes, con su estado, fecha de entrega y la confirmación de despacho.'],
  cotizaciones: ['Cotizaciones', 'Responde las solicitudes de cotización con precios y plazos, y consulta cuáles fueron aceptadas o rechazadas y por qué.'],
};
const ROL = { administrador: 'Administrador', gerente: 'Gerente', empleado: 'Empleado', proveedor: 'Proveedor' };

const $ = s => document.querySelector(s);
const main = $('#main');
let token = 0, user, visibles = [];

// Una entrada se muestra si cumple su permiso Y su rol (cuando declara ambos)
const calcularVisibles = () => NAV.filter(n => (!n.perm || user.permisos.includes(n.perm)) && (!n.roles || n.roles.includes(user.rol)));

async function salir() { try { await api('/auth/logout', { method: 'POST' }); } finally { location.replace('/login.html'); } }

// Secciones del menú que cada persona dejó cerradas (se recuerda en este navegador)
const CLAVE_MENU = 'menu-cerradas';
const leerCerradas = () => { try { return new Set(JSON.parse(localStorage.getItem(CLAVE_MENU)) || []); } catch { return new Set(); } };
const guardarCerradas = s => { try { localStorage.setItem(CLAVE_MENU, JSON.stringify([...s])); } catch { /* sin almacenamiento: solo dura la visita */ } };
function abrirSeccion(grupo, abierta) {
  grupo.querySelector('.nav-items').hidden = !abierta;
  grupo.querySelector('.nav-seccion').setAttribute('aria-expanded', String(abierta));
}

// 5B.4: la cuenta del titular de una empresa proveedora ve «Titular» (sus datos son los del dueño, no los del contacto)
const esTitular = () => user?.empresa?.tipo === 'titular';

function shell() {
  const cerradas = leerCerradas();
  const enlace = n => `<a href="#/${n.r}" data-r="${n.r}">${icon(n.i)}<span>${esc(n.r === 'perfil' && esTitular() ? 'Titular' : n.t)}</span>${n.soon ? '<span class="soon">Pronto</span>' : ''}</a>`;
  $('#sidebar').innerHTML = `
    <div class="brand"><img src="/api/catalogo/logo" alt="" data-marca-logo><span><span data-marca-nombre></span><small>Gestión de proveedores</small></span></div>
    <nav class="nav" aria-label="Principal">${Object.keys(SECCIONES).map(g => {
      const items = visibles.filter(n => n.g === g);
      if (!items.length) return '';
      if (!SECCIONES[g]) return items.map(enlace).join('');   // Inicio: siempre visible, sin sección
      const abierta = !cerradas.has(g);
      return `<div class="nav-grupo" data-g="${g}"><button class="nav-seccion" type="button" aria-expanded="${abierta}" aria-controls="nav-${g}">
          <span>${esc(SECCIONES[g])}</span>${icon('chevron')}</button>
        <div class="nav-items" id="nav-${g}" ${abierta ? '' : 'hidden'}>${items.map(enlace).join('')}</div></div>`;
    }).join('')}</nav>`;
  $('#sidebar').querySelectorAll('.nav-seccion').forEach(b => b.addEventListener('click', () => {
    const grupo = b.closest('.nav-grupo'), abrir = b.getAttribute('aria-expanded') !== 'true', s = leerCerradas();
    abrirSeccion(grupo, abrir);
    if (abrir) s.delete(grupo.dataset.g); else s.add(grupo.dataset.g);
    guardarCerradas(s);
  }));
}

// ── Encabezado: campana de notificaciones, tema y menú de usuario ──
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
  const rol = ROL[user.rol] || user.rol;
  $('#appbar-actions').innerHTML = `
    <div class="dd"><button class="btn icon" id="btn-notif" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Notificaciones">${icon('bell')}<span class="dot" id="notif-n" hidden></span></button>
      <div class="dd-panel" id="panel-notif" hidden><div class="dd-head"><strong>Notificaciones</strong></div><div id="notif-lista"></div></div></div>
    ${BOTON_TEMA}
    <div class="dd"><button class="user-btn" id="btn-user" type="button" aria-haspopup="true" aria-expanded="false">${avatar(user.nombreCorto, user.fotoUrl, user.empresa ? 'logo' : '')}
        <span class="user-btn-txt"><strong>${esc(user.nombreCorto)}</strong><small>${esc(rol)}</small></span>${icon('chevron')}</button>
      <div class="dd-panel" id="panel-user" hidden>
        <div class="dd-head"><strong>${esc(user.nombreCorto)}</strong><small class="muted" style="display:block">${esc(user.email)}</small></div>
        <a class="dd-item" href="#/perfil">${user.rol !== 'proveedor' ? 'Mi perfil' : esTitular() ? 'Titular' : 'Personal'}</a>
        <button class="dd-item dd-sep" id="logout" type="button">Cerrar sesión</button></div></div>`;
  menu('btn-user', 'panel-user'); menu('btn-notif', 'panel-notif', notificaciones);
  $('#logout').onclick = async () => { cerrarMenus(); if (await salirDePagina()) salir(); };   // con cambios sin guardar, pregunta primero
  document.querySelectorAll('#panel-user a').forEach(a => a.addEventListener('click', cerrarMenus));
}
async function notificaciones() {
  try {
    const n = await api('/notificaciones'), dot = $('#notif-n'), lista = $('#notif-lista');
    if (!dot) return;
    // Los avisos «descartables» (p. ej. contraseña cambiada) se pueden quitar. 5B.8: lo recuerda la base (vale en cualquier equipo
    // y queda la traza); el servidor ya no envía los quitados
    const items = n.items;
    dot.hidden = items.length === 0; dot.textContent = items.length;
    // Cada aviso es una tarjeta (con un color según su clase); los descartables llevan la «×» roja y también se quitan al abrirlos
    lista.innerHTML = items.length
      ? `<div class="notif-tarjetas">${items.map(i => `<div class="notif-card notif-${esc(i.tipo)}"><a href="${esc(i.enlace)}" ${i.descartable ? `data-abrir="${esc(i.id)}"` : ''}>
          <strong>${esc(i.titulo)}</strong><small>${esc(i.detalle)}</small></a>
          ${i.descartable ? `<button class="notif-x" type="button" data-descartar="${esc(i.id)}" data-tip="Eliminar" aria-label="Eliminar el aviso «${esc(i.titulo)}»">${icon('cerrar')}</button>` : ''}</div>`).join('')}</div>`
      : '<div class="notif-vacia">Todo al día ✓</div>';
    // Se quita de la vista al momento y se guarda en el servidor; si no responde, se avisa y el aviso vuelve a salir
    const descartar = id => {
      lista.querySelector(`[data-descartar="${CSS.escape(id)}"]`)?.closest('.notif-card')?.remove();
      const quedan = lista.querySelectorAll('.notif-card').length;
      dot.hidden = quedan === 0; dot.textContent = quedan;
      if (!quedan) lista.innerHTML = '<div class="notif-vacia">Todo al día ✓</div>';
      return api('/notificaciones/quitar', { method: 'POST', body: { id } }).catch(ex => toast(`No se pudo quitar el aviso: ${ex.message}`, 'error'));
    };
    try { localStorage.removeItem(`notif-vistas:${user.id}`); } catch { /* lo de antes (5B.5) ya no se usa */ }
    lista.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
      if (a.dataset.abrir) descartar(a.dataset.abrir);   // ya lo vio: al abrirlo se quita
      cerrarMenus();
    }));
    lista.querySelectorAll('[data-descartar]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); descartar(b.dataset.descartar); }));
  } catch { /* la campana no debe romper la pantalla */ }
}

// Cuentas nuevas o restablecidas: no se puede usar la app hasta cambiar la clave temporal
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
    d.querySelector('#c-act').focus();   // el cursor empieza en la clave temporal, dentro del campo
    d.querySelector('#c-salir').onclick = salir;
    d.querySelector('#f-clave').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      const nueva = d.querySelector('#c-new').value;
      if (nueva !== d.querySelector('#c-rep').value) { err.textContent = 'Las contraseñas nuevas no coinciden'; err.hidden = false; return; }
      const btn = e.submitter || e.target.querySelector('[type="submit"]'), txt = btn.textContent;
      if (btn.disabled) return;   // doble clic: ya se está cambiando
      btn.disabled = true; btn.textContent = 'Cambiando…';
      try {
        const r =await api('/auth/cambiar-clave', { method: 'POST', body: { actual: d.querySelector('#c-act').value, nueva } });
        user = await api('/me'); d.close(); toast(r.correo === 'enviado' ? 'Contraseña creada. Te enviamos un aviso a tu correo.' : 'Contraseña creada'); resolve();
      } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; btn.textContent = txt; }
    });
  });
}

async function route() {
  const my = ++token;
  document.body.classList.remove('nav-open');
  const [raw, qs] = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('?');
  const permitidas = [...visibles.map(n => n.r), 'perfil'];
  const name = permitidas.includes(raw) ? raw : (permitidas.includes('dashboard') ? 'dashboard' : permitidas[0]);
  document.querySelectorAll('.nav a').forEach(a => (a.dataset.r === name ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  // Si se llega a una pantalla cuya sección está cerrada (p. ej. desde una notificación), la sección se abre para mostrarla
  const grupoActual = document.querySelector('.nav a[aria-current]')?.closest('.nav-grupo');
  if (grupoActual?.querySelector('.nav-items').hidden) abrirSeccion(grupoActual, true);

  if (!PAGES[name]) {
    const [t, d] = SOON[name] || [name, ''];
    aplicarMarca(t);
    main.innerHTML = `<div class="page-head"><div><h1>${esc(t)}</h1></div></div>
      <div class="card empty"><h2>Este módulo llega en la siguiente fase</h2><p>${esc(d)}</p></div>`;
    return;
  }
  main.innerHTML = skHead() + (name === 'dashboard' ? skKpis() + skBlocks() : '<div class="sk sk-block"></div>');
  try {
    const mod = await PAGES[name]();
    if (my !== token) return;
    const titulo = typeof mod.title === 'function' ? mod.title(user) : mod.title;
    aplicarMarca(titulo);   // pestaña: «Pantalla · Empresa» (el nombre sale de Parámetros)
    await mod.render(main, { user, params: new URLSearchParams(qs || ''), alive: () => my === token });
    if (my === token) settleImages(main);
  } catch (e) {
    if (my !== token) return;
    main.innerHTML = `<div class="card empty"><h2>No pudimos cargar esta pantalla</h2><p>${esc(e.message)}</p>
      <p style="margin-top:1rem"><button class="btn primary" id="retry" type="button">Reintentar</button></p></div>`;
    $('#retry').onclick = route;
  }
  main.focus({ preventScroll: true });
}

(async () => {
  watchImages();
  $('#menu').onclick = () => document.body.classList.toggle('nav-open');
  document.addEventListener('click', e => {
    if (!e.target.closest('.dd')) cerrarMenus();
    if (document.body.classList.contains('nav-open') && !e.target.closest('.sidebar, #menu')) document.body.classList.remove('nav-open');
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { cerrarMenus(); document.body.classList.remove('nav-open'); } });
  // Las pantallas avisan cuando cambia el perfil (foto, nombre) para repintar el encabezado
  window.addEventListener('perfil:cambio', async () => { try { user = await api('/me'); cabecera(); } catch { /* se reintenta en la siguiente acción */ } });
  // Parámetros avisa cuando cambian el nombre o el logo de la empresa
  window.addEventListener('marca:cambio', () => aplicarMarca(undefined, true));
  try { user = await api('/me'); } catch { return; }   // 401 ya redirige al inicio de sesión
  visibles = calcularVisibles();
  shell(); aplicarMarca(); cabecera(); notificaciones(); setInterval(notificaciones, 5 * 60 * 1000);
  window.addEventListener('notificaciones:cambio', notificaciones);   // p. ej. tras cambiar la contraseña, el aviso sale enseguida
  if (user.debeCambiarClave) await exigirCambioDeClave();
  // Cambios sin guardar en la página actual: antes de cambiar de sección se pregunta con la ventana del sistema.
  // Mientras se responde, la dirección vuelve a la pantalla actual; si acepta salir, se va al destino.
  let hashActual = location.hash;
  window.addEventListener('hashchange', async () => {
    if (salirDePaginaSilencioso()) { hashActual = location.hash; return route(); }
    const destino = location.hash;
    history.replaceState(null, '', hashActual);
    if (await salirDePagina()) location.hash = destino;   // ya sin cambios pendientes: vuelve a entrar aquí y navega
  });
  // Cerrar la pestaña o recargar: el navegador solo permite su propio aviso (no se puede reemplazar por uno del sistema)
  window.addEventListener('beforeunload', e => { if (!salirDePaginaSilencioso()) { e.preventDefault(); e.returnValue = ''; } });
  route();
})();
