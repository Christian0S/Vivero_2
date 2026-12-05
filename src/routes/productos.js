// Inventario. Ver: permiso inventario.ver. Crear, editar y activar/desactivar: inventario.editar.
// Precio de venta: si no se envía, el servidor pone el SUGERIDO (cálculo exacto redondeado para dar cambio fácil).
// Si se envía (precio elegido a mano), la ganancia la recalcula el servidor a partir de ese precio: nunca quedan incoherentes.
const express = require('express');
const { requireAuth, requirePermiso } = require('../../compartido/auth');
const { precioSugerido, gananciaDesdePrecio } = require('../../compartido/precios');
const almacen = require('../almacen');
const repos = require('../repositorios');
const logos = require('../logos');

// Fotos: el navegador manda la grande y la miniatura ya reducidas, en WebP, en un solo envío
// (primero la miniatura; la cabecera X-Mini-Bytes dice dónde termina). El servidor valida, limpia y guarda.
// El peso máximo de la foto grande y los tipos los define el repositorio FOTPRO; la miniatura, fija en 80 KB
const FOTOS = { max: 6, maxMini: 80 * 1024, ladoGrande: 1200, ladoMini: 400 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fallo = (status, message) => Object.assign(new Error(message), { servicio: true, status });
// La imagen de respaldo de un producto (sin foto propia) es la de su categoría, por su dirección pública fija (5B.2):
// al cambiar la imagen de la categoría, cambia en todos sus productos.

// Valores de las características de la categoría (Fase 4C). Recibe { idCaracteristica: valor }; '' o null = quitar el valor.
// Devuelve { error } o { valores: Map(id -> texto | null) }.
async function validarCaracteristicas(negocio, categoriaId, obj) {
  if (obj == null) return { valores: null };   // no se enviaron: se conservan las que tenga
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

// costo_transporte: por unidad, hasta el vivero. Costo total = precio_base + costo_transporte (sobre él se calcula el precio).
const CAMPOS = ['nombre', 'alias', 'descripcion', 'categoria_id', 'proveedor_id', 'precio_base', 'costo_transporte', 'pct_ganancia', 'pct_iva', 'precio_venta', 'stock', 'stock_minimo'];
const PRECIO_MAX = 2000000000;
const entero = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const decimal2 = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;

// Devuelve { error } o { datos }. La existencia de categoría y proveedor se comprueba contra la base.
async function validar(negocio, b, actual) {
  for (const k of Object.keys(b)) if (!CAMPOS.includes(k) && k !== 'caracteristicas') return { error: `Campo no permitido: ${k}` };
  const nombre = typeof b.nombre === 'string' ? b.nombre.trim() : '';
  if (nombre.length < 2 || nombre.length > 120) return { error: 'El nombre debe tener entre 2 y 120 caracteres' };
  const descripcion = b.descripcion == null ? '' : b.descripcion;
  if (typeof descripcion !== 'string' || descripcion.length > 500) return { error: 'La descripción admite hasta 500 caracteres' };
  const categoria = entero(b.categoria_id, 1, 2147483647) && await negocio.get('SELECT "CatNom", "CatAct" FROM "Categoria" WHERE "CatId" = $1', [b.categoria_id]);
  if (!categoria) return { error: 'Elige una categoría válida' };
  if (!categoria.activo && !(actual && actual.categoria_id === b.categoria_id)) return { error: 'Esa categoría está inactiva' };
  if (!entero(b.proveedor_id, 1, 2147483647)) return { error: 'Elige un proveedor válido' };
  // el proveedor debe suministrar la categoría del producto (puede tener varias: Fase 5A)
  const prov = await negocio.get('SELECT "PrvAct", EXISTS (SELECT 1 FROM "ProveedorCategoria" WHERE "PrvCatPrvId" = $1 AND "PrvCatCatId" = $2) AS suministra FROM "Proveedor" WHERE "PrvId" = $1', [b.proveedor_id, b.categoria_id]);
  if (!prov) return { error: 'Elige un proveedor válido' };
  const mismo = actual && b.proveedor_id === actual.proveedor_id;       // al editar se tolera el proveedor que ya tenía
  if (!prov.activo && !mismo) return { error: 'Ese proveedor está inactivo' };
  if (!prov.suministra && !(mismo && b.categoria_id === actual.categoria_id)) return { error: 'Ese proveedor no suministra productos de esa categoría' };
  if (!entero(b.precio_base, 0, 100000000)) return { error: 'El costo debe ser un número entero de pesos, entre 0 y 100.000.000' };
  const transporte = b.costo_transporte == null ? (actual?.costo_transporte ?? 0) : b.costo_transporte;
  if (!entero(transporte, 0, 100000000)) return { error: 'El transporte debe ser un número entero de pesos, 0 o más' };
  const costoTotal = b.precio_base + transporte;
  const alias = b.alias == null ? (actual ? actual.alias : null) : (typeof b.alias === 'string' ? b.alias.trim() : null);
  if (alias !== null && alias !== '' && (alias.length < 2 || alias.length > 60)) return { error: 'El alias debe tener entre 2 y 60 caracteres' };
  if (!decimal2(b.pct_iva, 0, 100)) return { error: 'El IVA debe estar entre 0 y 100 %, con máximo 2 decimales' };
  const manual = b.precio_venta != null;
  if (manual && !entero(b.precio_venta, 1, PRECIO_MAX)) return { error: 'El precio de venta debe ser un número entero de pesos, mayor que 0' };
  let pct_ganancia = b.pct_ganancia, precio_venta = b.precio_venta;
  if (manual && costoTotal > 0) {
    pct_ganancia = gananciaDesdePrecio(precio_venta, costoTotal, b.pct_iva);
    const minimo = Math.ceil(costoTotal * (1 + b.pct_iva / 100) - 1e-6);   // 10.000 × 1,19 da 11900.000000000002 en coma flotante
    if (pct_ganancia < 0) return { error: `El precio de venta no cubre el costo con IVA (mínimo $${minimo.toLocaleString('es-CO')})` };
    if (pct_ganancia > 1000) return { error: 'Ese precio deja una ganancia superior al 1000 %; revisa el costo o el precio' };
  } else if (!decimal2(pct_ganancia, 0, 1000)) return { error: 'La ganancia debe estar entre 0 y 1000 %, con máximo 2 decimales' };
  if (!manual) precio_venta = precioSugerido(costoTotal, pct_ganancia, b.pct_iva);
  if (!entero(b.stock, 0, 1000000)) return { error: 'Las unidades disponibles deben ser un número entero, 0 o más' };
  if (!entero(b.stock_minimo, 0, 1000000)) return { error: 'El mínimo de unidades debe ser un número entero, 0 o más' };
  const datos = { nombre, alias: alias || null, descripcion: descripcion.trim() || null, categoria_id: b.categoria_id, proveedor_id: b.proveedor_id,
    precio_base: b.precio_base, costo_transporte: transporte, pct_ganancia, pct_iva: b.pct_iva, precio_venta, stock: b.stock, stock_minimo: b.stock_minimo };
  const car = await validarCaracteristicas(negocio, b.categoria_id, b.caracteristicas);
  if (car.error) return { error: car.error };
  return { datos, imagen: logos.urlCategoria(b.categoria_id), valores: car.valores };
}

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(requireAuth(), requirePermiso('inventario.ver'));
  const editar = requirePermiso('inventario.editar');
  const soloEditor = req => req.user.permisos.includes('inventario.editar');

  // Quien edita ve además costos, márgenes y productos inactivos; quien solo consulta, no.
  const SELECT_BASE = `p."ProId", p."ProNom", p."ProAli", p."ProDes", p."ProImaUrl", p."ProSto", p."ProStoMin", p."ProPreVen", c."CatNom" AS categoria, v."PrvNom" AS proveedor,
    (SELECT '/api/archivos/' || f."ProFotMinId" FROM "ProductoFoto" f WHERE f."ProFotProId" = p."ProId" AND f."ProFotPri") AS foto_mini_url`;
  const SELECT_EDITOR = `${SELECT_BASE}, p."ProCatId", p."ProPrvId", p."ProPreBas", p."ProCosTra", p."ProPctGan", p."ProPctIva", p."ProAct"`;
  const FROM = `FROM "Producto" p LEFT JOIN "Categoria" c ON c."CatId" = p."ProCatId" LEFT JOIN "Proveedor" v ON v."PrvId" = p."ProPrvId"`;
  const fila = id => negocio.get(`SELECT ${SELECT_EDITOR} ${FROM} WHERE p."ProId" = $1`, [id]);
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
  const leerCaracteristicas = (id, soloPublicas = false) => negocio.all(`SELECT k."CarId", k."CarNom", k."CarTip", k."CarUni", pc."ProCarVal" FROM "Producto" p
      JOIN "Caracteristica" k ON k."CarCatId" = p."ProCatId" AND k."CarAct" ${soloPublicas ? 'AND k."CarPub"' : ''}
      JOIN "ProductoCaracteristica" pc ON pc."ProCarProId" = p."ProId" AND pc."ProCarCarId" = k."CarId"
    WHERE p."ProId" = $1 ORDER BY k."CarOrd", k."CarNom"`, [id]);
  const auditar = (t, req, accion, id, detalle) => t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1,$2,'producto',$3,$4)`, [req.user.id, accion, id, detalle]);

  r.get('/', async (req, res) => {
    if (!soloEditor(req)) return res.json(await negocio.all(`SELECT ${SELECT_BASE} ${FROM} WHERE p."ProAct" ORDER BY p."ProNom"`));
    const inactivos = req.query.inactivos === '1';
    res.json(await negocio.all(`SELECT ${SELECT_EDITOR} ${FROM} ${inactivos ? '' : 'WHERE p."ProAct"'} ORDER BY p."ProNom"`));
  });

  // Lo que necesita el formulario: categorías, proveedores activos y los valores por defecto de Parámetros
  r.get('/opciones', editar, async (req, res) => {
    const [categorias, proveedores, params] = await Promise.all([
      negocio.all('SELECT "CatId", "CatNom", "CatAct" FROM "Categoria" ORDER BY "CatNom"'),
      negocio.all(`SELECT p."PrvId", p."PrvNom", p."PrvCatId", c."CatNom" AS categoria,
          (SELECT array_agg(pc."PrvCatCatId") FROM "ProveedorCategoria" pc WHERE pc."PrvCatPrvId" = p."PrvId") AS categorias
        FROM "Proveedor" p LEFT JOIN "Categoria" c ON c."CatId" = p."PrvCatId" WHERE p."PrvAct" ORDER BY p."PrvNom"`),
      negocio.all(`SELECT "ParCla", "ParVal" FROM "Parametro" WHERE "ParCla" IN ('inventario.iva_por_defecto', 'inventario.stock_minimo_por_defecto')`),
    ]);
    const v = Object.fromEntries(params.map(p => [p.clave, Number(p.valor)]));
    res.json({ categorias, proveedores, defaults: { iva: v['inventario.iva_por_defecto'] ?? 19, stock_minimo: v['inventario.stock_minimo_por_defecto'] ?? 0 } });
  });

  r.post('/', editar, async (req, res) => {
    const { error, datos, imagen, valores } = await validar(negocio, req.body || {}, null);
    if (error) return res.status(400).json({ error });
    const id = await negocio.tx(async t => {
      const n = await t.get(`INSERT INTO "Producto"("ProNom", "ProDes", "ProCatId", "ProPrvId", "ProPreBas", "ProPctGan", "ProPctIva", "ProPreVen", "ProSto", "ProStoMin", "ProCrePor", "ProActPor", "ProImaUrl", "ProAli", "ProCosTra")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11,$12,$13,$14) RETURNING "ProId"`,
        [datos.nombre, datos.descripcion, datos.categoria_id, datos.proveedor_id, datos.precio_base, datos.pct_ganancia, datos.pct_iva, datos.precio_venta, datos.stock, datos.stock_minimo, req.user.id, imagen, datos.alias, datos.costo_transporte]);
      const car = await guardarCaracteristicas(t, n.id, datos.categoria_id, valores);
      await auditar(t, req, 'producto_creado', n.id, JSON.stringify({ ...datos, ...(Object.keys(car).length ? { caracteristicas: car } : {}) }));
      return n.id;
    });
    res.status(201).json(await fila(id));
  });

  r.put('/:id', editar, async (req, res) => {
    const id = idValido(req.params.id);
    const antes = id && await negocio.get('SELECT * FROM "Producto" WHERE "ProId" = $1', [id]);
    if (!antes) return res.status(404).json({ error: 'El producto no existe' });
    const { error, datos, imagen, valores } = await validar(negocio, req.body || {}, antes);
    if (error) return res.status(400).json({ error });
    const cambios = {};
    for (const k of CAMPOS) if (String(antes[k] ?? null) !== String(datos[k] ?? null)) cambios[k] = [antes[k], datos[k]];
    await negocio.tx(async t => {
      const car = await guardarCaracteristicas(t, id, datos.categoria_id, valores);
      if (Object.keys(car).length) cambios.caracteristicas = car;
      if (!Object.keys(cambios).length) return;   // guardar sin cambios no ensucia la auditoría
      // la imagen genérica sigue a la categoría (si cambia de categoría o si no tenía)
      await t.run(`UPDATE "Producto" SET "ProNom"=$1, "ProDes"=$2, "ProCatId"=$3, "ProPrvId"=$4, "ProPreBas"=$5, "ProPctGan"=$6, "ProPctIva"=$7, "ProPreVen"=$8,
        "ProSto"=$9, "ProStoMin"=$10, "ProActEn"=now(), "ProActPor"=$11, "ProAli"=$14, "ProCosTra"=$15,
        "ProImaUrl" = CASE WHEN "ProCatId" IS DISTINCT FROM $3 OR "ProImaUrl" IS NULL THEN $13 ELSE "ProImaUrl" END WHERE "ProId"=$12`,
        [datos.nombre, datos.descripcion, datos.categoria_id, datos.proveedor_id, datos.precio_base, datos.pct_ganancia, datos.pct_iva, datos.precio_venta, datos.stock, datos.stock_minimo, req.user.id, id, imagen, datos.alias, datos.costo_transporte]);
      await auditar(t, req, 'producto_modificado', id, JSON.stringify(cambios));   // cada campo: [antes, después]
    });
    res.json(await fila(id));
  });

  // Características del producto con su valor (para el detalle y el formulario)
  r.get('/:id/caracteristicas', async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await negocio.get('SELECT 1 FROM "Producto" WHERE "ProId" = $1', [id]))) return res.status(404).json({ error: 'El producto no existe' });
    res.json(await leerCaracteristicas(id));
  });

  // No se borran productos (las órdenes los referencian): se desactivan y dejan de verse en el catálogo
  r.patch('/:id/activo', editar, async (req, res) => {
    const id = idValido(req.params.id);
    if (typeof req.body?.activo !== 'boolean') return res.status(400).json({ error: 'Indica si el producto queda activo o inactivo' });
    if (!id || !(await negocio.get('SELECT 1 FROM "Producto" WHERE "ProId" = $1', [id]))) return res.status(404).json({ error: 'El producto no existe' });
    await negocio.tx(async t => {
      await t.run('UPDATE "Producto" SET "ProAct" = $1, "ProActEn" = now(), "ProActPor" = $2 WHERE "ProId" = $3', [req.body.activo, req.user.id, id]);
      await auditar(t, req, req.body.activo ? 'producto_activado' : 'producto_desactivado', id, '');
    });
    res.json(await fila(id));
  });

  // ── Fotos del producto ──
  // Dentro de la app se sirven por /api/archivos (con sesión); el catálogo público usa /api/catalogo/imagenes.
  const listarFotos = async id => (await negocio.all(`SELECT "ProFotId", "ProFotPri", "ProFotAnc", "ProFotAlt", "ProFotGraId", "ProFotMinId", "ProFotCreEn" FROM "ProductoFoto"
      WHERE "ProFotProId" = $1 AND "ProFotEliEn" IS NULL ORDER BY "ProFotPri" DESC, "ProFotCreEn", "ProFotId"`, [id]))
    .map(f => ({ id: f.id, principal: f.principal, ancho: f.ancho, alto: f.alto, creado_en: f.creado_en,
      grandeUrl: `/api/archivos/${f.grande_id}`, miniUrl: `/api/archivos/${f.mini_id}` }));
  const fotoDe = (t, id, fid) => UUID.test(fid) ? t.get('SELECT * FROM "ProductoFoto" WHERE "ProFotId" = $1 AND "ProFotProId" = $2 AND "ProFotEliEn" IS NULL', [fid, id]) : null;
  const bloquear = (t, id) => t.get('SELECT "ProId" FROM "Producto" WHERE "ProId" = $1 FOR UPDATE', [id]);   // un cambio de fotos a la vez por producto

  r.get('/:id/fotos', async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await negocio.get('SELECT 1 FROM "Producto" WHERE "ProId" = $1', [id]))) return res.status(404).json({ error: 'El producto no existe' });
    res.json(await listarFotos(id));
  });

  r.post('/:id/fotos', editar, express.raw({ type: 'image/webp', limit: repos.TECHO }), async (req, res) => {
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

    // imagenes/{categoría}/{id del producto}/producto_FECHA-HORA_aleatorio_grande.webp (la carpeta usa el id: el nombre puede cambiar)
    const base = `${repo.carpeta}/${almacen.slug(prod.categoria)}/${id}/${almacen.nombreBase('producto')}`;
    const rutas = { grande: `${base}_grande.webp`, mini: `${base}_mini.webp` };
    const aBorrar = [];   // archivos que se borran del disco solo si todo salió bien
    const raiz = repos.raiz(repo);
    almacen.guardar(rutas.grande, grande.buf, raiz);
    try {
      almacen.guardar(rutas.mini, mini.buf, raiz);
      // ?reemplazar=1: la foto nueva pasa a ser la principal y la principal anterior se quita (y se borra del disco)
      const reemplazar = req.query.reemplazar === '1';
      await negocio.tx(async t => {
        await bloquear(t, id);
        const vieja = reemplazar ? await t.get('SELECT * FROM "ProductoFoto" WHERE "ProFotProId" = $1 AND "ProFotPri"', [id]) : null;
        if (vieja) {
          await t.run('UPDATE "ProductoFoto" SET "ProFotPri" = false, "ProFotEliEn" = now(), "ProFotEliPor" = $1 WHERE "ProFotId" = $2', [req.user.id, vieja.id]);
          await t.run('UPDATE "Archivo" SET "ArcEliEn" = now(), "ArcEliPor" = $1 WHERE "ArcId" IN ($2, $3)', [req.user.id, vieja.grande_id, vieja.mini_id]);
          aBorrar.push(vieja.grande_id, vieja.mini_id);
        }
        const { n } = await t.get('SELECT count(*)::int AS n FROM "ProductoFoto" WHERE "ProFotProId" = $1 AND "ProFotEliEn" IS NULL', [id]);
        if (n >= FOTOS.max) throw fallo(409, `Cada producto admite hasta ${FOTOS.max} fotos; quita una antes de subir otra`);
        const principal = n === 0 || reemplazar;
        if (principal) await t.run('UPDATE "ProductoFoto" SET "ProFotPri" = false WHERE "ProFotProId" = $1 AND "ProFotPri"', [id]);
        const archivo = (ruta, img) => t.get(`INSERT INTO "Archivo"("ArcRepCod", "ArcRepSec", "ArcTip", "ArcRut", "ArcNomOri", "ArcMim", "ArcByt", "ArcSha", "ArcSubPor", "ArcEnt", "ArcEntId")
          VALUES ('FOTPRO', ${Number(repo.secuencia)}, 'foto_producto', $1, 'foto', 'image/webp', $2, $3, $4, 'producto', $5) RETURNING "ArcId"`, [ruta, img.buf.length, almacen.sha256(img.buf), req.user.id, String(id)]);
        const g = await archivo(rutas.grande, grande), m = await archivo(rutas.mini, mini);
        const f = await t.get(`INSERT INTO "ProductoFoto"("ProFotProId", "ProFotGraId", "ProFotMinId", "ProFotAnc", "ProFotAlt", "ProFotPri", "ProFotCrePor")
          VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING "ProFotId"`, [id, g.id, m.id, grande.ancho, grande.alto, principal, req.user.id]);
        await auditar(t, req, 'foto_producto_agregada', id, JSON.stringify({ foto: f.id, ruta: rutas.grande, principal, reemplaza: vieja?.id ?? null,
          metadatos_quitados: [...new Set([...grande.quitados, ...mini.quitados])] }));
      });
    } catch (e) { almacen.borrarFisico(rutas.grande, raiz); almacen.borrarFisico(rutas.mini, raiz); throw e; }   // sin archivos huérfanos
    await repos.purgar(negocio, aBorrar);
    res.status(201).json(await listarFotos(id));
  });

  r.patch('/:id/fotos/:fid/principal', editar, async (req, res) => {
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

  // Quitar una foto: deja de verse y sus archivos se BORRAN del disco; el registro queda como historial
  r.delete('/:id/fotos/:fid', editar, async (req, res) => {
    const id = idValido(req.params.id);
    if (!id) return res.status(404).json({ error: 'La foto no existe' });
    const f = await negocio.tx(async t => {
      await bloquear(t, id);
      const f = await fotoDe(t, id, req.params.fid);
      if (!f) throw fallo(404, 'La foto no existe');
      await t.run('UPDATE "ProductoFoto" SET "ProFotPri" = false, "ProFotEliEn" = now(), "ProFotEliPor" = $1 WHERE "ProFotId" = $2', [req.user.id, f.id]);
      await t.run('UPDATE "Archivo" SET "ArcEliEn" = now(), "ArcEliPor" = $1 WHERE "ArcId" IN ($2, $3)', [req.user.id, f.grande_id, f.mini_id]);
      let nueva = null;
      if (f.principal) {   // si era la principal, pasa a serlo la más antigua de las que quedan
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
