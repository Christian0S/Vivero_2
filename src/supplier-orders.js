// «Mis pedidos» del proveedor: solo lo que se le envió a su empresa (los borradores no le llegan) y nada interno: ni
// quién lo armó, ni el motivo de una anulación, ni el stock. El precio acordado se ve desde que es Pedido.
//   - Cotización: responde por producto cuántas puede entregar (0 = no disponible; puede ofrecer más de lo pedido) y a
//     qué precio, con la fecha en que podría entregar, o dice que no puede cotizar (con el motivo). Puede corregir la
//     respuesta mientras siga en Cotización; cada versión queda como documento (ver quotes.js). Si la empresa pide
//     cambios, vuelve a «por responder».
//   - Pedido: lo confirma con la fecha de entrega y, si le falta algo, cuántas entrega de ese producto. Es un aviso:
//     la cantidad pedida no cambia.
// EN: The supplier's «Mis pedidos»: only what was sent to their company, nothing internal; answer quotations and
// EN: confirm orders.
const Q = require('./quotes');
const { fallo, fechaLarga, num } = Q;
const R = require('./receiving');
const persona = a => `NULLIF(btrim(COALESCE(${a}."PerNom", '') || ' ' || COALESCE(${a}."PerApe", '')), '')`;

const CABECERA = `SELECT o."PedId" AS id, o."PedCod" AS codigo, o."PedEst" AS estado, o."PedTip" AS tipo, o."PedLugEnt" AS lugar_entrega,
    o."PedNot" AS nota, o."PedEnvEn" AS enviado_en, o."PedPedEn" AS pedido_en, o."PedAnuEn" AS anulado_en,
    o."PedResEn" AS respondido_en, to_char(o."PedResFecEnt", 'YYYY-MM-DD') AS respuesta_entrega, o."PedResNot" AS respuesta_nota,
    o."PedConEn" AS confirmado_en, to_char(o."PedConFecEnt", 'YYYY-MM-DD') AS fecha_entrega, o."PedConNot" AS confirmacion_nota,
    o."PedRon" AS ronda, o."PedResMed" AS respuesta_medio, o."PedRecEn" AS rechazado_en, o."PedRecMot" AS rechazo_motivo, o."PedCerEn" AS cerrado_en,
    ${persona('pr')} AS respondido_por, ${persona('pf')} AS confirmado_por,
    count(d."PedDetId")::int AS productos,
    count(d."PedDetId") FILTER (WHERE d."PedDetConCan" < d."PedDetCan")::int AS faltantes,
    CASE WHEN o."PedPedEn" IS NOT NULL THEN COALESCE(sum(d."PedDetCan" * d."PedDetPreUni"), 0)::bigint END AS total
  FROM "Pedido" o LEFT JOIN "PedidoDetalle" d ON d."PedDetPedId" = o."PedId"
  LEFT JOIN "Perfil" pr ON pr."PerCueId" = o."PedResPor" LEFT JOIN "Perfil" pf ON pf."PerCueId" = o."PedConPor"
  WHERE o."PedPrvId" = $1 AND o."PedEnvEn" IS NOT NULL`;
const AGRUPAR = 'GROUP BY o."PedId", pr."PerCueId", pf."PerCueId"';

// Lo que le falta hacer al proveedor. | EN: What the supplier still has to do.
const pendiente = o => (o.estado === 'cotizacion' && !o.respondido_en && !o.rechazado_en ? 'responder' : o.estado === 'pedido' && !o.confirmado_en ? 'confirmar' : null);

// Si la respuesta la registró la empresa, no se dice quién. | EN: Company-registered answers name nobody.
const forma = o => ({ ...o, pendiente: pendiente(o), respondido_por: o.respuesta_medio === 'app' ? o.respondido_por : null });

async function listar(negocio, empresaId) {
  return (await negocio.all(`${CABECERA} ${AGRUPAR} ORDER BY o."PedNum" DESC`, [empresaId])).map(forma);
}

