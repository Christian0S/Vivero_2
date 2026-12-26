// Auditoría: consulta y textos legibles. Cada registro se muestra como persona, módulo, acción en palabras
// («Modificó el producto»), el registro afectado («Helecho») y el detalle campo por campo («Costo unitario: 10.000 →
// 20.000»). Lo usan la pantalla y la exportación, así ambas dicen exactamente lo mismo.
// Los registros viejos (datos de demostración) tienen la acción y el detalle escritos a mano: se muestran tal cual.
// EN: Audit: queries and readable texts, shared by the screen and the export so both say the same.

const ZONA = 'America/Bogota';
const MAX = 10000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// Módulo de cada entidad. | EN: Module of each entity.
const MODULOS = {
  producto: 'Inventario', proveedor: 'Proveedores', categoria: 'Categorías', usuario: 'Usuarios', perfil: 'Perfil',
  parametro: 'Parámetros y empresa', repositorio: 'Repositorios', unidad_medida: 'Unidades de medida', plantilla: 'Mensajes de WhatsApp', menu: 'Menú',
  pregunta_seguridad: 'Preguntas de seguridad', rol: 'Roles y permisos', orden: 'Órdenes de compra',
  sistema: 'Sistema', auditoria: 'Auditoría', '': 'Sin módulo (datos anteriores)',
};

// Acción en palabras y, si aplica, qué tipo de registro toca. | EN: Action in words and the record kind it touches.
const ACCIONES = {
  producto_creado: 'Creó el producto', producto_modificado: 'Modificó el producto', producto_activado: 'Activó el producto',
  producto_desactivado: 'Desactivó el producto', foto_producto_agregada: 'Agregó una foto al producto',
  foto_producto_quitada: 'Quitó una foto del producto', foto_producto_principal: 'Cambió la foto principal del producto',
  proveedor_creado: 'Creó el proveedor', proveedor_modificado: 'Modificó el proveedor', proveedor_activado: 'Activó el proveedor',
  proveedor_desactivado: 'Desactivó el proveedor', proveedor_logo: 'Cambió el logo del proveedor', contacto_cambiado: 'Cambió la persona de contacto de',
  contacto_anotado: 'Anotó un contacto con', contacto_anulado: 'Anuló un contacto con', whatsapp_abierto: 'Abrió WhatsApp con',
  categoria_solicitada: 'Pidió una categoría para', categoria_aprobada: 'Aprobó una categoría para', categoria_rechazada: 'Rechazó una categoría para',
  articulo_creado: 'Agregó un artículo al catálogo de', articulo_modificado: 'Modificó un artículo del catálogo de', articulo_foto: 'Cambió la foto de un artículo del catálogo de',
  categoria_creada: 'Creó la categoría', categoria_modificada: 'Modificó la categoría', categoria_imagen: 'Cambió la imagen de la categoría',
  caracteristica_creada: 'Agregó una característica a la categoría', caracteristica_modificada: 'Modificó una característica de la categoría',
  usuario_creado: 'Creó un usuario', usuario_modificado: 'Modificó un usuario', clave_restablecida: 'Restableció la contraseña de un usuario',
  cuenta_desbloqueada: 'Desbloqueó una cuenta', permisos_modificados: 'Cambió permisos de un rol', rol_creado: 'Creó un rol', rol_modificado: 'Modificó un rol',
  permiso_rechazada: 'Rechazó una solicitud de permiso', solicitud_permiso: 'Pidió permisos', solicitud_respondida: 'Respondió una solicitud de permiso',
  documento_subido: 'Subió un documento de un usuario', documento_quitado: 'Quitó un documento de un usuario',
  perfil_actualizado: 'Actualizó su perfil', foto_actualizada: 'Cambió su foto de perfil', foto_eliminada: 'Quitó su foto de perfil',
  orden_creada: 'Creó un borrador de pedido', orden_modificada: 'Modificó un borrador de pedido', orden_anulada: 'Anuló un pedido',
  orden_cotizacion: 'Pidió una cotización al proveedor', orden_urgente: 'Hizo un pedido urgente al proveedor', orden_pedida: 'Pasó una cotización a pedido',
  orden_reenviada: 'Reenvió un pedido al proveedor', orden_respondida: 'Respondió una cotización', orden_confirmada: 'Confirmó un pedido',
  orden_rechazada: 'Dijo que no puede cotizar', orden_respuesta_registrada: 'Registró la respuesta del proveedor', orden_cambios: 'Pidió cambios en la cotización',
  orden_cotizacion_adjunta: 'Adjuntó la cotización que mandó el proveedor', orden_recibida: 'Recibió mercancía de un pedido',
  orden_cerrada: 'Cerró un pedido con faltantes', orden_costo_final: 'Confirmó el costo final de un pedido',
  parametro_modificado: 'Cambió un parámetro', imagen_cambiada: 'Cambió una imagen de la empresa', redes_sociales: 'Cambió las redes sociales de la empresa', correo_configurado: 'Configuró el servidor de correo',
  repositorio_creado: 'Creó un repositorio de archivos', repositorio_modificado: 'Modificó un repositorio de archivos',
  repositorio_eliminado: 'Eliminó un repositorio de archivos', repositorio_restaurado: 'Restauró un repositorio de archivos',
  unidad_creada: 'Creó la unidad de medida', unidad_modificada: 'Modificó la unidad de medida',
  plantilla_creada: 'Creó la plantilla de WhatsApp', plantilla_modificada: 'Modificó la plantilla de WhatsApp',
  archivos_purgados: 'Limpió archivos sin uso', carpetas_renombradas: 'Renombró carpetas de archivos',
  auditoria_exportada: 'Exportó la auditoría', menu_modificado: 'Modificó el menú',
  pregunta_creada: 'Creó la pregunta de seguridad', pregunta_modificada: 'Corrigió la pregunta de seguridad',
  pregunta_desactivada: 'Desactivó la pregunta de seguridad', pregunta_activada: 'Activó la pregunta de seguridad',
  preguntas_reiniciadas: 'Reinició las preguntas de seguridad de un usuario',
  personal_clave_restablecida: 'Restableció la contraseña del personal de',
  solicitud_cuenta_aprobada: 'Aprobó una solicitud de cuenta', solicitud_cuenta_rechazada: 'Rechazó una solicitud de cuenta',
  dos_pasos_reiniciada: 'Reinició la verificación en dos pasos de un usuario',
};

