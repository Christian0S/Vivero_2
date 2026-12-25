// Negociación de la cotización: lo que comparten la empresa (Órdenes de compra) y el proveedor (Mis pedidos).
//   - Respuesta: por producto, cuántas puede entregar (0 = no disponible; puede ofrecer más de lo pedido) y el precio,
//     con la fecha en que podría entregar. La da el proveedor en su portal o la registra la empresa cuando llegó por
//     fuera (WhatsApp, correo, llamada o en persona).
//   - Cada respuesta, rechazo o pedido de cambios queda como un documento en "PedidoNegociacion" (con su ronda), y
//     cada respuesta tiene su PDF «Cotización del proveedor».
//   - Los avisos del sistema por correo salen después de guardar y nunca detienen nada (ver avisar).
// EN: Quotation negotiation shared by the company and the supplier: answers, documents, PDF and system notices.
const ZONA = 'America/Bogota';
const MAX_CANTIDAD = 100000, MAX_PRECIO = 100000000, MAX_DIAS = 366;
const MEDIOS = { app: 'el sistema', whatsapp: 'WhatsApp', correo: 'correo', llamada: 'una llamada', presencial: 'en persona' };
const MEDIOS_EXTERNOS = ['whatsapp', 'correo', 'llamada', 'presencial'];

const fallo = (status, error, campo) => ({ status, error, ...(campo ? { campo } : {}) });
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: ZONA });
const pesos = n => `$${Number(n).toLocaleString('es-CO')}`;
const num = n => Number(n).toLocaleString('es-CO');
const fechaLarga = f => new Date(`${f}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
const fechaHora = f => new Date(f).toLocaleString('es-CO', { timeZone: ZONA, day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const persona = a => `NULLIF(btrim(COALESCE(${a}."PerNom", '') || ' ' || COALESCE(${a}."PerApe", '')), '')`;
const auditar = (t, req, accion, id, detalle) => t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, $2, 'orden', $3, $4)`,
  [req.usuario.id, accion, id, JSON.stringify(detalle)]);

// Fecha de entrega: desde hoy y hasta un año. | EN: Delivery date: from today up to a year ahead.
function revisarFecha(f) {
  if (typeof f !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(`${f}T12:00:00Z`))
    || new Date(`${f}T12:00:00Z`).toISOString().slice(0, 10) !== f) return fallo(400, 'Escribe la fecha de entrega', 'fecha_entrega');
  const dias = (Date.parse(`${f}T12:00:00Z`) - Date.parse(`${hoy()}T12:00:00Z`)) / 864e5;
  if (dias < 0) return fallo(400, 'La fecha de entrega no puede ser anterior a hoy', 'fecha_entrega');
  if (dias > MAX_DIAS) return fallo(400, 'La fecha de entrega debe estar dentro del próximo año', 'fecha_entrega');
  return { fecha: f };
}
// Nota libre (opcional, u obligatoria con min). | EN: Free note (optional, or required with min).
function revisarNota(n, { campo = 'nota', min = 0, max = 500, nombre = 'la nota' } = {}) {
  if (n != null && typeof n !== 'string') return fallo(400, `${nombre[0].toUpperCase()}${nombre.slice(1)} no es válida`, campo);
  const nota = (n || '').trim().replace(/[ \t]+/g, ' ') || null;
  if (min && (!nota || nota.length < min)) return fallo(400, `Escribe ${nombre} (de ${min} a ${max} caracteres)`, campo);
  if (nota && nota.length > max) return fallo(400, `${nombre[0].toUpperCase()}${nombre.slice(1)} admite hasta ${max} caracteres`, campo);
  if (nota && /[<>]/.test(nota)) return fallo(400, `No uses los signos < ni > en ${nombre}`, campo);
  return { nota };
}

