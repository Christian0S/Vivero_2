// Resumen para la pantalla de inicio; el contenido depende del rol.
// EN: Summary for the home screen; content depends on the role.
const express = require('express');
const { exigirSesion, exigirPermiso, tiene } = require('../../shared/auth');
const ABIERTAS = `"OrdComEst" NOT IN ('completada','calificada','rechazada')`;

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion(), exigirPermiso('dashboard.ver'));

  r.get('/', async (req, res) => {
    // Rol externo: el portal de su empresa. | EN: External role: their company's portal.
    if (req.usuario.externo) {
      const p = await negocio.get('SELECT "PrvId", "PrvNom" FROM "Proveedor" WHERE $1 IN ("PrvCueId", "PrvTitCueId")', [req.usuario.id]);
      if (!p) return res.json({ rol: req.usuario.rol, externo: true, proveedor: null });
      // OJO: el proveedor NUNCA recibe calificaciones ni promedios (ni los suyos).
      // EN: NOTE: suppliers NEVER get ratings or averages (not even their own).
      const [abiertas, completadas, porConfirmar, porEstado, recientes] = await Promise.all([
        negocio.get(`SELECT COUNT(*) n FROM "OrdenCompra" WHERE "OrdComPrvId" = $1 AND ${ABIERTAS}`, [p.id]),
        negocio.get(`SELECT COUNT(*) n FROM "OrdenCompra" WHERE "OrdComPrvId" = $1 AND "OrdComEst" IN ('completada','calificada')`, [p.id]),
        negocio.get(`SELECT COUNT(*) n FROM "OrdenCompra" WHERE "OrdComPrvId" = $1 AND "OrdComEst" IN ('en_entrega','por_validar')`, [p.id]),
        negocio.all('SELECT "OrdComEst", COUNT(*) n FROM "OrdenCompra" WHERE "OrdComPrvId" = $1 GROUP BY "OrdComEst"', [p.id]),
        negocio.all('SELECT "OrdComId", "OrdComNom", "OrdComEst", "OrdComTot", "OrdComFecEnt" FROM "OrdenCompra" WHERE "OrdComPrvId" = $1 ORDER BY "OrdComFecEnt" DESC NULLS LAST LIMIT 6', [p.id]),
      ]);
      return res.json({ rol: req.usuario.rol, externo: true, proveedor: p.nombre,
        kpis: { abiertas: abiertas.n, completadas: completadas.n, porConfirmar: porConfirmar.n }, ordenesPorEstado: porEstado, recientes });
    }
    const [productos, bajo, proveedores, abiertas, porEstado, lista, top] = await Promise.all([
      negocio.get('SELECT COUNT(*) n FROM "Producto" WHERE "ProAct"'),
      negocio.get('SELECT COUNT(*) n FROM "Producto" WHERE "ProAct" AND "ProSto" <= "ProStoMin"'),
      negocio.get('SELECT COUNT(*) n FROM "Proveedor" WHERE "PrvAct"'),
      negocio.get(`SELECT COUNT(*) n FROM "OrdenCompra" WHERE ${ABIERTAS}`),
      negocio.all('SELECT "OrdComEst", COUNT(*) n FROM "OrdenCompra" GROUP BY "OrdComEst"'),
      negocio.all(`SELECT p."ProId", p."ProNom", p."ProSto", p."ProStoMin", p."ProImaUrl",
        (SELECT string_agg(v."PrvNom", ', ' ORDER BY v."PrvNom") FROM "Abastecimiento" a JOIN "Proveedor" v ON v."PrvId" = a."AbaPrvId" WHERE a."AbaProId" = p."ProId" AND a."AbaAct") AS proveedor,
        (SELECT '/api/archivos/' || f."ProFotMinId" FROM "ProductoFoto" f WHERE f."ProFotProId" = p."ProId" AND f."ProFotPri") AS foto_mini_url
        FROM "Producto" p
        WHERE p."ProAct" AND p."ProSto" <= p."ProStoMin"
        ORDER BY (p."ProSto" - p."ProStoMin"), p."ProNom" LIMIT 6`),
      negocio.all(`SELECT v."PrvId", v."PrvNom", c."CatNom" AS categoria, d."PrvDesPro" AS promedio, d."PrvDesCan" AS n
        FROM "ProveedorDesempeno" d JOIN "Proveedor" v ON v."PrvId" = d."PrvDesPrvId"
        LEFT JOIN "Categoria" c ON c."CatId" = v."PrvCatId"
        ORDER BY d."PrvDesPro" DESC, d."PrvDesCan" DESC LIMIT 5`),
    ]);
    // Calificaciones y mejores proveedores: solo con su permiso.
    // EN: Ratings and top suppliers: only with the permission.
    res.json({ rol: req.usuario.rol, externo: false,
      kpis: { productos: productos.n, bajoStock: bajo.n, proveedores: proveedores.n, ordenesAbiertas: abiertas.n },
      ordenesPorEstado: porEstado, bajoStock: lista, topProveedores: tiene(req.usuario, 'proveedores.calificaciones') ? top : null });
  });
  return r;
};