// Eventos de la bitácora de seguridad. | EN: Security log events.
const EVENTOS = {
  login_ok: 'Ingresó', login_fallido: 'Intento de ingreso fallido', bloqueo: 'Cuenta bloqueada por intentos fallidos', desbloqueo: 'Cuenta desbloqueada',
  logout: 'Salió', refresh: 'Renovó la sesión', refresh_reutilizado: 'Sesión vieja reutilizada (se cerraron sus sesiones)',
  clave_cambiada: 'Cambió su contraseña', clave_restablecida: 'Contraseña restablecida', cuenta_creada: 'Cuenta creada', cuenta_modificada: 'Cuenta modificada',
  permisos_modificados: 'Permisos modificados', contacto_cambiado: 'Cambio de persona de contacto', correo_prueba: 'Correo de prueba',
  correo_configurado: 'Servidor de correo configurado', correo_config_rechazada: 'Cambio del servidor de correo rechazado',
  rol_creado: 'Rol creado', rol_modificado: 'Rol modificado', rol_desactivado: 'Rol desactivado', rol_activado: 'Rol activado',
  permiso_solicitado: 'Permiso pedido', permiso_aprobado: 'Permiso aprobado', permiso_rechazado: 'Permiso rechazado', permiso_retirado: 'Solicitud de permiso retirada',
  preguntas_configuradas: 'Respondió sus preguntas de seguridad', preguntas_cambiadas: 'Cambió sus preguntas de seguridad',
  preguntas_reiniciadas: 'Preguntas de seguridad reiniciadas', preguntas_clave_fallida: 'Contraseña equivocada al guardar sus preguntas',
  recuperacion_pedida: 'Pidió recuperar la contraseña', recuperacion_fallida: 'Respuestas equivocadas al recuperar la contraseña',
  recuperacion_bloqueada: 'Recuperación de contraseña detenida (5 intentos fallidos)', recuperacion_completada: 'Recuperó su contraseña',
  recuperacion_desbloqueada: 'Recuperación de contraseña desbloqueada',
  registro_pedido: 'Pidió una cuenta desde el ingreso', registro_confirmado: 'Confirmó el correo de su solicitud de cuenta',
  registro_aprobado: 'Solicitud de cuenta aprobada', registro_rechazado: 'Solicitud de cuenta rechazada',
  dos_pasos_activada: 'Activó la verificación en dos pasos', dos_pasos_desactivada: 'Desactivó la verificación en dos pasos',
  dos_pasos_reiniciada: 'Verificación en dos pasos reiniciada', dos_pasos_ok: 'Completó la verificación en dos pasos',
  dos_pasos_fallido: 'Código de verificación equivocado', dos_pasos_respaldo_usado: 'Entró con un código de respaldo',
  dos_pasos_codigos_nuevos: 'Generó códigos de respaldo nuevos', dos_pasos_equipos_olvidados: 'Olvidó sus equipos de confianza',
  sesion_inactiva: 'Sesión cerrada por inactividad',
};

