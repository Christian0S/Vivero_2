// Órdenes de compra. Los pasos: Borrador → Cotización → Pedido → Recibido en parte → Recibido (o Anulado).
// Un borrador todavía no es un pedido: se arma, se edita y no tiene número. Al enviarlo al proveedor nace el
// consecutivo, con un código que dice de quién salió y cuándo (PED-Empresa-ddmmaaaa-hhmm-0001):
//   - «Solicitar cotización» lo deja en Cotización; luego «Pasar a pedido» ajusta los precios y lo confirma.
//   - «Pedido urgente» lo deja de una vez en Pedido, con el lugar de entrega.
// La cotización se negocia (ver quotes.js): el proveedor responde en su portal o la empresa registra lo que llegó por
// fuera; si no está de acuerdo, la empresa pide cambios y empieza otra ronda. Al proveedor le llegan avisos del sistema
// por correo cuando se le pide una cotización, se le piden cambios, pasa a pedido o se anula.
// Cada pedido es para un solo proveedor: al armarlo con productos de varios proveedores se crea un borrador por cada
// uno, todo o nada. El precio es el neto del proveedor (ya incluye impuestos): no se calcula IVA. Nada se borra.
// EN: Purchase orders: Draft → Quotation → Order → Received. The number is born when first sent to the supplier.
const Q = require('./quotes');
const R = require('./receiving');
const ZONA = 'America/Bogota';
const ESTADOS = ['borrador', 'cotizacion', 'pedido', 'recibida_parcial', 'recibida', 'anulada'];
// En palabras, para la auditoría. | EN: In words, for the audit.
const ETIQUETAS = { borrador: 'Borrador', cotizacion: 'Cotización', pedido: 'Pedido', recibida_parcial: 'Recibido en parte', recibida: 'Recibido', anulada: 'Anulado' };
// Abiertos: los que aún esperan mercancía. | EN: Open: still waiting for goods.
const ABIERTOS = ['borrador', 'cotizacion', 'pedido', 'recibida_parcial'];
const MAX_LINEAS = 200, MAX_CANTIDAD = 100000, MAX_PRECIO = 100000000;

const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: ZONA });
// Cómo se nombra en pantallas y registros: el código, o «Borrador #id» si aún no se envía.
// EN: How it is named: its code, or «Borrador #id» while unsent.
const referencia = o => o.codigo || `Borrador #${o.id}`;
const fallo = (status, error, campo) => ({ status, error, ...(campo ? { campo } : {}) });

// Productos que se pueden pedir y sus proveedores activos, con el precio de catálogo. Primero los que están bajo su
// mínimo. «en_pedidos»: unidades ya pedidas en pedidos abiertos, para no pedir dos veces.
async function opciones(negocio) {
  const productos = await negocio.all(`SELECT p."ProId" AS id, p."ProNom" AS nombre, p."ProAli" AS alias, p."ProSto" AS stock, p."ProStoMin" AS stock_minimo,
      p."ProPreBas" AS costo, c."CatNom" AS categoria,
      COALESCE((SELECT sum(GREATEST(d."PedDetCan" - ${R.RECIBIDO}, 0)) FROM "PedidoDetalle" d JOIN "Pedido" o ON o."PedId" = d."PedDetPedId"
        WHERE d."PedDetProId" = p."ProId" AND o."PedEst" = ANY($1)), 0)::int AS en_pedidos
    FROM "Producto" p LEFT JOIN "Categoria" c ON c."CatId" = p."ProCatId"
    WHERE p."ProAct" ORDER BY (p."ProSto" < p."ProStoMin") DESC, lower(p."ProNom")`, [ABIERTOS]);
  const fuentes = await negocio.all(`SELECT a."AbaProId" AS producto_id, v."PrvId" AS id, v."PrvNom" AS nombre,
      CASE WHEN x."PrvArtAct" THEN x."PrvArtId" END AS articulo_id, CASE WHEN x."PrvArtAct" THEN x."PrvArtNom" END AS articulo,
      CASE WHEN x."PrvArtAct" THEN x."PrvArtPreUni" END AS precio, CASE WHEN x."PrvArtAct" THEN u."UniMedAbr" END AS unidad
    FROM "Abastecimiento" a JOIN "Proveedor" v ON v."PrvId" = a."AbaPrvId"
    LEFT JOIN "ProveedorArticulo" x ON x."PrvArtId" = a."AbaPrvArtId" LEFT JOIN "UnidadMedida" u ON u."UniMedId" = x."PrvArtUniMedId"
    WHERE a."AbaAct" AND v."PrvAct" ORDER BY lower(v."PrvNom")`);
  const por = new Map();
  for (const f of fuentes) { if (!por.has(f.producto_id)) por.set(f.producto_id, []); const { producto_id, ...resto } = f; por.get(producto_id).push(resto); }
  return productos.map(p => ({ ...p, bajo_minimo: p.stock < p.stock_minimo, proveedores: por.get(p.id) || [] }));
}

const TOTALES = `COALESCE(sum(d."PedDetCan" * d."PedDetPreUni"), 0)::bigint AS total, count(d."PedDetId")::int AS productos,
  count(d."PedDetId") FILTER (WHERE d."PedDetConCan" < d."PedDetCan")::int AS faltantes,
  COALESCE(array_agg(pp."ProNom" ORDER BY d."PedDetOrd", d."PedDetId") FILTER (WHERE pp."ProId" IS NOT NULL), '{}') AS nombres`;
const persona = a => `NULLIF(btrim(COALESCE(${a}."PerNom", '') || ' ' || COALESCE(${a}."PerApe", '')), '')`;
const CABECERA = `SELECT o."PedId" AS id, o."PedNum" AS numero, o."PedCod" AS codigo, o."PedEst" AS estado, o."PedTip" AS tipo, o."PedLugEnt" AS lugar_entrega,
    o."PedNot" AS nota, o."PedCreEn" AS creado_en, o."PedActEn" AS actualizado_en, o."PedAnuEn" AS anulado_en, o."PedAnuMot" AS anulado_motivo,
    o."PedEnvEn" AS enviado_en, o."PedEnvMed" AS medio_envio, o."PedPedEn" AS pedido_en,
    o."PedResEn" AS respondido_en, to_char(o."PedResFecEnt", 'YYYY-MM-DD') AS respuesta_entrega, o."PedResNot" AS respuesta_nota,
    o."PedConEn" AS confirmado_en, to_char(o."PedConFecEnt", 'YYYY-MM-DD') AS fecha_entrega, o."PedConNot" AS confirmacion_nota,
    o."PedRon" AS ronda, o."PedResMed" AS respuesta_medio, o."PedRecEn" AS rechazado_en, o."PedRecMot" AS rechazo_motivo,
    o."PedCerEn" AS cerrado_en, o."PedCerMot" AS cierre_motivo,
    o."PedCosEn" AS costo_en, o."PedCosDes" AS descuento, o."PedCosFle" AS flete, o."PedCosNot" AS costo_nota,
    COALESCE(sum(d."PedDetResCan"::bigint * d."PedDetResPre") FILTER (WHERE o."PedResEn" IS NOT NULL), 0)::bigint AS total_cotizado,
    v."PrvId" AS proveedor_id, v."PrvNom" AS proveedor, v."PrvAct" AS proveedor_activo,
    ${persona('pc')} AS creado_por, ${persona('pa')} AS anulado_por, ${persona('pe')} AS enviado_por, ${persona('pd')} AS pedido_por,
    ${persona('pr')} AS respondido_por, ${persona('pf')} AS confirmado_por, ${TOTALES}
  FROM "Pedido" o JOIN "Proveedor" v ON v."PrvId" = o."PedPrvId" LEFT JOIN "PedidoDetalle" d ON d."PedDetPedId" = o."PedId" LEFT JOIN "Producto" pp ON pp."ProId" = d."PedDetProId"
  LEFT JOIN "Perfil" pc ON pc."PerCueId" = o."PedCrePor" LEFT JOIN "Perfil" pa ON pa."PerCueId" = o."PedAnuPor"
  LEFT JOIN "Perfil" pe ON pe."PerCueId" = o."PedEnvPor" LEFT JOIN "Perfil" pd ON pd."PerCueId" = o."PedPedPor"
  LEFT JOIN "Perfil" pr ON pr."PerCueId" = o."PedResPor" LEFT JOIN "Perfil" pf ON pf."PerCueId" = o."PedConPor"`;
