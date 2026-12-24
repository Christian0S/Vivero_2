// Órdenes de compra (pedidos): un pedido es para un solo proveedor. Al armarlo con productos de varios proveedores se
// crea uno por cada uno, todo o nada. Nace en «borrador», que se puede editar; se anula con motivo y nada se borra.
// El precio viene del catálogo del proveedor (o del costo del inventario si el producto no tiene artículo de
// catálogo) y se puede cambiar en el borrador: queda marcado como «precio cambiado». El IVA es el de cada producto.
// EN: Purchase orders: one supplier per order; mixed carts become one order per supplier (all or nothing).
const ZONA = 'America/Bogota';
const ESTADOS = ['borrador', 'enviada', 'confirmada', 'recibida_parcial', 'recibida', 'anulada'];
// En palabras, para la auditoría. | EN: In words, for the audit.
const ETIQUETAS = { borrador: 'Borrador', enviada: 'Enviada', confirmada: 'Confirmada', recibida_parcial: 'Recibida en parte', recibida: 'Recibida', anulada: 'Anulada' };
// Abiertos: los que aún esperan mercancía. | EN: Open: still waiting for goods.
const ABIERTOS = ['borrador', 'enviada', 'confirmada', 'recibida_parcial'];
const MAX_LINEAS = 200, MAX_CANTIDAD = 100000, MAX_PRECIO = 100000000;

const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: ZONA });
const numeroTexto = p => `${p.prefijo}-${String(p.numero).padStart(4, '0')}`;
const fallo = (status, error, campo) => ({ status, error, ...(campo ? { campo } : {}) });

