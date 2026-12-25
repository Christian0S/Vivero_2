// Catálogo propio de cada proveedor (lo que ofrece), aparte del Inventario de la empresa.
// Lo usan dos rutas: «Mis artículos» del proveedor (routes/my-catalog.js) y la ficha del proveedor
// (routes/suppliers.js).
// Reglas:
//   - la categoría es una de las de la empresa (activa); el proveedor solo usa las suyas (las demás las pide, ver
//     category-requests.js); si el vivero elige una que el proveedor aún no tenía, se le agrega;
//   - el precio es el precio por UNIDAD del proveedor, tal cual (sin IVA ni ganancia); cada cambio queda en el
//     historial;
//   - nada se borra: un artículo se desactiva («ya no lo ofrezco») y se puede volver a activar;
//   - sin foto propia se muestra la del producto del inventario que surte (imagen_respaldo) o, si no, la de su
//     categoría.
const logos = require('./logos');
const solicitudes = require('./category-requests');

const SELECT = `a."PrvArtId", a."PrvArtPrvId", a."PrvArtCatId", c."CatNom" AS categoria, a."PrvArtNom", a."PrvArtDes", a."PrvArtUniMedId", m."UniMedNom" AS unidad, a."PrvArtPreUni",
  a."PrvArtAct", a."PrvArtCreEn", a."PrvArtActEn", CASE WHEN a."PrvArtImaArc" IS NOT NULL THEN '/img/' || a."PrvArtImaArc" END AS imagen_url,
  COALESCE((SELECT '/api/archivos/' || f."ProFotMinId" FROM "Abastecimiento" b JOIN "ProductoFoto" f ON f."ProFotProId" = b."AbaProId" AND f."ProFotPri" AND f."ProFotEliEn" IS NULL
    WHERE b."AbaPrvArtId" = a."PrvArtId" AND b."AbaAct" ORDER BY b."AbaProId" LIMIT 1), '/api/catalogo/categorias/' || a."PrvArtCatId" || '/imagen') AS imagen_respaldo,
  (SELECT count(*)::int FROM "ProveedorArticuloPrecio" h WHERE h."PrvArtPrePrvArtId" = a."PrvArtId") - 1 AS cambios_precio`;
const FROM = 'FROM "ProveedorArticulo" a JOIN "Categoria" c ON c."CatId" = a."PrvArtCatId" JOIN "UnidadMedida" m ON m."UniMedId" = a."PrvArtUniMedId"';
const CAMPOS = ['nombre', 'categoria_id', 'descripcion', 'unidad_id', 'precio', 'activo'];
const COL = { nombre: 'PrvArtNom', categoria_id: 'PrvArtCatId', descripcion: 'PrvArtDes', unidad_id: 'PrvArtUniMedId', precio: 'PrvArtPreUni', activo: 'PrvArtAct' };
const PRECIO_MAX = 9999999999.99;

const listar = (negocio, proveedorId) => negocio.all(`SELECT ${SELECT} ${FROM} WHERE a."PrvArtPrvId" = $1 ORDER BY a."PrvArtAct" DESC, lower(a."PrvArtNom")`, [proveedorId]);
const uno = (q, proveedorId, id) => q.get(`SELECT ${SELECT} ${FROM} WHERE a."PrvArtPrvId" = $1 AND a."PrvArtId" = $2`, [proveedorId, id]);

// Unidades de venta (pantalla Unidades de medida): [{ id, nombre, abreviatura }], en el orden en que se crearon.
// EN: Sales units (Units of measure screen): [{ id, nombre, abreviatura }], in creation order.
const unidades = negocio => negocio.all('SELECT "UniMedId", "UniMedNom", "UniMedAbr" FROM "UnidadMedida" ORDER BY "UniMedId"');

