// Recepción de pedidos. Lo que llega de un pedido se registra en una o varias entregas: por producto, cuántas llegaron
// buenas y cuántas en mal estado. Las buenas suman al stock del producto (un solo stock, venga de quien venga) y
// cuentan para completar el pedido: con todo lo pedido queda «Recibido»; si no, «Recibido en parte». Si lo que falta
// ya no va a llegar, quien puede lo cierra con faltantes (con motivo). Al registrar la entrega se le avisa al
// proveedor por WhatsApp o por correo (con una plantilla), y además le llega el aviso del sistema.
// Quien recibe no ve precios; el proveedor solo lo ve quien ve las órdenes de compra.
// EN: Order receiving: one or more deliveries; good units add to stock; close with shortages; supplier gets a notice.
const Q = require('./quotes');
const { tiene } = require('../shared/auth');

const RECIBIBLES = ['pedido', 'recibida_parcial'];
const MAX = 100000;
const fallo = Q.fallo;
const persona = a => `NULLIF(btrim(COALESCE(${a}."PerNom", '') || ' ' || COALESCE(${a}."PerApe", '')), '')`;
const ETIQUETAS = { pedido: 'Pedido', recibida_parcial: 'Recibido en parte', recibida: 'Recibido' };
const auditar = (t, req, accion, id, detalle) => t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, $2, 'orden', $3, $4)`,
  [req.usuario.id, accion, id, JSON.stringify(detalle)]);
const unidades = n => `${n.toLocaleString('es-CO')}`;

// Lo recibido de cada línea (solo las buenas cuentan para completar). | EN: Received per line; only good units count.
const RECIBIDO = `COALESCE((SELECT sum(r."RecDetCan") FROM "RecepcionDetalle" r WHERE r."RecDetPedDetId" = d."PedDetId"), 0)::int`;
const MAL = `COALESCE((SELECT sum(r."RecDetMal") FROM "RecepcionDetalle" r WHERE r."RecDetPedDetId" = d."PedDetId"), 0)::int`;

const CABECERA = `SELECT o."PedId" AS id, o."PedCod" AS codigo, o."PedEst" AS estado, o."PedTip" AS tipo, o."PedLugEnt" AS lugar_entrega,
    o."PedPedEn" AS pedido_en, o."PedConEn" AS confirmado_en, to_char(COALESCE(o."PedConFecEnt", o."PedResFecEnt"), 'YYYY-MM-DD') AS fecha_entrega,
    o."PedCerEn" AS cerrado_en, o."PedCerMot" AS cierre_motivo, ${persona('pc')} AS cerrado_por, o."PedCosEn" AS costo_en,
    v."PrvId" AS proveedor_id, v."PrvNom" AS proveedor,
    (SELECT count(*) FROM "PedidoDetalle" d WHERE d."PedDetPedId" = o."PedId")::int AS productos,
    (SELECT COALESCE(sum(d."PedDetCan"), 0) FROM "PedidoDetalle" d WHERE d."PedDetPedId" = o."PedId")::int AS pedidas,
    (SELECT COALESCE(sum(LEAST(${RECIBIDO}, d."PedDetCan")), 0) FROM "PedidoDetalle" d WHERE d."PedDetPedId" = o."PedId")::int AS recibidas,
    (SELECT max(r."RecEn") FROM "Recepcion" r WHERE r."RecPedId" = o."PedId") AS ultima_recepcion
  FROM "Pedido" o JOIN "Proveedor" v ON v."PrvId" = o."PedPrvId" LEFT JOIN "Perfil" pc ON pc."PerCueId" = o."PedCerPor"`;

// Sin «Ver las órdenes de compra» no se muestra el proveedor; si el costo final ya se confirmó, solo lo sabe quien
// puede confirmarlo. | EN: Supplier only for those who see orders; final cost status only for who confirms it.
const forma = (req, o) => {
  const { proveedor_id, proveedor, costo_en, ...resto } = o;
  return { ...resto, faltan: Math.max(o.pedidas - o.recibidas, 0), ...(tiene(req.usuario, 'ordenes.ver') ? { proveedor: { id: proveedor_id, nombre: proveedor } } : {}),
    ...(tiene(req.usuario, 'ordenes.costo') ? { costo_en } : {}) };
};

// Lo que espera mercancía primero (por fecha de entrega), luego lo recibido (lo último arriba).
// EN: Waiting orders first (by delivery date), then received ones (latest first).
async function listar(negocio, req) {
  const filas = await negocio.all(`${CABECERA} WHERE o."PedEst" IN ('pedido', 'recibida_parcial', 'recibida')
    ORDER BY (o."PedEst" = 'recibida'), CASE WHEN o."PedEst" <> 'recibida' THEN COALESCE(o."PedConFecEnt", o."PedResFecEnt") END NULLS LAST,
      CASE WHEN o."PedEst" = 'recibida' THEN o."PedActEn" END DESC, o."PedNum" DESC`);
  return filas.map(o => forma(req, o));
}

async function lineas(q, id) {
  return q.all(`SELECT d."PedDetId" AS id, d."PedDetProId" AS producto_id, p."ProNom" AS producto, p."ProAli" AS alias, p."ProSto" AS stock,
      COALESCE(u."UniMedAbr", 'und') AS unidad, d."PedDetCan" AS cantidad, d."PedDetConCan" AS cantidad_confirmada, ${RECIBIDO} AS recibida, ${MAL} AS mal_estado
    FROM "PedidoDetalle" d JOIN "Producto" p ON p."ProId" = d."PedDetProId"
    LEFT JOIN "ProveedorArticulo" x ON x."PrvArtId" = d."PedDetPrvArtId" LEFT JOIN "UnidadMedida" u ON u."UniMedId" = x."PrvArtUniMedId"
    WHERE d."PedDetPedId" = $1 ORDER BY d."PedDetOrd", d."PedDetId"`, [id]);
}

// Las entregas de un pedido, la más vieja primero. conNombres: false para el proveedor (no ve quién recibió ni nota).
// EN: Deliveries of an order, oldest first; the supplier sees neither who received nor the note.
async function recepciones(q, id, { conNombres = true } = {}) {
  const rs = await q.all(`SELECT r."RecId" AS id, r."RecEn" AS recibido_en, r."RecNot" AS nota, ${persona('pf')} AS recibido_por
    FROM "Recepcion" r LEFT JOIN "Perfil" pf ON pf."PerCueId" = r."RecPor" WHERE r."RecPedId" = $1 ORDER BY r."RecEn", r."RecId"`, [id]);
  if (!rs.length) return [];
  const det = await q.all(`SELECT x."RecDetRecId" AS recepcion_id, p."ProNom" AS producto, x."RecDetCan" AS buenas, x."RecDetMal" AS mal_estado
    FROM "RecepcionDetalle" x JOIN "PedidoDetalle" d ON d."PedDetId" = x."RecDetPedDetId" JOIN "Producto" p ON p."ProId" = d."PedDetProId"
    WHERE x."RecDetRecId" = ANY($1) ORDER BY d."PedDetOrd", d."PedDetId"`, [rs.map(r => r.id)]);
  return rs.map(r => ({ id: r.id, recibido_en: r.recibido_en, ...(conNombres ? { recibido_por: r.recibido_por, nota: r.nota } : {}),
    lineas: det.filter(x => x.recepcion_id === r.id).map(({ recepcion_id, ...x }) => x) }));
}

// Lo que hace falta para el mensaje al proveedor: su WhatsApp y correos, las plantillas y los datos que las llenan
// (sin precios). {recibido} y {faltan} los pone la pantalla con lo que se escribe.
// EN: What the supplier message needs: WhatsApp, emails, templates and their data (no prices).
async function aviso(negocio, req, id) {
  const O = require('./orders');
  const o = await negocio.get(`SELECT "PedEst" AS estado FROM "Pedido" WHERE "PedId" = $1`, [id]);
  if (!o || !RECIBIBLES.includes(o.estado)) return fallo(404, 'El pedido no existe o no espera mercancía');
  const info = await O.datosEnvio(negocio, req, id);
  const { productos, lugar, nota, ...datos } = info.datos;
  return { proveedor: { nombre: info.pedido.proveedor.nombre, activo: info.proveedor.activo, whatsapp: info.proveedor.whatsapp, correos: info.proveedor.correos },
    plantillas: info.plantillas, max_envio: info.max_envio, datos };
}

// El correo al proveedor, sin PDF; si no sale, se lanza el error y nada queda guardado.
// EN: The email to the supplier, without PDF; if it fails, nothing is saved.
async function enviarCorreo(req, info, codigo, m) {
  const { identidad, ErrorServicio } = require('./identity');
  const r = await identidad(req, 'POST', '/correo/pedido', { para: m.para, responder: info.responder, tipo: 'recibido', codigo, texto: m.texto }, 30000);
  if (r.estado === 'no_configurado') throw new ErrorServicio('El correo no está configurado: avísale por WhatsApp o pídele al administrador que lo configure', 409);
  if (r.estado !== 'enviado') throw new ErrorServicio(`No se pudo enviar el correo: ${r.mensaje}`, 502);
  return r;
}

async function uno(negocio, req, id) {
  const o = await negocio.get(`${CABECERA} WHERE o."PedId" = $1 AND o."PedEst" IN ('pedido', 'recibida_parcial', 'recibida')`, [id]);
  if (!o) return null;
  const ls = await lineas(negocio, id);
  return { ...forma(req, o), lineas: ls.map(l => ({ ...l, faltan: Math.max(l.cantidad - l.recibida, 0) })), recepciones: await recepciones(negocio, id) };
}

// Un entero entre 0 y MAX; vacío es 0. | EN: An integer 0..MAX; empty is 0.
const entero = v => (v === undefined || v === null || v === '' ? 0 : Number.isInteger(v) && v >= 0 && v <= MAX ? v : null);

// Registra una entrega: { lineas: [{ producto_id, buenas, mal_estado }], nota }. Solo van los productos que llegaron.
// EN: Records a delivery; only the products that arrived are sent.
async function recibir(negocio, req, id, b) {
  b = b || {};
  const extra = Object.keys(b).filter(k => !['lineas', 'nota', 'medio', 'texto', 'plantilla_id', 'para'].includes(k));
  if (extra.length) return fallo(400, `Campo no permitido: ${extra.join(', ')}`);
  const n = Q.revisarNota(b.nota); if (n.error) return n;
  if (!Array.isArray(b.lineas) || !b.lineas.length || b.lineas.length > 200) return fallo(400, 'Escribe cuántas llegaron de cada producto', 'lineas');
  // El mensaje al proveedor: WhatsApp o correo. Solo si no tiene ninguno (o está inactivo) se recibe sin mensaje.
  // EN: The supplier message: WhatsApp or email; without either (or inactive), receiving goes on without one.
  const O = require('./orders'), info = await O.datosEnvio(negocio, req, id);
  if (!info) return fallo(404, 'El pedido no existe o aún no es un pedido');
  const puedeMensaje = info.proveedor.activo && (info.proveedor.whatsapp || info.proveedor.correos.length);
  let m = null;
  if (puedeMensaje) {
    if (b.medio === 'ninguno' || b.medio == null) return fallo(400, 'Elige cómo avisarle al proveedor: WhatsApp o correo', 'medio');
    m = O.revisarMensaje(info, b);
    if (m.error) return m;
  } else if (b.medio != null && b.medio !== 'ninguno') return fallo(409, `${info.pedido.proveedor.nombre} no tiene WhatsApp ni correo activos: registra la entrega sin mensaje`, 'medio');
  const salida = await negocio.tx(async t => {
    const o = await t.get(`SELECT o."PedId" AS id, o."PedCod" AS codigo, o."PedEst" AS estado, v."PrvNom" AS proveedor
      FROM "Pedido" o JOIN "Proveedor" v ON v."PrvId" = o."PedPrvId" WHERE o."PedId" = $1 FOR UPDATE OF o`, [id]);
    if (!o || !['pedido', 'recibida_parcial', 'recibida', 'anulada'].includes(o.estado)) return fallo(404, 'El pedido no existe o aún no es un pedido');
    if (!RECIBIBLES.includes(o.estado)) return fallo(409, o.estado === 'anulada' ? 'El pedido está anulado: no se recibe' : 'El pedido ya está recibido');
    const ls = await lineas(t, id), porProducto = new Map(ls.map(l => [l.producto_id, l]));
    const vistos = new Set(), llegan = [];
    for (const x of b.lineas) {
      const l = porProducto.get(Number(x?.producto_id));
      if (!l || vistos.has(l.producto_id)) return fallo(400, 'Hay un producto que no es de este pedido o está repetido', 'lineas');
      vistos.add(l.producto_id);
      const buenas = entero(x.buenas), mal = entero(x.mal_estado);
      if (buenas === null || mal === null) return fallo(400, `Revisa las cantidades de «${l.producto}» (números enteros de 0 a ${MAX.toLocaleString('es-CO')})`, `linea-${l.producto_id}`);
      if (buenas + mal > 0) llegan.push({ ...l, buenas, mal });
    }
    if (!llegan.length) return fallo(400, 'Escribe cuántas llegaron de al menos un producto', 'lineas');
    const rec = await t.get('INSERT INTO "Recepcion" ("RecPedId", "RecNot", "RecPor") VALUES ($1, $2, $3) RETURNING "RecId" AS id', [id, n.nota, req.usuario.id]);
    for (const l of llegan) {
      await t.run('INSERT INTO "RecepcionDetalle" ("RecDetRecId", "RecDetPedDetId", "RecDetCan", "RecDetMal") VALUES ($1, $2, $3, $4)', [rec.id, l.id, l.buenas, l.mal]);
      if (l.buenas) await t.run('UPDATE "Producto" SET "ProSto" = "ProSto" + $2 WHERE "ProId" = $1', [l.producto_id, l.buenas]);
    }
    // Completo cuando de cada producto llegaron al menos las pedidas (buenas). | EN: Complete when every line is met.
    const despues = await lineas(t, id);
    const estado = despues.every(l => l.recibida >= l.cantidad) ? 'recibida' : 'recibida_parcial';
    await t.run('UPDATE "Pedido" SET "PedEst" = $2, "PedActEn" = now(), "PedActPor" = $3 WHERE "PedId" = $1', [id, estado, req.usuario.id]);
    const recibido = llegan.map(l => `${l.producto}: ${unidades(l.buenas)} ${l.unidad}${l.mal ? ` y ${unidades(l.mal)} en mal estado` : ''}`);
    if (m?.medio === 'correo') await enviarCorreo(req, info, o.codigo, m);
    if (m) await O.anotarContacto(t, req, info.pedido, m, `Aviso de la entrega del pedido ${o.codigo} enviado por correo a ${m.para}.`);
    await auditar(t, req, 'orden_recibida', id, { numero: o.codigo, proveedor: o.proveedor, ...(o.estado !== estado ? { estado: [ETIQUETAS[o.estado], ETIQUETAS[estado]] } : {}),
      medio: m ? (m.medio === 'whatsapp' ? 'WhatsApp' : 'Correo') : 'Sin mensaje (el proveedor no tiene WhatsApp ni correo activos)', ...(m ? { para: m.para } : {}),
      ...(m?.plantilla ? { plantilla: m.plantilla.nombre } : {}),
      recibido, stock: llegan.filter(l => l.buenas).map(l => `${l.producto}: ${unidades(l.stock)} → ${unidades(l.stock + l.buenas)}`),
      ...(estado === 'recibida_parcial' ? { faltan: despues.filter(l => l.recibida < l.cantidad).map(l => `${l.producto}: ${unidades(l.cantidad - l.recibida)} ${l.unidad}`) } : {}),
      ...(n.nota ? { nota: n.nota } : {}) });
    return { id, estado, llegan, despues };
  });
  if (salida.error) return salida;
  // Aviso del sistema al proveedor, sin la nota (es interna). | EN: System notice to the supplier, without the note.
  const filas = [['Recibimos', salida.llegan.map(l => `${l.producto}: ${unidades(l.buenas)} ${l.unidad}${l.mal ? ` (${unidades(l.mal)} en mal estado)` : ''}`).join('; ')],
    ['Estado', salida.estado === 'recibida' ? 'Recibido completo' : `Recibido en parte; faltan ${salida.despues.filter(l => l.recibida < l.cantidad)
      .map(l => `${unidades(l.cantidad - l.recibida)} ${l.unidad} de ${l.producto}`).join(', ')}`]];
  const aviso = await Q.avisarProveedor(negocio, req, id, 'recibido', { filas, salvo: m?.medio === 'correo' ? m.para : null });
  return { id, aviso, medio: m?.medio ?? null, para: m?.para ?? null };
}

// Cierra un pedido recibido en parte: lo que falta ya no llegará. | EN: Closes a partly received order.
async function cerrar(negocio, req, id, b) {
  const m = Q.revisarNota(b?.motivo, { campo: 'motivo', min: 5, max: 300, nombre: 'el motivo' }); if (m.error) return m;
  return negocio.tx(async t => {
    const o = await t.get(`SELECT o."PedId" AS id, o."PedCod" AS codigo, o."PedEst" AS estado, v."PrvNom" AS proveedor
      FROM "Pedido" o JOIN "Proveedor" v ON v."PrvId" = o."PedPrvId" WHERE o."PedId" = $1 FOR UPDATE OF o`, [id]);
    if (!o || !['pedido', 'recibida_parcial', 'recibida'].includes(o.estado)) return fallo(404, 'El pedido no existe o aún no es un pedido');
    if (o.estado !== 'recibida_parcial') return fallo(409, o.estado === 'recibida' ? 'El pedido ya está recibido' : 'Solo se cierra un pedido recibido en parte: si no llegó nada, anúlalo');
    const ls = await lineas(t, id);
    await t.run(`UPDATE "Pedido" SET "PedEst" = 'recibida', "PedCerEn" = now(), "PedCerPor" = $2, "PedCerMot" = $3, "PedActEn" = now(), "PedActPor" = $2
      WHERE "PedId" = $1`, [id, req.usuario.id, m.nota]);
    await auditar(t, req, 'orden_cerrada', id, { numero: o.codigo, proveedor: o.proveedor, estado: [ETIQUETAS.recibida_parcial, 'Recibido con faltantes'],
      faltan: ls.filter(l => l.recibida < l.cantidad).map(l => `${l.producto}: ${unidades(l.cantidad - l.recibida)} ${l.unidad}`), motivo: m.nota });
    return { id };
  });
}

module.exports = { RECIBIBLES, listar, uno, aviso, recibir, cerrar, recepciones, RECIBIDO, MAL };