// Productos que se pueden pedir y sus proveedores activos, con el precio de catálogo. Primero los que están bajo su
// mínimo. «en_pedidos»: unidades ya pedidas en pedidos abiertos, para no pedir dos veces.
async function opciones(negocio) {
  const productos = await negocio.all(`SELECT p."ProId" AS id, p."ProNom" AS nombre, p."ProAli" AS alias, p."ProSto" AS stock, p."ProStoMin" AS stock_minimo,
      p."ProPctIva" AS pct_iva, p."ProPreBas" AS costo, c."CatNom" AS categoria,
      COALESCE((SELECT sum(d."PedDetCan") FROM "PedidoDetalle" d JOIN "Pedido" o ON o."PedId" = d."PedDetPedId"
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

// Totales con el IVA de cada línea redondeado a pesos. | EN: Totals with each line's VAT rounded to pesos.
const TOTALES = `COALESCE(sum(d."PedDetCan" * d."PedDetPreUni"), 0)::bigint AS subtotal,
  COALESCE(sum(round(d."PedDetCan" * d."PedDetPreUni" * d."PedDetPctIva" / 100)), 0)::bigint AS iva, count(d."PedDetId")::int AS productos,
  COALESCE(array_agg(pp."ProNom" ORDER BY d."PedDetOrd", d."PedDetId") FILTER (WHERE pp."ProId" IS NOT NULL), '{}') AS nombres`;
const CABECERA = `SELECT o."PedId" AS id, o."PedNum" AS numero, o."PedPre" AS prefijo, o."PedEst" AS estado, o."PedFecEnt" AS fecha_entrega, o."PedNot" AS nota,
    o."PedCreEn" AS creado_en, o."PedActEn" AS actualizado_en, o."PedAnuEn" AS anulado_en, o."PedAnuMot" AS anulado_motivo,
    v."PrvId" AS proveedor_id, v."PrvNom" AS proveedor, v."PrvAct" AS proveedor_activo,
    NULLIF(btrim(COALESCE(pc."PerNom", '') || ' ' || COALESCE(pc."PerApe", '')), '') AS creado_por,
    NULLIF(btrim(COALESCE(pa."PerNom", '') || ' ' || COALESCE(pa."PerApe", '')), '') AS anulado_por, ${TOTALES}
  FROM "Pedido" o JOIN "Proveedor" v ON v."PrvId" = o."PedPrvId" LEFT JOIN "PedidoDetalle" d ON d."PedDetPedId" = o."PedId" LEFT JOIN "Producto" pp ON pp."ProId" = d."PedDetProId"
  LEFT JOIN "Perfil" pc ON pc."PerCueId" = o."PedCrePor" LEFT JOIN "Perfil" pa ON pa."PerCueId" = o."PedAnuPor"`;
const AGRUPAR = 'GROUP BY o."PedId", v."PrvId", pc."PerCueId", pa."PerCueId"';
const forma = o => {
  const { proveedor_id, proveedor, proveedor_activo, ...resto } = o;
  return { ...resto, codigo: numeroTexto(o), proveedor: { id: proveedor_id, nombre: proveedor, activo: proveedor_activo }, total: o.subtotal + o.iva };
};

async function listar(negocio) {
  return (await negocio.all(`${CABECERA} ${AGRUPAR} ORDER BY o."PedNum" DESC`)).map(forma);
}

async function uno(negocio, id) {
  const o = await negocio.get(`${CABECERA} WHERE o."PedId" = $1 ${AGRUPAR}`, [id]);
  if (!o) return null;
  const lineas = await negocio.all(`SELECT d."PedDetProId" AS producto_id, p."ProNom" AS producto, p."ProAli" AS alias, p."ProSto" AS stock, p."ProStoMin" AS stock_minimo,
      d."PedDetPrvArtId" AS articulo_id, x."PrvArtNom" AS articulo, u."UniMedAbr" AS unidad, d."PedDetCan" AS cantidad, d."PedDetPreUni" AS precio,
      d."PedDetPreCat" AS precio_catalogo, d."PedDetPctIva" AS pct_iva
    FROM "PedidoDetalle" d JOIN "Producto" p ON p."ProId" = d."PedDetProId"
    LEFT JOIN "ProveedorArticulo" x ON x."PrvArtId" = d."PedDetPrvArtId" LEFT JOIN "UnidadMedida" u ON u."UniMedId" = x."PrvArtUniMedId"
    WHERE d."PedDetPedId" = $1 ORDER BY d."PedDetOrd", d."PedDetId"`, [id]);
  return { ...forma(o), lineas: lineas.map(l => ({ ...l, precio_cambiado: l.precio_catalogo !== null && Math.round(l.precio_catalogo) !== l.precio,
    subtotal: l.cantidad * l.precio, iva: Math.round(l.cantidad * l.precio * l.pct_iva / 100) })) };
}

// Fecha y nota del pedido. Devuelve { error } o { fecha_entrega, nota }. | EN: Order date and note.
function cabecera(b) {
  let fecha = b.fecha_entrega ?? null;
  if (fecha === '') fecha = null;
  if (fecha !== null) {
    if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(fecha))) return fallo(400, 'La fecha de entrega no es válida', 'fecha_entrega');
    if (fecha < hoy()) return fallo(400, 'La fecha de entrega no puede ser anterior a hoy', 'fecha_entrega');
    if (fecha > `${Number(hoy().slice(0, 4)) + 1}${hoy().slice(4)}`) return fallo(400, 'La fecha de entrega puede ser hasta dentro de un año', 'fecha_entrega');
  }
  let nota = b.nota ?? null;
  if (nota !== null && typeof nota !== 'string') return fallo(400, 'La nota no es válida', 'nota');
  nota = nota?.trim() || null;
  if (nota && nota.length > 500) return fallo(400, 'La nota admite hasta 500 caracteres', 'nota');
  if (nota && /[<>]/.test(nota)) return fallo(400, 'No uses los signos < ni > en la nota', 'nota');
  return { fecha_entrega: fecha, nota };
}

// Revisa las líneas contra la base: producto activo, proveedor activo que lo suministra, cantidad y precio.
// proveedorFijo: al editar un borrador, todas las líneas son de su proveedor.
// Devuelve { error } o { lineas: [{ producto, proveedor, articulo_id, precio_catalogo, pct_iva, cantidad, precio }] }.
async function revisarLineas(t, lineas, proveedorFijo = null) {
  if (!Array.isArray(lineas) || !lineas.length) return fallo(400, 'Agrega al menos un producto al pedido', 'lineas');
  if (lineas.length > MAX_LINEAS) return fallo(400, `Un pedido admite hasta ${MAX_LINEAS} productos`, 'lineas');
  const salida = [], vistos = new Set();
  for (const l of lineas) {
    const pid = Number(l?.producto_id), vid = proveedorFijo ?? Number(l?.proveedor_id);
    if (!Number.isInteger(pid) || pid < 1) return fallo(400, 'Hay un producto que no es válido', 'lineas');
    if (!Number.isInteger(vid) || vid < 1) return fallo(400, 'Elige el proveedor de cada producto', 'lineas');
    const llave = `${vid}:${pid}`;
    const f = await t.get(`SELECT p."ProId" AS id, p."ProNom" AS nombre, p."ProAct" AS activo, p."ProPctIva" AS pct_iva, p."ProPreBas" AS costo,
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
    if (!Number.isInteger(precio) || precio < 1 || precio > MAX_PRECIO) return fallo(400, `El precio de «${f.nombre}» es un número entero de pesos, de 1 a ${MAX_PRECIO.toLocaleString('es-CO')}`, 'lineas');
    salida.push({ producto: f, proveedor: { id: f.proveedor_id, nombre: f.proveedor }, articulo_id: f.articulo_id, precio_catalogo: f.precio_catalogo, pct_iva: f.pct_iva, cantidad, precio });
  }
  return { lineas: salida };
}

