// Descarga de archivos: SIEMPRE con sesión y permiso sobre el archivo; nada de rutas públicas a carpetas.
// EN: File download: ALWAYS with a session and permission on the file; no public folder routes.
const express = require('express');
const { exigirSesion } = require('../../shared/auth');
const almacen = require('../storage');
const repos = require('../repositories');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = ({ negocio }) => {
  const r = express.Router();
  // ¿La empresa de esta cuenta externa surte el producto? | EN: Does this external account's company supply it?
  const surte = async (u, productoId) => u.externo && !!(await negocio.get(`SELECT 1 FROM "Abastecimiento" a JOIN "Proveedor" v ON v."PrvId" = a."AbaPrvId"
    WHERE a."AbaProId"::text = $1 AND a."AbaAct" AND $2 IN (v."PrvCueId", v."PrvTitCueId")`, [productoId, u.id]));
  r.get('/:id', exigirSesion(), async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Archivo no encontrado' });
    const a = await negocio.get('SELECT "ArcRut", "ArcMim", "ArcSha", "ArcEnt", "ArcEntId", "ArcEliEn", "ArcNomOri", "ArcRepSec" FROM "Archivo" WHERE "ArcId" = $1', [req.params.id]);
    if (!a || a.eliminado_en) return res.status(404).json({ error: 'Archivo no encontrado' });
    // Regla por tipo de archivo (se amplía en cada fase): la foto de perfil y los documentos del usuario los ve su
    // dueño y quien administra usuarios; las fotos de producto, quien ve el inventario (también las de productos
    // inactivos).
    const p = req.usuario.permisos;
    // La foto de un producto también la ve el proveedor que lo surte (en «Mis artículos»); el archivo que mandó un
    // proveedor con su cotización, quien ve las órdenes de compra.
    // EN: A product photo is also visible to the supplier who supplies it; a quotation file, to order viewers.
    // Logo de proveedor: quien consulta proveedores o maneja usuarios, y la empresa; el de la empresa, todos.
    // EN: Supplier logo: supplier viewers, user admins and the company itself; the company logo, anyone logged in.
    const permitido = (['perfil', 'usuario_doc'].includes(a.entidad) && (a.entidad_id === req.usuario.id || p.includes('usuarios.ver')))
      || (a.entidad === 'producto' && (p.includes('inventario.ver') || await surte(req.usuario, a.entidad_id)))
      || (a.entidad === 'pedido' && p.includes('ordenes.ver'))
      || a.entidad === 'empresa'
      || (a.entidad === 'proveedor' && (p.includes('proveedores.ver') || p.includes('usuarios.ver')
        || !!(await negocio.get('SELECT 1 FROM "Proveedor" WHERE "PrvId"::text = $1 AND $2 IN ("PrvCueId", "PrvTitCueId")', [a.entidad_id, req.usuario.id]))));
    if (!permitido) return res.status(403).json({ error: 'No tienes permiso para ver este archivo' });
    const etag = `"${a.sha256}"`;
    // Lo que no es imagen (PDF, Word, Excel) se DESCARGA; las imágenes se muestran aisladas (sandbox).
    // EN: Non-images (PDF, Word, Excel) are DOWNLOADED; images are shown sandboxed.
    const ext = repos.extensionDe(a.mime) || 'bin', imagen = a.mime.startsWith('image/');
    const nombre = `${String(a.nombre_original || 'archivo').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w .-]+/g, '').trim().slice(0, 60) || 'archivo'}.${ext}`;
    res.set({ 'Content-Type': a.mime, ETag: etag, 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Content-Disposition': imagen ? 'inline' : `attachment; filename="${nombre}"` });
    if (req.get('if-none-match') === etag) return res.status(304).end();
    almacen.enviar(res, a.ruta, await repos.raizDe(negocio, a.repositorio_sec));
  });
  return r;
};