const AGRUPAR = 'GROUP BY o."PedId", v."PrvId", pc."PerCueId", pa."PerCueId", pe."PerCueId", pd."PerCueId", pr."PerCueId", pf."PerCueId"';
const forma = o => {
  const { proveedor_id, proveedor, proveedor_activo, ...resto } = o;
  return { ...resto, referencia: referencia(o), proveedor: { id: proveedor_id, nombre: proveedor, activo: proveedor_activo } };
};

// Primero los borradores (lo que falta enviar), luego por número. | EN: Drafts first, then by number.
async function listar(negocio) {
  return (await negocio.all(`${CABECERA} ${AGRUPAR} ORDER BY o."PedNum" DESC NULLS FIRST, o."PedId" DESC`)).map(forma);
}

async function uno(negocio, id) {
  const o = await negocio.get(`${CABECERA} WHERE o."PedId" = $1 ${AGRUPAR}`, [id]);
  if (!o) return null;
  const lineas = await negocio.all(`SELECT d."PedDetId" AS id, d."PedDetProId" AS producto_id, p."ProNom" AS producto, p."ProAli" AS alias, p."ProSto" AS stock, p."ProStoMin" AS stock_minimo,
      d."PedDetPrvArtId" AS articulo_id, x."PrvArtNom" AS articulo, u."UniMedAbr" AS unidad, d."PedDetCan" AS cantidad, d."PedDetPreUni" AS precio,
      d."PedDetPreCat" AS precio_catalogo, d."PedDetResCan" AS cantidad_cotizada, d."PedDetResPre" AS precio_cotizado, d."PedDetConCan" AS cantidad_confirmada,
      d."PedDetPreFin" AS precio_final, d."PedDetCosUni" AS costo_unitario, d."PedDetFleUni" AS flete_unitario, ${R.RECIBIDO} AS recibida, ${R.MAL} AS mal_estado
    FROM "PedidoDetalle" d JOIN "Producto" p ON p."ProId" = d."PedDetProId"
    LEFT JOIN "ProveedorArticulo" x ON x."PrvArtId" = d."PedDetPrvArtId" LEFT JOIN "UnidadMedida" u ON u."UniMedId" = x."PrvArtUniMedId"
    WHERE d."PedDetPedId" = $1 ORDER BY d."PedDetOrd", d."PedDetId"`, [id]);
  const quien = o.cerrado_en || o.costo_en ? await negocio.get(`SELECT ${persona('pf')} AS cierre, ${persona('pk')} AS costo FROM "Pedido" o
    LEFT JOIN "Perfil" pf ON pf."PerCueId" = o."PedCerPor" LEFT JOIN "Perfil" pk ON pk."PerCueId" = o."PedCosPor" WHERE o."PedId" = $1`, [id]) : null;
  return { ...forma(o), ...(o.cerrado_en ? { cerrado_por: quien.cierre } : {}), ...(o.costo_en ? { costo_por: quien.costo } : {}), negociacion: await Q.historial(negocio, id), recepciones: await R.recepciones(negocio, id), lineas: lineas.map(l => ({ ...l, precio_cambiado: l.precio_catalogo !== null && Math.round(l.precio_catalogo) !== l.precio,
    subtotal: l.cantidad * l.precio })) };
}

// La nota del pedido. Devuelve { error } o { nota }. | EN: The order note.
function cabecera(b) {
  let nota = b.nota ?? null;
  if (nota !== null && typeof nota !== 'string') return fallo(400, 'La nota no es válida', 'nota');
  nota = nota?.trim() || null;
  if (nota && nota.length > 500) return fallo(400, 'La nota admite hasta 500 caracteres', 'nota');
  if (nota && /[<>]/.test(nota)) return fallo(400, 'No uses los signos < ni > en la nota', 'nota');
  return { nota };
}

// Revisa las líneas contra la base: producto activo, proveedor activo que lo suministra, cantidad y precio.
// proveedorFijo: al editar un borrador, todas las líneas son de su proveedor.
// Devuelve { error } o { lineas: [{ producto, proveedor, articulo_id, precio_catalogo, cantidad, precio }] }.
async function revisarLineas(t, lineas, proveedorFijo = null) {
  if (!Array.isArray(lineas) || !lineas.length) return fallo(400, 'Agrega al menos un producto al pedido', 'lineas');
  if (lineas.length > MAX_LINEAS) return fallo(400, `Un pedido admite hasta ${MAX_LINEAS} productos`, 'lineas');
  const salida = [], vistos = new Set();
  for (const l of lineas) {
    const pid = Number(l?.producto_id), vid = proveedorFijo ?? Number(l?.proveedor_id);
    if (!Number.isInteger(pid) || pid < 1) return fallo(400, 'Hay un producto que no es válido', 'lineas');
    if (!Number.isInteger(vid) || vid < 1) return fallo(400, 'Elige el proveedor de cada producto', 'lineas');
    const llave = `${vid}:${pid}`;
    const f = await t.get(`SELECT p."ProId" AS id, p."ProNom" AS nombre, p."ProAct" AS activo, p."ProPreBas" AS costo,
        v."PrvId" AS proveedor_id, v."PrvNom" AS proveedor, v."PrvAct" AS proveedor_activo, a."AbaAct" AS suministra,
        CASE WHEN x."PrvArtAct" THEN x."PrvArtId" END AS articulo_id, CASE WHEN x."PrvArtAct" THEN x."PrvArtPreUni" END AS precio_catalogo
      FROM "Producto" p CROSS JOIN "Proveedor" v
      LEFT JOIN "Abastecimiento" a ON a."AbaProId" = p."ProId" AND a."AbaPrvId" = v."PrvId"
      LEFT JOIN "ProveedorArticulo" x ON x."PrvArtId" = a."AbaPrvArtId"
      WHERE p."ProId" = $1 AND v."PrvId" = $2`, [pid, vid]);
    if (!f) return fallo(400, 'Hay un producto o un proveedor que no existe', 'lineas');
    if (!f.activo) return fallo(400, `«${f.nombre}» está desactivado en el Inventario`, 'lineas');
    if (!f.proveedor_activo) return fallo(400, `${f.proveedor} está inactivo: no recibe pedidos`, 'lineas');
    if (!f.suministra) return fallo(400, `${f.proveedor} no suministra «${f.nombre}»`, 'lineas');
    if (vistos.has(llave)) return fallo(400, `«${f.nombre}» está dos veces en el pedido de ${f.proveedor}`, 'lineas');
    vistos.add(llave);
    const cantidad = Number(l.cantidad), precio = Number(l.precio);
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAX_CANTIDAD) return fallo(400, `La cantidad de «${f.nombre}» va de 1 a ${MAX_CANTIDAD.toLocaleString('es-CO')}, en unidades enteras`, 'lineas');
    if (!precioValido(precio)) return fallo(400, `El precio de «${f.nombre}» es un número entero de pesos, de 1 a ${MAX_PRECIO.toLocaleString('es-CO')}`, 'lineas');
    salida.push({ producto: f, proveedor: { id: f.proveedor_id, nombre: f.proveedor }, articulo_id: f.articulo_id, precio_catalogo: f.precio_catalogo, cantidad, precio });
  }
  return { lineas: salida };
}
const precioValido = p => Number.isInteger(p) && p >= 1 && p <= MAX_PRECIO;

