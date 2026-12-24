// Proveedores. Un permiso por acción: proveedores.ver (incluye la calificación, que es INTERNA), .crear, .editar
// (datos, logo, artículos del catálogo y solicitudes de categoría) y .desactivar (y activar); proveedores.total los
// da todos.
// EN: Suppliers. One permission per action: ver (includes the INTERNAL rating), crear, editar (data, logo, catalog
// items) and desactivar; proveedores.total grants them all.
const express = require('express');
const { exigirSesion, exigirPermiso, tiene } = require('../../shared/auth');
const V = require('../../shared/validation');
const U = require('../supplier-utils');
const A = require('../items');   // Catálogo del proveedor. | EN: Supplier catalog.
const S = require('../category-requests');

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion());
  const idValido = s => (/^[1-9][0-9]{0,9}$/.test(s) && Number(s) <= 2147483647 ? Number(s) : null);

  r.get('/', exigirPermiso('proveedores.ver'), async (req, res) => {
    const editor = tiene(req.usuario, 'proveedores.crear') || tiene(req.usuario, 'proveedores.editar');
    // Quien edita ve además documento, dirección y categoría para el formulario; quien solo consulta, no.
    // También salen los inactivos (con cuándo, quién y por qué); la pantalla los filtra por estado.
    res.json(await negocio.all(`
      SELECT p."PrvId", p."PrvNom", p."PrvAct", p."PrvInaEn", p."PrvInaMot",
        (SELECT nullif(trim(coalesce(f."PerNom", '') || ' ' || coalesce(f."PerApe", '')), '') FROM "Perfil" f WHERE f."PerCueId" = p."PrvInaPor") AS inactivo_quien, p."PrvCiu", p."PrvTel", p."PrvWha", p."PrvCor", c."CatNom" AS categoria, d."PrvDesPro" AS promedio, d."PrvDesCan" AS calificaciones, ${U.CATEGORIAS},
        '/img/' || p."PrvLogArc" AS logo_url,
        (SELECT count(*)::int FROM "Abastecimiento" a JOIN "Producto" x ON x."ProId" = a."AbaProId" WHERE a."AbaPrvId" = p."PrvId" AND a."AbaAct" AND x."ProAct") AS productos,
        EXISTS (SELECT 1 FROM "Proveedor" o WHERE o."PrvId" <> p."PrvId" AND (o."PrvTel" IN (p."PrvTel", p."PrvWha") OR o."PrvWha" IN (p."PrvTel", p."PrvWha"))) AS numero_repetido,
        EXISTS (SELECT 1 FROM "Perfil" f WHERE f."PerTel" IN (p."PrvTel", p."PrvWha") AND f."PerCueId" IS DISTINCT FROM p."PrvCueId" AND f."PerCueId" IS DISTINCT FROM p."PrvTitCueId"
          AND NOT EXISTS (SELECT 1 FROM "ProveedorContacto" k WHERE k."PrvConPrvId" = p."PrvId" AND k."PrvConCueId" = f."PerCueId")) AS numero_de_usuario
        ${editor ? ', p."PrvTipDoc", p."PrvNumDoc", p."PrvPai", p."PrvDir", p."PrvCatId"' : ''}
      FROM "Proveedor" p
      LEFT JOIN "Categoria" c ON c."CatId" = p."PrvCatId"
      LEFT JOIN "ProveedorDesempeno" d ON d."PrvDesPrvId" = p."PrvId"
      ORDER BY p."PrvAct" DESC, p."PrvNom"`));
  });

  // Con ?proveedor=ID dice cuántos productos tiene en cada categoría (esas no se pueden quitar).
  // EN: With ?proveedor=ID it also counts its products per category (those cannot be removed).
  r.get('/opciones', exigirPermiso('proveedores.crear', 'proveedores.editar'), async (req, res) => {
    const id = idValido(String(req.query.proveedor || ''));
    // También cuentan los artículos activos de su catálogo. | EN: Active items in its catalog count too.
    const enUso = id ? await negocio.all(`SELECT categoria_id, sum(n)::int n FROM (
        SELECT x."ProCatId" AS categoria_id, count(*) n FROM "Abastecimiento" a JOIN "Producto" x ON x."ProId" = a."AbaProId" WHERE a."AbaPrvId" = $1 AND a."AbaAct" AND x."ProCatId" IS NOT NULL GROUP BY 1
        UNION ALL SELECT "PrvArtCatId", count(*) FROM "ProveedorArticulo" WHERE "PrvArtPrvId" = $1 AND "PrvArtAct" GROUP BY 1) x GROUP BY categoria_id`, [id]) : [];
    res.json({ categorias: await negocio.all('SELECT "CatId", "CatNom" FROM "Categoria" WHERE "CatAct" ORDER BY "CatNom"'), tiposDoc: V.TIPOS_DOC, unidades: await A.unidades(negocio),
      enUso: Object.fromEntries(enUso.map(x => [x.categoria_id, x.n])) });
  });

  // Categorías que piden los proveedores: las ve y responde quien edita proveedores.
  // EN: Categories requested by suppliers: listed and answered by supplier editors.
  r.get('/solicitudes-categoria', exigirPermiso('proveedores.editar'), async (req, res) => res.json(await S.pendientes(negocio)));
  r.post('/solicitudes-categoria/:sid', exigirPermiso('proveedores.editar'), async (req, res) => {
    const id = idValido(req.params.sid);
    const out = id ? await S.responder(negocio, req, id, req.body || {}) : { status: 404, error: 'La solicitud no existe' };
    if (out.error) return res.status(out.status).json({ error: out.error });
    res.json(out.fila);
  });

  // Productos del inventario que suministra el proveedor (para su ficha; puede haber otros proveedores).
  // Costos solo para quien edita el inventario; con el artículo de su catálogo enlazado y su precio por unidad.
  r.get('/:id/productos', exigirPermiso('proveedores.ver'), async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await negocio.get('SELECT 1 FROM "Proveedor" WHERE "PrvId" = $1', [id]))) return res.status(404).json({ error: 'El proveedor no existe' });
    const costos = tiene(req.usuario, 'inventario.costos');
    res.json(await negocio.all(`SELECT p."ProId", p."ProNom", p."ProSto", p."ProStoMin", p."ProPreVen", p."ProAct", p."ProImaUrl", c."CatNom" AS categoria,
        (SELECT '/api/archivos/' || f."ProFotMinId" FROM "ProductoFoto" f WHERE f."ProFotProId" = p."ProId" AND f."ProFotPri") AS foto_mini_url
        ${costos ? ', p."ProPreBas", x."PrvArtNom" AS articulo, x."PrvArtPreUni" AS precio_proveedor, (SELECT m."UniMedNom" FROM "UnidadMedida" m WHERE m."UniMedId" = x."PrvArtUniMedId") AS unidad' : ''}
      FROM "Abastecimiento" a JOIN "Producto" p ON p."ProId" = a."AbaProId" LEFT JOIN "Categoria" c ON c."CatId" = p."ProCatId"
        LEFT JOIN "ProveedorArticulo" x ON x."PrvArtId" = a."AbaPrvArtId"
      WHERE a."AbaPrvId" = $1 AND a."AbaAct" ORDER BY p."ProAct" DESC, p."ProNom"`, [id]));
  });

  // Catálogo del proveedor (lo ven quienes ven proveedores; lo corrige quien los edita).
  // EN: Supplier catalog (viewers of suppliers see it; editors can fix it).
  const empresa = async id => (id ? negocio.get('SELECT "PrvId", "PrvNom" FROM "Proveedor" WHERE "PrvId" = $1', [id]) : null);
  const responder = (res, salida, ok = 200) => (salida.error ? res.status(salida.status).json({ error: salida.error }) : res.status(ok).json(salida.fila));
  r.get('/:id/articulos', exigirPermiso('proveedores.ver'), async (req, res) => {
    const e = await empresa(idValido(req.params.id));
    if (!e) return res.status(404).json({ error: 'El proveedor no existe' });
    res.json(await A.listar(negocio, e.id));
  });
  r.post('/:id/articulos', exigirPermiso('proveedores.editar'), async (req, res) => {
    const e = await empresa(idValido(req.params.id));
    if (!e) return res.status(404).json({ error: 'El proveedor no existe' });
    const { error, status, datos } = await A.validar(negocio, req.body || {}, null);
    if (error) return res.status(status).json({ error });
    responder(res, await A.crear(negocio, req, e, datos, 'vivero'), 201);
  });
  r.put('/:id/articulos/:aid', exigirPermiso('proveedores.editar'), async (req, res) => {
    const e = await empresa(idValido(req.params.id)), aid = idValido(req.params.aid);
    const actual = e && aid && await A.uno(negocio, e.id, aid);
    if (!actual) return res.status(404).json({ error: 'El artículo no existe' });
    const { error, status, datos } = await A.validar(negocio, req.body || {}, actual);
    if (error) return res.status(status).json({ error });
    responder(res, await A.actualizar(negocio, req, e, aid, datos, 'vivero'));
  });
  r.get('/:id/articulos/:aid/precios', exigirPermiso('proveedores.ver'), async (req, res) => {
    const e = await empresa(idValido(req.params.id)), aid = idValido(req.params.aid);
    if (!e || !aid || !(await A.uno(negocio, e.id, aid))) return res.status(404).json({ error: 'El artículo no existe' });
    res.json(await A.precios(negocio, e.id, aid));
  });
  const fotoArt = quitar => async (req, res) => {
    const e = await empresa(idValido(req.params.id)), aid = idValido(req.params.aid);
    responder(res, e && aid ? await A.cambiarFoto(negocio, req, e, aid, quitar) : { status: 404, error: 'El artículo no existe' });
  };
  r.put('/:id/articulos/:aid/foto', exigirPermiso('proveedores.editar'), require('../logos').cuerpo, fotoArt(false));
  r.delete('/:id/articulos/:aid/foto', exigirPermiso('proveedores.editar'), fotoArt(true));

  // Historial de personas de la empresa (Titular y contactos; las anteriores quedan inactivas).
  // EN: Company people history (Titular and contacts; past ones stay inactive).
  r.get('/:id/contactos', exigirPermiso('proveedores.ver'), async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await negocio.get('SELECT 1 FROM "Proveedor" WHERE "PrvId" = $1', [id]))) return res.status(404).json({ error: 'El proveedor no existe' });
    res.json(await require('../companies').historial(negocio, id));
  });

  // Crear proveedor: nombre y categoría obligatorios; lo demás se completa después.
  // EN: Create supplier: name and category required; the rest can be filled in later.
  r.post('/', exigirPermiso('proveedores.crear'), async (req, res) => {
    const b = req.body || {};
    if (!('nombre' in b) || !('categorias' in b)) return res.status(400).json({ error: 'Indica al menos el nombre y una categoría del proveedor' });
    const { error, status, datos } = await U.validar(negocio, b, U.CAMPOS_EDITOR, null);
    if (error) return res.status(status || 400).json({ error });
    if (await negocio.get('SELECT 1 FROM "Proveedor" WHERE lower("PrvNom") = lower($1)', [datos.nombre]))
      return res.status(409).json({ error: 'Ya existe un proveedor con ese nombre' });
    const { categorias, ...simples } = datos;
    simples.categoria_id = categorias[0];   // La primera es la principal. | EN: The first one is the main one.
    // Solo columnas de la lista fija CAMPOS_EDITOR. | EN: Only columns from the fixed CAMPOS_EDITOR list.
    const cols = Object.keys(simples);
    const vals = cols.map(k => (simples[k] === '' ? null : simples[k]));
    const fila = await negocio.tx(async t => {
      const n = await t.get(`INSERT INTO "Proveedor"(${cols.map(U.C).join(', ')}, "PrvCrePor", "PrvActPor") VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}, $${cols.length + 1}) RETURNING "PrvId"`,
        [...vals, req.usuario.id]);
      await t.run('INSERT INTO "ProveedorCategoria"("PrvCatPrvId", "PrvCatCatId") SELECT $1, unnest($2::int[])', [n.id, categorias]);
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, 'proveedor_creado', 'proveedor', $2, $3)`, [req.usuario.id, n.id, JSON.stringify(datos)]);
      return t.get(`SELECT ${U.SELECT} ${U.FROM} WHERE p."PrvId" = $1`, [n.id]);
    });
    res.status(201).json(fila);
  });

  r.put('/:id', exigirPermiso('proveedores.editar'), async (req, res) => {
    const id = idValido(req.params.id);
    const actual = id && await negocio.get('SELECT "PrvId", "PrvCatId", "PrvTel", "PrvWha" FROM "Proveedor" WHERE "PrvId" = $1', [id]);
    if (!actual) return res.status(404).json({ error: 'El proveedor no existe' });
    const { error, status, datos } = await U.validar(negocio, req.body || {}, U.CAMPOS_EDITOR, actual);
    if (error) return res.status(status || 400).json({ error });
    if (!Object.keys(datos).length) return res.status(400).json({ error: 'No hay cambios para guardar' });
    res.json(await U.actualizar(negocio, req, id, datos));
  });

  // Desactivar (con motivo) o activar. Lo ÚNICO que cambia es que a un inactivo no se le hacen pedidos: sus cuentas
  // siguen entrando y su catálogo, sus productos y su historial quedan igual. Al proveedor no se le avisa; a quienes
  // editan proveedores, sí (campana). Nada se borra: la auditoría guarda cada cambio con su motivo.
  r.patch('/:id/activo', exigirPermiso('proveedores.desactivar'), async (req, res) => {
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
      if (b.activo) await t.run('UPDATE "Proveedor" SET "PrvAct" = true, "PrvInaEn" = NULL, "PrvInaPor" = NULL, "PrvInaMot" = NULL, "PrvActEn" = now(), "PrvActPor" = $1 WHERE "PrvId" = $2', [req.usuario.id, id]);
      else await t.run('UPDATE "Proveedor" SET "PrvAct" = false, "PrvInaEn" = now(), "PrvInaPor" = $1, "PrvInaMot" = $2, "PrvActEn" = now(), "PrvActPor" = $1 WHERE "PrvId" = $3', [req.usuario.id, motivo, id]);
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, $2, 'proveedor', $3, $4)`,
        [req.usuario.id, b.activo ? 'proveedor_activado' : 'proveedor_desactivado', id, JSON.stringify(b.activo ? { empresa: p.nombre, motivo_anterior: p.inactivo_motivo } : { empresa: p.nombre, motivo })]);
    });
    res.json(await negocio.get('SELECT "PrvId", "PrvNom", "PrvAct", "PrvInaEn", "PrvInaMot" FROM "Proveedor" WHERE "PrvId" = $1', [id]));
  });

  // Logo de la empresa proveedora (el navegador ya lo reduce).
  // EN: Supplier company logo (the browser already shrinks it).
  const logo = quitar => async (req, res) => {
    const id = idValido(req.params.id);
    const salida = id ? await U.cambiarLogo(negocio, req, id, quitar) : { status: 404, error: 'El proveedor no existe' };
    if (salida.error) return res.status(salida.status).json({ error: salida.error });
    res.json(salida.fila);
  };
  r.put('/:id/logo', exigirPermiso('proveedores.crear', 'proveedores.editar'), require('../logos').cuerpo, logo(false));
  r.delete('/:id/logo', exigirPermiso('proveedores.editar'), logo(true));
  return r;
};