// Las líneas del pedido, con el nombre que les da el proveedor. | EN: Order lines, with the supplier's names.
const lineasDe = (q, id) => q.all(`SELECT d."PedDetId" AS id, d."PedDetProId" AS producto_id, COALESCE(x."PrvArtNom", p."ProNom") AS nombre,
    COALESCE(u."UniMedAbr", 'und') AS unidad, d."PedDetCan" AS cantidad, d."PedDetResCan" AS cantidad_cotizada, d."PedDetResPre" AS precio_cotizado
  FROM "PedidoDetalle" d JOIN "Producto" p ON p."ProId" = d."PedDetProId"
  LEFT JOIN "ProveedorArticulo" x ON x."PrvArtId" = d."PedDetPrvArtId" LEFT JOIN "UnidadMedida" u ON u."UniMedId" = x."PrvArtUniMedId"
  WHERE d."PedDetPedId" = $1 ORDER BY d."PedDetOrd", d."PedDetId"`, [id]);

// El pedido bloqueado para negociarlo; empresaId limita a los de un proveedor. | EN: The order, locked.
const bloquear = (t, id, empresaId = null) => t.get(`SELECT o."PedId" AS id, o."PedCod" AS codigo, o."PedEst" AS estado, o."PedTip" AS tipo, o."PedRon" AS ronda,
    o."PedResEn" AS respondido_en, o."PedResMed" AS respuesta_medio, o."PedRecEn" AS rechazado_en, o."PedConEn" AS confirmado_en, o."PedEnvPor" AS enviado_por,
    v."PrvId" AS proveedor_id, v."PrvNom" AS proveedor
  FROM "Pedido" o JOIN "Proveedor" v ON v."PrvId" = o."PedPrvId"
  WHERE o."PedId" = $1 AND o."PedEnvEn" IS NOT NULL AND ($2::int IS NULL OR o."PedPrvId" = $2) FOR UPDATE OF o`, [id, empresaId]);

// Revisa una respuesta: { lineas: [{ producto_id, cantidad, precio }], fecha_entrega, nota } con todos los productos.
// Devuelve { error } o { lineas, fecha, nota, total, cotizado, noDisponibles }.
// EN: Checks an answer with every product; quantity 0 = unavailable, may offer more than asked.
function revisarRespuesta(lineas, b) {
  const f = revisarFecha(b.fecha_entrega); if (f.error) return f;
  const n = revisarNota(b.nota); if (n.error) return n;
  if (!Array.isArray(b.lineas)) return fallo(400, 'Responde cada producto', 'lineas');
  const porProducto = new Map(b.lineas.map(l => [Number(l?.producto_id), l]));
  if (porProducto.size !== b.lineas.length || lineas.length !== b.lineas.length || lineas.some(l => !porProducto.has(l.producto_id)))
    return fallo(400, 'Responde cada producto de la cotización una sola vez', 'lineas');
  const salida = [], cotizado = [], noDisponibles = [];
  let total = 0;
  for (const l of lineas) {
    const r = porProducto.get(l.producto_id), cantidad = Number(r.cantidad);
    if (!Number.isInteger(cantidad) || cantidad < 0 || cantidad > MAX_CANTIDAD)
      return fallo(400, `En «${l.nombre}» escribe cuántas puede entregar (0 si no hay), hasta ${num(MAX_CANTIDAD)}`, 'lineas');
    let precio = null;
    if (cantidad > 0) {
      precio = Number(r.precio);
      if (!Number.isInteger(precio) || precio < 1 || precio > MAX_PRECIO)
        return fallo(400, `El precio de «${l.nombre}» es un número entero de pesos, de 1 a ${num(MAX_PRECIO)}`, 'lineas');
      total += cantidad * precio;
      cotizado.push(`${l.nombre}: ${num(cantidad)} ${l.unidad} a ${pesos(precio)}${cantidad > l.cantidad ? ` (pedimos ${num(l.cantidad)})` : ''}`);
    } else noDisponibles.push(l.nombre);
    salida.push({ ...l, cantidad_cotizada: cantidad, precio_cotizado: precio });
  }
  return { lineas: salida, fecha: f.fecha, nota: n.nota, total, cotizado, noDisponibles };
}