// Nombre de cada campo del detalle. | EN: Name of each detail field.
const CAMPOS = {
  nombre: 'Nombre', alias: 'Alias', descripcion: 'Descripción', categoria: 'Categoría', categoria_id: 'Categoría', categorias: 'Categorías',
  precio_base: 'Costo unitario', costo_transporte: 'Transporte por unidad', pct_ganancia: 'Ganancia (%)', pct_iva: 'IVA (%)', precio_venta: 'Precio de venta',
  precio: 'Precio', stock: 'Unidades', stock_minimo: 'Mínimo de unidades', proveedores: 'Proveedores', caracteristicas: 'Características',
  categoria_agregada_a: 'Categoría agregada a', articulos_creados: 'Artículos creados en catálogos', empresa: 'Empresa', nit: 'NIT', telefono: 'Teléfono',
  whatsapp: 'WhatsApp', email: 'Correo', correo: 'Correo', ciudad: 'Ciudad', direccion: 'Dirección', contacto: 'Contacto', motivo: 'Motivo',
  motivo_anterior: 'Motivo anterior', activo: 'Activo', unidad: 'Unidad', unidad_id: 'Unidad', abreviatura: 'Abreviatura', plantilla: 'Plantilla',
  grupos_creados: 'Grupos nuevos', grupos_renombrados: 'Grupos renombrados', grupos_desactivados: 'Grupos desactivados', grupos_activados: 'Grupos activados',
  orden_grupos: 'Orden de los grupos', pantallas_movidas: 'Pantallas movidas', grupos_reordenados: 'Pantallas reordenadas en',
  producto: 'Producto', articulo: 'Artículo', proveedor: 'Proveedor', texto: 'Texto', rol: 'Rol', permiso: 'Permiso', permisos: 'Permisos', quitar: 'Quitó', agregar: 'Agregó', titulo: 'Título',
  tipo: 'Tipo', codigo: 'Código', ubicacion: 'Ubicación', carpeta: 'Carpeta', antes: 'Antes', despues: 'Después', cuenta: 'Cuenta', usuario: 'Usuario',
  medio: 'Medio', ronda: 'Ronda de la negociación', retira_respuesta: 'Retira su respuesta anterior', recibido: 'Recibido', faltan: 'Faltan', descuento: 'Descuento', flete: 'Flete', costo: 'Costo por unidad',
  transporte: 'Transporte por unidad', ganancia: 'Ganancia', catalogo: 'Precio en el catálogo del proveedor', bytes: 'Tamaño (bytes)', para: 'Enviado a', nota: 'Nota', fecha: 'Fecha', persona: 'Persona', por: 'Hecho desde', origen: 'Origen', archivos: 'Archivos', carpetas: 'Carpetas',
  formato: 'Formato', pestana: 'Pestaña', filtros: 'Filtros', filas: 'Filas', huella: 'Huella SHA-256', archivo: 'Archivo', cambios: 'Cambios',
  opciones: 'Opciones', orden: 'Orden', publico: 'En el catálogo', valor: 'Valor', clave: 'Parámetro', solicitud: 'Solicitud', servidor: 'Servidor',
  puerto: 'Puerto', remitente: 'Remitente', principal: 'Principal', foto: 'Foto', nueva_principal: 'Nueva foto principal', reemplaza: 'Reemplaza',
  pregunta: 'Pregunta', imagen: 'Imagen', cambio: 'Cambio', numero: 'Número', productos: 'Productos', total: 'Total', lugar: 'Lugar de entrega',
  entrega: 'Fecha de entrega', cotizado: 'Cotizado', no_disponibles: 'No disponibles', faltantes: 'Faltantes', corrige: 'Corrige la respuesta anterior',
  precios_cambiados: 'Con precio cambiado', agregados: 'Productos agregados', quitados: 'Productos quitados', estado: 'Estado', otorgar: 'Agregó', pedidos: 'Pedidos para aprobar', solicitados: 'Pedidos para aprobar',
};
// Campos internos que no aportan a quien lee (ids técnicos, rutas de archivo).
// EN: Internal fields hidden from readers.
const OCULTOS = new Set(['foto', 'ruta', 'metadatos_quitados', 'documento', 'plantilla_id', 'producto_id', 'articulo', 'caracteristica', 'categoriaNueva', 'reemplaza', 'pregunta', 'parametro_clave']);

