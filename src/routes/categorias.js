// Categorías y sus características (Fase 4C).
// Ver: quien ve el inventario o los proveedores. Crear y editar: categorias.admin (gerente y administrador).
// No se borra nada: categorías y características se desactivan (los productos las referencian).
const express = require('express');
const { requireAuth, requirePermiso } = require('../../compartido/auth');
const V = require('../../compartido/validaciones');

const TIPOS = ['texto', 'numero', 'opciones', 'si_no'];
const fallo = (status, message) => Object.assign(new Error(message), { servicio: true, status });
const idValido = s => (/^[1-9][0-9]{0,9}$/.test(s) && Number(s) <= 2147483647 ? Number(s) : null);

// Valida una característica. Devuelve { error } o { datos } con solo los campos recibidos.
function validarCaracteristica(b, actual) {
  const permitidos = ['nombre', 'tipo', 'unidad', 'opciones', 'orden', 'publico', 'activo'];
  const extra = Object.keys(b).filter(k => !permitidos.includes(k));
  if (extra.length) return { error: `Campo no permitido: ${extra.join(', ')}` };
  const d = {};
  if ('nombre' in b || !actual) { d.nombre = V.texto(b.nombre, 2, 60); if (!d.nombre) return { error: 'El nombre debe tener entre 2 y 60 caracteres' }; }
  const tipo = 'tipo' in b ? b.tipo : actual?.tipo;
  if (!TIPOS.includes(tipo)) return { error: 'Elige un tipo válido: texto, número, lista de opciones o sí/no' };
  if ('tipo' in b) d.tipo = tipo;
  if ('unidad' in b) { const u = V.opcional(b.unidad, 12); if (u === null) return { error: 'La unidad admite hasta 12 caracteres (ej. cm, kg)' }; d.unidad = u || null; }
  if (tipo === 'opciones') {
    if ('opciones' in b || !actual?.opciones) {
      if (!Array.isArray(b.opciones)) return { error: 'Escribe las opciones de la lista' };
      const ops = [...new Set(b.opciones.map(o => (typeof o === 'string' ? o.trim() : '')).filter(Boolean))];
      if (ops.length < 2 || ops.length > 20 || ops.some(o => o.length > 60)) return { error: 'La lista necesita entre 2 y 20 opciones, de hasta 60 caracteres cada una' };
      d.opciones = ops;
    }
  } else if ('tipo' in b || 'opciones' in b) d.opciones = null;
  if ('orden' in b) { if (!Number.isInteger(b.orden) || b.orden < 0 || b.orden > 999) return { error: 'El orden debe ser un número entre 0 y 999' }; d.orden = b.orden; }
  for (const k of ['publico', 'activo']) if (k in b) { if (typeof b[k] !== 'boolean') return { error: `Indica sí o no en «${k}»` }; d[k] = b[k]; }
  return { datos: d };
}

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(requireAuth());
  const admin = requirePermiso('categorias.admin');
  const auditar = (t, req, accion, id, detalle) => t.run("INSERT INTO auditoria(usuario_id, accion, entidad, entidad_id, detalle) VALUES ($1,$2,'categoria',$3,$4)", [req.user.id, accion, id, JSON.stringify(detalle)]);
  const listar = async todas => {
    const cats = await negocio.all(`SELECT c.id, c.nombre, c.descripcion, c.imagen_url, c.activo,
        (SELECT count(*)::int FROM producto p WHERE p.categoria_id = c.id AND p.activo) AS productos,
        (SELECT count(*)::int FROM proveedor v WHERE v.categoria_id = c.id AND v.activo) AS proveedores
      FROM categoria c ${todas ? '' : 'WHERE c.activo'} ORDER BY c.nombre`);
    const cars = await negocio.all(`SELECT id, categoria_id, nombre, tipo, unidad, opciones, orden, publico, activo,
        (SELECT count(*)::int FROM producto_caracteristica pc WHERE pc.caracteristica_id = k.id) AS usos
      FROM caracteristica k ${todas ? '' : 'WHERE k.activo'} ORDER BY orden, nombre`);
    return cats.map(c => ({ ...c, caracteristicas: cars.filter(k => k.categoria_id === c.id) }));
  };

  // Lista: quien edita categorías ve también las inactivas (?todas=1)
  r.get('/', requirePermiso('inventario.ver', 'proveedores.ver', 'categorias.admin'), async (req, res) =>
    res.json(await listar(req.query.todas === '1' && req.user.permisos.includes('categorias.admin'))));

  const validarCategoria = (b, nueva) => {
    const extra = Object.keys(b).filter(k => !['nombre', 'descripcion', 'activo'].includes(k));
    if (extra.length) return { error: `Campo no permitido: ${extra.join(', ')}` };
    const d = {};
    if ('nombre' in b || nueva) { d.nombre = V.texto(b.nombre, 2, 40); if (!d.nombre) return { error: 'El nombre debe tener entre 2 y 40 caracteres' }; }
    if ('descripcion' in b) { const t = V.opcional(b.descripcion, 300); if (t === null) return { error: 'La descripción admite hasta 300 caracteres' }; d.descripcion = t || null; }
    if ('activo' in b) { if (typeof b.activo !== 'boolean') return { error: 'Indica si la categoría queda activa' }; d.activo = b.activo; }
    return { datos: d };
  };
  const nombreLibre = async (nombre, salvo) => !(await negocio.get('SELECT 1 FROM categoria WHERE lower(nombre) = lower($1) AND id IS DISTINCT FROM $2', [nombre, salvo]));

  r.post('/', admin, async (req, res) => {
    const { error, datos } = validarCategoria(req.body || {}, true);
    if (error) return res.status(400).json({ error });
    if (!(await nombreLibre(datos.nombre, null))) return res.status(409).json({ error: 'Ya existe una categoría con ese nombre' });
    const id = await negocio.tx(async t => {
      const c = await t.get('INSERT INTO categoria(nombre, descripcion, actualizado_por) VALUES ($1, $2, $3) RETURNING id', [datos.nombre, datos.descripcion ?? null, req.user.id]);
      await auditar(t, req, 'categoria_creada', c.id, datos);
      return c.id;
    });
    res.status(201).json((await listar(true)).find(c => c.id === id));
  });

  r.put('/:id', admin, async (req, res) => {
    const id = idValido(req.params.id);
    const antes = id && await negocio.get('SELECT * FROM categoria WHERE id = $1', [id]);
    if (!antes) return res.status(404).json({ error: 'La categoría no existe' });
    const { error, datos } = validarCategoria(req.body || {}, false);
    if (error) return res.status(400).json({ error });
    if (datos.nombre && !(await nombreLibre(datos.nombre, id))) return res.status(409).json({ error: 'Ya existe una categoría con ese nombre' });
    if (datos.activo === false && antes.activo) {   // desactivar dejaría productos o proveedores en una categoría que no se puede elegir
      const { p, v } = await negocio.get('SELECT (SELECT count(*)::int FROM producto WHERE categoria_id = $1 AND activo) p, (SELECT count(*)::int FROM proveedor WHERE categoria_id = $1 AND activo) v', [id]);
      if (p || v) return res.status(409).json({ error: `No se puede desactivar: tiene ${p} producto(s) y ${v} proveedor(es) activos. Desactívalos o cámbialos de categoría primero.` });
    }
    const cambios = {};
    for (const [k, v] of Object.entries(datos)) if (String(antes[k] ?? '') !== String(v ?? '')) cambios[k] = [antes[k], v];
    if (Object.keys(cambios).length) {
      await negocio.tx(async t => {
        const pares = Object.keys(cambios);   // columnas de la lista fija de validarCategoria
        await t.run(`UPDATE categoria SET ${pares.map((c, i) => `${c} = $${i + 1}`).join(', ')}, actualizado_en = now(), actualizado_por = $${pares.length + 1} WHERE id = $${pares.length + 2}`,
          [...pares.map(c => datos[c]), req.user.id, id]);
        await auditar(t, req, 'categoria_modificada', id, cambios);
      });
    }
    res.json((await listar(true)).find(c => c.id === id));
  });

  r.post('/:id/caracteristicas', admin, async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await negocio.get('SELECT 1 FROM categoria WHERE id = $1', [id]))) return res.status(404).json({ error: 'La categoría no existe' });
    const { error, datos } = validarCaracteristica(req.body || {}, null);
    if (error) return res.status(400).json({ error });
    if (await negocio.get('SELECT 1 FROM caracteristica WHERE categoria_id = $1 AND lower(nombre) = lower($2)', [id, datos.nombre]))
      return res.status(409).json({ error: 'Esta categoría ya tiene una característica con ese nombre' });
    await negocio.tx(async t => {
      const orden = datos.orden ?? (await t.get('SELECT coalesce(max(orden), 0) + 1 AS o FROM caracteristica WHERE categoria_id = $1', [id])).o;
      const k = await t.get(`INSERT INTO caracteristica(categoria_id, nombre, tipo, unidad, opciones, orden, publico) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [id, datos.nombre, datos.tipo, datos.unidad ?? null, datos.opciones ?? null, orden, datos.publico ?? true]);
      await auditar(t, req, 'caracteristica_creada', id, { caracteristica: k.id, ...datos });
    });
    res.status(201).json((await listar(true)).find(c => c.id === id));
  });

  r.put('/caracteristicas/:cid', admin, async (req, res) => {
    const cid = idValido(req.params.cid);
    const antes = cid && await negocio.get('SELECT * FROM caracteristica WHERE id = $1', [cid]);
    if (!antes) return res.status(404).json({ error: 'La característica no existe' });
    const { error, datos } = validarCaracteristica(req.body || {}, antes);
    if (error) return res.status(400).json({ error });
    const usos = (await negocio.get('SELECT count(*)::int n FROM producto_caracteristica WHERE caracteristica_id = $1', [cid])).n;
    if (datos.tipo && datos.tipo !== antes.tipo && usos) return res.status(409).json({ error: `No se puede cambiar el tipo: ${usos} producto(s) ya tienen un valor. Crea otra característica.` });
    if (datos.opciones && antes.tipo === 'opciones' && usos) {   // no se puede quitar una opción que algún producto está usando
      const usadas = (await negocio.all('SELECT DISTINCT valor FROM producto_caracteristica WHERE caracteristica_id = $1', [cid])).map(x => x.valor);
      const faltan = usadas.filter(u => !datos.opciones.includes(u));
      if (faltan.length) return res.status(409).json({ error: `Hay productos con la opción «${faltan.join('», «')}»: cámbialos antes de quitarla` });
    }
    if (datos.nombre && await negocio.get('SELECT 1 FROM caracteristica WHERE categoria_id = $1 AND lower(nombre) = lower($2) AND id <> $3', [antes.categoria_id, datos.nombre, cid]))
      return res.status(409).json({ error: 'Esta categoría ya tiene una característica con ese nombre' });
    const pares = Object.keys(datos);   // columnas de la lista fija de validarCaracteristica
    if (pares.length) {
      await negocio.tx(async t => {
        await t.run(`UPDATE caracteristica SET ${pares.map((c, i) => `${c} = $${i + 1}`).join(', ')} WHERE id = $${pares.length + 1}`, [...pares.map(c => datos[c]), cid]);
        await auditar(t, req, 'caracteristica_modificada', antes.categoria_id, { caracteristica: cid, ...datos });
      });
    }
    res.json((await listar(true)).find(c => c.id === antes.categoria_id));
  });
  return r;
};