const insertarLineas = (t, pedidoId, lineas) => Promise.all(lineas.map((l, i) => t.run(`INSERT INTO "PedidoDetalle"
    ("PedDetPedId", "PedDetProId", "PedDetPrvArtId", "PedDetCan", "PedDetPreUni", "PedDetPreCat", "PedDetOrd") VALUES ($1, $2, $3, $4, $5, $6, $7)`,
  [pedidoId, l.producto.id, l.articulo_id, l.cantidad, l.precio, l.precio_catalogo, i])));
const auditar = (t, req, accion, id, detalle) => t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, $2, 'orden', $3, $4)`,
  [req.usuario.id, accion, id, JSON.stringify(detalle)]);
const totalDe = lineas => lineas.reduce((s, l) => s + l.cantidad * l.precio, 0);

// Crea los borradores: uno por proveedor, sin número. Devuelve { error } o { pedidos: [ids] }.
// EN: Creates the drafts, one per supplier, with no number yet.
async function crear(negocio, req, b) {
  const c = cabecera(b || {});
  if (c.error) return c;
  return negocio.tx(async t => {
    const r = await revisarLineas(t, b?.lineas);
    if (r.error) return r;
    const grupos = new Map();
    for (const l of r.lineas) { if (!grupos.has(l.proveedor.id)) grupos.set(l.proveedor.id, []); grupos.get(l.proveedor.id).push(l); }
    const ids = [];
    for (const [proveedorId, lineas] of grupos) {
      const n = await t.get(`INSERT INTO "Pedido" ("PedPrvId", "PedNot", "PedCrePor", "PedActPor") VALUES ($1, $2, $3, $3) RETURNING "PedId" AS id`,
        [proveedorId, c.nota, req.usuario.id]);
      await insertarLineas(t, n.id, lineas);
      const cambiados = lineas.filter(l => l.precio_catalogo !== null && Math.round(l.precio_catalogo) !== l.precio).map(l => l.producto.nombre);
      await auditar(t, req, 'orden_creada', n.id, { numero: referencia({ id: n.id }), proveedor: lineas[0].proveedor.nombre, productos: lineas.map(l => l.producto.nombre),
        total: totalDe(lineas), ...(cambiados.length ? { precios_cambiados: cambiados } : {}) });
      ids.push(n.id);
    }
    return { pedidos: ids };
  });
}

// Edita un borrador: nota y líneas (el proveedor no cambia). La auditoría dice qué cambió.
// EN: Edits a draft: note and lines (supplier fixed). The audit says what changed.
async function editar(negocio, req, id, b) {
  const c = cabecera(b || {});
  if (c.error) return c;
  return negocio.tx(async t => {
    const o = await t.get('SELECT "PedId" AS id, "PedCod" AS codigo, "PedPrvId" AS proveedor_id, "PedEst" AS estado, "PedNot" AS nota FROM "Pedido" WHERE "PedId" = $1 FOR UPDATE', [id]);
    if (!o) return fallo(404, 'El pedido no existe');
    if (o.estado !== 'borrador') return fallo(409, 'Solo se edita un borrador');
    const r = await revisarLineas(t, b?.lineas, o.proveedor_id);
    if (r.error) return r;
    const antes = await t.all(`SELECT d."PedDetProId" AS id, p."ProNom" AS nombre, d."PedDetCan" AS cantidad, d."PedDetPreUni" AS precio
      FROM "PedidoDetalle" d JOIN "Producto" p ON p."ProId" = d."PedDetProId" WHERE d."PedDetPedId" = $1`, [id]);
    const cambios = {};
    if ((o.nota || null) !== c.nota) cambios.nota = [o.nota || null, c.nota];
    const previo = new Map(antes.map(x => [x.id, x])), nuevo = new Map(r.lineas.map(l => [l.producto.id, l]));
    const agregados = r.lineas.filter(l => !previo.has(l.producto.id)).map(l => l.producto.nombre), quitados = antes.filter(x => !nuevo.has(x.id)).map(x => x.nombre);
    if (agregados.length) cambios.agregados = agregados;
    if (quitados.length) cambios.quitados = quitados;
    for (const l of r.lineas) {
      const a = previo.get(l.producto.id); if (!a) continue;
      if (a.cantidad !== l.cantidad) cambios[`cantidad de ${l.producto.nombre}`] = [a.cantidad, l.cantidad];
      if (a.precio !== l.precio) cambios[`precio de ${l.producto.nombre}`] = [a.precio, l.precio];
    }
    const orden = JSON.stringify(antes.map(x => x.id)) !== JSON.stringify(r.lineas.filter(l => previo.has(l.producto.id)).map(l => l.producto.id));
    if (!Object.keys(cambios).length && !orden) return { id, sinCambios: true };
    await t.run('DELETE FROM "PedidoDetalle" WHERE "PedDetPedId" = $1', [id]);
    await insertarLineas(t, id, r.lineas);
    await t.run('UPDATE "Pedido" SET "PedNot" = $2, "PedActEn" = now(), "PedActPor" = $3 WHERE "PedId" = $1', [id, c.nota, req.usuario.id]);
    if (Object.keys(cambios).length) await auditar(t, req, 'orden_modificada', id, { numero: referencia(o), cambios });
    return { id };
  });
}

// Anula con motivo. Un pedido ya recibido (o en parte) no se anula: la mercancía entró.
// EN: Cancels with a reason. Received orders cannot be cancelled.
async function anular(negocio, req, id, b) {
  const motivo = typeof b?.motivo === 'string' ? b.motivo.trim().replace(/\s+/g, ' ') : '';
  if (motivo.length < 5 || motivo.length > 300) return fallo(400, 'Escribe el motivo (de 5 a 300 caracteres)', 'motivo');
  if (/[<>]/.test(motivo)) return fallo(400, 'No uses los signos < ni > en el motivo', 'motivo');
  const salida = await negocio.tx(async t => {
    const o = await t.get(`SELECT o."PedId" AS id, o."PedCod" AS codigo, o."PedEst" AS estado, v."PrvNom" AS proveedor
      FROM "Pedido" o JOIN "Proveedor" v ON v."PrvId" = o."PedPrvId" WHERE o."PedId" = $1 FOR UPDATE OF o`, [id]);
    if (!o) return fallo(404, 'El pedido no existe');
    if (o.estado === 'anulada') return fallo(409, 'El pedido ya está anulado');
    if (o.estado === 'recibida' || o.estado === 'recibida_parcial') return fallo(409, 'Un pedido con mercancía recibida no se anula');
    await t.run(`UPDATE "Pedido" SET "PedEst" = 'anulada', "PedAnuEn" = now(), "PedAnuPor" = $2, "PedAnuMot" = $3, "PedActEn" = now(), "PedActPor" = $2 WHERE "PedId" = $1`,
      [id, req.usuario.id, motivo]);
    await auditar(t, req, 'orden_anulada', id, { numero: referencia(o), proveedor: o.proveedor, estado: [ETIQUETAS[o.estado], ETIQUETAS.anulada], motivo });
    return { id, enviado: !!o.codigo };
  });
  // Si el proveedor ya lo tenía, se le avisa (sin el motivo, que es interno). | EN: Notify the supplier, no reason.
  if (salida.enviado) await Q.avisarProveedor(negocio, req, id, 'anulado');
  return salida.error ? salida : { id };
}

// ── Envío al proveedor ── | EN: ── Sending to the supplier ──
const MAX_ENVIO = 2000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Se reenvía lo que ya está en Cotización o en Pedido. | EN: Quotations and orders can be re-sent.
const REENVIABLES = ['cotizacion', 'pedido'];
const TIPOS = { cotizacion: 'Solicitud de cotización', urgente: 'Pedido urgente', pedido: 'Confirmación de pedido' };
const fechaLarga = f => new Date(`${f}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
const fechaHora = f => new Date(f).toLocaleString('es-CO', { timeZone: ZONA, day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const primerNombre = s => String(s || '').trim().split(/\s+/)[0] || '';
const usaDatosDeProducto = t => /\{(producto|articulo)\}/.test(t);
// «Vivero Las Magnolias» → «ViveroLasMagnolias»: sin tildes, espacios ni signos. | EN: Company name for the code.
const nombreCodigo = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Za-z0-9]+/).filter(Boolean)
  .map(w => w[0].toUpperCase() + w.slice(1)).join('').slice(0, 40) || 'Empresa';
