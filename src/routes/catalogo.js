// Catálogo PÚBLICO para clientes (sin sesión). Solo expone lo que un cliente debe ver:
// nunca proveedor, costo, margen ni cantidades exactas de stock.
const express = require('express');
const almacen = require('../almacen');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = ({ negocio }) => {
  const r = express.Router();
  // Datos públicos del vivero (los marca el administrador en Parámetros)
  r.get('/info', async (req, res) => {
    res.set('Cache-Control', 'public, max-age=60');
    const out = {};
    for (const { clave, valor } of await negocio.all('SELECT clave, valor FROM parametro WHERE publico')) out[clave.replace('empresa.', '')] = valor;
    res.json(out);
  });

  // foto_mini / foto_grande: la foto principal del producto; si no tiene, vienen en null y se usa la imagen de la categoría
  r.get('/', async (req, res) => {
    res.set('Cache-Control', 'public, max-age=60');
    res.json(await negocio.all(`
      SELECT p.id, p.nombre, p.imagen_url, p.precio_venta, c.nombre AS categoria,
        '/api/catalogo/imagenes/' || f.mini_id AS foto_mini, '/api/catalogo/imagenes/' || f.grande_id AS foto_grande,
        CASE WHEN p.stock <= 0 THEN 'agotado'
             WHEN p.stock <= p.stock_minimo THEN 'pocas'
             ELSE 'disponible' END AS disponibilidad
      FROM producto p LEFT JOIN categoria c ON c.id = p.categoria_id
        LEFT JOIN producto_foto f ON f.producto_id = p.id AND f.principal
      WHERE p.activo ORDER BY p.nombre`));
  });

  // Categorías activas (aunque aún no tengan productos): con ellas se arman los filtros del catálogo
  r.get('/categorias', async (req, res) => {
    res.set('Cache-Control', 'public, max-age=60');
    res.json(await negocio.all(`SELECT c.nombre, c.descripcion, c.imagen_url,
        (SELECT count(*)::int FROM producto p WHERE p.categoria_id = c.id AND p.activo) AS productos
      FROM categoria c WHERE c.activo ORDER BY c.nombre`));
  });

  // Detalle público de un producto activo: descripción y galería (la principal primero). Sin costo, proveedor ni stock exacto.
  r.get('/:id', async (req, res, next) => {
    if (!/^[1-9][0-9]{0,9}$/.test(req.params.id) || Number(req.params.id) > 2147483647) return next();
    const id = Number(req.params.id);
    const p = await negocio.get(`SELECT p.id, p.nombre, p.descripcion, p.imagen_url, p.precio_venta, c.nombre AS categoria,
        CASE WHEN p.stock <= 0 THEN 'agotado' WHEN p.stock <= p.stock_minimo THEN 'pocas' ELSE 'disponible' END AS disponibilidad
      FROM producto p LEFT JOIN categoria c ON c.id = p.categoria_id WHERE p.id = $1 AND p.activo`, [id]);
    if (!p) return res.status(404).json({ error: 'Ese producto no está disponible' });
    p.fotos = (await negocio.all(`SELECT grande_id, mini_id, ancho, alto, credito, credito_url FROM producto_foto WHERE producto_id = $1 AND eliminado_en IS NULL
      ORDER BY principal DESC, creado_en, id`, [id])).map(f => ({ mini: `/api/catalogo/imagenes/${f.mini_id}`, grande: `/api/catalogo/imagenes/${f.grande_id}`, ancho: f.ancho, alto: f.alto, credito: f.credito, credito_url: f.credito_url }));
    // Características marcadas como públicas (las internas solo se ven en el inventario)
    p.caracteristicas = await negocio.all(`SELECT k.nombre, k.tipo, k.unidad, pc.valor FROM caracteristica k
        JOIN producto_caracteristica pc ON pc.caracteristica_id = k.id AND pc.producto_id = $1
      WHERE k.categoria_id = (SELECT categoria_id FROM producto WHERE id = $1) AND k.activo AND k.publico ORDER BY k.orden, k.nombre`, [id]);
    res.set('Cache-Control', 'public, max-age=60');
    res.json(p);
  });

  // Imágenes públicas: SOLO fotos de producto vigentes y de productos activos. Ningún otro archivo sale por aquí.
  r.get('/imagenes/:id', async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Imagen no encontrada' });
    const a = await negocio.get(`SELECT a.ruta, a.sha256 FROM archivo a
        JOIN producto_foto f ON a.id IN (f.grande_id, f.mini_id) JOIN producto p ON p.id = f.producto_id
      WHERE a.id = $1 AND a.tipo = 'foto_producto' AND a.eliminado_en IS NULL AND f.eliminado_en IS NULL AND p.activo`, [req.params.id]);
    if (!a) return res.status(404).json({ error: 'Imagen no encontrada' });
    const etag = `"${a.sha256}"`;
    res.set({ 'Content-Type': 'image/webp', ETag: etag, 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline' });
    if (req.get('if-none-match') === etag) return res.status(304).end();
    res.sendFile(almacen.rutaAbs(a.ruta), { cacheControl: false, etag: false, lastModified: false });
  });
  return r;
};