async function uno(negocio, empresaId, id) {
  const o = await negocio.get(`${CABECERA} AND o."PedId" = $2 ${AGRUPAR}`, [empresaId, id]);
  if (!o) return null;
  const lineas = await negocio.all(`SELECT d."PedDetProId" AS producto_id, COALESCE(x."PrvArtNom", p."ProNom") AS nombre, u."UniMedAbr" AS unidad,
      d."PedDetCan" AS cantidad, d."PedDetPreUni" AS precio, CASE WHEN x."PrvArtAct" THEN x."PrvArtPreUni" END AS precio_catalogo,
      d."PedDetResCan" AS cantidad_cotizada, d."PedDetResPre" AS precio_cotizado, d."PedDetConCan" AS cantidad_confirmada,
      ${R.RECIBIDO} AS recibida, ${R.MAL} AS mal_estado
    FROM "PedidoDetalle" d JOIN "Producto" p ON p."ProId" = d."PedDetProId"
    LEFT JOIN "ProveedorArticulo" x ON x."PrvArtId" = d."PedDetPrvArtId" LEFT JOIN "UnidadMedida" u ON u."UniMedId" = x."PrvArtUniMedId"
    WHERE d."PedDetPedId" = $1 ORDER BY d."PedDetOrd", d."PedDetId"`, [id]);
  const acordado = !!o.pedido_en;
  return { ...forma(o), negociacion: await Q.historial(negocio, id, { paraProveedor: true }),
    recepciones: await R.recepciones(negocio, id, { conNombres: false }),
    lineas: lineas.map(l => ({ ...l, unidad: l.unidad || 'und',
      precio: acordado ? l.precio : null, precio_catalogo: l.precio_catalogo === null ? null : Math.round(Number(l.precio_catalogo)) })) };
}

const sobra = (b, permitidos) => Object.keys(b).filter(k => !permitidos.includes(k));
const NO_ESTADO = { anulada: 'Este pedido fue anulado', recibida: 'Este pedido ya se recibió', recibida_parcial: 'Este pedido ya se está recibiendo' };
const NO_COTIZACION = o => NO_ESTADO[o.estado] || 'Esta cotización ya pasó a pedido: ya no se cambia';

// Responde la cotización. lineas: [{ producto_id, cantidad, precio }] con todos los productos; cantidad 0 = no
// disponible (sin precio). | EN: Answers a quotation; every product, quantity 0 = unavailable.
async function responder(negocio, req, empresa, id, b) {
  b = b || {};
  const extra = sobra(b, ['lineas', 'fecha_entrega', 'nota']);
  if (extra.length) return fallo(400, `Campo no permitido: ${extra.join(', ')}`);
  const salida = await negocio.tx(async t => {
    const o = await Q.bloquear(t, id, empresa.id);
    if (!o) return fallo(404, 'El pedido no existe');
    if (o.estado !== 'cotizacion') return fallo(409, NO_COTIZACION(o));
    const r = Q.revisarRespuesta(await Q.lineasDe(t, id), b);
    if (r.error) return r;
    const documento = await Q.guardarRespuesta(t, req, o, r, { origen: 'proveedor', medio: 'app' });
    await Q.auditar(t, req, 'orden_respondida', id, { numero: o.codigo, proveedor: o.proveedor, entrega: fechaLarga(r.fecha), productos: r.lineas.length,
      ...(r.cotizado.length ? { cotizado: r.cotizado } : {}), ...(r.noDisponibles.length ? { no_disponibles: r.noDisponibles } : {}), ...(r.nota ? { nota: r.nota } : {}),
      ...(o.respondido_en ? { corrige: true } : {}), ...(o.ronda > 1 ? { ronda: o.ronda } : {}) });
    return { id, corrige: !!o.respondido_en, documento, o, r };
  });
  if (salida.error) return salida;
  const { o, r, ...resultado } = salida;
  Q.avisarEmpresa(req, o, 'respondida', { nota: r.nota, filas: [['Total cotizado', Q.pesos(r.total)], ['Podría entregar', fechaLarga(r.fecha)],
    ...(r.noDisponibles.length ? [['No disponibles', r.noDisponibles.join(', ')]] : []), ...(resultado.corrige ? [['Cambio', 'Corrigió su respuesta anterior']] : [])] });
  return resultado;
}

// No puede cotizar: queda el motivo y la empresa decide (pedir cambios o anular). | EN: Cannot quote, with a reason.
async function rechazar(negocio, req, empresa, id, b) {
  b = b || {};
  const extra = sobra(b, ['motivo']);
  if (extra.length) return fallo(400, `Campo no permitido: ${extra.join(', ')}`);
  const m = Q.revisarNota(b.motivo, { campo: 'motivo', min: 5, max: 300, nombre: 'el motivo' });
  if (m.error) return m;
  const salida = await negocio.tx(async t => {
    const o = await Q.bloquear(t, id, empresa.id);
    if (!o) return fallo(404, 'El pedido no existe');
    if (o.estado !== 'cotizacion') return fallo(409, NO_COTIZACION(o));
    if (o.rechazado_en) return fallo(409, 'Ya dijiste que no puedes cotizar este pedido');
    const lineas = await Q.lineasDe(t, id);
    await t.run('UPDATE "PedidoDetalle" SET "PedDetResCan" = NULL, "PedDetResPre" = NULL WHERE "PedDetPedId" = $1', [id]);
    await t.run(`UPDATE "Pedido" SET "PedRecEn" = now(), "PedRecPor" = $2, "PedRecMot" = $3, "PedResEn" = NULL, "PedResPor" = NULL, "PedResFecEnt" = NULL,
        "PedResNot" = NULL, "PedResMed" = NULL, "PedActEn" = now(), "PedActPor" = $2 WHERE "PedId" = $1`, [id, req.usuario.id, m.nota]);
    await Q.insertarDocumento(t, req, o, { tipo: 'rechazo', origen: 'proveedor', nota: m.nota, lineas: lineas.map(l => ({ ...l, cantidad_cotizada: null, precio_cotizado: null })) });
    await Q.auditar(t, req, 'orden_rechazada', id, { numero: o.codigo, proveedor: o.proveedor, motivo: m.nota, ...(o.respondido_en ? { retira_respuesta: true } : {}) });
    return { id, o };
  });
  if (salida.error) return salida;
  Q.avisarEmpresa(req, salida.o, 'rechazada', { nota: m.nota });
  return { id };
}