// Qué se envía según el pedido: «cotizacion», «urgente» o «pedido» (la confirmación). | EN: Kind of send.
const tipoEnvio = o => (o.tipo === 'urgente' ? 'urgente' : o.pedido_en || o.estado === 'pedido' ? 'pedido' : 'cotizacion');

// Todo lo que hace falta para armar el mensaje y el PDF: el pedido, el proveedor (WhatsApp y correos a los que se
// puede enviar), la empresa, los datos de las plantillas y las plantillas que sirven (sin datos de un solo producto).
// EN: Everything needed to build the message and the PDF.
async function datosEnvio(negocio, req, id) {
  const o = await uno(negocio, id);
  if (!o) return null;
  const prv = await negocio.get(`SELECT "PrvNom" AS nombre, "PrvTipDoc" AS tipo_doc, "PrvNumDoc" AS numero_doc, "PrvCiu" AS ciudad, "PrvDir" AS direccion,
      "PrvTel" AS telefono, "PrvCor" AS correo, "PrvWha" AS whatsapp, "PrvAct" AS activo FROM "Proveedor" WHERE "PrvId" = $1`, [o.proveedor.id]);
  const personas = await negocio.all(`SELECT "PrvConTip" AS tipo, "PrvConNom" AS nombre, "PrvConApe" AS apellidos, "PrvConEma" AS email
    FROM "ProveedorContacto" WHERE "PrvConPrvId" = $1 AND "PrvConHas" IS NULL`, [o.proveedor.id]);
  const quien = personas.find(p => p.tipo === 'contacto') || personas.find(p => p.tipo === 'titular') || null;
  const par = Object.fromEntries((await negocio.all(`SELECT "ParCla" AS clave, "ParVal" AS valor FROM "Parametro" WHERE "ParCla" LIKE 'empresa.%' OR "ParCla" = 'pedidos.prefijo'`))
    .map(p => [p.clave, (p.valor || '').trim()]));
  const yo = await negocio.get('SELECT "PerNom" AS nombre FROM "Perfil" WHERE "PerCueId" = $1', [req.usuario.id]);
  const correos = [...new Set([prv.correo, quien?.email].map(c => String(c || '').trim().toLowerCase()).filter(c => EMAIL.test(c) && c.length <= 120))];
  const plantillas = (await negocio.all(`SELECT "PlaMenId" AS id, "PlaMenNom" AS nombre, "PlaMenUso" AS uso, "PlaMenTex" AS texto FROM "PlantillaMensaje"
    WHERE "PlaMenAct" ORDER BY lower("PlaMenNom")`)).filter(p => !usaDatosDeProducto(p.texto));
  const empresa = par['empresa.nombre'] || 'nuestra empresa';
  const lugar = o.lugar_entrega || [par['empresa.direccion'], par['empresa.ciudad']].filter(Boolean).join(', ');
  return {
    pedido: o, plantillas, max_envio: MAX_ENVIO, lugar_sugerido: lugar,
    proveedor: { ...o.proveedor, whatsapp: prv.whatsapp || null, correos, activo: prv.activo },
    datos: { proveedor: prv.nombre, contacto: primerNombre(quien?.nombre) || prv.nombre, empresa, mi_nombre: primerNombre(yo?.nombre), fecha: fechaLarga(hoy()),
      lugar, nota: o.nota || '', productos: o.lineas.map(l => `• ${l.cantidad.toLocaleString('es-CO')} ${l.unidad || 'und'} · ${l.articulo || l.producto}`).join('\n') },
    prefijo: (par['pedidos.prefijo'] || 'PED').replace(/[^A-Za-z0-9]/g, '').slice(0, 10) || 'PED', empresa_codigo: nombreCodigo(par['empresa.nombre']),
    pdf: { empresa: { nombre: empresa, nit: par['empresa.nit'], direccion: par['empresa.direccion'], ciudad: par['empresa.ciudad'], telefono: par['empresa.telefono'], correo: par['empresa.correo'] },
      proveedor: { nombre: prv.nombre, documento: prv.numero_doc ? `${prv.tipo_doc || 'Doc.'} ${prv.numero_doc}` : '', ciudad: prv.ciudad, direccion: prv.direccion, telefono: prv.telefono,
        correo: prv.correo, contacto: quien ? [quien.nombre, quien.apellidos].filter(Boolean).join(' ') : '' },
      lineas: o.lineas.map(l => ({ articulo: l.articulo, producto: l.producto, cantidad: l.cantidad, unidad: l.unidad })) },
    responder: EMAIL.test(par['empresa.correo'] || '') ? par['empresa.correo'].toLowerCase() : null,
  };
}