// Guarda la respuesta (dentro de la transacción) y su documento; devuelve el id del documento.
// EN: Saves the answer (inside the transaction) and its document; returns the document id.
async function guardarRespuesta(t, req, o, r, { origen, medio }) {
  for (const l of r.lineas) await t.run('UPDATE "PedidoDetalle" SET "PedDetResCan" = $2, "PedDetResPre" = $3 WHERE "PedDetId" = $1', [l.id, l.cantidad_cotizada, l.precio_cotizado]);
  await t.run(`UPDATE "Pedido" SET "PedResEn" = now(), "PedResPor" = $2, "PedResFecEnt" = $3, "PedResNot" = $4, "PedResMed" = $5,
      "PedRecEn" = NULL, "PedRecPor" = NULL, "PedRecMot" = NULL, "PedActEn" = now(), "PedActPor" = $2 WHERE "PedId" = $1`, [o.id, req.usuario.id, r.fecha, r.nota, medio]);
  const doc = await t.get(`INSERT INTO "PedidoNegociacion" ("PedNegPedId", "PedNegRon", "PedNegTip", "PedNegOri", "PedNegMed", "PedNegFecEnt", "PedNegNot", "PedNegLin", "PedNegTot", "PedNegCrePor")
    VALUES ($1, $2, 'respuesta', $3, $4, $5, $6, $7, $8, $9) RETURNING "PedNegId" AS id`,
  [o.id, o.ronda, origen, medio, r.fecha, r.nota, JSON.stringify(foto(r.lineas)), r.total, req.usuario.id]);
  return doc.id;
}
// Las líneas como quedan en el documento. | EN: Lines as stored in the document.
const foto = lineas => lineas.map(l => ({ producto_id: l.producto_id, nombre: l.nombre, unidad: l.unidad, pedida: l.cantidad,
  cantidad: l.cantidad_cotizada ?? null, precio: l.precio_cotizado ?? null }));
const insertarDocumento = (t, req, o, { tipo, origen, nota, lineas }) => t.get(`INSERT INTO "PedidoNegociacion" ("PedNegPedId", "PedNegRon", "PedNegTip", "PedNegOri", "PedNegMed", "PedNegNot", "PedNegLin", "PedNegCrePor")
  VALUES ($1, $2, $3, $4, 'app', $5, $6, $7) RETURNING "PedNegId" AS id`, [o.id, o.ronda, tipo, origen, nota, JSON.stringify(foto(lineas)), req.usuario.id]);

// El historial de la negociación, del más viejo al más nuevo. paraProveedor: sin nombres de la empresa.
// EN: Negotiation history, oldest first. paraProveedor: no company staff names.
async function historial(q, pedidoId, { paraProveedor = false } = {}) {
  const filas = await q.all(`SELECT n."PedNegId" AS id, n."PedNegRon" AS ronda, n."PedNegTip" AS tipo, n."PedNegOri" AS origen, n."PedNegMed" AS medio,
      to_char(n."PedNegFecEnt", 'YYYY-MM-DD') AS fecha_entrega, n."PedNegNot" AS nota, n."PedNegLin" AS lineas, n."PedNegTot" AS total, n."PedNegCreEn" AS creado_en,
      ${persona('pf')} AS creado_por, a."ArcId" AS archivo_id, a."ArcNomOri" AS archivo_nombre, a."ArcMim" AS archivo_mime
    FROM "PedidoNegociacion" n LEFT JOIN "Perfil" pf ON pf."PerCueId" = n."PedNegCrePor"
    LEFT JOIN "Archivo" a ON a."ArcId" = n."PedNegArcId" AND a."ArcEliEn" IS NULL
    WHERE n."PedNegPedId" = $1 ORDER BY n."PedNegId"`, [pedidoId]);
  return filas.map(f => ({ ...f, total: f.total === null ? null : Number(f.total),
    creado_por: paraProveedor && f.origen === 'empresa' ? null : f.creado_por,
    archivo: f.archivo_id && !paraProveedor ? { id: f.archivo_id, nombre: f.archivo_nombre, mime: f.archivo_mime } : null,
    archivo_id: undefined, archivo_nombre: undefined, archivo_mime: undefined }));
}

