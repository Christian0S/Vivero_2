// Inventario. Ver: permiso inventario.ver. Crear, editar y activar/desactivar: inventario.editar.
// Precio de venta: si no se envía, el servidor pone el SUGERIDO (cálculo exacto redondeado para dar cambio fácil).
// Si se envía (precio elegido a mano), la ganancia la recalcula el servidor a partir de ese precio: nunca quedan incoherentes.
const express = require('express');
const { requireAuth, requirePermiso } = require('../../compartido/auth');
const { precioSugerido, gananciaDesdePrecio } = require('../../compartido/precios');
const almacen = require('../almacen');

// Fotos: el navegador manda la grande y la miniatura ya reducidas, en WebP, en un solo envío
// (primero la miniatura; la cabecera X-Mini-Bytes dice dónde termina). El servidor valida, limpia y guarda.
const FOTOS = { max: 6, maxGrande: 400 * 1024, maxMini: 80 * 1024, ladoGrande: 1200, ladoMini: 400 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fallo = (status, message) => Object.assign(new Error(message), { servicio: true, status });
// La imagen genérica de cada categoría vive en categoria.imagen_url: el catálogo la usa mientras el producto no tenga foto propia.

// Valores de las características de la categoría (Fase 4C). Recibe { idCaracteristica: valor }; '' o null = quitar el valor.
// Devuelve { error } o { valores: Map(id -> texto | null) }.
async function validarCaracteristicas(negocio, categoriaId, obj) {
  if (obj == null) return { valores: null };   // no se enviaron: se conservan las que tenga
  if (typeof obj !== 'object' || Array.isArray(obj)) return { error: 'Las características no tienen un formato válido' };
  const defs = new Map((await negocio.all('SELECT id, nombre, tipo, opciones FROM caracteristica WHERE categoria_id = $1 AND activo', [categoriaId])).map(k => [String(k.id), k]));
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

const CAMPOS = ['nombre', 'descripcion', 'categoria_id', 'proveedor_id', 'precio_base', 'pct_ganancia', 'pct_iva', 'precio_venta', 'stock', 'stock_minimo'];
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
  const categoria = entero(b.categoria_id, 1, 2147483647) && await negocio.get('SELECT nombre, imagen_url, activo FROM categoria WHERE id = $1', [b.categoria_id]);
  if (!categoria) return { error: 'Elige una categoría válida' };
  if (!categoria.activo && !(actual && actual.categoria_id === b.categoria_id)) return { error: 'Esa categoría está inactiva' };
  if (!entero(b.proveedor_id, 1, 2147483647)) return { error: 'Elige un proveedor válido' };
  const prov = await negocio.get('SELECT activo, categoria_id FROM proveedor WHERE id = $1', [b.proveedor_id]);
  if (!prov) return { error: 'Elige un proveedor válido' };
  const mismo = actual && b.proveedor_id === actual.proveedor_id;       // al editar se tolera el proveedor que ya tenía
  if (!prov.activo && !mismo) return { error: 'Ese proveedor está inactivo' };
  if (prov.categoria_id !== b.categoria_id && !(mismo && b.categoria_id === actual.categoria_id)) return { error: 'Ese proveedor no suministra productos de esa categoría' };
  if (!entero(b.precio_base, 0, 100000000)) return { error: 'El costo debe ser un número entero de pesos, entre 0 y 100.000.000' };
  if (!decimal2(b.pct_iva, 0, 100)) return { error: 'El IVA debe estar entre 0 y 100 %, con máximo 2 decimales' };
  const manual = b.precio_venta != null;
  if (manual && !entero(b.precio_venta, 1, PRECIO_MAX)) return { error: 'El precio de venta debe ser un número entero de pesos, mayor que 0' };
  let pct_ganancia = b.pct_ganancia, precio_venta = b.precio_venta;
  if (manual && b.precio_base > 0) {
    pct_ganancia = gananciaDesdePrecio(precio_venta, b.precio_base, b.pct_iva);
    const minimo = Math.ceil(b.precio_base * (1 + b.pct_iva / 100) - 1e-6);   // 10.000 × 1,19 da 11900.000000000002 en coma flotante
    if (pct_ganancia < 0) return { error: `El precio de venta no cubre el costo con IVA (mínimo $${minimo.toLocaleString('es-CO')})` };
    if (pct_ganancia > 1000) return { error: 'Ese precio deja una ganancia superior al 1000 %; revisa el costo o el precio' };
  } else if (!decimal2(pct_ganancia, 0, 1000)) return { error: 'La ganancia debe estar entre 0 y 1000 %, con máximo 2 decimales' };
  if (!manual) precio_venta = precioSugerido(b.precio_base, pct_ganancia, b.pct_iva);
  if (!entero(b.stock, 0, 1000000)) return { error: 'Las unidades disponibles deben ser un número entero, 0 o más' };
  if (!entero(b.stock_minimo, 0, 1000000)) return { error: 'El mínimo de unidades debe ser un número entero, 0 o más' };
  const datos = { nombre, descripcion: descripcion.trim() || null, categoria_id: b.categoria_id, proveedor_id: b.proveedor_id,
    precio_base: b.precio_base, pct_ganancia, pct_iva: b.pct_iva, precio_venta, stock: b.stock, stock_minimo: b.stock_minimo };
  const car = await validarCaracteristicas(negocio, b.categoria_id, b.caracteristicas);
  if (car.error) return { error: car.error };
  return { datos, imagen: categoria.imagen_url, valores: car.valores };
}

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(requireAuth(), requirePermiso('inventario.ver'));
  const editar = requirePermiso('inventario.editar');
  const soloEditor = req => req.user.permisos.includes('inventario.editar');

  // Quien edita ve además costos, márgenes y productos inactivos; quien solo consulta, no.
  const SELECT_BASE = `p.id, p.nombre, p.descripcion, p.imagen_url, p.stock, p.stock_minimo, p.precio_venta, c.nombre AS categoria, v.nombre AS proveedor,
    (SELECT '/api/archivos/' || f.mini_id FROM producto_foto f WHERE f.producto_id = p.id AND f.principal) AS foto_mini_url`;
  const SELECT_EDITOR = `${SELECT_BASE}, p.categoria_id, p.proveedor_id, p.precio_base, p.pct_ganancia, p.pct_iva, p.activo`;
  const FROM = `FROM producto p LEFT JOIN categoria c ON c.id = p.categoria_id LEFT JOIN proveedor v ON v.id = p.proveedor_id`;
  const fila = id => negocio.get(`SELECT ${SELECT_EDITOR} ${FROM} WHERE p.id = $1`, [id]);
  const idValido = s => (/^[1-9][0-9]{0,9}$/.test(s) && Number(s) <= 2147483647 ? Number(s) : null);
  // Guarda los valores de características dentro de la transacción. Quita los que no son de la categoría actual.
  // Devuelve los cambios como { nombre: [antes, después] } para la auditoría.
  async function guardarCaracteristicas(t, id, categoriaId, valores) {
    const antes = new Map((await t.all('SELECT pc.caracteristica_id, pc.valor, k.nombre, k.categoria_id FROM producto_caracteristica pc JOIN caracteristica k ON k.id = pc.caracteristica_id WHERE pc.producto_id = $1', [id])).map(x => [x.caracteristica_id, x]));
    const cambios = {};
    for (const [cid, x] of antes) if (x.categoria_id !== categoriaId) { await t.run('DELETE FROM producto_caracteristica WHERE producto_id = $1 AND caracteristica_id = $2', [id, cid]); cambios[x.nombre] = [x.valor, null]; }
    if (!valores) return cambios;
    const nombres = new Map((await t.all('SELECT id, nombre FROM caracteristica WHERE categoria_id = $1', [categoriaId])).map(k => [k.id, k.nombre]));
    for (const [cid, v] of valores) {
      const previo = antes.get(cid)?.categoria_id === categoriaId ? antes.get(cid).valor : null;
      if (previo === v) continue;
      if (v === null) await t.run('DELETE FROM producto_caracteristica WHERE producto_id = $1 AND caracteristica_id = $2', [id, cid]);
      else await t.run('INSERT INTO producto_caracteristica(producto_id, caracteristica_id, valor) VALUES ($1, $2, $3) ON CONFLICT (producto_id, caracteristica_id) DO UPDATE SET valor = EXCLUDED.valor', [id, cid, v]);
      cambios[nombres.get(cid)] = [previo, v];
    }
    return cambios;
  }
  const leerCaracteristicas = (id, soloPublicas = false) => negocio.all(`SELECT k.id, k.nombre, k.tipo, k.unidad, pc.valor FROM producto p
      JOIN caracteristica k ON k.categoria_id = p.categoria_id AND k.activo ${soloPublicas ? 'AND k.publico' : ''}
      JOIN producto_caracteristica pc ON pc.producto_id = p.id AND pc.caracteristica_id = k.id
    WHERE p.id = $1 ORDER BY k.orden, k.nombre`, [id]);
  const auditar = (t, req, accion, id, detalle) => t.run("INSERT INTO auditoria(usuario_id, accion, entidad, entidad_id, detalle) VALUES ($1,$2,'producto',$3,$4)", [req.user.id, accion, id, detalle]);

  r.get('/', async (req, res) => {
    if (!soloEditor(req)) return res.json(await negocio.all(`SELECT ${SELECT_BASE} ${FROM} WHERE p.activo ORDER BY p.nombre`));
    const inactivos = req.query.inactivos === '1';
    res.json(await negocio.all(`SELECT ${SELECT_EDITOR} ${FROM} ${inactivos ? '' : 'WHERE p.activo'} ORDER BY p.nombre`));
  });

  // Lo que necesita el formulario: categorías, proveedores activos y los valores por defecto de Parámetros
  r.get('/opciones', editar, async (req, res) => {
    const [categorias, proveedores, params] = await Promise.all([
      negocio.all('SELECT id, nombre, activo FROM categoria ORDER BY nombre'),
      negocio.all('SELECT p.id, p.nombre, p.categoria_id, c.nombre AS categoria FROM proveedor p LEFT JOIN categoria c ON c.id = p.categoria_id WHERE p.activo ORDER BY p.nombre'),
      negocio.all("SELECT clave, valor FROM parametro WHERE clave IN ('inventario.iva_por_defecto', 'inventario.stock_minimo_por_defecto')"),
    ]);
    const v = Object.fromEntries(params.map(p => [p.clave, Number(p.valor)]));
    res.json({ categorias, proveedores, defaults: { iva: v['inventario.iva_por_defecto'] ?? 19, stock_minimo: v['inventario.stock_minimo_por_defecto'] ?? 0 } });
  });

  r.post('/', editar, async (req, res) => {
    const { error, datos, imagen, valores } = await validar(negocio, req.body || {}, null);
    if (error) return res.status(400).json({ error });
    const id = await negocio.tx(async t => {
      const n = await t.get(`INSERT INTO producto(nombre, descripcion, categoria_id, proveedor_id, precio_base, pct_ganancia, pct_iva, precio_venta, stock, stock_minimo, creado_por, actualizado_por, imagen_url)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11,$12) RETURNING id`,
        [datos.nombre, datos.descripcion, datos.categoria_id, datos.proveedor_id, datos.precio_base, datos.pct_ganancia, datos.pct_iva, datos.precio_venta, datos.stock, datos.stock_minimo, req.user.id, imagen]);
      const car = await guardarCaracteristicas(t, n.id, datos.categoria_id, valores);
      await auditar(t, req, 'producto_creado', n.id, JSON.stringify({ ...datos, ...(Object.keys(car).length ? { caracteristicas: car } : {}) }));
      return n.id;
    });
    res.status(201).json(await fila(id));
  });

  r.put('/:id', editar, async (req, res) => {
    const id = idValido(req.params.id);
    const antes = id && await negocio.get('SELECT * FROM producto WHERE id = $1', [id]);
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
      await t.run(`UPDATE producto SET nombre=$1, descripcion=$2, categoria_id=$3, proveedor_id=$4, precio_base=$5, pct_ganancia=$6, pct_iva=$7, precio_venta=$8,
        stock=$9, stock_minimo=$10, actualizado_en=now(), actualizado_por=$11,
        imagen_url = CASE WHEN categoria_id IS DISTINCT FROM $3 OR imagen_url IS NULL THEN $13 ELSE imagen_url END WHERE id=$12`,
        [datos.nombre, datos.descripcion, datos.categoria_id, datos.proveedor_id, datos.precio_base, datos.pct_ganancia, datos.pct_iva, datos.precio_venta, datos.stock, datos.stock_minimo, req.user.id, id, imagen]);
      await auditar(t, req, 'producto_modificado', id, JSON.stringify(cambios));   // cada campo: [antes, después]
    });
    res.json(await fila(id));
  });

  // Características del producto con su valor (para el detalle y el formulario)
  r.get('/:id/caracteristicas', async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await negocio.get('SELECT 1 FROM producto WHERE id = $1', [id]))) return res.status(404).json({ error: 'El producto no existe' });
    res.json(await leerCaracteristicas(id));
  });

  // No se borran productos (las órdenes los referencian): se desactivan y dejan de verse en el catálogo
  r.patch('/:id/activo', editar, async (req, res) => {
    const id = idValido(req.params.id);
    if (typeof req.body?.activo !== 'boolean') return res.status(400).json({ error: 'Indica si el producto queda activo o inactivo' });
    if (!id || !(await negocio.get('SELECT 1 FROM producto WHERE id = $1', [id]))) return res.status(404).json({ error: 'El producto no existe' });
    await negocio.tx(async t => {
      await t.run('UPDATE producto SET activo = $1, actualizado_en = now(), actualizado_por = $2 WHERE id = $3', [req.body.activo, req.user.id, id]);
      await auditar(t, req, req.body.activo ? 'producto_activado' : 'producto_desactivado', id, '');
    });
    res.json(await fila(id));
  });

  // ── Fotos del producto ──
  // Dentro de la app se sirven por /api/archivos (con sesión); el catálogo público usa /api/catalogo/imagenes.
  const listarFotos = async id => (await negocio.all(`SELECT id, principal, ancho, alto, grande_id, mini_id, creado_en, credito, credito_url FROM producto_foto
      WHERE producto_id = $1 AND eliminado_en IS NULL ORDER BY principal DESC, creado_en, id`, [id]))
    .map(f => ({ id: f.id, principal: f.principal, ancho: f.ancho, alto: f.alto, creado_en: f.creado_en, credito: f.credito, credito_url: f.credito_url,
      grandeUrl: `/api/archivos/${f.grande_id}`, miniUrl: `/api/archivos/${f.mini_id}` }));
  const fotoDe = (t, id, fid) => UUID.test(fid) ? t.get('SELECT * FROM producto_foto WHERE id = $1 AND producto_id = $2 AND eliminado_en IS NULL', [fid, id]) : null;
  const bloquear = (t, id) => t.get('SELECT id FROM producto WHERE id = $1 FOR UPDATE', [id]);   // un cambio de fotos a la vez por producto

  r.get('/:id/fotos', async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await negocio.get('SELECT 1 FROM producto WHERE id = $1', [id]))) return res.status(404).json({ error: 'El producto no existe' });
    res.json(await listarFotos(id));
  });

  r.post('/:id/fotos', editar, express.raw({ type: 'image/webp', limit: FOTOS.maxGrande + FOTOS.maxMini }), async (req, res) => {
    const id = idValido(req.params.id);
    const prod = id && await negocio.get('SELECT p.id, c.nombre AS categoria FROM producto p LEFT JOIN categoria c ON c.id = p.categoria_id WHERE p.id = $1', [id]);
    if (!prod) return res.status(404).json({ error: 'El producto no existe' });
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return res.status(415).json({ error: 'Envía la foto en formato WebP' });
    const nMini = Number(req.get('x-mini-bytes'));
    if (!Number.isInteger(nMini) || nMini <= 0 || nMini >= buf.length) return res.status(400).json({ error: 'Falta la miniatura de la foto' });
    if (nMini > FOTOS.maxMini || buf.length - nMini > FOTOS.maxGrande) return res.status(413).json({ error: 'La foto es demasiado pesada' });
    const mini = almacen.limpiarWebp(buf.subarray(0, nMini)), grande = almacen.limpiarWebp(buf.subarray(nMini));
    if (!mini || !grande) return res.status(400).json({ error: 'La foto no es una imagen WebP válida' });
    if (Math.max(grande.ancho, grande.alto) > FOTOS.ladoGrande || Math.max(mini.ancho, mini.alto) > FOTOS.ladoMini)
      return res.status(400).json({ error: `La foto admite hasta ${FOTOS.ladoGrande} px por lado y la miniatura hasta ${FOTOS.ladoMini} px` });

    // imagenes/{categoría}/{id del producto}/producto_FECHA-HORA_aleatorio_grande.webp (la carpeta usa el id: el nombre puede cambiar)
    const base = `imagenes/${almacen.slug(prod.categoria)}/${id}/${almacen.nombreBase('producto')}`;
    const rutas = { grande: `${base}_grande.webp`, mini: `${base}_mini.webp` };
    almacen.guardar(rutas.grande, grande.buf);
    try {
      almacen.guardar(rutas.mini, mini.buf);
      // ?reemplazar=1: la foto nueva pasa a ser la principal y la principal anterior se quita (queda como evidencia)
      const reemplazar = req.query.reemplazar === '1';
      await negocio.tx(async t => {
        await bloquear(t, id);
        const vieja = reemplazar ? await t.get('SELECT * FROM producto_foto WHERE producto_id = $1 AND principal', [id]) : null;
        if (vieja) {
          await t.run('UPDATE producto_foto SET principal = false, eliminado_en = now(), eliminado_por = $1 WHERE id = $2', [req.user.id, vieja.id]);
          await t.run('UPDATE archivo SET eliminado_en = now(), eliminado_por = $1 WHERE id IN ($2, $3)', [req.user.id, vieja.grande_id, vieja.mini_id]);
        }
        const { n } = await t.get('SELECT count(*)::int AS n FROM producto_foto WHERE producto_id = $1 AND eliminado_en IS NULL', [id]);
        if (n >= FOTOS.max) throw fallo(409, `Cada producto admite hasta ${FOTOS.max} fotos; quita una antes de subir otra`);
        const principal = n === 0 || reemplazar;
        if (principal) await t.run('UPDATE producto_foto SET principal = false WHERE producto_id = $1 AND principal', [id]);
        const archivo = (ruta, img) => t.get(`INSERT INTO archivo(tipo, ruta, nombre_original, mime, bytes, sha256, subido_por, entidad, entidad_id)
          VALUES ('foto_producto', $1, 'foto', 'image/webp', $2, $3, $4, 'producto', $5) RETURNING id`, [ruta, img.buf.length, almacen.sha256(img.buf), req.user.id, String(id)]);
        const g = await archivo(rutas.grande, grande), m = await archivo(rutas.mini, mini);
        const f = await t.get(`INSERT INTO producto_foto(producto_id, grande_id, mini_id, ancho, alto, principal, creado_por)
          VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [id, g.id, m.id, grande.ancho, grande.alto, principal, req.user.id]);
        await auditar(t, req, 'foto_producto_agregada', id, JSON.stringify({ foto: f.id, ruta: rutas.grande, principal, reemplaza: vieja?.id ?? null,
          metadatos_quitados: [...new Set([...grande.quitados, ...mini.quitados])] }));
      });
    } catch (e) { almacen.borrarFisico(rutas.grande); almacen.borrarFisico(rutas.mini); throw e; }   // sin archivos huérfanos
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
      await t.run('UPDATE producto_foto SET principal = false WHERE producto_id = $1 AND principal', [id]);
      await t.run('UPDATE producto_foto SET principal = true WHERE id = $1', [f.id]);
      await auditar(t, req, 'foto_producto_principal', id, JSON.stringify({ foto: f.id }));
    });
    res.json(await listarFotos(id));
  });

  // Quitar una foto: deja de verse, pero los archivos se conservan marcados como eliminados (evidencia)
  r.delete('/:id/fotos/:fid', editar, async (req, res) => {
    const id = idValido(req.params.id);
    if (!id) return res.status(404).json({ error: 'La foto no existe' });
    await negocio.tx(async t => {
      await bloquear(t, id);
      const f = await fotoDe(t, id, req.params.fid);
      if (!f) throw fallo(404, 'La foto no existe');
      await t.run('UPDATE producto_foto SET principal = false, eliminado_en = now(), eliminado_por = $1 WHERE id = $2', [req.user.id, f.id]);
      await t.run('UPDATE archivo SET eliminado_en = now(), eliminado_por = $1 WHERE id IN ($2, $3)', [req.user.id, f.grande_id, f.mini_id]);
      let nueva = null;
      if (f.principal) {   // si era la principal, pasa a serlo la más antigua de las que quedan
        nueva = await t.get('SELECT id FROM producto_foto WHERE producto_id = $1 AND eliminado_en IS NULL ORDER BY creado_en, id LIMIT 1', [id]);
        if (nueva) await t.run('UPDATE producto_foto SET principal = true WHERE id = $1', [nueva.id]);
      }
      await auditar(t, req, 'foto_producto_quitada', id, JSON.stringify({ foto: f.id, nueva_principal: nueva?.id ?? null }));
    });
    res.json(await listarFotos(id));
  });
  return r;
};