// El PDF del pedido tal como quedó (o queda) enviado: título según el tipo, código, cuándo se hizo y, si es urgente,
// dónde se entrega. Sin precios. | EN: The order PDF as sent: title by kind, code, when it was made; no prices.
async function pdfDe(negocio, info, o = info.pedido) {
  const tipo = tipoEnvio(o);
  const pies = {
    cotizacion: 'Por favor indícanos la disponibilidad, el precio por unidad y el tiempo de entrega.',
    urgente: `Necesitamos la entrega lo antes posible en: ${o.lugar_entrega}. Gracias por tu ayuda.`,
    pedido: 'Por favor confírmanos la fecha de entrega.',
  };
  const { pdfPedido } = require('./order-pdf');
  return pdfPedido({ ...info.pdf, titulo: tipo === 'pedido' ? 'Pedido' : TIPOS[tipo], codigo: o.codigo, realizado: fechaHora(o.enviado_en),
    pedido: o.pedido_en && tipo === 'pedido' ? fechaHora(o.pedido_en) : null, lugar: tipo === 'urgente' ? o.lugar_entrega : null,
    nota: o.nota, pie: pies[tipo], logo: await require('./logos').archivoLogo(negocio) });
}

// Revisa el mensaje que acompaña un envío: medio, texto, plantilla y destino. Devuelve { error } o el envío.
// EN: Checks the message of a send: medium, text, template and recipient.
function revisarMensaje(info, b) {
  if (!['whatsapp', 'correo'].includes(b.medio)) return fallo(400, 'Elige cómo enviarlo: WhatsApp o correo', 'medio');
  const texto = typeof b.texto === 'string' ? b.texto.replace(/\r\n?/g, '\n').trim() : '';
  if (!texto || texto.length > MAX_ENVIO) return fallo(400, `El mensaje debe tener entre 1 y ${MAX_ENVIO} caracteres`, 'texto');
  let plantilla = null;
  if (b.plantilla_id != null) {
    plantilla = info.plantillas.find(p => p.id === Number(b.plantilla_id)) || null;
    if (!plantilla) return fallo(404, 'La plantilla no existe o no está activa', 'plantilla_id');
  }
  const nombre = info.pedido.proveedor.nombre;
  if (b.medio === 'whatsapp') {
    if (!info.proveedor.whatsapp) return fallo(409, `${nombre} no tiene WhatsApp registrado`);
    return { medio: b.medio, texto, plantilla, para: info.proveedor.whatsapp };
  }
  const para = String(b.para || '').trim().toLowerCase();
  if (!info.proveedor.correos.includes(para)) return fallo(400, info.proveedor.correos.length ? 'Elige uno de los correos del proveedor' : `${nombre} no tiene correo registrado`, 'para');
  return { medio: b.medio, texto, plantilla, para };
}

// Dentro de la transacción: el correo sale con el PDF; si no sale, se lanza el error y nada queda guardado.
// EN: Inside the transaction: if the email fails, the error rolls everything back.
async function enviarCorreo(negocio, req, info, o, m) {
  const { identidad, ErrorServicio } = require('./identity');
  const pdf = await pdfDe(negocio, info, o);
  const r = await identidad(req, 'POST', '/correo/pedido', { para: m.para, responder: info.responder, tipo: tipoEnvio(o), codigo: o.codigo, texto: m.texto,
    pdf: pdf.toString('base64') }, 30000);
  if (r.estado === 'no_configurado') throw new ErrorServicio('El correo no está configurado: pídele al administrador que lo configure en la pantalla Correo', 409);
  if (r.estado !== 'enviado') throw new ErrorServicio(`No se pudo enviar el correo: ${r.mensaje}`, 502);
  return r;
}

// Historial de contacto con el proveedor. | EN: Supplier contact history.
async function anotarContacto(t, req, o, m, nota) {
  const C = require('./routes/supplier-contacts');
  if (m.medio === 'whatsapp') await C.registrarWhatsapp(t, req, { proveedorId: o.proveedor.id, plantilla: m.plantilla, producto: null, texto: m.texto, pedidoId: o.id });
  else await C.registrarCorreo(t, req, { proveedorId: o.proveedor.id, plantilla: m.plantilla, texto: m.texto, pedidoId: o.id, nota });
}