const humano = k => CAMPOS[k] || (k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' '));
const accionTexto = a => ACCIONES[a] || (/^[a-z]+(_[a-z]+)+$/.test(a) ? humano(a) : a);
const eventoTexto = t => EVENTOS[t] || humano(t);

// Un valor para leer: números con separador de miles, sí/no, listas, personas por su nombre.
// EN: A readable value: thousands separators, yes/no, lists, people by name.
// Listas que no son un cambio [antes, después] aunque tengan dos elementos. | EN: Lists that are not [before, after].
const LISTAS = new Set(['proveedores', 'categorias', 'permisos', 'quitar', 'agregar', 'otorgar', 'pedidos', 'solicitados', 'productos', 'precios_cambiados', 'agregados', 'quitados', 'cotizado', 'no_disponibles', 'faltantes', 'carpetas', 'grupos_creados', 'grupos_renombrados', 'grupos_desactivados',
  'grupos_activados', 'pantallas_movidas', 'grupos_reordenados']);
// Valores guardados como clave que se muestran en palabras. | EN: Values stored as keys, shown as words.
const VALORES = { pestana: { cambios: 'Cambios', seguridad: 'Seguridad' }, formato: { excel: 'Excel', pdf: 'PDF' } };

function valorTexto(v, personas) {
  if (v === null || v === undefined || v === '') return '(vacío)';
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (typeof v === 'number') return v.toLocaleString('es-CO', { maximumFractionDigits: 2 });
  // Un decimal guardado como texto («19.5») se lee con coma. | EN: A decimal stored as text reads with a comma.
  if (typeof v === 'string' && /^-?\d+\.\d+$/.test(v)) return v.replace('.', ',');
  if (typeof v === 'string') return UUID.test(v) && personas?.has(v) ? personas.get(v).nombre : v;
  if (Array.isArray(v)) return v.map(x => valorTexto(x, personas)).join(', ') || '(vacío)';
  if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `${humano(k)}: ${valorTexto(x, personas)}`).join('; ');
  return String(v);
}

// Detalle en líneas: «Campo: antes → después» o «Campo: valor». El texto escrito a mano va tal cual.
// EN: Detail as lines: «Field: before → after» or «Field: value». Free text goes as is.
// ids: { categoria_id: Map, unidad_id: Map } para mostrar nombres en vez de números.
// EN: Maps to show names instead of ids.
function detalleLineas(det, personas, ids = {}) {
  if (det === null || det === undefined || String(det).trim() === '') return [];
  let d;
  try { d = JSON.parse(det); } catch { return [UUID.test(det) && personas?.has(det) ? personas.get(det).nombre : String(det)]; }
  if (d === null || typeof d !== 'object' || Array.isArray(d)) return [valorTexto(d, personas)];
  const lineas = [];
  const nombre = (k, x) => ids[k]?.get(Number(x)) ?? x;
  for (let [k, v] of Object.entries(d)) {
    if (OCULTOS.has(k)) continue;
    if (ids[k]) v = Array.isArray(v) ? v.map(x => nombre(k, x)) : nombre(k, v);
    // Un cambio [antes, después]. | EN: A change [before, after].
    if (Array.isArray(v) && v.length === 2 && !LISTAS.has(k))
      lineas.push(`${humano(k)}: ${valorTexto(v[0], personas)} → ${valorTexto(v[1], personas)}`);
    else if (k === 'cambios' && v && typeof v === 'object' && !Array.isArray(v)) lineas.push(...detalleLineas(JSON.stringify(v), personas, ids));
    else if (VALORES[k]?.[v]) lineas.push(`${humano(k)}: ${VALORES[k][v]}`);
    else lineas.push(`${humano(k)}: ${valorTexto(v, personas)}`);
  }
  return lineas;
}