// Devuelve { error, status } o { datos } con SOLO los campos recibidos; actual: el artículo editado o null.
// EN: Returns { error, status } or { datos } with ONLY the given fields; actual: edited item or null.
async function validar(negocio, b, actual) {
  const falla = (error, status = 400) => ({ error, status });
  const extra = Object.keys(b).filter(k => !CAMPOS.includes(k));
  if (extra.length) return falla(`No puedes cambiar: ${extra.join(', ')}`);
  if (!actual) for (const k of ['nombre', 'categoria_id', 'unidad_id', 'precio']) if (!(k in b)) return falla('Indica el nombre, la categoría, la unidad y el precio');
  const d = {};
  if ('nombre' in b) {
    const n = typeof b.nombre === 'string' ? b.nombre.trim().replace(/\s+/g, ' ') : '';
    if (n.length < 2 || n.length > 120) return falla('El nombre lleva entre 2 y 120 caracteres');
    d.nombre = n;
  }
  if ('descripcion' in b) {
    const t = b.descripcion == null ? '' : typeof b.descripcion === 'string' ? b.descripcion.trim() : null;
    if (t === null || t.length > 500) return falla('La descripción admite hasta 500 caracteres');
    d.descripcion = t || null;
  }
  if ('categoria_id' in b) {
    const id = b.categoria_id;
    const c = Number.isInteger(id) && id > 0 && await negocio.get('SELECT "CatId", "CatNom", "CatAct" FROM "Categoria" WHERE "CatId" = $1', [id]);
    if (!c) return falla('Elige una categoría de la lista');
    if (!c.activo && actual?.categoria_id !== c.id) return falla(`La categoría ${c.nombre} está inactiva`);
    d.categoria_id = c.id;
  }
  if ('unidad_id' in b) {
    const id = b.unidad_id;
    const u = Number.isInteger(id) && id > 0 && await negocio.get('SELECT "UniMedId" FROM "UnidadMedida" WHERE "UniMedId" = $1', [id]);
    if (!u) return falla('Elige una unidad de la lista');
    d.unidad_id = u.id;
  }
  if ('precio' in b) {
    const p = typeof b.precio === 'number' ? b.precio : NaN;
    if (Number.isFinite(p) && p > PRECIO_MAX) return falla('El precio por unidad no puede pasar de $9.999.999.999,99');
    if (!Number.isFinite(p) || p <= 0 || Math.round(p * 100) !== p * 100) return falla('El precio por unidad debe ser un número mayor que cero (hasta 2 decimales)');
    d.precio = p;
  }
  if ('activo' in b) {
    if (typeof b.activo !== 'boolean') return falla('Indica si el artículo está activo');
    d.activo = b.activo;
  }
  return { datos: d };
}

