// Proveedores. Ver: proveedores.ver (incluye la calificación: es información INTERNA). Editar: proveedores.editar.
const express = require('express');
const { requireAuth, requirePermiso } = require('../../compartido/auth');
const V = require('../../compartido/validaciones');
const U = require('../proveedores-util');

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(requireAuth());
  const idValido = s => (/^[1-9][0-9]{0,9}$/.test(s) && Number(s) <= 2147483647 ? Number(s) : null);

  r.get('/', requirePermiso('proveedores.ver'), async (req, res) => {
    const editor = req.user.permisos.includes('proveedores.editar');
    // Quien edita ve además documento, dirección y categoría para el formulario; quien solo consulta, no
    res.json(await negocio.all(`
      SELECT p."PrvId", p."PrvNom", p."PrvCiu", p."PrvTel", p."PrvWha", p."PrvCor", c."CatNom" AS categoria, d."PrvDesPro" AS promedio, d."PrvDesCan" AS calificaciones, ${U.CATEGORIAS},
        '/img/' || p."PrvLogArc" AS logo_url,
        (SELECT count(*)::int FROM "Producto" x WHERE x."ProPrvId" = p."PrvId" AND x."ProAct") AS productos,
        EXISTS (SELECT 1 FROM "Proveedor" o WHERE o."PrvId" <> p."PrvId" AND (o."PrvTel" IN (p."PrvTel", p."PrvWha") OR o."PrvWha" IN (p."PrvTel", p."PrvWha"))) AS numero_repetido
        ${editor ? ', p."PrvTipDoc", p."PrvNumDoc", p."PrvPai", p."PrvDir", p."PrvCatId"' : ''}
      FROM "Proveedor" p
      LEFT JOIN "Categoria" c ON c."CatId" = p."PrvCatId"
      LEFT JOIN "ProveedorDesempeno" d ON d."PrvDesPrvId" = p."PrvId"
      WHERE p."PrvAct" ORDER BY p."PrvNom"`));
  });

  r.get('/opciones', requirePermiso('proveedores.editar'), async (req, res) =>
    res.json({ categorias: await negocio.all('SELECT "CatId", "CatNom" FROM "Categoria" WHERE "CatAct" ORDER BY "CatNom"'), tiposDoc: V.TIPOS_DOC }));

  // Artículos que suministra el proveedor (para su detalle). Costos y márgenes solo para quien edita el inventario.
  r.get('/:id/productos', requirePermiso('proveedores.ver'), async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await negocio.get('SELECT 1 FROM "Proveedor" WHERE "PrvId" = $1', [id]))) return res.status(404).json({ error: 'El proveedor no existe' });
    const costos = req.user.permisos.includes('inventario.editar');
    res.json(await negocio.all(`SELECT p."ProId", p."ProNom", p."ProSto", p."ProStoMin", p."ProPreVen", p."ProAct", p."ProImaUrl", c."CatNom" AS categoria,
        (SELECT '/api/archivos/' || f."ProFotMinId" FROM "ProductoFoto" f WHERE f."ProFotProId" = p."ProId" AND f."ProFotPri") AS foto_mini_url
        ${costos ? ', p."ProPreBas"' : ''}
      FROM "Producto" p LEFT JOIN "Categoria" c ON c."CatId" = p."ProCatId" WHERE p."ProPrvId" = $1 ORDER BY p."ProAct" DESC, p."ProNom"`, [id]));
  });

  // 5B.4: historial de personas de la empresa (titular y contactos; las anteriores quedan inactivas, nada se borra)
  r.get('/:id/contactos', requirePermiso('proveedores.ver'), async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await negocio.get('SELECT 1 FROM "Proveedor" WHERE "PrvId" = $1', [id]))) return res.status(404).json({ error: 'El proveedor no existe' });
    res.json(await require('../empresas').historial(negocio, id));
  });

  // Crear proveedor: nombre y categoría obligatorios; lo demás opcional (se completa después)
  r.post('/', requirePermiso('proveedores.editar'), async (req, res) => {
    const b = req.body || {};
    if (!('nombre' in b) || !('categorias' in b)) return res.status(400).json({ error: 'Indica al menos el nombre y una categoría del proveedor' });
    const { error, status, datos } = await U.validar(negocio, b, U.CAMPOS_EDITOR, null);
    if (error) return res.status(status || 400).json({ error });
    if (await negocio.get('SELECT 1 FROM "Proveedor" WHERE lower("PrvNom") = lower($1)', [datos.nombre]))
      return res.status(409).json({ error: 'Ya existe un proveedor con ese nombre' });
    const { categorias, ...simples } = datos;
    simples.categoria_id = categorias[0];   // la primera es la principal
    const cols = Object.keys(simples);   // solo columnas de la lista fija CAMPOS_EDITOR
    const vals = cols.map(k => (simples[k] === '' ? null : simples[k]));
    const fila = await negocio.tx(async t => {
      const n = await t.get(`INSERT INTO "Proveedor"(${cols.map(U.C).join(', ')}, "PrvCrePor", "PrvActPor") VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}, $${cols.length + 1}) RETURNING "PrvId"`,
        [...vals, req.user.id]);
      await t.run('INSERT INTO "ProveedorCategoria"("PrvCatPrvId", "PrvCatCatId") SELECT $1, unnest($2::int[])', [n.id, categorias]);
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, 'proveedor_creado', 'proveedor', $2, $3)`, [req.user.id, n.id, JSON.stringify(datos)]);
      return t.get(`SELECT ${U.SELECT} ${U.FROM} WHERE p."PrvId" = $1`, [n.id]);
    });
    res.status(201).json(fila);
  });

  r.put('/:id', requirePermiso('proveedores.editar'), async (req, res) => {
    const id = idValido(req.params.id);
    const actual = id && await negocio.get('SELECT "PrvId", "PrvCatId", "PrvTel", "PrvWha" FROM "Proveedor" WHERE "PrvId" = $1', [id]);
    if (!actual) return res.status(404).json({ error: 'El proveedor no existe' });
    const { error, status, datos } = await U.validar(negocio, req.body || {}, U.CAMPOS_EDITOR, actual);
    if (error) return res.status(status || 400).json({ error });
    if (!Object.keys(datos).length) return res.status(400).json({ error: 'No hay cambios para guardar' });
    res.json(await U.actualizar(negocio, req, id, datos));
  });

  // 5B.1: logo de la empresa proveedora (el navegador ya lo reduce)
  const logo = quitar => async (req, res) => {
    const id = idValido(req.params.id);
    const out = id ? await U.cambiarLogo(negocio, req, id, quitar) : { status: 404, error: 'El proveedor no existe' };
    if (out.error) return res.status(out.status).json({ error: out.error });
    res.json(out.fila);
  };
  r.put('/:id/logo', requirePermiso('proveedores.editar'), require('../logos').cuerpo, logo(false));
  r.delete('/:id/logo', requirePermiso('proveedores.editar'), logo(true));
  return r;
};
