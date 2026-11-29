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
