// Catálogo PÚBLICO para clientes (sin sesión). Solo expone lo que un cliente debe ver:
// nunca proveedor, costo, margen ni cantidades exactas de stock.
const express = require('express');
const almacen = require('../storage');
const repos = require('../repositories');
const logos = require('../logos');
const redes = require('../social-networks');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = ({ negocio }) => {
  const r = express.Router();
  // Datos públicos de la empresa (los marca el administrador en Parámetros); el logo va como dirección.
  // EN: Public company data (chosen by the admin in Settings); the logo goes as a URL.
  r.get('/info', async (req, res) => {
    // Revalidar siempre (nombre y logo cambian desde Parámetros).
    // EN: Always revalidate (name and logo change from Settings).
    res.set('Cache-Control', 'no-cache');
    const salida = {};
    for (const { clave, valor, tipo } of await negocio.all('SELECT "ParCla", "ParVal", "ParTip" FROM "Parametro" WHERE "ParPub"'))
      if (tipo !== 'imagen') salida[clave.replace(/^empresa\./, '')] = valor;
    // Máximo tres, cada una con su enlace o la página principal de la red.
    // EN: Three at most, each with its link or the network's home page.
    salida.redes = await redes.publicas(negocio);
    // Las imágenes van como dirección que cambia con la imagen (v); sin imagen propia, «base».
    // EN: Images go as a URL that changes with the image (v); with no own image, «base».
    for (const [nombre, e] of Object.entries(logos.EMPRESA)) {
      const v = (await negocio.get('SELECT "ParVal" FROM "Parametro" WHERE "ParCla" = $1', [e.clave]))?.valor;
      salida[nombre] = `/api/catalogo/${nombre === 'logo' ? 'logo' : `imagen/${nombre}`}?v=${logos.version(v)}`;
    }
    res.json(salida);
  });
  // Logo de la empresa, sin sesión: lo usan el catálogo, el ingreso y los correos.
  // EN: Company logo, no session: used by the catalog, login and emails.
  r.get('/logo', (req, res) => logos.enviarEmpresa(negocio, req, res));
  // Logo, fondo del ingreso y banner (subida en Parámetros → instalación → genérica).
  // EN: Logo, login background and banner (Settings upload → installed → generic).
  r.get('/imagen/:nombre', (req, res) => logos.enviarEmpresa(negocio, req, res, req.params.nombre));

  // foto_mini / foto_grande: la foto principal; si no hay, null y se usa la imagen de la categoría.
  // EN: foto_mini / foto_grande: main photo; if none, null and the category image is used.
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

  // Categorías activas (aunque no tengan productos): con ellas se arman los filtros del catálogo.
  // EN: Active categories (even without products): they build the catalog filters.
  r.get('/categorias', async (req, res) => {
    res.set('Cache-Control', 'public, max-age=60');
    // Imagen por su dirección pública fija (subida → instalación → genérica); «v» cambia con otra subida.
    // EN: Image by its fixed public URL (upload → installed → generic); «v» changes on a new upload.
    res.json(await negocio.all(`SELECT c."CatNom", c."CatDes",
        '/api/catalogo/categorias/' || c."CatId" || '/imagen?v=' || coalesce(substring(c."CatImaArc" from '-([0-9a-f]{8})[.][a-z]+$'), 'base') AS "CatImaUrl",
        (SELECT count(*)::int FROM "Producto" p WHERE p."ProCatId" = c."CatId" AND p."ProAct") AS productos
      FROM "Categoria" c WHERE c."CatAct" ORDER BY c."CatNom"`));
  });

  // Imagen de una categoría (también la de sus productos sin foto). Pública: solo imágenes.
  // EN: Category image (also used by its products without photo). Public: images only.
  r.get('/categorias/:id/imagen', (req, res) => {
    if (!/^[1-9][0-9]{0,9}$/.test(req.params.id) || Number(req.params.id) > 2147483647) return res.status(404).json({ error: 'Imagen no encontrada' });
    return logos.enviarCategoria(negocio, req, res, Number(req.params.id));
  });

  // Detalle público de un producto activo: descripción y galería, sin costo, proveedor ni stock exacto.
  // EN: Public detail of an active product: description and gallery, no cost, supplier or exact stock.
  r.get('/:id', async (req, res, next) => {
    if (!/^[1-9][0-9]{0,9}$/.test(req.params.id) || Number(req.params.id) > 2147483647) return next();
    const id = Number(req.params.id);
    const p = await negocio.get(`SELECT p."ProId", p."ProNom", p."ProAli", p."ProDes", p."ProImaUrl", p."ProPreVen", c."CatNom" AS categoria,
        CASE WHEN p."ProSto" <= 0 THEN 'agotado' WHEN p."ProSto" <= p."ProStoMin" THEN 'pocas' ELSE 'disponible' END AS disponibilidad
      FROM "Producto" p LEFT JOIN "Categoria" c ON c."CatId" = p."ProCatId" WHERE p."ProId" = $1 AND p."ProAct"`, [id]);
    if (!p) return res.status(404).json({ error: 'Ese producto no está disponible' });
    p.fotos = (await negocio.all(`SELECT "ProFotGraId", "ProFotMinId", "ProFotAnc", "ProFotAlt" FROM "ProductoFoto" WHERE "ProFotProId" = $1 AND "ProFotEliEn" IS NULL
      ORDER BY "ProFotPri" DESC, "ProFotCreEn", "ProFotId"`, [id])).map(f => ({ mini: `/api/catalogo/imagenes/${f.mini_id}`, grande: `/api/catalogo/imagenes/${f.grande_id}`, ancho: f.ancho, alto: f.alto }));
    // Características públicas (las internas solo se ven en el inventario).
    // EN: Public features (internal ones only show in inventory).
    p.caracteristicas = await negocio.all(`SELECT k."CarNom", k."CarTip", m."UniMedAbr" AS unidad, pc."ProCarVal" FROM "Caracteristica" k
        LEFT JOIN "UnidadMedida" m ON m."UniMedId" = k."CarUniMedId"
        JOIN "ProductoCaracteristica" pc ON pc."ProCarCarId" = k."CarId" AND pc."ProCarProId" = $1
      WHERE k."CarCatId" = (SELECT "ProCatId" FROM "Producto" WHERE "ProId" = $1) AND k."CarAct" AND k."CarPub" ORDER BY k."CarOrd", k."CarNom"`, [id]);
    res.set('Cache-Control', 'public, max-age=60');
    res.json(p);
  });

  // Imágenes públicas: SOLO fotos vigentes de productos activos; ningún otro archivo sale por aquí.
  // EN: Public images: ONLY current photos of active products; no other file goes out here.
  r.get('/imagenes/:id', async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Imagen no encontrada' });
    const a = await negocio.get(`SELECT a."ArcRut", a."ArcSha", a."ArcRepSec" FROM "Archivo" a
        JOIN "ProductoFoto" f ON a."ArcId" IN (f."ProFotGraId", f."ProFotMinId") JOIN "Producto" p ON p."ProId" = f."ProFotProId"
      WHERE a."ArcId" = $1 AND a."ArcTip" = 'foto_producto' AND a."ArcEliEn" IS NULL AND f."ProFotEliEn" IS NULL AND p."ProAct"`, [req.params.id]);
    if (!a) return res.status(404).json({ error: 'Imagen no encontrada' });
    const etag = `"${a.sha256}"`;
    res.set({ 'Content-Type': 'image/webp', ETag: etag, 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline' });
    if (req.get('if-none-match') === etag) return res.status(304).end();
    almacen.enviar(res, a.ruta, await repos.raizDe(negocio, a.repositorio_sec));
  });
  return r;
};
