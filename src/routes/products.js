// Inventario. Un permiso por acción: inventario.ver, .crear, .editar (datos, stock y fotos), .desactivar (y activar),
// .eliminar (fotos) y .costos (costo, ganancia, IVA, precio de venta y proveedores con su precio); inventario.total los
// da
// todos. Sin .costos, editar conserva esos valores y no los recibe; crear un producto pide .costos (se llenan al
// crearlo).
// Las fotos de un producto nuevo las sube quien lo crea. Los proveedores del
// producto (uno o varios) están en Abastecimiento; el stock es uno solo. Precio de venta: si no se envía, el servidor
// pone el SUGERIDO (cálculo exacto redondeado para dar cambio fácil). Si se envía (precio elegido a mano), la ganancia
// la recalcula el servidor a partir de ese precio: nunca quedan incoherentes.
const express = require('express');
const { exigirSesion, exigirPermiso, tiene } = require('../../shared/auth');
const { precioSugerido, gananciaDesdePrecio } = require('../../shared/prices');
const almacen = require('../storage');
const repos = require('../repositories');
const logos = require('../logos');
const articulos = require('../items');
const solicitudes = require('../category-requests');

// Fotos: el navegador manda la grande y la miniatura ya reducidas, en WebP, en un solo envío
// (primero la miniatura; la cabecera X-Mini-Bytes dice dónde termina). El servidor valida, limpia y guarda.
// El peso máximo de la foto grande y los tipos los define el repositorio FOTPRO; la miniatura, fija en 80 KB
const FOTOS = { max: 6, maxMini: 80 * 1024, ladoGrande: 1200, ladoMini: 400 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fallo = (status, message) => Object.assign(new Error(message), { servicio: true, status });
// La imagen de respaldo de un producto (sin foto propia) es la de su categoría, por su dirección pública fija:
// al cambiar la imagen de la categoría, cambia en todos sus productos.

// Valores de las características de la categoría. Recibe { idCaracteristica: valor }; '' o null = quitar el valor.
// Devuelve { error } o { valores: Map(id -> texto | null) }.
async function validarCaracteristicas(negocio, categoriaId, obj) {
  // No se enviaron: se conservan las que tenga. | EN: Not sent: keep the existing ones.
  if (obj == null) return { valores: null };
  if (typeof obj !== 'object' || Array.isArray(obj)) return { error: 'Las características no tienen un formato válido' };
  const defs = new Map((await negocio.all('SELECT "CarId", "CarNom", "CarTip", "CarOpc" FROM "Caracteristica" WHERE "CarCatId" = $1 AND "CarAct"', [categoriaId])).map(k => [String(k.id), k]));
  const valores = new Map();
  for (const [id, v] of Object.entries(obj)) {
    const k = defs.get(id);
    if (!k) return { error: 'Una de las características no pertenece a la categoría elegida' };
    if (v == null || v === '') { valores.set(Number(id), null); continue; }
    let txt;
    if (k.tipo === 'numero') { if (!decimal2(v, 0, 1000000)) return { error: `«${k.nombre}» debe ser un número de 0 o más, con máximo 2 decimales` }; txt = String(v); }
    else if (k.tipo === 'si_no') { if (v !== 'si' && v !== 'no') return { error: `«${k.nombre}» debe ser sí o no` }; txt = v; }
    else if (k.tipo === 'opciones') { if (!k.opciones.includes(v)) return { error: `Elige una opción válida en «${k.nombre}»` }; txt = v; }
    else { if (typeof v !== 'string' || !v.trim() || v.trim().length > 120) return { error: `«${k.nombre}» admite hasta 120 caracteres` }; txt = v.trim(); }
    valores.set(Number(id), txt);
  }
  return { valores };
}

// costo_transporte: por unidad, hasta la empresa; costo total = precio_base + costo_transporte.
// EN: costo_transporte: per unit, to the company; total cost = precio_base + costo_transporte.
const CAMPOS = ['nombre', 'alias', 'descripcion', 'categoria_id', 'precio_base', 'costo_transporte', 'pct_ganancia', 'pct_iva', 'precio_venta', 'stock', 'stock_minimo'];
const PRECIO_MAX = 2000000000;
const entero = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const decimal2 = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;

// Devuelve { error } o { datos }; la categoría y el proveedor se comprueban contra la base.
// EN: Returns { error } or { datos }; category and supplier are checked against the DB.
async function validar(negocio, b, actual) {
  for (const k of Object.keys(b)) if (!CAMPOS.includes(k) && k !== 'caracteristicas' && k !== 'proveedores') return { error: `Campo no permitido: ${k}` };
  const nombre = typeof b.nombre === 'string' ? b.nombre.trim() : '';
  if (nombre.length < 2 || nombre.length > 120) return { error: 'El nombre debe tener entre 2 y 120 caracteres' };
  const descripcion = b.descripcion == null ? '' : b.descripcion;
  if (typeof descripcion !== 'string' || descripcion.length > 500) return { error: 'La descripción admite hasta 500 caracteres' };
  const categoria = entero(b.categoria_id, 1, 2147483647) && await negocio.get('SELECT "CatNom", "CatAct" FROM "Categoria" WHERE "CatId" = $1', [b.categoria_id]);
  if (!categoria) return { error: 'Elige una categoría válida' };
  if (!categoria.activo && !(actual && actual.categoria_id === b.categoria_id)) return { error: 'Esa categoría está inactiva' };
  const prov = await validarProveedores(negocio, b.proveedores, actual);
  if (prov.error) return { error: prov.error };
  if (!entero(b.precio_base, 0, 100000000)) return { error: 'El costo debe ser un número entero de pesos, entre 0 y 100.000.000' };
  const transporte = b.costo_transporte == null ? (actual?.costo_transporte ?? 0) : b.costo_transporte;
  if (!entero(transporte, 0, 100000000)) return { error: 'El transporte debe ser un número entero de pesos, entre 0 y 100.000.000' };
  const costoTotal = b.precio_base + transporte;
  const alias = b.alias == null ? (actual ? actual.alias : null) : (typeof b.alias === 'string' ? b.alias.trim() : null);
  if (alias !== null && alias !== '' && (alias.length < 2 || alias.length > 60)) return { error: 'El alias debe tener entre 2 y 60 caracteres' };
  if (!decimal2(b.pct_iva, 0, 100)) return { error: 'El IVA debe estar entre 0 y 100 %, con máximo 2 decimales' };
  const manual = b.precio_venta != null;
  if (manual && !entero(b.precio_venta, 1, PRECIO_MAX)) return { error: 'El precio de venta debe ser un número entero de pesos, entre 1 y 2.000.000.000' };
  let pct_ganancia = b.pct_ganancia, precio_venta = b.precio_venta;
  // Si el precio es justo el sugerido para la ganancia enviada, la ganancia se respeta: recalcularla desde el precio
  // redondeado la movería de a centésimas (20 % -> 19,99 %) en cada edición, sin que nadie la toque.
  // EN: A price equal to the suggested one for the sent margin keeps the margin (no drift from rounding).
  const sugeridoDeLaGanancia = decimal2(b.pct_ganancia, 0, 1000) && costoTotal > 0 && precio_venta === precioSugerido(costoTotal, b.pct_ganancia, b.pct_iva);
  if (manual && costoTotal > 0 && !sugeridoDeLaGanancia) {
    pct_ganancia = gananciaDesdePrecio(precio_venta, costoTotal, b.pct_iva);
    // 10.000 × 1,19 da 11900.000000000002 en coma flotante.
    // EN: 10,000 × 1.19 gives 11900.000000000002 in floating point.
    const minimo = Math.ceil(costoTotal * (1 + b.pct_iva / 100) - 1e-6);
    if (pct_ganancia < 0) return { error: `El precio de venta no cubre el costo con IVA (mínimo $${minimo.toLocaleString('es-CO')})` };
    if (pct_ganancia > 1000) return { error: 'Ese precio deja una ganancia superior al 1000 %; revisa el costo o el precio' };
  } else if (!decimal2(pct_ganancia, 0, 1000)) return { error: 'La ganancia debe estar entre 0 y 1000 %, con máximo 2 decimales' };
  if (!manual) precio_venta = precioSugerido(costoTotal, pct_ganancia, b.pct_iva);
  if (!entero(b.stock, 0, 1000000)) return { error: 'Las unidades disponibles deben ser un número entero, entre 0 y 1.000.000' };
  if (!entero(b.stock_minimo, 0, 1000000)) return { error: 'El mínimo de unidades debe ser un número entero, entre 0 y 1.000.000' };
  const datos = { nombre, alias: alias || null, descripcion: descripcion.trim() || null, categoria_id: b.categoria_id,
    precio_base: b.precio_base, costo_transporte: transporte, pct_ganancia, pct_iva: b.pct_iva, precio_venta, stock: b.stock, stock_minimo: b.stock_minimo };
  const car = await validarCaracteristicas(negocio, b.categoria_id, b.caracteristicas);
  if (car.error) return { error: car.error };
  return { datos, imagen: logos.urlCategoria(b.categoria_id), valores: car.valores, proveedores: prov.lista };
}

// Proveedores que suministran el producto (tabla Abastecimiento). Ninguno, uno o varios; el stock es uno solo. Recibe
// [{ proveedor_id, articulo_id? }] (la lista completa); sin enviar = al crear ninguno, al editar se conservan.
// articulo_id: artículo del catálogo de ESE proveedor que corresponde, para comparar su precio por unidad. Un artículo
// inactivo solo se conserva si ya estaba enlazado. Un proveedor inactivo sí se puede elegir (solo no recibe pedidos).
// Devuelve { error } o { lista | null }.
const MAX_PROVEEDORES = 20;
async function validarProveedores(negocio, lista, actual) {
  if (lista == null) return { lista: null };
  if (!Array.isArray(lista) || lista.length > MAX_PROVEEDORES) return { error: `Indica hasta ${MAX_PROVEEDORES} proveedores` };
  const ya = actual ? new Map((await negocio.all('SELECT "AbaPrvId", "AbaPrvArtId" FROM "Abastecimiento" WHERE "AbaProId" = $1 AND "AbaAct"', [actual.id])).map(x => [x.proveedor_id, x.articulo_id])) : new Map();
  const vistos = new Set(), salida = [];
  for (const x of lista) {
    if (!x || typeof x !== 'object' || Object.keys(x).some(k => k !== 'proveedor_id' && k !== 'articulo_id')) return { error: 'Los proveedores no tienen un formato válido' };
    if (!entero(x.proveedor_id, 1, 2147483647)) return { error: 'Elige un proveedor válido' };
    if (vistos.has(x.proveedor_id)) return { error: 'Un proveedor está repetido en la lista' };
    vistos.add(x.proveedor_id);
    const articulo = x.articulo_id ?? null;
    if (articulo !== null && !entero(articulo, 1, 2147483647)) return { error: 'Elige un artículo válido del catálogo del proveedor' };
    salida.push({ proveedor_id: x.proveedor_id, articulo_id: articulo });
  }
  if (!salida.length) return { lista: [] };
  const provs = new Map((await negocio.all('SELECT "PrvId", "PrvNom", "PrvAct" FROM "Proveedor" WHERE "PrvId" = ANY($1::int[])', [[...vistos]])).map(v => [v.id, v]));
  const arts = salida.filter(x => x.articulo_id).map(x => x.articulo_id);
  const artis = new Map((arts.length ? await negocio.all('SELECT "PrvArtId", "PrvArtPrvId", "PrvArtNom", "PrvArtAct" FROM "ProveedorArticulo" WHERE "PrvArtId" = ANY($1::int[])', [arts]) : []).map(a => [a.id, a]));
  for (const x of salida) {
    const v = provs.get(x.proveedor_id);
    if (!v) return { error: 'Elige un proveedor válido' };
    if (!x.articulo_id) continue;
    const a = artis.get(x.articulo_id);
    if (!a || a.proveedor_id !== v.id) return { error: `Ese artículo no es del catálogo de ${v.nombre}` };
    if (!a.activo && ya.get(v.id) !== a.id) return { error: `El artículo «${a.nombre}» de ${v.nombre} está inactivo` };
  }
  return { lista: salida };
}

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion(), exigirPermiso('inventario.ver'));
  const crear = exigirPermiso('inventario.crear'), editar = exigirPermiso('inventario.editar');
  const desactivar = exigirPermiso('inventario.desactivar'), eliminar = exigirPermiso('inventario.eliminar');
  const fotos = exigirPermiso('inventario.crear', 'inventario.editar');
  const verCostos = req => tiene(req.usuario, 'inventario.costos');
  // Lo que solo se ve y se cambia con inventario.costos. | EN: Only seen and changed with inventario.costos.
  const COSTOS = ['precio_base', 'costo_transporte', 'pct_ganancia', 'pct_iva', 'precio_venta', 'proveedores'];
  const SIN_COSTOS = 'No tienes permiso para ver ni cambiar costos, precios ni proveedores del producto';
  // Quien maneja productos (cualquier acción además de ver) ve costos y los desactivados.
  // EN: Whoever manages products (any action besides viewing) sees costs and inactive ones.
  const soloEditor = req => ['inventario.crear', 'inventario.editar', 'inventario.desactivar', 'inventario.eliminar'].some(p => tiene(req.usuario, p));

  // Quien edita ve además costos, márgenes y productos inactivos; quien solo consulta, no.
  // EN: Editors also see costs, margins and inactive products; viewers do not.
  const SELECT_BASE = `p."ProId", p."ProNom", p."ProAli", p."ProDes", p."ProImaUrl", p."ProSto", p."ProStoMin", p."ProPreVen", c."CatNom" AS categoria,
    (SELECT string_agg(v."PrvNom", ', ' ORDER BY v."PrvNom") FROM "Abastecimiento" a JOIN "Proveedor" v ON v."PrvId" = a."AbaPrvId" WHERE a."AbaProId" = p."ProId" AND a."AbaAct") AS proveedor,
    (SELECT '/api/archivos/' || f."ProFotMinId" FROM "ProductoFoto" f WHERE f."ProFotProId" = p."ProId" AND f."ProFotPri") AS foto_mini_url`;
  // Quien edita ve cada proveedor con su artículo enlazado y su precio por unidad (el más barato primero).
  // EN: Editors see each supplier with its linked item and unit price (cheapest first).
  const SELECT_EDITOR = `${SELECT_BASE}, p."ProCatId", p."ProPreBas", p."ProCosTra", p."ProPctGan", p."ProPctIva", p."ProAct",
    (SELECT coalesce(json_agg(json_build_object('proveedor_id', v."PrvId", 'nombre', v."PrvNom", 'activo', v."PrvAct", 'whatsapp', v."PrvWha", 'articulo_id', x."PrvArtId", 'articulo', x."PrvArtNom",
        'precio', x."PrvArtPreUni", 'unidad', (SELECT m."UniMedNom" FROM "UnidadMedida" m WHERE m."UniMedId" = x."PrvArtUniMedId"), 'articulo_activo', x."PrvArtAct") ORDER BY x."PrvArtPreUni" NULLS LAST, v."PrvNom"), '[]')
      FROM "Abastecimiento" a JOIN "Proveedor" v ON v."PrvId" = a."AbaPrvId" LEFT JOIN "ProveedorArticulo" x ON x."PrvArtId" = a."AbaPrvArtId"
      WHERE a."AbaProId" = p."ProId" AND a."AbaAct") AS proveedores`;
  const FROM = `FROM "Producto" p LEFT JOIN "Categoria" c ON c."CatId" = p."ProCatId"`;
  // Quien maneja productos sin ver costos: lo mismo que quien consulta, más su categoría y estado.
  // EN: Product managers without cost access: same as viewers, plus category and status.
  const SELECT_GESTOR = `${SELECT_BASE}, p."ProCatId", p."ProAct"`;
  const columnas = req => (verCostos(req) ? SELECT_EDITOR : SELECT_GESTOR);
  const fila = (id, req) => negocio.get(`SELECT ${columnas(req)} ${FROM} WHERE p."ProId" = $1`, [id]);
  const idValido = s => (/^[1-9][0-9]{0,9}$/.test(s) && Number(s) <= 2147483647 ? Number(s) : null);
  // Guarda los valores de características dentro de la transacción. Quita los que no son de la categoría actual.
  // Devuelve los cambios como { nombre: [antes, después] } para la auditoría.
  async function guardarCaracteristicas(t, id, categoriaId, valores) {
    const antes = new Map((await t.all('SELECT pc."ProCarCarId", pc."ProCarVal", k."CarNom", k."CarCatId" FROM "ProductoCaracteristica" pc JOIN "Caracteristica" k ON k."CarId" = pc."ProCarCarId" WHERE pc."ProCarProId" = $1', [id])).map(x => [x.caracteristica_id, x]));
    const cambios = {};
    for (const [cid, x] of antes) if (x.categoria_id !== categoriaId) { await t.run('DELETE FROM "ProductoCaracteristica" WHERE "ProCarProId" = $1 AND "ProCarCarId" = $2', [id, cid]); cambios[x.nombre] = [x.valor, null]; }
    if (!valores) return cambios;
    const nombres = new Map((await t.all('SELECT "CarId", "CarNom" FROM "Caracteristica" WHERE "CarCatId" = $1', [categoriaId])).map(k => [k.id, k.nombre]));
    for (const [cid, v] of valores) {
      const previo = antes.get(cid)?.categoria_id === categoriaId ? antes.get(cid).valor : null;
      if (previo === v) continue;
      if (v === null) await t.run('DELETE FROM "ProductoCaracteristica" WHERE "ProCarProId" = $1 AND "ProCarCarId" = $2', [id, cid]);
      else await t.run('INSERT INTO "ProductoCaracteristica"("ProCarProId", "ProCarCarId", "ProCarVal") VALUES ($1, $2, $3) ON CONFLICT ("ProCarProId", "ProCarCarId") DO UPDATE SET "ProCarVal" = EXCLUDED."ProCarVal"', [id, cid, v]);
      cambios[nombres.get(cid)] = [previo, v];
    }
    return cambios;
  }
  const leerCaracteristicas = (id, soloPublicas = false) => negocio.all(`SELECT k."CarId", k."CarNom", k."CarTip", m."UniMedAbr" AS unidad, pc."ProCarVal" FROM "Producto" p
      JOIN "Caracteristica" k ON k."CarCatId" = p."ProCatId" AND k."CarAct" ${soloPublicas ? 'AND k."CarPub"' : ''}
      LEFT JOIN "UnidadMedida" m ON m."UniMedId" = k."CarUniMedId"
      JOIN "ProductoCaracteristica" pc ON pc."ProCarProId" = p."ProId" AND pc."ProCarCarId" = k."CarId"
    WHERE p."ProId" = $1 ORDER BY k."CarOrd", k."CarNom"`, [id]);
  // Artículo nuevo en el catálogo del proveedor hecho con el producto: su nombre (sin repetir en ese catálogo),
  // su categoría, su descripción (o sus características con unidad), la unidad «Unidad» y como precio el costo
  // unitario (1 si es 0). Devuelve el id del artículo y su nombre.
  // EN: New supplier catalog item made from the product. Returns the item id and name.
  async function articuloDesdeProducto(t, req, proveedorId, productoId, p) {
    const v = await t.get('SELECT "PrvId", "PrvNom" FROM "Proveedor" WHERE "PrvId" = $1', [proveedorId]);
    let descripcion = p.descripcion?.trim();
    if (!descripcion) {
      const cars = await t.all(`SELECT k."CarNom", k."CarTip", m."UniMedAbr" AS unidad, pc."ProCarVal" FROM "ProductoCaracteristica" pc
          JOIN "Caracteristica" k ON k."CarId" = pc."ProCarCarId" AND k."CarAct" LEFT JOIN "UnidadMedida" m ON m."UniMedId" = k."CarUniMedId"
        WHERE pc."ProCarProId" = $1 AND btrim(pc."ProCarVal") <> '' ORDER BY k."CarOrd", k."CarNom"`, [productoId]);
      descripcion = cars.map(k => `${k.nombre}: ${k.tipo === 'si_no' ? (k.valor === 'si' ? 'Sí' : 'No') : k.unidad ? `${k.valor} ${k.unidad}` : k.valor}`).join(' · ');
    }
    const datos = { nombre: await articulos.nombreLibre(t, v.id, p.nombre), categoria_id: p.categoria_id, descripcion: descripcion?.slice(0, 500) || null,
      unidad_id: await articulos.unidadPorDefecto(t), precio: Number(p.precio_base) > 0 ? Number(p.precio_base) : 1 };
    const { fila } = await articulos.crearEn(t, req, v, datos, 'inventario');
    return { id: fila.id, nombre: fila.nombre, proveedor: v.nombre, categoriaNueva: fila.categoria_nueva };
  }

  // Guarda la lista de proveedores del producto dentro de la transacción. Nada se borra: el que sale queda inactivo y
  // si vuelve se activa la misma fila. Cada proveedor recibe la categoría del producto si aún no la tenía. El proveedor
  // sin artículo enlazado recibe uno hecho con el producto. Devuelve { cambio: [antes, después] | null,
  // categorias: [proveedores a los que se agregó la categoría], creados: [{ proveedor, articulo }] }.
  async function guardarProveedores(t, req, id, producto, lista) {
    const categoriaId = producto.categoria_id, creados = [];
    const filas = await t.all(`SELECT a."AbaId", a."AbaPrvId", a."AbaPrvArtId", a."AbaAct", v."PrvNom", x."PrvArtNom" FROM "Abastecimiento" a
      JOIN "Proveedor" v ON v."PrvId" = a."AbaPrvId" LEFT JOIN "ProveedorArticulo" x ON x."PrvArtId" = a."AbaPrvArtId" WHERE a."AbaProId" = $1`, [id]);
    const porProv = new Map(filas.map(f => [f.proveedor_id, f]));
    const texto = async () => (await t.all(`SELECT v."PrvNom" AS proveedor, x."PrvArtNom" AS articulo FROM "Abastecimiento" a JOIN "Proveedor" v ON v."PrvId" = a."AbaPrvId"
        LEFT JOIN "ProveedorArticulo" x ON x."PrvArtId" = a."AbaPrvArtId" WHERE a."AbaProId" = $1 AND a."AbaAct" ORDER BY v."PrvNom"`, [id]))
      .map(x => x.articulo ? `${x.proveedor} («${x.articulo}»)` : x.proveedor).join(', ') || null;
    const antes = await texto();
    if (lista) {
      for (const x of lista) {
        // Sin artículo: conserva el que ya tenía enlazado; si nunca tuvo, se le crea uno con el producto.
        // EN: No item: keep the one already linked; if it never had one, create it from the product.
        if (!x.articulo_id && porProv.get(x.proveedor_id)?.articulo_id) x.articulo_id = porProv.get(x.proveedor_id).articulo_id;
        if (!x.articulo_id) {
          const a = await articuloDesdeProducto(t, req, x.proveedor_id, id, producto);
          x.articulo_id = a.id; creados.push({ proveedor: a.proveedor, articulo: a.nombre, categoriaNueva: a.categoriaNueva });
        }
        const f = porProv.get(x.proveedor_id);
        if (!f) await t.run('INSERT INTO "Abastecimiento"("AbaProId", "AbaPrvId", "AbaPrvArtId", "AbaCrePor", "AbaActPor") VALUES ($1, $2, $3, $4, $4)', [id, x.proveedor_id, x.articulo_id, req.usuario.id]);
        else if (!f.activo || f.articulo_id !== x.articulo_id)
          await t.run('UPDATE "Abastecimiento" SET "AbaAct" = true, "AbaPrvArtId" = $1, "AbaActEn" = now(), "AbaActPor" = $2 WHERE "AbaId" = $3', [x.articulo_id, req.usuario.id, f.id]);
      }
      const quedan = new Set(lista.map(x => x.proveedor_id));
      for (const f of filas) if (f.activo && !quedan.has(f.proveedor_id))
        await t.run('UPDATE "Abastecimiento" SET "AbaAct" = false, "AbaActEn" = now(), "AbaActPor" = $1 WHERE "AbaId" = $2', [req.usuario.id, f.id]);
    }
    // La categoría del producto pasa a cada proveedor activo de la lista que no la tenga.
    // EN: The product's category is added to each active supplier in the list that lacks it.
    const agregadas = await t.all(`INSERT INTO "ProveedorCategoria"("PrvCatPrvId", "PrvCatCatId")
        SELECT a."AbaPrvId", $2 FROM "Abastecimiento" a WHERE a."AbaProId" = $1 AND a."AbaAct" ON CONFLICT DO NOTHING RETURNING "PrvCatPrvId"`, [id, categoriaId]);
    if (agregadas.length) await solicitudes.cerrarResueltas(t, req.usuario.id);
    // También cuenta la categoría que recibió el proveedor al crearle el artículo.
    // EN: Also counts the one added with the new item.
    const categorias = [...new Set([...(agregadas.length ? (await t.all('SELECT "PrvNom" FROM "Proveedor" WHERE "PrvId" = ANY($1::int[])', [agregadas.map(x => x.proveedor_id)])).map(x => x.nombre) : []),
      ...creados.filter(x => x.categoriaNueva).map(x => x.proveedor)])].sort((a, b) => a.localeCompare(b, 'es'));
    const despues = await texto();
    return { cambio: antes !== despues ? [antes, despues] : null, categorias, creados: creados.map(({ proveedor, articulo }) => ({ proveedor, articulo })) };
  }
  const auditar = (t, req, accion, id, detalle) => t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1,$2,'producto',$3,$4)`, [req.usuario.id, accion, id, detalle]);

  r.get('/', async (req, res) => {
    if (!soloEditor(req)) return res.json(await negocio.all(`SELECT ${SELECT_BASE} ${FROM} WHERE p."ProAct" ORDER BY p."ProNom"`));
    const inactivos = req.query.inactivos === '1';
    res.json(await negocio.all(`SELECT ${columnas(req)} ${FROM} ${inactivos ? '' : 'WHERE p."ProAct"'} ORDER BY p."ProNom"`));
  });

  // Lo que necesita el formulario: categorías, proveedores activos y valores por defecto de Parámetros.
  // EN: What the form needs: categories, active suppliers and default values from Settings.
  r.get('/opciones', fotos, async (req, res) => {
    const [categorias, proveedores, articulos, params] = await Promise.all([
      negocio.all('SELECT "CatId", "CatNom", "CatAct" FROM "Categoria" ORDER BY "CatNom"'),
      // Proveedores: los inactivos también se eligen. | EN: Suppliers: inactive ones can be chosen too.
      negocio.all(`SELECT p."PrvId", p."PrvNom", p."PrvCatId", p."PrvAct", c."CatNom" AS categoria,
          (SELECT array_agg(pc."PrvCatCatId") FROM "ProveedorCategoria" pc WHERE pc."PrvCatPrvId" = p."PrvId") AS categorias
        FROM "Proveedor" p LEFT JOIN "Categoria" c ON c."CatId" = p."PrvCatId" ORDER BY p."PrvAct" DESC, p."PrvNom"`),
      // Artículos activos del catálogo de cada proveedor, para enlazarlos y comparar precios.
      // EN: Active catalog items per supplier, to link them and compare prices.
      negocio.all(`SELECT a."PrvArtId", a."PrvArtPrvId", a."PrvArtCatId", a."PrvArtNom", m."UniMedNom" AS unidad, a."PrvArtPreUni" FROM "ProveedorArticulo" a
        JOIN "UnidadMedida" m ON m."UniMedId" = a."PrvArtUniMedId" WHERE a."PrvArtAct" ORDER BY a."PrvArtNom"`),
      negocio.all(`SELECT "ParCla", "ParVal" FROM "Parametro" WHERE "ParCla" IN ('inventario.iva_por_defecto', 'inventario.stock_minimo_por_defecto')`),
    ]);
    const v = Object.fromEntries(params.map(p => [p.clave, Number(p.valor)]));
    // Proveedores y precios de su catálogo, solo con inventario.costos.
    // EN: Suppliers and catalog prices only with costs.
    const costos = verCostos(req);
    res.json({ categorias, proveedores: costos ? proveedores : [], articulos: costos ? articulos.map(a => ({ ...a, precio: Number(a.precio) })) : [], defaults: { iva: v['inventario.iva_por_defecto'] ?? 19, stock_minimo: v['inventario.stock_minimo_por_defecto'] ?? 0 } });
  });

  r.post('/', crear, async (req, res) => {
    if (!verCostos(req)) return res.status(403).json({ error: 'Crear un producto pide también ver costos: el costo y la ganancia se llenan al crearlo' });
    const { error, datos, imagen, valores, proveedores } = await validar(negocio, req.body || {}, null);
    if (error) return res.status(400).json({ error });
    let categorias = [], creados = [];
    const id = await negocio.tx(async t => {
      const n = await t.get(`INSERT INTO "Producto"("ProNom", "ProDes", "ProCatId", "ProPreBas", "ProPctGan", "ProPctIva", "ProPreVen", "ProSto", "ProStoMin", "ProCrePor", "ProActPor", "ProImaUrl", "ProAli", "ProCosTra")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,$12,$13) RETURNING "ProId"`,
        [datos.nombre, datos.descripcion, datos.categoria_id, datos.precio_base, datos.pct_ganancia, datos.pct_iva, datos.precio_venta, datos.stock, datos.stock_minimo, req.usuario.id, imagen, datos.alias, datos.costo_transporte]);
      const car = await guardarCaracteristicas(t, n.id, datos.categoria_id, valores);
      const prov = await guardarProveedores(t, req, n.id, datos, proveedores || []);
      categorias = prov.categorias; creados = prov.creados;
      await auditar(t, req, 'producto_creado', n.id, JSON.stringify({ ...datos, proveedores: prov.cambio?.[1] ?? null, ...(categorias.length ? { categoria_agregada_a: categorias } : {}),
        ...(creados.length ? { articulos_creados: creados } : {}), ...(Object.keys(car).length ? { caracteristicas: car } : {}) }));
      return n.id;
    });
    res.status(201).json({ ...(await fila(id, req)), categoria_agregada_a: categorias, articulos_creados: creados });
  });

  r.put('/:id', editar, async (req, res) => {
    const id = idValido(req.params.id);
    const antes = id && await negocio.get('SELECT * FROM "Producto" WHERE "ProId" = $1', [id]);
    if (!antes) return res.status(404).json({ error: 'El producto no existe' });
    let cuerpo = req.body || {};
    // Sin inventario.costos: no los recibe y conserva los guardados (los proveedores sin enviar se conservan).
    // EN: Without inventario.costos: not accepted; stored values are kept (unsent suppliers are kept).
    if (!verCostos(req)) {
      if (COSTOS.some(k => k in cuerpo)) return res.status(403).json({ error: SIN_COSTOS });
      cuerpo = { ...cuerpo, precio_base: Number(antes.precio_base), costo_transporte: Number(antes.costo_transporte), pct_iva: Number(antes.pct_iva), precio_venta: Number(antes.precio_venta) };
    }
    const { error, datos, imagen, valores, proveedores } = await validar(negocio, cuerpo, antes);
    if (error) return res.status(400).json({ error });
    // La ganancia guardada no se recalcula si no se tocaron los costos.
    // EN: Stored margin is kept when costs are untouched.
    if (!verCostos(req)) datos.pct_ganancia = Number(antes.pct_ganancia);
    const cambios = {};
    for (const k of CAMPOS) if (String(antes[k] ?? null) !== String(datos[k] ?? null)) cambios[k] = [antes[k], datos[k]];
    let categorias = [], creados = [];
    await negocio.tx(async t => {
      const car = await guardarCaracteristicas(t, id, datos.categoria_id, valores);
      if (Object.keys(car).length) cambios.caracteristicas = car;
      const prov = await guardarProveedores(t, req, id, datos, proveedores);
      if (prov.cambio) cambios.proveedores = prov.cambio;
      categorias = prov.categorias; creados = prov.creados;
      if (creados.length) cambios.articulos_creados = creados;
      if (categorias.length) cambios.categoria_agregada_a = categorias;
      // Guardar sin cambios no ensucia la auditoría. | EN: Saving with no changes does not clutter the audit log.
      if (!Object.keys(cambios).length) return;
      // La imagen genérica sigue a la categoría (si cambia de categoría o si no tenía).
      // Producto.ProPrvId ya no se toca: los proveedores están en Abastecimiento.
      await t.run(`UPDATE "Producto" SET "ProNom"=$1, "ProDes"=$2, "ProCatId"=$3, "ProPreBas"=$4, "ProPctGan"=$5, "ProPctIva"=$6, "ProPreVen"=$7,
        "ProSto"=$8, "ProStoMin"=$9, "ProActEn"=now(), "ProActPor"=$10, "ProAli"=$13, "ProCosTra"=$14,
        "ProImaUrl" = CASE WHEN "ProCatId" IS DISTINCT FROM $3 OR "ProImaUrl" IS NULL THEN $12 ELSE "ProImaUrl" END WHERE "ProId"=$11`,
        [datos.nombre, datos.descripcion, datos.categoria_id, datos.precio_base, datos.pct_ganancia, datos.pct_iva, datos.precio_venta, datos.stock, datos.stock_minimo, req.usuario.id, id, imagen, datos.alias, datos.costo_transporte]);
      // Cada campo: [antes, después]. | EN: Each field: [before, after].
      await auditar(t, req, 'producto_modificado', id, JSON.stringify(cambios));
    });
    res.json({ ...(await fila(id, req)), categoria_agregada_a: categorias, articulos_creados: creados });
  });

  // Características del producto con su valor (para el detalle y el formulario).
  // EN: Product features with their value (for detail and form).
  r.get('/:id/caracteristicas', async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await negocio.get('SELECT 1 FROM "Producto" WHERE "ProId" = $1', [id]))) return res.status(404).json({ error: 'El producto no existe' });
    res.json(await leerCaracteristicas(id));
  });

  // No se borran productos (las órdenes los referencian): se desactivan y salen del catálogo.
  // EN: Products are never deleted (orders reference them): they are deactivated and leave the catalog.
  r.patch('/:id/activo', desactivar, async (req, res) => {
    const id = idValido(req.params.id);
    if (typeof req.body?.activo !== 'boolean') return res.status(400).json({ error: 'Indica si el producto queda activo o inactivo' });
    if (!id || !(await negocio.get('SELECT 1 FROM "Producto" WHERE "ProId" = $1', [id]))) return res.status(404).json({ error: 'El producto no existe' });
    await negocio.tx(async t => {
      await t.run('UPDATE "Producto" SET "ProAct" = $1, "ProActEn" = now(), "ProActPor" = $2 WHERE "ProId" = $3', [req.body.activo, req.usuario.id, id]);
      await auditar(t, req, req.body.activo ? 'producto_activado' : 'producto_desactivado', id, '');
    });
    res.json(await fila(id, req));
  });

  // ── Fotos del producto ──
  // Dentro de la app se sirven por /api/archivos (con sesión); el catálogo público usa /api/catalogo/imagenes.
  const listarFotos = async id => (await negocio.all(`SELECT "ProFotId", "ProFotPri", "ProFotAnc", "ProFotAlt", "ProFotGraId", "ProFotMinId", "ProFotCreEn" FROM "ProductoFoto"
      WHERE "ProFotProId" = $1 AND "ProFotEliEn" IS NULL ORDER BY "ProFotPri" DESC, "ProFotCreEn", "ProFotId"`, [id]))
    .map(f => ({ id: f.id, principal: f.principal, ancho: f.ancho, alto: f.alto, creado_en: f.creado_en,
      grandeUrl: `/api/archivos/${f.grande_id}`, miniUrl: `/api/archivos/${f.mini_id}` }));
  const fotoDe = (t, id, fid) => UUID.test(fid) ? t.get('SELECT * FROM "ProductoFoto" WHERE "ProFotId" = $1 AND "ProFotProId" = $2 AND "ProFotEliEn" IS NULL', [fid, id]) : null;
  // Un cambio de fotos a la vez por producto. | EN: One photo change at a time per product.
  const bloquear = (t, id) => t.get('SELECT "ProId" FROM "Producto" WHERE "ProId" = $1 FOR UPDATE', [id]);

  r.get('/:id/fotos', async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await negocio.get('SELECT 1 FROM "Producto" WHERE "ProId" = $1', [id]))) return res.status(404).json({ error: 'El producto no existe' });
    res.json(await listarFotos(id));
  });

  r.post('/:id/fotos', fotos, express.raw({ type: 'image/webp', limit: repos.TECHO }), async (req, res) => {
    const id = idValido(req.params.id);
    const prod = id && await negocio.get('SELECT p."ProId", c."CatNom" AS categoria FROM "Producto" p LEFT JOIN "Categoria" c ON c."CatId" = p."ProCatId" WHERE p."ProId" = $1', [id]);
    if (!prod) return res.status(404).json({ error: 'El producto no existe' });
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return res.status(415).json({ error: 'Envía la foto en formato WebP' });
    const nMini = Number(req.get('x-mini-bytes'));
    if (!Number.isInteger(nMini) || nMini <= 0 || nMini >= buf.length) return res.status(400).json({ error: 'Falta la miniatura de la foto' });
    const repo = await repos.obtener(negocio, 'FOTPRO');
    const mal = repos.comprobar(repo, buf.length - nMini, 'image/webp');
    if (mal) return res.status(mal.status).json({ error: mal.error });
    if (nMini > FOTOS.maxMini) return res.status(413).json({ error: 'La miniatura es demasiado pesada' });
    const mini = almacen.limpiarWebp(buf.subarray(0, nMini)), grande = almacen.limpiarWebp(buf.subarray(nMini));
    if (!mini || !grande) return res.status(400).json({ error: 'La foto no es una imagen WebP válida' });
    if (Math.max(grande.ancho, grande.alto) > FOTOS.ladoGrande || Math.max(mini.ancho, mini.alto) > FOTOS.ladoMini)
      return res.status(400).json({ error: `La foto admite hasta ${FOTOS.ladoGrande} px por lado y la miniatura hasta ${FOTOS.ladoMini} px` });

    // imagenes/{categoría}/{id}/producto_FECHA-HORA_aleatorio_grande.webp (la carpeta usa el id, no el nombre).
    // EN: imagenes/{category}/{id}/producto_DATE-TIME_random_grande.webp (folder uses the id, not the name).
    const base = `${repo.carpeta}/${almacen.slug(prod.categoria)}/${id}/${almacen.nombreBase('producto')}`;
    const rutas = { grande: `${base}_grande.webp`, mini: `${base}_mini.webp` };
    // Archivos que se borran del disco solo si todo salió bien.
    // EN: Files deleted from disk only if everything succeeded.
    const aBorrar = [];
    const raiz = repos.raiz(repo);
    almacen.guardar(rutas.grande, grande.buf, raiz);
    try {
      almacen.guardar(rutas.mini, mini.buf, raiz);
      // ?reemplazar=1: la foto nueva pasa a principal y la anterior se quita (y se borra del disco).
      // EN: ?reemplazar=1: the new photo becomes main and the old one is removed (and deleted from disk).
      const reemplazar = req.query.reemplazar === '1';
      await negocio.tx(async t => {
        await bloquear(t, id);
        const vieja = reemplazar ? await t.get('SELECT * FROM "ProductoFoto" WHERE "ProFotProId" = $1 AND "ProFotPri"', [id]) : null;
        if (vieja) {
          await t.run('UPDATE "ProductoFoto" SET "ProFotPri" = false, "ProFotEliEn" = now(), "ProFotEliPor" = $1 WHERE "ProFotId" = $2', [req.usuario.id, vieja.id]);
          await t.run('UPDATE "Archivo" SET "ArcEliEn" = now(), "ArcEliPor" = $1 WHERE "ArcId" IN ($2, $3)', [req.usuario.id, vieja.grande_id, vieja.mini_id]);
          aBorrar.push(vieja.grande_id, vieja.mini_id);
        }
        const { n } = await t.get('SELECT count(*)::int AS n FROM "ProductoFoto" WHERE "ProFotProId" = $1 AND "ProFotEliEn" IS NULL', [id]);
        if (n >= FOTOS.max) throw fallo(409, `Cada producto admite hasta ${FOTOS.max} fotos; quita una antes de subir otra`);
        const principal = n === 0 || reemplazar;
        if (principal) await t.run('UPDATE "ProductoFoto" SET "ProFotPri" = false WHERE "ProFotProId" = $1 AND "ProFotPri"', [id]);
        const archivo = (ruta, img) => t.get(`INSERT INTO "Archivo"("ArcRepCod", "ArcRepSec", "ArcTip", "ArcRut", "ArcNomOri", "ArcMim", "ArcByt", "ArcSha", "ArcSubPor", "ArcEnt", "ArcEntId")
          VALUES ('FOTPRO', ${Number(repo.secuencia)}, 'foto_producto', $1, 'foto', 'image/webp', $2, $3, $4, 'producto', $5) RETURNING "ArcId"`, [ruta, img.buf.length, almacen.sha256(img.buf), req.usuario.id, String(id)]);
        const g = await archivo(rutas.grande, grande), m = await archivo(rutas.mini, mini);
        const f = await t.get(`INSERT INTO "ProductoFoto"("ProFotProId", "ProFotGraId", "ProFotMinId", "ProFotAnc", "ProFotAlt", "ProFotPri", "ProFotCrePor")
          VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING "ProFotId"`, [id, g.id, m.id, grande.ancho, grande.alto, principal, req.usuario.id]);
        await auditar(t, req, 'foto_producto_agregada', id, JSON.stringify({ foto: f.id, ruta: rutas.grande, principal, reemplaza: vieja?.id ?? null,
          metadatos_quitados: [...new Set([...grande.quitados, ...mini.quitados])] }));
      });
    // Sin archivos huérfanos. | EN: No orphan files.
    } catch (e) { almacen.borrarFisico(rutas.grande, raiz); almacen.borrarFisico(rutas.mini, raiz); throw e; }
    await repos.purgar(negocio, aBorrar);
    res.status(201).json(await listarFotos(id));
  });

  r.patch('/:id/fotos/:fid/principal', fotos, async (req, res) => {
    const id = idValido(req.params.id);
    if (!id) return res.status(404).json({ error: 'La foto no existe' });
    await negocio.tx(async t => {
      await bloquear(t, id);
      const f = await fotoDe(t, id, req.params.fid);
      if (!f) throw fallo(404, 'La foto no existe');
      if (f.principal) return;
      await t.run('UPDATE "ProductoFoto" SET "ProFotPri" = false WHERE "ProFotProId" = $1 AND "ProFotPri"', [id]);
      await t.run('UPDATE "ProductoFoto" SET "ProFotPri" = true WHERE "ProFotId" = $1', [f.id]);
      await auditar(t, req, 'foto_producto_principal', id, JSON.stringify({ foto: f.id }));
    });
    res.json(await listarFotos(id));
  });

  // Quitar una foto: deja de verse y sus archivos se BORRAN del disco; el registro queda como historial.
  // EN: Remove a photo: hidden and its files DELETED from disk; the record stays as history.
  r.delete('/:id/fotos/:fid', eliminar, async (req, res) => {
    const id = idValido(req.params.id);
    if (!id) return res.status(404).json({ error: 'La foto no existe' });
    const f = await negocio.tx(async t => {
      await bloquear(t, id);
      const f = await fotoDe(t, id, req.params.fid);
      if (!f) throw fallo(404, 'La foto no existe');
      await t.run('UPDATE "ProductoFoto" SET "ProFotPri" = false, "ProFotEliEn" = now(), "ProFotEliPor" = $1 WHERE "ProFotId" = $2', [req.usuario.id, f.id]);
      await t.run('UPDATE "Archivo" SET "ArcEliEn" = now(), "ArcEliPor" = $1 WHERE "ArcId" IN ($2, $3)', [req.usuario.id, f.grande_id, f.mini_id]);
      let nueva = null;
      // Si era la principal, pasa a serlo la más antigua de las que quedan.
      // EN: If it was the main one, the oldest remaining photo takes over.
      if (f.principal) {
        nueva = await t.get('SELECT "ProFotId" FROM "ProductoFoto" WHERE "ProFotProId" = $1 AND "ProFotEliEn" IS NULL ORDER BY "ProFotCreEn", "ProFotId" LIMIT 1', [id]);
        if (nueva) await t.run('UPDATE "ProductoFoto" SET "ProFotPri" = true WHERE "ProFotId" = $1', [nueva.id]);
      }
      await auditar(t, req, 'foto_producto_quitada', id, JSON.stringify({ foto: f.id, nueva_principal: nueva?.id ?? null }));
      return f;
    });
    await repos.purgar(negocio, [f.grande_id, f.mini_id]);
    res.json(await listarFotos(id));
  });
  return r;
};