// Filtros de la pestaña Cambios: devuelve { error } o { where, params, limite }.
// EN: Changes tab filters: returns { error } or { where, params, limite }.
function filtros(q) {
  const where = [], params = [];
  const p = v => { params.push(v); return `$${params.length}`; };
  for (const [k, op] of [['desde', '>='], ['hasta', '<=']]) {
    if (!q[k]) continue;
    if (!FECHA.test(q[k]) || Number.isNaN(Date.parse(q[k]))) return { error: `La fecha «${k}» no es válida` };
    where.push(`(a."AudCreEn" AT TIME ZONE '${ZONA}')::date ${op} ${p(q[k])}::date`);
  }
  if (q.desde && q.hasta && q.desde > q.hasta) return { error: 'La fecha «desde» va antes que «hasta»' };
  if (q.persona) {
    if (!UUID.test(q.persona)) return { error: 'La persona no es válida' };
    where.push(`a."AudCueId" = ${p(q.persona)}`);
  }
  if (q.modulo !== undefined && q.modulo !== '') {
    if (!/^[a-z_]{1,40}$|^-$/.test(q.modulo)) return { error: 'El módulo no es válido' };
    where.push(q.modulo === '-' ? 'a."AudEnt" IS NULL' : `a."AudEnt" = ${p(q.modulo)}`);
  }
  if (q.registro) {
    if (!/^[1-9][0-9]{0,9}$/.test(q.registro) || !q.modulo || q.modulo === '-') return { error: 'Para ver el historial de un registro, indica su módulo y su número' };
    where.push(`a."AudEntId" = ${p(Number(q.registro))}`);
  }
  if (q.accion) {
    if (String(q.accion).length > 80) return { error: 'La acción no es válida' };
    where.push(`a."AudAcc" = ${p(q.accion)}`);
  }
  if (q.q) {
    const t = String(q.q).trim();
    if (t.length > 100) return { error: 'El texto a buscar admite hasta 100 caracteres' };
    if (t) {
      const x = p(`%${t.replace(/[\\%_]/g, c => `\\${c}`)}%`);
      where.push(`(a."AudAcc" ILIKE ${x} OR a."AudDet" ILIKE ${x})`);
    }
  }
  if (q.antes) {
    if (!/^[1-9][0-9]{0,17}$/.test(q.antes)) return { error: 'El punto de la lista no es válido' };
    where.push(`a."AudId" < ${p(q.antes)}`);
  }
  const limite = q.limite ? Number(q.limite) : 50;
  if (!Number.isInteger(limite) || limite < 1 || limite > MAX + 1) return { error: `Se piden de 1 a ${MAX} filas` };
  return { where, params, limite };
}

// Nombre de los registros que tienen tabla propia, para «Modificó el producto «Helecho»».
// EN: Names of records with their own table.
const TABLAS = {
  producto: ['Producto', 'ProId', 'ProNom'], proveedor: ['Proveedor', 'PrvId', 'PrvNom'], categoria: ['Categoria', 'CatId', 'CatNom'],
  unidad_medida: ['UnidadMedida', 'UniMedId', 'UniMedNom'], plantilla: ['PlantillaMensaje', 'PlaMenId', 'PlaMenNom'],
};
async function nombresDe(negocio, filas) {
  const salida = new Map();
  for (const [ent, [tabla, id, nom]] of Object.entries(TABLAS)) {
    const ids = [...new Set(filas.filter(f => f.entidad === ent && f.entidad_id).map(f => f.entidad_id))];
    if (!ids.length) continue;
    const r = await negocio.all(`SELECT "${id}" AS i, "${nom}" AS n FROM "${tabla}" WHERE "${id}" = ANY($1::int[])`, [ids]).catch(() => []);
    for (const x of r) salida.set(`${ent}:${x.i}`, x.n);
  }
  return salida;
}

// Nombre del registro afectado: el de su tabla o el que trae el detalle. | EN: Affected record name.
function registroTexto(f, nombres) {
  const n = f.entidad_id && nombres.get(`${f.entidad}:${f.entidad_id}`);
  if (n) return n;
  try {
    const d = JSON.parse(f.detalle);
    if (d && typeof d === 'object') return d.nombre && !Array.isArray(d.nombre) ? String(d.nombre) : d.numero && d.proveedor ? `${d.numero} · ${d.proveedor}` : d.empresa ? String(d.empresa) : d.titulo ? String(d.titulo) : d.codigo ? String(d.codigo) : d.rol ? String(d.rol) : d.pregunta ? String(d.pregunta) : '';
  } catch { /* texto libre | EN: free text */ }
  return '';
}