// PDF «Cotización del proveedor» de una respuesta guardada. | EN: «Supplier quotation» PDF of a saved answer.
async function pdfCotizacion(negocio, req, pedidoId, docId) {
  const doc = await negocio.get(`SELECT n."PedNegRon" AS ronda, n."PedNegOri" AS origen, n."PedNegMed" AS medio, to_char(n."PedNegFecEnt", 'YYYY-MM-DD') AS fecha_entrega,
      n."PedNegNot" AS nota, n."PedNegLin" AS lineas, n."PedNegTot" AS total, n."PedNegCreEn" AS creado_en, ${persona('pf')} AS creado_por
    FROM "PedidoNegociacion" n LEFT JOIN "Perfil" pf ON pf."PerCueId" = n."PedNegCrePor"
    WHERE n."PedNegId" = $1 AND n."PedNegPedId" = $2 AND n."PedNegTip" = 'respuesta'`, [docId, pedidoId]);
  if (!doc) return null;
  const O = require('./orders'), info = await O.datosEnvio(negocio, req, pedidoId);
  const { pdfPedido } = require('./order-pdf');
  const quien = doc.origen === 'proveedor' ? `Respondida por ${info.pedido.proveedor.nombre} en el sistema${doc.creado_por ? ` (${doc.creado_por})` : ''}.`
    : `Llegó por ${MEDIOS[doc.medio]}; la registró ${doc.creado_por || 'la empresa'} en el sistema.`;
  return { codigo: info.pedido.codigo, ronda: doc.ronda, archivo: await pdfPedido({ ...info.pdf, titulo: 'Cotización del proveedor', codigo: info.pedido.codigo,
    realizado: fechaHora(doc.creado_en), pedido: null, lugar: null, nota: doc.nota, logo: await require('./logos').archivoLogo(negocio),
    cotizacion: { ronda: doc.ronda, entrega: fechaLarga(doc.fecha_entrega), total: Number(doc.total) },
    lineas: doc.lineas.map(l => ({ producto: l.nombre, articulo: null, cantidad: l.pedida, unidad: l.unidad, ofrece: l.cantidad, precio: l.precio })),
    pie: `${quien} Precios netos por unidad, con impuestos incluidos.` }) };
}

// Aviso del sistema por correo (ver identity/lib/notices.js). Sale después de guardar, en segundo plano: si el
// correo falla o no está configurado, la acción igual queda hecha.
// EN: System email notice, sent in the background after saving; a mail failure never undoes the action.
function avisar(req, cuerpo) {
  const { identidad } = require('./identity');
  identidad(req, 'POST', '/correo/aviso-pedido', cuerpo, 30000)
    .catch(e => console.error('No se pudo enviar el aviso del pedido:', e.message));
}
// Al proveedor, a sus correos registrados (si no tiene, no sale nada). | EN: To the supplier's registered emails.
async function avisarProveedor(negocio, req, pedidoId, evento, { filas = [], nota = null, conPdf = false, salvo = null } = {}) {
  const O = require('./orders'), info = await O.datosEnvio(negocio, req, pedidoId);
  const para = info.proveedor.correos.filter(c => c !== salvo);
  if (!para.length) return false;
  const pdf = conPdf ? (await O.pdfDe(negocio, info)).toString('base64') : null;
  avisar(req, { evento, pedido_id: pedidoId, codigo: info.pedido.codigo, proveedor: info.pedido.proveedor.nombre, para, filas, nota, ...(pdf ? { pdf } : {}) });
  return true;
}
// A la empresa: quien envió el pedido y los gerentes (los elige identidad). | EN: To the sender and the managers.
const avisarEmpresa = (req, o, evento, { filas = [], nota = null } = {}) =>
  avisar(req, { evento, pedido_id: o.id, codigo: o.codigo, proveedor: o.proveedor, enviado_por: o.enviado_por, filas, nota });

module.exports = { MAX_CANTIDAD, MAX_PRECIO, MEDIOS, MEDIOS_EXTERNOS, fallo, hoy, pesos, num, fechaLarga, revisarFecha, revisarNota, lineasDe, bloquear,
  revisarRespuesta, guardarRespuesta, insertarDocumento, historial, pdfCotizacion, auditar, avisarProveedor, avisarEmpresa };