// Envía al proveedor. Un borrador se envía como «cotizacion» (queda en Cotización) o «urgente» (queda en Pedido,
// con el lugar de entrega): ahí nace el número. Lo que está en Cotización o Pedido se puede reenviar sin cambiar
// nada. medio: 'whatsapp' (el navegador abre el chat; aquí se registra) o 'correo' (sale con el PDF adjunto).
// EN: Sends to the supplier. A draft goes out as a quotation request or an urgent order; the number is born here.
async function enviar(negocio, req, id, b) {
  b = b || {};
  const extra = Object.keys(b).filter(k => !['medio', 'tipo', 'lugar', 'texto', 'plantilla_id', 'para'].includes(k));
  if (extra.length) return fallo(400, `Campo no permitido: ${extra.join(', ')}`);
  const info = await datosEnvio(negocio, req, id);
  if (!info) return fallo(404, 'El pedido no existe');
  const o = info.pedido, primera = o.estado === 'borrador';
  if (!primera && !REENVIABLES.includes(o.estado)) return fallo(409, `Un pedido ${ETIQUETAS[o.estado].toLowerCase()} ya no se envía`);
  if (!info.proveedor.activo) return fallo(409, `${o.proveedor.nombre} está inactivo: no recibe pedidos`);
  let tipo = o.tipo, lugar = o.lugar_entrega;
  if (primera) {
    if (!['cotizacion', 'urgente'].includes(b.tipo)) return fallo(400, 'Elige si pides una cotización o haces un pedido urgente', 'tipo');
    tipo = b.tipo;
    lugar = null;
    if (tipo === 'urgente') {
      lugar = typeof b.lugar === 'string' ? b.lugar.trim().replace(/\s+/g, ' ') : '';
      if (lugar.length < 3 || lugar.length > 200) return fallo(400, 'Escribe el lugar de entrega (de 3 a 200 caracteres)', 'lugar');
      if (/[<>]/.test(lugar)) return fallo(400, 'No uses los signos < ni > en el lugar de entrega', 'lugar');
    }
  }
  const m = revisarMensaje(info, b);
  if (m.error) return m;
  const salida = await negocio.tx(async t => {
    const actual = await t.get('SELECT "PedEst" AS estado FROM "Pedido" WHERE "PedId" = $1 FOR UPDATE', [id]);
    if (actual.estado !== o.estado) return fallo(409, 'Otra persona cambió este pedido: vuelve a abrirlo');
    let envio = o;
    if (primera) {
      // El consecutivo no se repite aunque dos personas envíen a la vez. | EN: No repeated numbers.
      await t.run(`SELECT pg_advisory_xact_lock(hashtext('Pedido_numero'))`);
      const n = (await t.get('SELECT COALESCE(max("PedNum"), 0)::int + 1 AS n FROM "Pedido"')).n;
      const ahora = await t.get(`SELECT now() AS en, to_char(now() AT TIME ZONE '${ZONA}', 'DDMMYYYY-HH24MI') AS sello`);
      const codigo = `${info.prefijo}-${info.empresa_codigo}-${ahora.sello}-${String(n).padStart(4, '0')}`;
      const estado = tipo === 'urgente' ? 'pedido' : 'cotizacion';
      await t.run(`UPDATE "Pedido" SET "PedEst" = $2, "PedNum" = $3, "PedPre" = $4, "PedCod" = $5, "PedTip" = $6, "PedLugEnt" = $7, "PedEnvEn" = now(), "PedEnvPor" = $8,
          "PedEnvMed" = $9, "PedPedEn" = CASE WHEN $6 = 'urgente' THEN now() END, "PedPedPor" = CASE WHEN $6 = 'urgente' THEN $8::uuid END, "PedActEn" = now(), "PedActPor" = $8
        WHERE "PedId" = $1`, [id, estado, n, info.prefijo, codigo, tipo, lugar, req.usuario.id, m.medio]);
      envio = { ...o, estado, numero: n, codigo, tipo, lugar_entrega: lugar, enviado_en: ahora.en, pedido_en: tipo === 'urgente' ? ahora.en : null };
    }
    const tipoTexto = TIPOS[tipoEnvio(envio)];
    const r = m.medio === 'correo' ? await enviarCorreo(negocio, req, info, envio, m) : null;
    await anotarContacto(t, req, envio, m, `${tipoTexto} ${envio.codigo} enviada por correo a ${m.para}, con el PDF adjunto.`);
    await auditar(t, req, primera ? (tipo === 'urgente' ? 'orden_urgente' : 'orden_cotizacion') : 'orden_reenviada', id, { numero: envio.codigo, proveedor: o.proveedor.nombre,
      tipo: tipoTexto, medio: m.medio === 'whatsapp' ? 'WhatsApp' : 'Correo', para: m.para, productos: o.lineas.length, ...(lugar && primera ? { lugar } : {}),
      ...(m.plantilla ? { plantilla: m.plantilla.nombre } : {}), ...(primera ? { estado: [ETIQUETAS.borrador, ETIQUETAS[envio.estado]] } : {}) });
    return { id, primera, para: m.para, responder: r?.responder ?? null };
  });
  // Además del mensaje, el aviso del sistema (salvo al correo que ya recibió el pedido). | EN: Plus the system notice.
  if (!salida.error && primera) {
    await Q.avisarProveedor(negocio, req, id, tipo === 'urgente' ? 'urgente' : 'cotizacion', { salvo: m.medio === 'correo' ? m.para : null,
      filas: [['Productos', String(o.lineas.length)], ...(tipo === 'urgente' ? [['Lugar de entrega', lugar]] : [])], nota: o.nota });
  }
  return salida;
}

// Pasa una cotización a pedido. El número no cambia.
// precios: [{ producto_id, precio, cantidad? }]: el precio acordado y, si cambia, cuántas se piden (0 = se quita del
// pedido; si el proveedor ofreció más, se puede pedir más). Al menos un producto queda.
// Lo principal es el mensaje al proveedor (medio 'whatsapp' o 'correo'), obligatorio si está activo y tiene alguno;
// el aviso del sistema con el PDF va además. Solo un proveedor inactivo se entera por el aviso (medio 'ninguno').
// EN: Turns a quotation into an order. The message is required; the system notice goes as an extra.
async function pedir(negocio, req, id, b) {
  b = b || {};
  const extra = Object.keys(b).filter(k => !['precios', 'medio', 'texto', 'plantilla_id', 'para'].includes(k));
  if (extra.length) return fallo(400, `Campo no permitido: ${extra.join(', ')}`);
  const info = await datosEnvio(negocio, req, id);
  if (!info) return fallo(404, 'El pedido no existe');
  const o = info.pedido;
  if (o.estado !== 'cotizacion') return fallo(409, 'Solo una cotización pasa a pedido');
  const precios = b.precios ?? [];
  if (!Array.isArray(precios) || precios.length > MAX_LINEAS) return fallo(400, 'Los precios no son válidos', 'precios');
  const nuevos = new Map(), cantidades = new Map();
  for (const p of precios) {
    const l = o.lineas.find(x => x.producto_id === Number(p?.producto_id));
    if (!l || nuevos.has(l.producto_id) || cantidades.has(l.producto_id)) return fallo(400, 'Hay un precio de un producto que no está en el pedido', 'precios');
    if (p.cantidad !== undefined) {
      const c = Number(p.cantidad);
      if (!Number.isInteger(c) || c < 0 || c > MAX_CANTIDAD) return fallo(400, `La cantidad de «${l.producto}» va de 0 (quitarlo) a ${MAX_CANTIDAD.toLocaleString('es-CO')}`, 'precios');
      if (c !== l.cantidad) cantidades.set(l.producto_id, c);
      if (c === 0) continue;
    }
    if (!precioValido(Number(p.precio))) return fallo(400, `El precio de «${l.producto}» es un número entero de pesos, de 1 a ${MAX_PRECIO.toLocaleString('es-CO')}`, 'precios');
    if (Number(p.precio) !== l.precio) nuevos.set(l.producto_id, Number(p.precio));
  }
  const quedan = o.lineas.filter(l => cantidades.get(l.producto_id) !== 0);
  if (!quedan.length) return fallo(400, 'Deja al menos un producto en el pedido: si no vas a pedir nada, anúlalo', 'precios');
  let m = null;
  const pv = info.proveedor;
  if (pv.activo) {
    if (!pv.whatsapp && !pv.correos.length) return fallo(409, `${o.proveedor.nombre} no tiene WhatsApp ni correo: agrégalos en su ficha para avisarle del pedido`, 'medio');
    if (b.medio === 'ninguno' || b.medio == null) return fallo(400, 'Elige cómo avisarle al proveedor: WhatsApp o correo', 'medio');
    m = revisarMensaje(info, b);
    if (m.error) return m;
  } else {
    if (b.medio != null && b.medio !== 'ninguno') return fallo(409, `${o.proveedor.nombre} está inactivo: no recibe mensajes`, 'medio');
    if (!pv.correos.length) return fallo(409, `${o.proveedor.nombre} está inactivo y no tiene correo para el aviso del sistema`, 'medio');
  }
  const salida = await negocio.tx(async t => {
    const actual = await t.get('SELECT "PedEst" AS estado, "PedPedEn" AS pedido_en FROM "Pedido" WHERE "PedId" = $1 FOR UPDATE', [id]);
    if (actual.estado !== 'cotizacion') return fallo(409, 'Otra persona cambió este pedido: vuelve a abrirlo');
    const cambios = {}, quitados = [];
    for (const l of o.lineas) {
      const c = cantidades.get(l.producto_id), precio = nuevos.get(l.producto_id);
      if (c === 0) { await t.run('DELETE FROM "PedidoDetalle" WHERE "PedDetId" = $1', [l.id]); quitados.push(l.producto); continue; }
      if (c !== undefined) { await t.run('UPDATE "PedidoDetalle" SET "PedDetCan" = $2 WHERE "PedDetId" = $1', [l.id, c]); cambios[`cantidad de ${l.producto}`] = [l.cantidad, c]; }
      if (precio !== undefined) { await t.run('UPDATE "PedidoDetalle" SET "PedDetPreUni" = $2 WHERE "PedDetId" = $1', [l.id, precio]); cambios[`precio de ${l.producto}`] = [l.precio, precio]; }
    }
    await t.run(`UPDATE "Pedido" SET "PedEst" = 'pedido', "PedPedEn" = now(), "PedPedPor" = $2, "PedActEn" = now(), "PedActPor" = $2 WHERE "PedId" = $1`, [id, req.usuario.id]);
    const ahora = (await t.get('SELECT now() AS en')).en;
    const lineas = quedan.map(l => ({ ...l, cantidad: cantidades.get(l.producto_id) ?? l.cantidad }));
    const envio = { ...o, estado: 'pedido', pedido_en: ahora, lineas };
    // El PDF que sale ya lleva las cantidades acordadas. | EN: The PDF carries the agreed quantities.
    const infoPedido = { ...info, pdf: { ...info.pdf, lineas: lineas.map(l => ({ articulo: l.articulo, producto: l.producto, cantidad: l.cantidad, unidad: l.unidad })) } };
    const r = m?.medio === 'correo' ? await enviarCorreo(negocio, req, infoPedido, envio, m) : null;
    if (m) await anotarContacto(t, req, envio, m, `Confirmación del pedido ${o.codigo} enviada por correo a ${m.para}, con el PDF adjunto.`);
    const total = lineas.reduce((x, l) => x + l.cantidad * (nuevos.get(l.producto_id) ?? l.precio), 0);
    await auditar(t, req, 'orden_pedida', id, { numero: o.codigo, proveedor: o.proveedor.nombre, estado: [ETIQUETAS.cotizacion, ETIQUETAS.pedido], productos: lineas.length, total,
      ...(Object.keys(cambios).length ? { cambios } : {}), ...(quitados.length ? { quitados } : {}),
      ...(m ? { medio: m.medio === 'whatsapp' ? 'WhatsApp' : 'Correo', para: m.para } : { medio: 'Aviso del sistema por correo' }),
      ...(m?.plantilla ? { plantilla: m.plantilla.nombre } : {}) });
    return { id, para: m?.para ?? null, responder: r?.responder ?? null, total, productos: lineas.length };
  });
  if (salida.error) return salida;
  // El aviso del sistema con el PDF (salvo al correo que ya recibió el mensaje). | EN: System notice with the PDF.
  const aviso = await Q.avisarProveedor(negocio, req, id, 'pedido', { conPdf: true, salvo: m?.medio === 'correo' ? m.para : null,
    filas: [['Productos', String(salida.productos)], ['Total acordado', Q.pesos(salida.total)]] });
  return { id: salida.id, para: salida.para, responder: salida.responder, aviso };
}