const auditar = (t, req, proveedorId, accion, detalle) => t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, $2, 'proveedor', $3, $4)`,
  [req.usuario.id, accion, proveedorId, JSON.stringify(detalle)]);
// La categoría pasa a ser de la empresa si aún no lo era (devuelve true si se agregó).
// EN: The category is added to the company if missing (returns true if added).
const agregarCategoria = async (t, req, proveedorId, categoriaId) => {
  const nueva = !!(await t.get('INSERT INTO "ProveedorCategoria"("PrvCatPrvId", "PrvCatCatId") VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING "PrvCatCatId"', [proveedorId, categoriaId]));
  if (nueva) await solicitudes.cerrarResueltas(t, req.usuario.id);
  return nueva;
};
const repetido = e => e.code === '23505' ? { status: 409, error: 'Ya hay un artículo con ese nombre en este catálogo' } : null;

// Crea el artículo dentro de una transacción ya abierta (la usa también el Inventario).
// por: 'proveedor' (desde «Mis artículos»), 'vivero' (desde la ficha del proveedor) o 'inventario' (al guardar un
// producto).
// EN: Creates the item inside an open transaction (also used by Inventory). por: who created it.
async function crearEn(t, req, empresa, datos, por) {
  const n = await t.get(`INSERT INTO "ProveedorArticulo"("PrvArtPrvId", "PrvArtCatId", "PrvArtNom", "PrvArtDes", "PrvArtUniMedId", "PrvArtPreUni", "PrvArtCrePor", "PrvArtActPor")
    VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING "PrvArtId"`, [empresa.id, datos.categoria_id, datos.nombre, datos.descripcion ?? null, datos.unidad_id, datos.precio, req.usuario.id]);
  await t.run('INSERT INTO "ProveedorArticuloPrecio"("PrvArtPrePrvArtId", "PrvArtPreAnt", "PrvArtPreNue", "PrvArtPreCueId") VALUES ($1, NULL, $2, $3)', [n.id, datos.precio, req.usuario.id]);
  const categoriaNueva = await agregarCategoria(t, req, empresa.id, datos.categoria_id);
  const fila = await uno(t, empresa.id, n.id);
  await auditar(t, req, empresa.id, 'articulo_creado', { articulo: n.id, nombre: fila.nombre, empresa: empresa.nombre, precio: fila.precio, unidad: fila.unidad, categoria: fila.categoria, categoriaNueva, por });
  return { fila: { ...fila, categoria_nueva: categoriaNueva } };
}
async function crear(negocio, req, empresa, datos, por) {
  try { return await negocio.tx(t => crearEn(t, req, empresa, datos, por)); } catch (e) { const r = repetido(e); if (r) return r; throw e; }
}

// Nombre que aún no está en el catálogo del proveedor: «base», «base (2)», «base (3)»… (hasta 120 caracteres).
// EN: A name not yet in the supplier's catalog: «base», «base (2)», «base (3)»… (up to 120 characters).
async function nombreLibre(t, proveedorId, base) {
  const raiz = base.trim().replace(/\s+/g, ' ').slice(0, 114).trim();
  const usados = new Set((await t.all('SELECT lower(btrim("PrvArtNom")) AS n FROM "ProveedorArticulo" WHERE "PrvArtPrvId" = $1', [proveedorId])).map(x => x.n));
  for (let k = 1; ; k++) { const n = k === 1 ? raiz : `${raiz} (${k})`; if (!usados.has(n.toLowerCase())) return n; }
}
// La unidad por defecto de un artículo nuevo: «Unidad» (o la primera, si la renombraron).
// EN: Default unit for a new item: «Unidad» (or the first one, if renamed).
const unidadPorDefecto = async t => (await t.get(`SELECT "UniMedId" FROM "UnidadMedida" ORDER BY lower(btrim("UniMedNom")) = 'unidad' DESC, "UniMedId" LIMIT 1`)).id;

async function actualizar(negocio, req, empresa, id, datos, por) {
  try {
    return await negocio.tx(async t => {
      const antes = await t.get(`SELECT ${SELECT} ${FROM} WHERE a."PrvArtPrvId" = $1 AND a."PrvArtId" = $2 FOR UPDATE OF a`, [empresa.id, id]);
      if (!antes) return { status: 404, error: 'El artículo no existe' };
      const cambios = Object.fromEntries(Object.entries(datos).filter(([k, v]) => antes[k] !== v));
      if (!Object.keys(cambios).length) return { fila: antes };
      const cols = Object.keys(cambios);
      await t.run(`UPDATE "ProveedorArticulo" SET ${cols.map((k, i) => `"${COL[k]}" = $${i + 3}`).join(', ')}, "PrvArtActEn" = now(), "PrvArtActPor" = $${cols.length + 3}
        WHERE "PrvArtPrvId" = $1 AND "PrvArtId" = $2`, [empresa.id, id, ...cols.map(k => cambios[k]), req.usuario.id]);
      if ('precio' in cambios) await t.run('INSERT INTO "ProveedorArticuloPrecio"("PrvArtPrePrvArtId", "PrvArtPreAnt", "PrvArtPreNue", "PrvArtPreCueId") VALUES ($1, $2, $3, $4)', [id, antes.precio, cambios.precio, req.usuario.id]);
      const categoriaNueva = 'categoria_id' in cambios && await agregarCategoria(t, req, empresa.id, cambios.categoria_id);
      const fila = await uno(t, empresa.id, id);
      const detalle = Object.fromEntries(cols.map(k => [k, [antes[k], fila[k]]]));
      if (detalle.categoria_id) detalle.categoria = [antes.categoria, fila.categoria];
      if (detalle.unidad_id) detalle.unidad = [antes.unidad, fila.unidad];
      await auditar(t, req, empresa.id, 'articulo_modificado', { articulo: id, nombre: fila.nombre, empresa: empresa.nombre, cambios: detalle, categoriaNueva, por });
      return { fila: { ...fila, categoria_nueva: categoriaNueva } };
    });
  } catch (e) { const r = repetido(e); if (r) return r; throw e; }
}

const precios = (negocio, proveedorId, id) => negocio.all(`SELECT h."PrvArtPreId", h."PrvArtPreAnt", h."PrvArtPreNue", h."PrvArtPreCreEn",
    trim(coalesce(f."PerNom", '') || ' ' || coalesce(f."PerApe", '')) AS quien
  FROM "ProveedorArticuloPrecio" h JOIN "ProveedorArticulo" a ON a."PrvArtId" = h."PrvArtPrePrvArtId"
  LEFT JOIN "Perfil" f ON f."PerCueId" = h."PrvArtPreCueId"
  WHERE a."PrvArtPrvId" = $1 AND a."PrvArtId" = $2 ORDER BY h."PrvArtPreId" DESC`, [proveedorId, id]);

// Foto del artículo: como el logo del proveedor (public/img/articulos/subidas/…).
// EN: Item photo: same as the supplier logo (public/img/articulos/subidas/…).
async function cambiarFoto(negocio, req, empresa, id, quitar) {
  const a = await uno(negocio, empresa.id, id);
  if (!a) return { status: 404, error: 'El artículo no existe' };
  const destino = logos.articulo(a.id, a.nombre);
  if (quitar) { if (!(await logos.quitar(negocio, req, destino)).quitado) return { fila: a }; }
  else { const salida = await logos.guardar(negocio, req, destino); if (salida.error) return salida; }
  // Cada cambio de foto queda en la auditoría. | EN: Every photo change is audited.
  await auditar(negocio, req, empresa.id, 'articulo_foto', { articulo: a.id, nombre: a.nombre, empresa: empresa.nombre, foto: quitar ? 'quitada' : 'nueva',
    por: req.usuario.externo ? 'proveedor' : 'vivero' });
  return { fila: await uno(negocio, empresa.id, id) };
}

module.exports = { listar, uno, unidades, validar, crear, crearEn, nombreLibre, unidadPorDefecto, actualizar, precios, cambiarFoto };
