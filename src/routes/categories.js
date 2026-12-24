// Categorías y sus características.
// Ver la lista: quien ve el inventario, los proveedores o la pantalla de categorías. Un permiso por acción:
// categorias.ver (pantalla, también las desactivadas), .crear, .editar (con imagen y características) y .desactivar.
// No se borra nada: categorías y características se desactivan (los productos las referencian).
const express = require('express');
const { exigirSesion, exigirPermiso, exigirEditarODesactivar, tiene } = require('../../shared/auth');
const V = require('../../shared/validation');
const { col } = require('../../shared/columns');
const logos = require('../logos');

const TIPOS = ['texto', 'numero', 'opciones', 'si_no'];
const fallo = (status, message) => Object.assign(new Error(message), { servicio: true, status });
const idValido = s => (/^[1-9][0-9]{0,9}$/.test(s) && Number(s) <= 2147483647 ? Number(s) : null);

// Valida una característica; devuelve { error } o { datos } con solo los campos recibidos.
// EN: Validates a feature; returns { error } or { datos } with only the given fields.
function validarCaracteristica(b, actual) {
  const permitidos = ['nombre', 'tipo', 'unidad_id', 'opciones', 'orden', 'publico', 'activo'];
  const extra = Object.keys(b).filter(k => !permitidos.includes(k));
  if (extra.length) return { error: `Campo no permitido: ${extra.join(', ')}` };
  const d = {};
  if ('nombre' in b || !actual) { d.nombre = V.texto(b.nombre, 2, 60); if (!d.nombre) return { error: 'El nombre debe tener entre 2 y 60 caracteres' }; }
  const tipo = 'tipo' in b ? b.tipo : actual?.tipo;
  if (!TIPOS.includes(tipo)) return { error: 'Elige un tipo válido: texto, número, lista de opciones o sí/no' };
  if ('tipo' in b) d.tipo = tipo;
  // La unidad es una de la tabla Unidades de medida (por id) o ninguna; que exista lo revisa unidadExiste.
  // EN: The unit is one from the Units of measure table (by id) or none; unidadExiste checks it exists.
  if ('unidad_id' in b) { if (b.unidad_id !== null && !(Number.isInteger(b.unidad_id) && b.unidad_id > 0 && b.unidad_id <= 2147483647)) return { error: 'Elige una unidad de la lista' }; d.unidad_id = b.unidad_id; }
  if (tipo === 'opciones') {
    if ('opciones' in b || !actual?.opciones) {
      if (!Array.isArray(b.opciones)) return { error: 'Escribe las opciones de la lista' };
      const opciones = [...new Set(b.opciones.map(o => (typeof o === 'string' ? o.trim() : '')).filter(Boolean))];
      if (opciones.length < 2 || opciones.length > 20 || opciones.some(o => o.length > 60)) return { error: 'La lista necesita entre 2 y 20 opciones, de hasta 60 caracteres cada una' };
      d.opciones = opciones;
    }
  } else if ('tipo' in b || 'opciones' in b) d.opciones = null;
  if ('orden' in b) { if (!Number.isInteger(b.orden) || b.orden < 0 || b.orden > 999) return { error: 'El orden debe ser un número entre 0 y 999' }; d.orden = b.orden; }
  for (const k of ['publico', 'activo']) if (k in b) { if (typeof b[k] !== 'boolean') return { error: `Indica sí o no en «${k}»` }; d[k] = b[k]; }
  return { datos: d };
}

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion());
  const crear = exigirPermiso('categorias.crear'), editar = exigirPermiso('categorias.editar');
  const auditar = (t, req, accion, id, detalle) => t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1,$2,'categoria',$3,$4)`, [req.usuario.id, accion, id, JSON.stringify(detalle)]);
  const listar = async todas => {
    const cats = await negocio.all(`SELECT c."CatId", c."CatNom", c."CatDes", c."CatImaArc", c."CatAct",
        (SELECT count(*)::int FROM "Producto" p WHERE p."ProCatId" = c."CatId" AND p."ProAct") AS productos,
        (SELECT count(*)::int FROM "ProveedorCategoria" pc JOIN "Proveedor" v ON v."PrvId" = pc."PrvCatPrvId" WHERE pc."PrvCatCatId" = c."CatId" AND v."PrvAct") AS proveedores
      FROM "Categoria" c ${todas ? '' : 'WHERE c."CatAct"'} ORDER BY c."CatNom"`);
    const cars = await negocio.all(`SELECT k."CarId", k."CarCatId", k."CarNom", k."CarTip", k."CarUniMedId", m."UniMedAbr" AS unidad, k."CarOpc", k."CarOrd", k."CarPub", k."CarAct",
        (SELECT count(*)::int FROM "ProductoCaracteristica" pc WHERE pc."ProCarCarId" = k."CarId") AS usos
      FROM "Caracteristica" k LEFT JOIN "UnidadMedida" m ON m."UniMedId" = k."CarUniMedId" ${todas ? '' : 'WHERE k."CarAct"'} ORDER BY k."CarOrd", k."CarNom"`);
    // imagen_url = la que se ve (subida → instalación → genérica; «v» cambia al subir otra); imagen_base = sin la
    // subida; imagen_propia: si tiene una subida (se puede quitar).
    return cats.map(({ imagen_archivo, ...c }) => ({ ...c, imagen_url: `${logos.urlCategoria(c.id)}?v=${logos.version(imagen_archivo)}`,
      imagen_base: `${logos.urlCategoria(c.id)}?base=1`, imagen_propia: !!imagen_archivo, caracteristicas: cars.filter(k => k.categoria_id === c.id) }));
  };

  // Lista: quien ve la pantalla de categorías ve también las inactivas (?todas=1).
  // EN: List: category-screen viewers also see inactive ones (?todas=1).
  r.get('/', exigirPermiso('inventario.ver', 'proveedores.ver', 'categorias.ver'), async (req, res) =>
    res.json(await listar(req.query.todas === '1' && tiene(req.usuario, 'categorias.ver'))));

  const validarCategoria = (b, nueva) => {
    const extra = Object.keys(b).filter(k => !['nombre', 'descripcion', 'activo'].includes(k));
    if (extra.length) return { error: `Campo no permitido: ${extra.join(', ')}` };
    const d = {};
    if ('nombre' in b || nueva) { d.nombre = V.texto(b.nombre, 2, 40); if (!d.nombre) return { error: 'El nombre debe tener entre 2 y 40 caracteres' }; }
    if ('descripcion' in b) { const t = V.opcional(b.descripcion, 300); if (t === null) return { error: 'La descripción admite hasta 300 caracteres' }; d.descripcion = t || null; }
    if ('activo' in b) { if (typeof b.activo !== 'boolean') return { error: 'Indica si la categoría queda activa' }; d.activo = b.activo; }
    return { datos: d };
  };
  const nombreLibre = async (nombre, salvo) => !(await negocio.get('SELECT 1 FROM "Categoria" WHERE lower("CatNom") = lower($1) AND "CatId" IS DISTINCT FROM $2', [nombre, salvo]));

  r.post('/', crear, async (req, res) => {
    const { error, datos } = validarCategoria(req.body || {}, true);
    if (error) return res.status(400).json({ error });
    if (!(await nombreLibre(datos.nombre, null))) return res.status(409).json({ error: 'Ya existe una categoría con ese nombre' });
    const id = await negocio.tx(async t => {
      const c = await t.get('INSERT INTO "Categoria"("CatNom", "CatDes", "CatActPor") VALUES ($1, $2, $3) RETURNING "CatId"', [datos.nombre, datos.descripcion ?? null, req.usuario.id]);
      await auditar(t, req, 'categoria_creada', c.id, datos);
      return c.id;
    });
    res.status(201).json((await listar(true)).find(c => c.id === id));
  });

  r.put('/:id', exigirEditarODesactivar('categorias.editar', 'categorias.desactivar'), async (req, res) => {
    const id = idValido(req.params.id);
    const antes = id && await negocio.get('SELECT * FROM "Categoria" WHERE "CatId" = $1', [id]);
    if (!antes) return res.status(404).json({ error: 'La categoría no existe' });
    const { error, datos } = validarCategoria(req.body || {}, false);
    if (error) return res.status(400).json({ error });
    if (datos.nombre && !(await nombreLibre(datos.nombre, id))) return res.status(409).json({ error: 'Ya existe una categoría con ese nombre' });
    // Desactivar dejaría productos o proveedores en una categoría que no se puede elegir.
    // EN: Deactivating would leave products or suppliers in an unselectable category.
    if (datos.activo === false && antes.activo) {
      const { p, v } = await negocio.get('SELECT (SELECT count(*)::int FROM "Producto" WHERE "ProCatId" = $1 AND "ProAct") p, (SELECT count(*)::int FROM "ProveedorCategoria" pc JOIN "Proveedor" v ON v."PrvId" = pc."PrvCatPrvId" WHERE pc."PrvCatCatId" = $1 AND v."PrvAct") v', [id]);
      if (p || v) return res.status(409).json({ error: `No se puede desactivar: tiene ${[p && `${p} ${p === 1 ? 'producto activo' : 'productos activos'}`, v && `${v} ${v === 1 ? 'proveedor activo' : 'proveedores activos'}`].filter(Boolean).join(' y ')}. Desactívalos o cámbialos de categoría primero.` });
    }
    const cambios = {};
    for (const [k, v] of Object.entries(datos)) if (String(antes[k] ?? '') !== String(v ?? '')) cambios[k] = [antes[k], v];
    if (Object.keys(cambios).length) {
      await negocio.tx(async t => {
        // Columnas de la lista fija de validarCategoria. | EN: Columns from validarCategoria's fixed list.
        const pares = Object.keys(cambios);
        await t.run(`UPDATE "Categoria" SET ${pares.map((c, i) => `${col('negocio', 'categoria', c)} = $${i + 1}`).join(', ')}, "CatActEn" = now(), "CatActPor" = $${pares.length + 1} WHERE "CatId" = $${pares.length + 2}`,
          [...pares.map(c => datos[c]), req.usuario.id, id]);
        await auditar(t, req, 'categoria_modificada', id, cambios);
      });
    }
    res.json((await listar(true)).find(c => c.id === id));
  });

  // Imagen de la categoría (el navegador ya la reduce); quitarla vuelve a la de instalación o genérica.
  // EN: Category image (the browser already shrinks it); removing it falls back to installed or generic.
  const imagen = quitar => async (req, res) => {
    const id = idValido(req.params.id);
    const c = id && await negocio.get('SELECT "CatId", "CatNom" FROM "Categoria" WHERE "CatId" = $1', [id]);
    if (!c) return res.status(404).json({ error: 'La categoría no existe' });
    const destino = logos.categoria(id, c.nombre);
    let detalle = '(la de instalación)';
    if (quitar) await logos.quitar(negocio, req, destino);
    else { const salida = await logos.guardar(negocio, req, destino); if (salida.error) return res.status(salida.status).json({ error: salida.error }); detalle = salida.id; }
    await negocio.tx(t => auditar(t, req, 'categoria_imagen', id, detalle));
    res.json((await listar(true)).find(x => x.id === id));
  };
  r.put('/:id/imagen', editar, logos.cuerpo, imagen(false));
  r.delete('/:id/imagen', editar, imagen(true));

  // Unidades para el formulario de características (sin pedir el permiso de la pantalla Unidades).
  // EN: Units for the feature form (without the Units screen permission).
  r.get('/unidades', exigirPermiso('categorias.crear', 'categorias.editar'), async (req, res) =>
    res.json(await negocio.all('SELECT "UniMedId", "UniMedNom", "UniMedAbr" FROM "UnidadMedida" ORDER BY "UniMedNom"')));
  const unidadExiste = async datos => datos.unidad_id == null || !!(await negocio.get('SELECT 1 FROM "UnidadMedida" WHERE "UniMedId" = $1', [datos.unidad_id]));

  r.post('/:id/caracteristicas', editar, async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await negocio.get('SELECT 1 FROM "Categoria" WHERE "CatId" = $1', [id]))) return res.status(404).json({ error: 'La categoría no existe' });
    const { error, datos } = validarCaracteristica(req.body || {}, null);
    if (error) return res.status(400).json({ error });
    if (!(await unidadExiste(datos))) return res.status(400).json({ error: 'Elige una unidad de la lista' });
    if (await negocio.get('SELECT 1 FROM "Caracteristica" WHERE "CarCatId" = $1 AND lower("CarNom") = lower($2)', [id, datos.nombre]))
      return res.status(409).json({ error: 'Esta categoría ya tiene una característica con ese nombre' });
    await negocio.tx(async t => {
      const orden = datos.orden ?? (await t.get('SELECT coalesce(max("CarOrd"), 0) + 1 AS o FROM "Caracteristica" WHERE "CarCatId" = $1', [id])).o;
      const k = await t.get(`INSERT INTO "Caracteristica"("CarCatId", "CarNom", "CarTip", "CarUniMedId", "CarOpc", "CarOrd", "CarPub") VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING "CarId"`,
        [id, datos.nombre, datos.tipo, datos.unidad_id ?? null, datos.opciones ?? null, orden, datos.publico ?? true]);
      await auditar(t, req, 'caracteristica_creada', id, { caracteristica: k.id, ...datos });
    });
    res.status(201).json((await listar(true)).find(c => c.id === id));
  });

  r.put('/caracteristicas/:cid', editar, async (req, res) => {
    const cid = idValido(req.params.cid);
    const antes = cid && await negocio.get('SELECT * FROM "Caracteristica" WHERE "CarId" = $1', [cid]);
    if (!antes) return res.status(404).json({ error: 'La característica no existe' });
    const { error, datos } = validarCaracteristica(req.body || {}, antes);
    if (error) return res.status(400).json({ error });
    if (!(await unidadExiste(datos))) return res.status(400).json({ error: 'Elige una unidad de la lista' });
    const usos = (await negocio.get('SELECT count(*)::int n FROM "ProductoCaracteristica" WHERE "ProCarCarId" = $1', [cid])).n;
    if (datos.tipo && datos.tipo !== antes.tipo && usos) return res.status(409).json({ error: `No se puede cambiar el tipo: ${usos === 1 ? '1 producto ya tiene' : `${usos} productos ya tienen`} un valor. Crea otra característica.` });
    // No se puede quitar una opción que algún producto usa. | EN: An option in use by a product cannot be removed.
    if (datos.opciones && antes.tipo === 'opciones' && usos) {
      const usadas = (await negocio.all('SELECT DISTINCT "ProCarVal" FROM "ProductoCaracteristica" WHERE "ProCarCarId" = $1', [cid])).map(x => x.valor);
      const faltan = usadas.filter(u => !datos.opciones.includes(u));
      if (faltan.length) return res.status(409).json({ error: `Hay productos con la opción «${faltan.join('», «')}»: cámbialos antes de quitarla` });
    }
    if (datos.nombre && await negocio.get('SELECT 1 FROM "Caracteristica" WHERE "CarCatId" = $1 AND lower("CarNom") = lower($2) AND "CarId" <> $3', [antes.categoria_id, datos.nombre, cid]))
      return res.status(409).json({ error: 'Esta categoría ya tiene una característica con ese nombre' });
    // Columnas de la lista fija de validarCaracteristica. | EN: Columns from validarCaracteristica's fixed list.
    const pares = Object.keys(datos);
    if (pares.length) {
      await negocio.tx(async t => {
        await t.run(`UPDATE "Caracteristica" SET ${pares.map((c, i) => `${col('negocio', 'caracteristica', c)} = $${i + 1}`).join(', ')} WHERE "CarId" = $${pares.length + 1}`, [...pares.map(c => datos[c]), cid]);
        await auditar(t, req, 'caracteristica_modificada', antes.categoria_id, { caracteristica: cid, ...datos });
      });
    }
    res.json((await listar(true)).find(c => c.id === antes.categoria_id));
  });
  return r;
};
