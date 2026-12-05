// Proveedores. Ver: proveedores.ver (incluye la calificación: es información INTERNA). Editar: proveedores.editar.
const express = require('express');
const { requireAuth, requirePermiso, tiene } = require('../../compartido/auth');
const V = require('../../compartido/validaciones');
const U = require('../proveedores-util');
const A = require('../articulos');   // 5B.14: catálogo del proveedor

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(requireAuth());
  const idValido = s => (/^[1-9][0-9]{0,9}$/.test(s) && Number(s) <= 2147483647 ? Number(s) : null);

  r.get('/', requirePermiso('proveedores.ver'), async (req, res) => {
    const editor = tiene(req.user, 'proveedores.editar');
    // Quien edita ve además documento, dirección y categoría para el formulario; quien solo consulta, no
    // 5B.12: también los inactivos (con cuándo, quién y por qué); la pantalla los filtra por estado
    res.json(await negocio.all(`
      SELECT p."PrvId", p."PrvNom", p."PrvAct", p."PrvInaEn", p."PrvInaMot",
        (SELECT nullif(trim(coalesce(f."PerNom", '') || ' ' || coalesce(f."PerApe", '')), '') FROM "Perfil" f WHERE f."PerCueId" = p."PrvInaPor") AS inactivo_quien, p."PrvCiu", p."PrvTel", p."PrvWha", p."PrvCor", c."CatNom" AS categoria, d."PrvDesPro" AS promedio, d."PrvDesCan" AS calificaciones, ${U.CATEGORIAS},
        '/img/' || p."PrvLogArc" AS logo_url,
        (SELECT count(*)::int FROM "Abastecimiento" a JOIN "Producto" x ON x."ProId" = a."AbaProId" WHERE a."AbaPrvId" = p."PrvId" AND a."AbaAct" AND x."ProAct") AS productos,
        EXISTS (SELECT 1 FROM "Proveedor" o WHERE o."PrvId" <> p."PrvId" AND (o."PrvTel" IN (p."PrvTel", p."PrvWha") OR o."PrvWha" IN (p."PrvTel", p."PrvWha"))) AS numero_repetido
        ${editor ? ', p."PrvTipDoc", p."PrvNumDoc", p."PrvPai", p."PrvDir", p."PrvCatId"' : ''}
      FROM "Proveedor" p
      LEFT JOIN "Categoria" c ON c."CatId" = p."PrvCatId"
      LEFT JOIN "ProveedorDesempeno" d ON d."PrvDesPrvId" = p."PrvId"
      ORDER BY p."PrvAct" DESC, p."PrvNom"`));
  });

  // 5B.11: con ?proveedor=ID también dice cuántos productos tiene ese proveedor en cada categoría (esas no se pueden quitar)
  r.get('/opciones', requirePermiso('proveedores.editar'), async (req, res) => {
    const id = idValido(String(req.query.proveedor || ''));
    // 5B.14: también cuentan los artículos activos de su catálogo
    const enUso = id ? await negocio.all(`SELECT categoria_id, sum(n)::int n FROM (
        SELECT x."ProCatId" AS categoria_id, count(*) n FROM "Abastecimiento" a JOIN "Producto" x ON x."ProId" = a."AbaProId" WHERE a."AbaPrvId" = $1 AND a."AbaAct" AND x."ProCatId" IS NOT NULL GROUP BY 1
        UNION ALL SELECT "PrvArtCatId", count(*) FROM "ProveedorArticulo" WHERE "PrvArtPrvId" = $1 AND "PrvArtAct" GROUP BY 1) x GROUP BY categoria_id`, [id]) : [];
    res.json({ categorias: await negocio.all('SELECT "CatId", "CatNom" FROM "Categoria" WHERE "CatAct" ORDER BY "CatNom"'), tiposDoc: V.TIPOS_DOC, unidades: await A.unidades(negocio),
      enUso: Object.fromEntries(enUso.map(x => [x.categoria_id, x.n])) });
  });

  // Productos del inventario que suministra el proveedor (para su detalle; 5B.15: entre otros proveedores).
  // Costos solo para quien edita el inventario; con el artículo de su catálogo enlazado y su precio por unidad.
  r.get('/:id/productos', requirePermiso('proveedores.ver'), async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await negocio.get('SELECT 1 FROM "Proveedor" WHERE "PrvId" = $1', [id]))) return res.status(404).json({ error: 'El proveedor no existe' });
    const costos = tiene(req.user, 'inventario.editar');
    res.json(await negocio.all(`SELECT p."ProId", p."ProNom", p."ProSto", p."ProStoMin", p."ProPreVen", p."ProAct", p."ProImaUrl", c."CatNom" AS categoria,
        (SELECT '/api/archivos/' || f."ProFotMinId" FROM "ProductoFoto" f WHERE f."ProFotProId" = p."ProId" AND f."ProFotPri") AS foto_mini_url
        ${costos ? ', p."ProPreBas", x."PrvArtNom" AS articulo, x."PrvArtPreUni" AS precio_proveedor, x."PrvArtUni" AS unidad' : ''}
      FROM "Abastecimiento" a JOIN "Producto" p ON p."ProId" = a."AbaProId" LEFT JOIN "Categoria" c ON c."CatId" = p."ProCatId"
        LEFT JOIN "ProveedorArticulo" x ON x."PrvArtId" = a."AbaPrvArtId"
      WHERE a."AbaPrvId" = $1 AND a."AbaAct" ORDER BY p."ProAct" DESC, p."ProNom"`, [id]));
  });

  // 5B.14: catálogo del proveedor (lo ven quienes ven proveedores; lo corrige quien los edita)
  const empresa = async id => (id ? negocio.get('SELECT "PrvId", "PrvNom" FROM "Proveedor" WHERE "PrvId" = $1', [id]) : null);
  const responder = (res, out, ok = 200) => (out.error ? res.status(out.status).json({ error: out.error }) : res.status(ok).json(out.fila));
  r.get('/:id/articulos', requirePermiso('proveedores.ver'), async (req, res) => {
    const e = await empresa(idValido(req.params.id));
    if (!e) return res.status(404).json({ error: 'El proveedor no existe' });
    res.json(await A.listar(negocio, e.id));
  });
  r.post('/:id/articulos', requirePermiso('proveedores.editar'), async (req, res) => {
    const e = await empresa(idValido(req.params.id));
    if (!e) return res.status(404).json({ error: 'El proveedor no existe' });
    const { error, status, datos } = await A.validar(negocio, req.body || {}, null);
    if (error) return res.status(status).json({ error });
    responder(res, await A.crear(negocio, req, e, datos, 'vivero'), 201);
  });
  r.put('/:id/articulos/:aid', requirePermiso('proveedores.editar'), async (req, res) => {
    const e = await empresa(idValido(req.params.id)), aid = idValido(req.params.aid);
    const actual = e && aid && await A.uno(negocio, e.id, aid);
    if (!actual) return res.status(404).json({ error: 'El artículo no existe' });
    const { error, status, datos } = await A.validar(negocio, req.body || {}, actual);
    if (error) return res.status(status).json({ error });
    responder(res, await A.actualizar(negocio, req, e, aid, datos, 'vivero'));
  });
  r.get('/:id/articulos/:aid/precios', requirePermiso('proveedores.ver'), async (req, res) => {
    const e = await empresa(idValido(req.params.id)), aid = idValido(req.params.aid);
    if (!e || !aid || !(await A.uno(negocio, e.id, aid))) return res.status(404).json({ error: 'El artículo no existe' });
    res.json(await A.precios(negocio, e.id, aid));
  });
  const fotoArt = quitar => async (req, res) => {
    const e = await empresa(idValido(req.params.id)), aid = idValido(req.params.aid);
    responder(res, e && aid ? await A.cambiarFoto(negocio, req, e, aid, quitar) : { status: 404, error: 'El artículo no existe' });
  };
  r.put('/:id/articulos/:aid/foto', requirePermiso('proveedores.editar'), require('../logos').cuerpo, fotoArt(false));
  r.delete('/:id/articulos/:aid/foto', requirePermiso('proveedores.editar'), fotoArt(true));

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

  // 5B.12: desactivar (con motivo) o activar. Lo ÚNICO que cambia es que a un inactivo no se le hacen pedidos (Fase 8):
  // sus cuentas siguen entrando y su catálogo, sus productos y su historial quedan igual. Al proveedor no se le avisa;
  // a quienes editan proveedores, sí (campana). Nada se borra: la auditoría guarda cada cambio con su motivo.
  r.patch('/:id/activo', requirePermiso('proveedores.editar'), async (req, res) => {
    const id = idValido(req.params.id), b = req.body || {};
    if (Object.keys(b).some(k => k !== 'activo' && k !== 'motivo')) return res.status(400).json({ error: 'Solo se indica si queda activo y el motivo' });
    if (typeof b.activo !== 'boolean') return res.status(400).json({ error: 'Indica si el proveedor queda activo o inactivo' });
    const motivo = typeof b.motivo === 'string' ? b.motivo.trim().replace(/\s+/g, ' ') : '';
    if (!b.activo && (motivo.length < 3 || motivo.length > 200)) return res.status(400).json({ error: 'Escribe el motivo (entre 3 y 200 caracteres)' });
    if (b.activo && 'motivo' in b) return res.status(400).json({ error: 'Al activar no se indica motivo' });
    const p = id && await negocio.get('SELECT "PrvId", "PrvNom", "PrvAct", "PrvInaMot" FROM "Proveedor" WHERE "PrvId" = $1', [id]);
    if (!p) return res.status(404).json({ error: 'El proveedor no existe' });
    if (p.activo === b.activo) return res.status(409).json({ error: `${p.nombre} ya está ${p.activo ? 'activo' : 'inactivo'}` });
    await negocio.tx(async t => {
      if (b.activo) await t.run('UPDATE "Proveedor" SET "PrvAct" = true, "PrvInaEn" = NULL, "PrvInaPor" = NULL, "PrvInaMot" = NULL, "PrvActEn" = now(), "PrvActPor" = $1 WHERE "PrvId" = $2', [req.user.id, id]);
      else await t.run('UPDATE "Proveedor" SET "PrvAct" = false, "PrvInaEn" = now(), "PrvInaPor" = $1, "PrvInaMot" = $2, "PrvActEn" = now(), "PrvActPor" = $1 WHERE "PrvId" = $3', [req.user.id, motivo, id]);
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, $2, 'proveedor', $3, $4)`,
        [req.user.id, b.activo ? 'proveedor_activado' : 'proveedor_desactivado', id, JSON.stringify(b.activo ? { empresa: p.nombre, motivo_anterior: p.inactivo_motivo } : { empresa: p.nombre, motivo })]);
    });
    res.json(await negocio.get('SELECT "PrvId", "PrvNom", "PrvAct", "PrvInaEn", "PrvInaMot" FROM "Proveedor" WHERE "PrvId" = $1', [id]));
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