// La empresa registra la respuesta que el proveedor dio por fuera (WhatsApp, correo, llamada o en persona): queda
// igual que si la hubiera dado en su portal, como documento, y luego se le puede pegar el archivo que mandó.
// EN: The company records an answer the supplier gave outside the app; it becomes a document like any other.
async function registrarRespuesta(negocio, req, id, b) {
  b = b || {};
  const extra = Object.keys(b).filter(k => !['lineas', 'fecha_entrega', 'nota', 'medio'].includes(k));
  if (extra.length) return fallo(400, `Campo no permitido: ${extra.join(', ')}`);
  if (!Q.MEDIOS_EXTERNOS.includes(b.medio)) return fallo(400, 'Elige por dónde llegó la respuesta del proveedor', 'medio');
  return negocio.tx(async t => {
    const o = await Q.bloquear(t, id);
    if (!o) return fallo(404, 'El pedido no existe o aún no se ha enviado');
    if (o.estado !== 'cotizacion') return fallo(409, 'Solo se registra la respuesta de una cotización');
    if (o.respondido_en && o.respuesta_medio === 'app') return fallo(409, 'El proveedor ya respondió en el sistema: si quieres otra respuesta, pídele cambios');
    const r = Q.revisarRespuesta(await Q.lineasDe(t, id), b);
    if (r.error) return r;
    const documento = await Q.guardarRespuesta(t, req, o, r, { origen: 'empresa', medio: b.medio });
    await auditar(t, req, 'orden_respuesta_registrada', id, { numero: o.codigo, proveedor: o.proveedor, medio: Q.MEDIOS[b.medio], entrega: Q.fechaLarga(r.fecha),
      productos: r.lineas.length, ...(r.cotizado.length ? { cotizado: r.cotizado } : {}), ...(r.noDisponibles.length ? { no_disponibles: r.noDisponibles } : {}),
      ...(r.nota ? { nota: r.nota } : {}), ...(o.respondido_en ? { corrige: true } : {}), ...(o.ronda > 1 ? { ronda: o.ronda } : {}) });
    return { id, documento };
  });
}