// Personas por id de cuenta: nombre del perfil (o el correo), correo y rol. | EN: People by account id.
async function personasDe(negocio, cuentas) {
  const perfiles = new Map((await negocio.all('SELECT "PerCueId", "PerNom", "PerApe" FROM "Perfil"')).map(p => [p.cuenta_id, `${p.nombre || ''} ${p.apellidos || ''}`.trim()]));
  return new Map(cuentas.map(c => [c.id, { nombre: perfiles.get(c.id) || c.email, email: c.email, rol: c.rolNombre || c.rol, activo: c.activo }]));
}

// Filas de la pestaña Cambios ya en palabras. | EN: Changes tab rows already in words.
async function cambios(negocio, q, personas) {
  const f = filtros(q);
  if (f.error) return f;
  const filas = await negocio.all(`SELECT a."AudId", a."AudCueId", a."AudAcc", a."AudEnt", a."AudEntId", a."AudDet", a."AudCreEn" FROM "Auditoria" a
    ${f.where.length ? `WHERE ${f.where.join(' AND ')}` : ''} ORDER BY a."AudId" DESC LIMIT ${f.limite + 1}`, f.params);
  const lista = filas.slice(0, f.limite), nombres = await nombresDe(negocio, lista);
  // Tablas cortas: nombres de categorías y unidades para el detalle. | EN: Short tables: names for the detail.
  const mapa = async sql => new Map((await negocio.all(sql)).map(x => [x.i, x.n]));
  const ids = { categoria_id: await mapa('SELECT "CatId" AS i, "CatNom" AS n FROM "Categoria"'), unidad_id: await mapa('SELECT "UniMedId" AS i, "UniMedNom" AS n FROM "UnidadMedida"') };
  return {
    mas: filas.length > f.limite,
    filas: lista.map(x => {
      const p = x.usuario_id && personas.get(x.usuario_id);
      return { id: x.id, fecha: x.creado_en, persona_id: x.usuario_id, persona: p ? p.nombre : x.usuario_id ? 'Cuenta desconocida' : 'Sistema',
        rol: p?.rol || '', modulo: MODULOS[x.entidad || ''] || humano(x.entidad), entidad: x.entidad, entidad_id: x.entidad_id,
        accion: x.accion, accion_texto: accionTexto(x.accion), registro: registroTexto(x, nombres), detalle: detalleLineas(x.detalle, personas, ids) };
    }),
  };
}

// Eventos de seguridad ya en palabras (vienen de identidad). | EN: Security events already in words (from identity).
const seguridad = (datos, personas) => ({
  mas: datos.mas,
  filas: datos.filas.map(x => {
    const p = x.cuenta_id && personas.get(x.cuenta_id), a = x.actor_id && personas.get(x.actor_id);
    return { id: x.id, fecha: x.creado_en, persona_id: x.cuenta_id, persona: p ? p.nombre : x.email_intentado || 'Sin cuenta', rol: p?.rol || '',
      cuenta: p?.email || x.email_intentado || '', accion: x.tipo, accion_texto: eventoTexto(x.tipo), hecho_por: a && x.actor_id !== x.cuenta_id ? a.nombre : '',
      ip: x.ip || '', equipo: x.equipo || '', detalle: x.detalle ? [x.detalle] : [] };
  }),
});

// Filtros en palabras, para el encabezado de la exportación y su registro. | EN: Filters in words.
function filtrosTexto(q, personas) {
  const t = [];
  if (q.desde) t.push(`desde ${q.desde}`);
  if (q.hasta) t.push(`hasta ${q.hasta}`);
  if (q.persona) t.push(`persona: ${personas.get(q.persona)?.nombre || q.persona}`);
  if (q.modulo) t.push(`módulo: ${q.modulo === '-' ? MODULOS[''] : MODULOS[q.modulo] || q.modulo}`);
  if (q.registro) t.push(`registro n.º ${q.registro}`);
  if (q.accion) t.push(`acción: ${q.pestana === 'seguridad' ? eventoTexto(q.accion) : accionTexto(q.accion)}`);
  if (q.q) t.push(`texto: «${String(q.q).trim()}»`);
  return t.join(' · ') || 'sin filtros';
}

module.exports = { MODULOS, EVENTOS, MAX, ZONA, accionTexto, eventoTexto, filtros, cambios, seguridad, personasDe, filtrosTexto };
