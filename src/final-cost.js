// Costo final de un pedido recibido (completo o cerrado con faltantes). Se confirma una sola vez: el precio final por
// unidad de cada producto que llegó, el descuento sobre el total y el flete (opcional). El descuento y el flete se
// reparten entre los productos en proporción a su valor (precio final por unidades buenas). Al confirmar:
//   - el costo del producto (precio base) pasa a ser el último costo, ya con el descuento;
//   - por producto se escriben, como en el formulario del producto, el transporte por unidad (con flete, empieza
//     con el flete repartido), la ganancia y el precio de venta. Si el precio es el sugerido para esa ganancia, la
//     ganancia se respeta; si no, se recalcula desde el precio (así se puede recortar la ganancia y no pasarle al
//     cliente todo el costo);
//   - si el precio final es distinto del catálogo del proveedor, el catálogo se actualiza con su historial.
// «Simular» hace las mismas cuentas sin guardar, para la vista previa.
// EN: Final cost of a received order: final prices, discount and freight prorated by value; confirmed once.
const Q = require('./quotes');
const { precioSugerido, gananciaDesdePrecio } = require('../shared/prices');

const MAX_PRECIO = 100000000, MAX_TOTAL = 1000000000000;
const fallo = Q.fallo, pesos = Q.pesos;
const dos = n => Math.round(n * 100) / 100;
const MAX_VENTA = 2000000000;
const decimal2 = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
const auditar = (t, req, accion, id, detalle) => t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, $2, 'orden', $3, $4)`,
  [req.usuario.id, accion, id, JSON.stringify(detalle)]);
const entero = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

// Las líneas que llegaron (con unidades buenas), con el producto y el artículo del catálogo.
// EN: Lines that arrived (good units), with the product and the catalog item.
const lineas = (q, id, bloquear = false) => q.all(`SELECT d."PedDetId" AS id, d."PedDetProId" AS producto_id, p."ProNom" AS producto,
    d."PedDetPreUni" AS precio, COALESCE((SELECT sum(r."RecDetCan") FROM "RecepcionDetalle" r WHERE r."RecDetPedDetId" = d."PedDetId"), 0)::int AS recibida,
    p."ProPreBas" AS precio_base, p."ProCosTra" AS costo_transporte, p."ProPctGan" AS pct_ganancia, p."ProPctIva" AS pct_iva, p."ProPreVen" AS precio_venta,
    CASE WHEN x."PrvArtAct" THEN x."PrvArtId" END AS articulo_id, CASE WHEN x."PrvArtAct" THEN x."PrvArtPreUni" END AS precio_catalogo
  FROM "PedidoDetalle" d JOIN "Producto" p ON p."ProId" = d."PedDetProId" LEFT JOIN "ProveedorArticulo" x ON x."PrvArtId" = d."PedDetPrvArtId"
  WHERE d."PedDetPedId" = $1 ORDER BY d."PedDetOrd", d."PedDetId"${bloquear ? ' FOR UPDATE OF p' : ''}`, [id]);

// Revisa el estado del pedido. | EN: Checks the order's state.
function revisarEstado(o) {
  if (!o || !['pedido', 'recibida_parcial', 'recibida'].includes(o.estado)) return fallo(404, 'El pedido no existe o aún no se ha recibido');
  if (o.costo_en) return fallo(409, 'El costo final de este pedido ya se confirmó');
  if (o.estado !== 'recibida') return fallo(409, 'El costo final se confirma cuando el pedido está recibido (completo o cerrado con faltantes)');
  return null;
}

// Las cuentas. b: { lineas: [{ producto_id, precio_final, costo_transporte, pct_ganancia, precio_venta }], descuento,
// flete }. conVenta: exige transporte, ganancia y precio de venta (al confirmar).
// Devuelve { error } o { lineas, total, descuento, flete, neto }.
// EN: The math; conVenta requires transport, margin and sale price (on confirm).
function calcular(ls, b, { conVenta }) {
  b = b || {};
  const llegaron = ls.filter(l => l.recibida > 0);
  if (!llegaron.length) return fallo(409, 'De este pedido no llegó ninguna unidad buena: no hay costo que confirmar');
  if (!Array.isArray(b.lineas)) return fallo(400, 'Escribe el precio final de cada producto que llegó', 'lineas');
  const porProducto = new Map(b.lineas.map(x => [Number(x?.producto_id), x]));
  if (porProducto.size !== b.lineas.length || porProducto.size !== llegaron.length || llegaron.some(l => !porProducto.has(l.producto_id)))
    return fallo(400, 'Escribe el precio final de cada producto que llegó, una sola vez', 'lineas');
  const base = [];
  for (const l of llegaron) {
    const x = porProducto.get(l.producto_id);
    if (!entero(x.precio_final, 1, MAX_PRECIO)) return fallo(400, `El precio final de «${l.producto}» es un número entero de pesos, de 1 a ${MAX_PRECIO.toLocaleString('es-CO')}`, `final-${l.producto_id}`);
    if (conVenta) {
      if (!entero(x.costo_transporte, 0, MAX_PRECIO)) return fallo(400, `El transporte de «${l.producto}» es un número entero de pesos, de 0 a ${MAX_PRECIO.toLocaleString('es-CO')}`, `transporte-${l.producto_id}`);
      if (!decimal2(x.pct_ganancia, 0, 1000)) return fallo(400, `La ganancia de «${l.producto}» va de 0 a 1000 %, con máximo 2 decimales`, `ganancia-${l.producto_id}`);
      if (!entero(x.precio_venta, 1, MAX_VENTA)) return fallo(400, `El precio de venta de «${l.producto}» es un número entero de pesos, de 1 a ${MAX_VENTA.toLocaleString('es-CO')}`, `venta-${l.producto_id}`);
    }
    base.push({ ...l, precio_final: x.precio_final, elegido: conVenta ? x : null, valor: x.precio_final * l.recibida });
  }
  const total = base.reduce((s, l) => s + l.valor, 0);
  const descuento = b.descuento == null || b.descuento === '' ? 0 : b.descuento;
  if (!entero(descuento, 0, MAX_TOTAL) || descuento >= total) return fallo(400, `El descuento es un número entero de pesos, menor que el total (${pesos(total)})`, 'descuento');
  const flete = b.flete == null || b.flete === '' ? 0 : b.flete;
  if (!entero(flete, 0, MAX_TOTAL)) return fallo(400, 'El flete es un número entero de pesos, de 0 o más', 'flete');
  const salida = [];
  for (const l of base) {
    // Lo que le toca a cada unidad, por su parte del valor. | EN: Each unit's share, by its part of the value.
    const parte = l.valor / total;
    const costo_unitario = dos(l.precio_final - (descuento * parte) / l.recibida);
    const flete_unitario = dos((flete * parte) / l.recibida);
    const precio_base = Math.round(costo_unitario);
    // Con flete, se propone de transporte el flete repartido. | EN: With freight, transport proposes its share.
    const transporte_sugerido = flete ? Math.round(flete_unitario) : l.costo_transporte;
    let venta = null;
    if (l.elegido) {
      // Como el formulario del producto: ganancia y precio siempre coherentes. | EN: Same as the product form.
      const e = l.elegido, costoTotal = precio_base + e.costo_transporte;
      let ganancia = e.pct_ganancia;
      if (costoTotal > 0 && e.precio_venta !== precioSugerido(costoTotal, e.pct_ganancia, l.pct_iva)) {
        ganancia = gananciaDesdePrecio(e.precio_venta, costoTotal, l.pct_iva);
        const minimo = Math.ceil(costoTotal * (1 + l.pct_iva / 100) - 1e-6);
        if (ganancia < 0) return fallo(400, `El precio de venta de «${l.producto}» no cubre el costo con IVA (mínimo ${pesos(minimo)})`, `venta-${l.producto_id}`);
        if (ganancia > 1000) return fallo(400, `El precio de venta de «${l.producto}» deja una ganancia superior al 1000 %`, `venta-${l.producto_id}`);
      }
      venta = { costo_transporte: e.costo_transporte, pct_ganancia: ganancia, precio_venta: e.precio_venta };
    }
    const cambiaCatalogo = l.articulo_id !== null && Math.round(l.precio_catalogo * 100) !== l.precio_final * 100;
    salida.push({ id: l.id, producto_id: l.producto_id, producto: l.producto, recibida: l.recibida, precio: l.precio, precio_final: l.precio_final,
      costo_unitario, flete_unitario, antes: { precio_base: l.precio_base, costo_transporte: l.costo_transporte, precio_venta: l.precio_venta, pct_ganancia: l.pct_ganancia },
      precio_base, transporte_sugerido, pct_iva: l.pct_iva, venta,
      catalogo: cambiaCatalogo ? { articulo_id: l.articulo_id, antes: l.precio_catalogo, despues: l.precio_final } : null });
  }
  return { lineas: salida, total, descuento, flete, neto: total - descuento + flete };
}

const cabecera = (q, id, bloquear = false) => q.get(`SELECT o."PedId" AS id, o."PedCod" AS codigo, o."PedEst" AS estado, o."PedCosEn" AS costo_en, v."PrvNom" AS proveedor
  FROM "Pedido" o JOIN "Proveedor" v ON v."PrvId" = o."PedPrvId" WHERE o."PedId" = $1${bloquear ? ' FOR UPDATE OF o' : ''}`, [id]);

// Vista previa: las mismas cuentas, sin guardar. | EN: Preview: the same math, nothing saved.
async function simular(negocio, req, id, b) {
  const o = await cabecera(negocio, id);
  const e = revisarEstado(o); if (e) return e;
  const c = calcular(await lineas(negocio, id), b, { conVenta: false });
  if (c.error) return c;
  return { ...c, lineas: c.lineas.map(({ venta, ...l }) => l) };
}

// Lo que pide el formulario: las líneas que llegaron, con su precio pactado. | EN: What the form needs.
async function formulario(negocio, id) {
  const o = await cabecera(negocio, id);
  const e = revisarEstado(o); if (e) return e;
  return { lineas: (await lineas(negocio, id)).filter(l => l.recibida > 0).map(l => ({ producto_id: l.producto_id, producto: l.producto, recibida: l.recibida, precio: l.precio,
    precio_catalogo: l.precio_catalogo })) };
}

async function confirmar(negocio, req, id, b) {
  b = b || {};
  const extra = Object.keys(b).filter(k => !['lineas', 'descuento', 'flete', 'nota'].includes(k));
  if (extra.length) return fallo(400, `Campo no permitido: ${extra.join(', ')}`);
  const n = Q.revisarNota(b.nota); if (n.error) return n;
  return negocio.tx(async t => {
    const o = await cabecera(t, id, true);
    const e = revisarEstado(o); if (e) return e;
    const c = calcular(await lineas(t, id, true), b, { conVenta: true });
    if (c.error) return c;
    const cambios = { costo: [], transporte: [], ganancia: [], precio_venta: [], catalogo: [] };
    for (const l of c.lineas) {
      await t.run('UPDATE "PedidoDetalle" SET "PedDetPreFin" = $2, "PedDetCosUni" = $3, "PedDetFleUni" = $4 WHERE "PedDetId" = $1', [l.id, l.precio_final, l.costo_unitario, l.flete_unitario]);
      const v = l.venta;
      await t.run(`UPDATE "Producto" SET "ProPreBas" = $2, "ProCosTra" = $3, "ProPreVen" = $4, "ProPctGan" = $5, "ProActEn" = now(), "ProActPor" = $6 WHERE "ProId" = $1`,
        [l.producto_id, l.precio_base, v.costo_transporte, v.precio_venta, v.pct_ganancia, req.usuario.id]);
      if (l.precio_base !== l.antes.precio_base) cambios.costo.push(`${l.producto}: ${pesos(l.antes.precio_base)} → ${pesos(l.precio_base)}`);
      if (v.costo_transporte !== l.antes.costo_transporte) cambios.transporte.push(`${l.producto}: ${pesos(l.antes.costo_transporte)} → ${pesos(v.costo_transporte)}`);
      if (v.pct_ganancia !== l.antes.pct_ganancia) cambios.ganancia.push(`${l.producto}: ${l.antes.pct_ganancia} % → ${v.pct_ganancia} %`);
      cambios.precio_venta.push(v.precio_venta !== l.antes.precio_venta ? `${l.producto}: ${pesos(l.antes.precio_venta)} → ${pesos(v.precio_venta)}`
        : `${l.producto}: se mantiene en ${pesos(v.precio_venta)}`);
      if (l.catalogo) {
        await t.run('UPDATE "ProveedorArticulo" SET "PrvArtPreUni" = $2, "PrvArtActEn" = now(), "PrvArtActPor" = $3 WHERE "PrvArtId" = $1', [l.catalogo.articulo_id, l.catalogo.despues, req.usuario.id]);
        await t.run('INSERT INTO "ProveedorArticuloPrecio"("PrvArtPrePrvArtId", "PrvArtPreAnt", "PrvArtPreNue", "PrvArtPreCueId") VALUES ($1, $2, $3, $4)',
          [l.catalogo.articulo_id, l.catalogo.antes, l.catalogo.despues, req.usuario.id]);
        cambios.catalogo.push(`${l.producto}: ${pesos(l.catalogo.antes)} → ${pesos(l.catalogo.despues)}`);
      }
    }
    await t.run(`UPDATE "Pedido" SET "PedCosEn" = now(), "PedCosPor" = $2, "PedCosDes" = $3, "PedCosFle" = $4, "PedCosNot" = $5, "PedActEn" = now(), "PedActPor" = $2
      WHERE "PedId" = $1`, [id, req.usuario.id, c.descuento, c.flete, n.nota]);
    await auditar(t, req, 'orden_costo_final', id, { numero: o.codigo, proveedor: o.proveedor, total: pesos(c.total),
      ...(c.descuento ? { descuento: pesos(c.descuento) } : {}), ...(c.flete ? { flete: pesos(c.flete) } : {}),
      ...Object.fromEntries(Object.entries(cambios).filter(([, v]) => v.length)), ...(n.nota ? { nota: n.nota } : {}) });
    return { id, neto: c.neto };
  });
}

module.exports = { formulario, simular, confirmar };
