// Pantallas de la aplicación (6E): ruta, nombre, ícono, permiso y grupo inicial. El administrador decide el grupo y el
// orden de cada una en la pantalla Menú (tablas MenuGrupo y MenuPantalla); nombre, ícono y permiso quedan aquí.
// Una pantalla nueva que aún no esté en la tabla aparece sola al final de su grupo inicial (por la clave del grupo).
// permiso: basta con uno de la lista. externo: true = solo cuentas de proveedores; false = solo internas; sin él, todas.
// pronto: aún no está hecha (se muestra con «Pronto»).
// EN: App screens (6E): route, name, icon, permission and initial group. Admins choose each screen's group and order
// on the Menu screen; name, icon and permission stay here. A new screen not yet stored shows at the end of its group.

const PANTALLAS = [
  { ruta: 'dashboard', titulo: 'Inicio', icono: 'home', permiso: 'dashboard.ver', grupo: null },
  { ruta: 'inventario', titulo: 'Inventario', icono: 'box', permiso: 'inventario.ver', grupo: 'op' },
  { ruta: 'proveedores', titulo: 'Proveedores', icono: 'truck', permiso: 'proveedores.ver', grupo: 'op' },
  { ruta: 'ordenes', titulo: 'Órdenes de compra', icono: 'cart', permiso: 'ordenes.ver', grupo: 'op', pronto: true },
  { ruta: 'recepcion', titulo: 'Recepción de pedidos', icono: 'cart', permiso: 'recepcion.ver', grupo: 'op', pronto: true },
  { ruta: 'usuarios', titulo: 'Usuarios', icono: 'users', permiso: ['usuarios.ver', 'usuarios.desbloquear'], grupo: 'personal' },
  { ruta: 'categorias', titulo: 'Categorías', icono: 'tag', permiso: 'categorias.ver', grupo: 'config' },
  { ruta: 'plantillas', titulo: 'Mensajes de WhatsApp', icono: 'chat', permiso: 'plantillas.ver', grupo: 'config' },
  { ruta: 'empresa', titulo: 'Empresa', icono: 'building', permiso: 'empresa.ver', grupo: 'config' },
  { ruta: 'unidades', titulo: 'Unidades de medida', icono: 'ruler', permiso: 'unidades.ver', grupo: 'config' },
  { ruta: 'correo', titulo: 'Correo', icono: 'mail', permiso: 'correo.ver', grupo: 'config' },
  { ruta: 'parametros', titulo: 'Parámetros', icono: 'settings', permiso: 'parametros.admin', grupo: 'config' },
  { ruta: 'roles', titulo: 'Roles y permisos', icono: 'shield', permiso: ['roles.ver', 'permisos.aprobar'], grupo: 'config' },
  { ruta: 'repositorios', titulo: 'Repositorios', icono: 'folder', permiso: 'repositorios.ver', grupo: 'config' },
  { ruta: 'preguntas', titulo: 'Preguntas de seguridad', icono: 'key', permiso: 'preguntas.ver', grupo: 'config' },
  { ruta: 'menu', titulo: 'Menú', icono: 'list', permiso: 'menu.organizar', grupo: 'config' },
  { ruta: 'auditoria', titulo: 'Auditoría', icono: 'clipboard', permiso: ['auditoria.ver', 'auditoria.seguridad'], grupo: 'control' },
  { ruta: 'mi-empresa', titulo: 'Mi empresa', icono: 'truck', permiso: 'proveedor.editar_propio', externo: true, grupo: 'empresa' },
  { ruta: 'mis-articulos', titulo: 'Mis artículos', icono: 'box', permiso: 'proveedor.catalogo', externo: true, grupo: 'empresa' },
  // La cuenta es de la empresa; el perfil es de quien la usa («Personal»). | EN: The profile of whoever uses the account.
  { ruta: 'perfil', titulo: 'Personal', icono: 'users', externo: true, grupo: 'empresa' },
  { ruta: 'pedidos', titulo: 'Mis pedidos', icono: 'cart', externo: true, grupo: 'empresa', pronto: true },
  { ruta: 'cotizaciones', titulo: 'Cotizaciones', icono: 'file', externo: true, grupo: 'empresa', pronto: true },
];
// Grupos con los que nace el menú (los mismos de la migración 024); sirven si la tabla aún no existe.
// EN: Groups the menu starts with (same as migration 024); used while the table does not exist yet.
const GRUPOS_INICIALES = [{ clave: 'op', nombre: 'Operación' }, { clave: 'personal', nombre: 'Personal' }, { clave: 'config', nombre: 'Configuración' },
  { clave: 'control', nombre: 'Control' }, { clave: 'empresa', nombre: 'Mi empresa' }];
const POR_RUTA = new Map(PANTALLAS.map(p => [p.ruta, p]));

// ¿La ve alguien con estos permisos y este tipo de cuenta? | EN: Visible for these permissions and account type?
const puedeVer = (p, permisos, externo) => (!p.permiso || [].concat(p.permiso).some(x => permisos.includes(x)))
  && (p.externo === undefined || p.externo === !!externo);

module.exports = { PANTALLAS, POR_RUTA, GRUPOS_INICIALES, puedeVer };
