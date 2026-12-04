// Catálogo PÚBLICO para clientes (sin sesión). Solo expone lo que un cliente debe ver:
// nunca proveedor, costo, margen ni cantidades exactas de stock.
const express = require('express');
const almacen = require('../almacen');
const repos = require('../repositorios');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = ({ negocio }) => {
  const r = express.Router();
  // Datos públicos del vivero (los marca el administrador en Parámetros)
  r.get('/info', async (req, res) => {
    res.set('Cache-Control', 'public, max-age=60');
    const out = {};
    for (const { clave, valor } of await negocio.all('SELECT "ParCla", "ParVal" FROM "Parametro" WHERE "ParPub"')) out[clave.replace(/^(empresa|redes)\./, '')] = valor;
    res.json(out);
  });

  // foto_mini / foto_grande: la foto principal del producto; si no tiene, vienen en null y se usa la imagen de la categoría
  r.get('/', async (req, res) => {
    res.set('Cache-Control', 'public, max-age=60');
    res.json(await negocio.all(`
      SELECT p."ProId", p."ProNom", p."ProAli", p."ProImaUrl", p."ProPreVen", c."CatNom" AS categoria,
        '/api/catalogo/imagenes/' || f."ProFotMinId" AS foto_mini, '/api/catalogo/imagenes/' || f."ProFotGraId" AS foto_grande,
        CASE WHEN p."ProSto" <= 0 THEN 'agotado'
             WHEN p."ProSto" <= p."ProStoMin" THEN 'pocas'
             ELSE 'disponible' END AS disponibilidad
      FROM "Producto" p LEFT JOIN "Categoria" c ON c."CatId" = p."ProCatId"
        LEFT JOIN "ProductoFoto" f ON f."ProFotProId" = p."ProId" AND f."ProFotPri"
      WHERE p."ProAct" ORDER BY p."ProNom"`));
  });

  // Categorías activas (aunque aún no tengan productos): con ellas se arman los filtros del catálogo
  r.get('/categorias', async (req, res) => {
    res.set('Cache-Control', 'public, max-age=60');
    res.json(await negocio.all(`SELECT c."CatNom", c."CatDes", c."CatImaUrl",
        (SELECT count(*)::int FROM "Producto" p WHERE p."ProCatId" = c."CatId" AND p."ProAct") AS productos
      FROM "Categoria" c WHERE c."CatAct" ORDER BY c."CatNom"`));
  });

  // Detalle público de un producto activo: descripción y galería (la principal primero). Sin costo, proveedor ni stock exacto.
  r.get('/:id', async (req, res, next) => {
    if (!/^[1-9][0-9]{0,9}$/.test(req.params.id) || Number(req.params.id) > 2147483647) return next();
    const id = Number(req.params.id);
    const p = await negocio.get(`SELECT p."ProId", p."ProNom", p."ProAli", p."ProDes", p."ProImaUrl", p."ProPreVen", c."CatNom" AS categoria,
        CASE WHEN p."ProSto" <= 0 THEN 'agotado' WHEN p."ProSto" <= p."ProStoMin" THEN 'pocas' ELSE 'disponible' END AS disponibilidad
      FROM "Producto" p LEFT JOIN "Categoria" c ON c."CatId" = p."ProCatId" WHERE p."ProId" = $1 AND p."ProAct"`, [id]);
    if (!p) return res.status(404).json({ error: 'Ese producto no está disponible' });
    p.fotos = (await negocio.all(`SELECT "ProFotGraId", "ProFotMinId", "ProFotAnc", "ProFotAlt" FROM "ProductoFoto" WHERE "ProFotProId" = $1 AND "ProFotEliEn" IS NULL
      ORDER BY "ProFotPri" DESC, "ProFotCreEn", "ProFotId"`, [id])).map(f => ({ mini: `/api/catalogo/imagenes/${f.mini_id}`, grande: `/api/catalogo/imagenes/${f.grande_id}`, ancho: f.ancho, alto: f.alto }));
    // Características marcadas como públicas (las internas solo se ven en el inventario)
    p.caracteristicas = await negocio.all(`SELECT k."CarNom", k."CarTip", k."CarUni", pc."ProCarVal" FROM "Caracteristica" k
        JOIN "ProductoCaracteristica" pc ON pc."ProCarCarId" = k."CarId" AND pc."ProCarProId" = $1
      WHERE k."CarCatId" = (SELECT "ProCatId" FROM "Producto" WHERE "ProId" = $1) AND k."CarAct" AND k."CarPub" ORDER BY k."CarOrd", k."CarNom"`, [id]);
    res.set('Cache-Control', 'public, max-age=60');
    res.json(p);
  });

  // Imágenes públicas: SOLO fotos de producto vigentes y de productos activos. Ningún otro archivo sale por aquí.
  r.get('/imagenes/:id', async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Imagen no encontrada' });
    const a = await negocio.get(`SELECT a."ArcRut", a."ArcSha" FROM "Archivo" a
        JOIN "ProductoFoto" f ON a."ArcId" IN (f."ProFotGraId", f."ProFotMinId") JOIN "Producto" p ON p."ProId" = f."ProFotProId"
      WHERE a."ArcId" = $1 AND a."ArcTip" = 'foto_producto' AND a."ArcEliEn" IS NULL AND f."ProFotEliEn" IS NULL AND p."ProAct"`, [req.params.id]);
    if (!a) return res.status(404).json({ error: 'Imagen no encontrada' });
    const etag = `"${a.sha256}"`;
    res.set({ 'Content-Type': 'image/webp', ETag: etag, 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline' });
    if (req.get('if-none-match') === etag) return res.status(304).end();
    almacen.enviar(res, a.ruta, await repos.raizDe(negocio, 'FOTO_PRODUCTO'));
  });
  return r;
};