// Pega a una respuesta registrada por la empresa el archivo que mandó el proveedor (foto o PDF de su cotización).
// Un archivo por respuesta. Va al repositorio DOCPED. | EN: Attaches the supplier's file to a recorded answer.
async function adjuntar(negocio, req, id, docId, buf, declarado) {
  const almacen = require('./storage'), repos = require('./repositories');
  const doc = await negocio.get(`SELECT n."PedNegId" AS id, n."PedNegArcId" AS archivo_id, n."PedNegTip" AS tipo, n."PedNegOri" AS origen, n."PedNegRon" AS ronda, o."PedCod" AS codigo
    FROM "PedidoNegociacion" n JOIN "Pedido" o ON o."PedId" = n."PedNegPedId" WHERE n."PedNegId" = $1 AND n."PedNegPedId" = $2`, [docId, id]);
  if (!doc || doc.tipo !== 'respuesta' || doc.origen !== 'empresa') return fallo(404, 'La respuesta registrada no existe');
  if (doc.archivo_id) return fallo(409, 'Esta respuesta ya tiene su archivo');
  if (!Buffer.isBuffer(buf) || !buf.length) return fallo(415, 'Ese tipo de archivo no se acepta: usa PDF, JPG, PNG o WebP');
  const repo = await repos.obtener(negocio, 'DOCPED');
  const mal = repos.comprobar(repo, buf.length, declarado);
  if (mal) return fallo(mal.status, mal.error);
  const pdf = declarado === 'application/pdf' ? almacen.detectarPdf(buf) : null;
  if (pdf?.peligroso) return fallo(400, 'Ese PDF trae código o acciones automáticas y no se acepta por seguridad. Guárdalo de nuevo como PDF simple (Imprimir → Guardar como PDF).');
  const real = pdf || almacen.detectarImagen(buf);
  if (!real || real.mime !== declarado) return fallo(400, 'El contenido del archivo no corresponde a su tipo');
  const rel = `${repo.carpeta}/${almacen.slug(doc.codigo)}/${almacen.nombreArchivo(`cotizacion-ronda-${doc.ronda}`, real.ext)}`;
  const raiz = repos.raiz(repo);
  almacen.guardar(rel, buf, raiz);
  try {
    return await negocio.tx(async t => {
      const actual = await t.get('SELECT "PedNegArcId" AS archivo_id FROM "PedidoNegociacion" WHERE "PedNegId" = $1 FOR UPDATE', [docId]);
      if (actual.archivo_id) throw Object.assign(new Error('Esta respuesta ya tiene su archivo'), { servicio: true, status: 409 });
      const a = await t.get(`INSERT INTO "Archivo"("ArcRepCod", "ArcRepSec", "ArcTip", "ArcRut", "ArcNomOri", "ArcMim", "ArcByt", "ArcSha", "ArcSubPor", "ArcEnt", "ArcEntId")
        VALUES ('DOCPED', ${Number(repo.secuencia)}, 'documento_pedido', $1, $2, $3, $4, $5, $6, 'pedido', $7) RETURNING "ArcId"`,
      [rel, `Cotización de ${doc.codigo} (ronda ${doc.ronda})`, real.mime, buf.length, almacen.sha256(buf), req.usuario.id, String(id)]);
      await t.run('UPDATE "PedidoNegociacion" SET "PedNegArcId" = $2 WHERE "PedNegId" = $1', [docId, a.id]);
      await auditar(t, req, 'orden_cotizacion_adjunta', id, { numero: doc.codigo, ronda: doc.ronda, archivo: real.ext.toUpperCase(), bytes: buf.length });
      return { id, documento: docId, archivo: a.id };
    });
  } catch (e) { almacen.borrarFisico(rel, raiz); throw e; }   // Sin archivos huérfanos. | EN: No orphan files.
}

// La empresa no está de acuerdo con la respuesta (o el proveedor no pudo cotizar): pide cambios con una nota y puede
// ajustar cantidades (0 = quitar el producto). Empieza otra ronda: la cotización vuelve a «por responder» y al
// proveedor le llega el aviso. lineas: [{ producto_id, cantidad }] (opcional: lo que no venga se queda igual).
// EN: The company asks for changes (note, optional quantities); a new round starts and the supplier is notified.
async function pedirCambios(negocio, req, id, b) {
  b = b || {};
  const extra = Object.keys(b).filter(k => !['nota', 'lineas'].includes(k));
  if (extra.length) return fallo(400, `Campo no permitido: ${extra.join(', ')}`);
  const n = Q.revisarNota(b.nota, { min: 5, nombre: 'la nota para el proveedor' });
  if (n.error) return n;
  const pedidas = b.lineas ?? [];
  if (!Array.isArray(pedidas) || pedidas.length > MAX_LINEAS) return fallo(400, 'Las cantidades no son válidas', 'lineas');
  const salida = await negocio.tx(async t => {
    const o = await Q.bloquear(t, id);
    if (!o) return fallo(404, 'El pedido no existe o aún no se ha enviado');
    if (o.estado !== 'cotizacion') return fallo(409, 'Solo se piden cambios en una cotización');
    if (!o.respondido_en && !o.rechazado_en) return fallo(409, 'El proveedor aún no ha respondido: espera su respuesta o regístrala');
    const lineas = await Q.lineasDe(t, id), nuevas = new Map();
    for (const x of pedidas) {
      const l = lineas.find(y => y.producto_id === Number(x?.producto_id)), c = Number(x?.cantidad);
      if (!l || nuevas.has(l.producto_id)) return fallo(400, 'Hay una cantidad de un producto que no está en el pedido', 'lineas');
      if (!Number.isInteger(c) || c < 0 || c > MAX_CANTIDAD) return fallo(400, `La cantidad de «${l.nombre}» va de 0 (quitarlo) a ${MAX_CANTIDAD.toLocaleString('es-CO')}`, 'lineas');
      nuevas.set(l.producto_id, c);
    }
    const quedan = lineas.filter(l => nuevas.get(l.producto_id) !== 0);
    if (!quedan.length) return fallo(400, 'Deja al menos un producto: si ya no vas a pedir nada, anula el pedido', 'lineas');
    const cambios = {}, quitados = [];
    for (const l of lineas) {
      const c = nuevas.get(l.producto_id);
      if (c === 0) { await t.run('DELETE FROM "PedidoDetalle" WHERE "PedDetId" = $1', [l.id]); quitados.push(l.nombre); continue; }
      if (c !== undefined && c !== l.cantidad) cambios[`cantidad de ${l.nombre}`] = [l.cantidad, c];
      await t.run('UPDATE "PedidoDetalle" SET "PedDetCan" = $2, "PedDetResCan" = NULL, "PedDetResPre" = NULL WHERE "PedDetId" = $1', [l.id, c ?? l.cantidad]);
    }
    const ronda = o.ronda + 1;
    await t.run(`UPDATE "Pedido" SET "PedRon" = $3, "PedResEn" = NULL, "PedResPor" = NULL, "PedResFecEnt" = NULL, "PedResNot" = NULL, "PedResMed" = NULL,
        "PedRecEn" = NULL, "PedRecPor" = NULL, "PedRecMot" = NULL, "PedActEn" = now(), "PedActPor" = $2 WHERE "PedId" = $1`, [id, req.usuario.id, ronda]);
    await Q.insertarDocumento(t, req, { ...o, ronda }, { tipo: 'cambios', origen: 'empresa', nota: n.nota,
      lineas: quedan.map(l => ({ ...l, cantidad: nuevas.get(l.producto_id) ?? l.cantidad, cantidad_cotizada: null, precio_cotizado: null })) });
    await auditar(t, req, 'orden_cambios', id, { numero: o.codigo, proveedor: o.proveedor, ronda, nota: n.nota,
      ...(Object.keys(cambios).length ? { cambios } : {}), ...(quitados.length ? { quitados } : {}) });
    return { id, ronda, cambios: Object.keys(cambios).length, quitados };
  });
  if (salida.error) return salida;
  const aviso = await Q.avisarProveedor(negocio, req, id, 'cambios', { nota: n.nota, filas: [['Ronda', String(salida.ronda)],
    ...(salida.cambios ? [['Cantidades', 'Cambiaron algunas cantidades']] : []), ...(salida.quitados.length ? [['Se quitaron', salida.quitados.join(', ')]] : [])] });
  return { id, ronda: salida.ronda, aviso };
}

module.exports = { ESTADOS, ETIQUETAS, ABIERTOS, opciones, listar, uno, crear, editar, anular, referencia, datosEnvio, pdfDe, revisarMensaje, anotarContacto, enviar, pedir,
  registrarRespuesta, adjuntar, pedirCambios };