// Confirma el pedido. faltantes: [{ producto_id, cantidad }] con lo que sí entrega de los que le faltan (menos de lo
// pedido); los demás se entregan completos. | EN: Confirms the order; shortages say how many will be delivered.
async function confirmar(negocio, req, empresa, id, b) {
  b = b || {};
  const extra = sobra(b, ['faltantes', 'fecha_entrega', 'nota']);
  if (extra.length) return fallo(400, `Campo no permitido: ${extra.join(', ')}`);
  const f = Q.revisarFecha(b.fecha_entrega); if (f.error) return f;
  const n = Q.revisarNota(b.nota); if (n.error) return n;
  const pedidos = b.faltantes ?? [];
  if (!Array.isArray(pedidos)) return fallo(400, 'Los faltantes no son válidos', 'faltantes');
  const salida = await negocio.tx(async t => {
    const o = await Q.bloquear(t, id, empresa.id);
    if (!o) return fallo(404, 'El pedido no existe');
    if (o.estado !== 'pedido') return fallo(409, NO_ESTADO[o.estado] || 'Una cotización se responde; se confirma cuando pase a pedido');
    const lineas = await Q.lineasDe(t, id), porProducto = new Map();
    for (const x of pedidos) {
      const l = lineas.find(y => y.producto_id === Number(x?.producto_id));
      if (!l || porProducto.has(l.producto_id)) return fallo(400, 'Hay un faltante de un producto que no está en el pedido', 'faltantes');
      const cantidad = Number(x.cantidad);
      if (!Number.isInteger(cantidad) || cantidad < 0 || cantidad >= l.cantidad)
        return fallo(400, `En «${l.nombre}» escribe cuántas entregas, de 0 a ${num(l.cantidad - 1)}`, 'faltantes');
      porProducto.set(l.producto_id, cantidad);
    }
    const faltantes = [];
    for (const l of lineas) {
      const entrega = porProducto.get(l.producto_id) ?? l.cantidad;
      if (entrega < l.cantidad) faltantes.push(`${l.nombre}: entrega ${num(entrega)} de ${num(l.cantidad)} ${l.unidad}`);
      await t.run('UPDATE "PedidoDetalle" SET "PedDetConCan" = $2 WHERE "PedDetId" = $1', [l.id, entrega]);
    }
    await t.run(`UPDATE "Pedido" SET "PedConEn" = now(), "PedConPor" = $2, "PedConFecEnt" = $3, "PedConNot" = $4, "PedActEn" = now(), "PedActPor" = $2
      WHERE "PedId" = $1`, [id, req.usuario.id, f.fecha, n.nota]);
    await Q.auditar(t, req, 'orden_confirmada', id, { numero: o.codigo, proveedor: o.proveedor, entrega: fechaLarga(f.fecha), productos: lineas.length,
      ...(faltantes.length ? { faltantes } : {}), ...(n.nota ? { nota: n.nota } : {}), ...(o.confirmado_en ? { corrige: true } : {}) });
    return { id, corrige: !!o.confirmado_en, faltantes, o };
  });
  if (salida.error) return salida;
  const { o, faltantes, ...resultado } = salida;
  Q.avisarEmpresa(req, o, 'confirmada', { nota: n.nota, filas: [['Entrega', fechaLarga(f.fecha)], ['Faltantes', faltantes.length ? faltantes.join('; ') : 'Ninguno: entrega todo'],
    ...(resultado.corrige ? [['Cambio', 'Cambió su confirmación anterior']] : [])] });
  return { ...resultado, faltantes: faltantes.length };
}

// Una cotización que dio el proveedor (o que registró la empresa), en PDF. | EN: A quotation document as PDF.
const pdfCotizacion = (negocio, req, id, docId) => Q.pdfCotizacion(negocio, req, id, docId);

module.exports = { listar, uno, responder, rechazar, confirmar, pendiente, pdfCotizacion };