const insertarLineas = (t, pedidoId, lineas) => Promise.all(lineas.map((l, i) => t.run(`INSERT INTO "PedidoDetalle"
    ("PedDetPedId", "PedDetProId", "PedDetPrvArtId", "PedDetCan", "PedDetPreUni", "PedDetPreCat", "PedDetPctIva", "PedDetOrd") VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [pedidoId, l.producto.id, l.articulo_id, l.cantidad, l.precio, l.precio_catalogo, l.pct_iva, i])));
const auditar = (t, req, accion, id, detalle) => t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, $2, 'orden', $3, $4)`,
  [req.usuario.id, accion, id, JSON.stringify(detalle)]);
const totalDe = lineas => lineas.reduce((s, l) => s + l.cantidad * l.precio + Math.round(l.cantidad * l.precio * l.pct_iva / 100), 0);

// Crea los borradores: uno por proveedor. Devuelve { error } o { pedidos: [ids] }.
// EN: Creates the drafts, one per supplier.
async function crear(negocio, req, b) {
  const c = cabecera(b || {});
  if (c.error) return c;
  return negocio.tx(async t => {
    const r = await revisarLineas(t, b?.lineas);
    if (r.error) return r;
    const grupos = new Map();
    for (const l of r.lineas) { if (!grupos.has(l.proveedor.id)) grupos.set(l.proveedor.id, []); grupos.get(l.proveedor.id).push(l); }
    // El consecutivo no se repite aunque dos personas creen pedidos a la vez. | EN: No repeated numbers.
    await t.run(`SELECT pg_advisory_xact_lock(hashtext('Pedido_numero'))`);
    let numero = (await t.get('SELECT COALESCE(max("PedNum"), 0)::int AS n FROM "Pedido"')).n;
    const prefijo = ((await t.get(`SELECT "ParVal" AS v FROM "Parametro" WHERE "ParCla" = 'pedidos.prefijo'`))?.v || 'PED').trim().slice(0, 10) || 'PED';
    const ids = [];
    for (const [proveedorId, lineas] of grupos) {
      numero++;
      const n = await t.get(`INSERT INTO "Pedido" ("PedNum", "PedPre", "PedPrvId", "PedFecEnt", "PedNot", "PedCrePor", "PedActPor") VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING "PedId" AS id`,
        [numero, prefijo, proveedorId, c.fecha_entrega, c.nota, req.usuario.id]);
      await insertarLineas(t, n.id, lineas);
      await auditar(t, req, 'orden_creada', n.id, { numero: numeroTexto({ prefijo, numero }), proveedor: lineas[0].proveedor.nombre, productos: lineas.map(l => l.producto.nombre),
        total: totalDe(lineas), fecha_entrega: c.fecha_entrega || undefined, ...(lineas.some(l => l.precio_catalogo !== null && Math.round(l.precio_catalogo) !== l.precio)
          ? { precios_cambiados: lineas.filter(l => l.precio_catalogo !== null && Math.round(l.precio_catalogo) !== l.precio).map(l => l.producto.nombre) } : {}) });
      ids.push(n.id);
    }
    return { pedidos: ids };
  });
}

// Edita un borrador: fecha, nota y líneas (el proveedor no cambia). La auditoría dice qué cambió.
// EN: Edits a draft: date, note and lines (supplier fixed). The audit says what changed.
async function editar(negocio, req, id, b) {
  const c = cabecera(b || {});
  if (c.error) return c;
  return negocio.tx(async t => {
    const o = await t.get('SELECT "PedId" AS id, "PedNum" AS numero, "PedPre" AS prefijo, "PedPrvId" AS proveedor_id, "PedEst" AS estado, "PedFecEnt" AS fecha_entrega, "PedNot" AS nota FROM "Pedido" WHERE "PedId" = $1 FOR UPDATE', [id]);
    if (!o) return fallo(404, 'El pedido no existe');
    if (o.estado !== 'borrador') return fallo(409, 'Solo se edita un pedido en borrador');
    const r = await revisarLineas(t, b?.lineas, o.proveedor_id);
    if (r.error) return r;
    const antes = await t.all(`SELECT d."PedDetProId" AS id, p."ProNom" AS nombre, d."PedDetCan" AS cantidad, d."PedDetPreUni" AS precio
      FROM "PedidoDetalle" d JOIN "Producto" p ON p."ProId" = d."PedDetProId" WHERE d."PedDetPedId" = $1`, [id]);
    const cambios = {};
    if ((o.fecha_entrega || null) !== c.fecha_entrega) cambios.fecha_entrega = [o.fecha_entrega || null, c.fecha_entrega];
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
    await t.run('UPDATE "Pedido" SET "PedFecEnt" = $2, "PedNot" = $3, "PedActEn" = now(), "PedActPor" = $4 WHERE "PedId" = $1', [id, c.fecha_entrega, c.nota, req.usuario.id]);
    if (Object.keys(cambios).length) await auditar(t, req, 'orden_modificada', id, { numero: numeroTexto(o), cambios });
    return { id };
  });
}

// Anula con motivo. Un pedido ya recibido (o en parte) no se anula: la mercancía entró.
// EN: Cancels with a reason. Received orders cannot be cancelled.
async function anular(negocio, req, id, b) {
  const motivo = typeof b?.motivo === 'string' ? b.motivo.trim().replace(/\s+/g, ' ') : '';
  if (motivo.length < 5 || motivo.length > 300) return fallo(400, 'Escribe el motivo (de 5 a 300 caracteres)', 'motivo');
  if (/[<>]/.test(motivo)) return fallo(400, 'No uses los signos < ni > en el motivo', 'motivo');
  return negocio.tx(async t => {
    const o = await t.get(`SELECT o."PedId" AS id, o."PedNum" AS numero, o."PedPre" AS prefijo, o."PedEst" AS estado, v."PrvNom" AS proveedor
      FROM "Pedido" o JOIN "Proveedor" v ON v."PrvId" = o."PedPrvId" WHERE o."PedId" = $1 FOR UPDATE OF o`, [id]);
    if (!o) return fallo(404, 'El pedido no existe');
    if (o.estado === 'anulada') return fallo(409, 'El pedido ya está anulado');
    if (o.estado === 'recibida' || o.estado === 'recibida_parcial') return fallo(409, 'Un pedido con mercancía recibida no se anula');
    await t.run(`UPDATE "Pedido" SET "PedEst" = 'anulada', "PedAnuEn" = now(), "PedAnuPor" = $2, "PedAnuMot" = $3, "PedActEn" = now(), "PedActPor" = $2 WHERE "PedId" = $1`,
      [id, req.usuario.id, motivo]);
    await auditar(t, req, 'orden_anulada', id, { numero: numeroTexto(o), proveedor: o.proveedor, estado: [ETIQUETAS[o.estado], ETIQUETAS.anulada], motivo });
    return { id };
  });
}

module.exports = { ESTADOS, ETIQUETAS, ABIERTOS, opciones, listar, uno, crear, editar, anular, numeroTexto };
