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
      SELECT p.id, p.nombre, p.ciudad, p.telefono, p.whatsapp, p.correo, c.nombre AS categoria, d.promedio, d.n AS calificaciones,
        (SELECT count(*)::int FROM producto x WHERE x.proveedor_id = p.id AND x.activo) AS productos
        ${editor ? ', p.tipo_doc, p.numero_doc, p.pais, p.direccion, p.categoria_id' : ''}
      FROM proveedor p
      LEFT JOIN categoria c ON c.id = p.categoria_id
      LEFT JOIN proveedor_desempeno d ON d.proveedor_id = p.id
      WHERE p.activo ORDER BY p.nombre`));
  });

  r.get('/opciones', requirePermiso('proveedores.editar'), async (req, res) =>
    res.json({ categorias: await negocio.all('SELECT id, nombre FROM categoria WHERE activo ORDER BY nombre'), tiposDoc: V.TIPOS_DOC }));

  // Artículos que suministra el proveedor (para su detalle). Costos y márgenes solo para quien edita el inventario.
  r.get('/:id/productos', requirePermiso('proveedores.ver'), async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await negocio.get('SELECT 1 FROM proveedor WHERE id = $1', [id]))) return res.status(404).json({ error: 'El proveedor no existe' });
    const costos = req.user.permisos.includes('inventario.editar');
    res.json(await negocio.all(`SELECT p.id, p.nombre, p.stock, p.stock_minimo, p.precio_venta, p.activo, p.imagen_url, c.nombre AS categoria,
        (SELECT '/api/archivos/' || f.mini_id FROM producto_foto f WHERE f.producto_id = p.id AND f.principal) AS foto_mini_url
        ${costos ? ', p.precio_base' : ''}
      FROM producto p LEFT JOIN categoria c ON c.id = p.categoria_id WHERE p.proveedor_id = $1 ORDER BY p.activo DESC, p.nombre`, [id]));
  });

  // Crear proveedor: nombre y categoría obligatorios; lo demás opcional (se completa después)
  r.post('/', requirePermiso('proveedores.editar'), async (req, res) => {
    const b = req.body || {};
    if (!('nombre' in b) || !('categoria_id' in b)) return res.status(400).json({ error: 'Indica al menos el nombre y la categoría del proveedor' });
    const { error, datos } = await U.validar(negocio, b, U.CAMPOS_EDITOR, null);
    if (error) return res.status(400).json({ error });
    if (await negocio.get('SELECT 1 FROM proveedor WHERE lower(nombre) = lower($1)', [datos.nombre]))
      return res.status(409).json({ error: 'Ya existe un proveedor con ese nombre' });
    const cols = Object.keys(datos);   // solo columnas de la lista fija CAMPOS_EDITOR
    const vals = cols.map(k => (datos[k] === '' ? null : datos[k]));
    const fila = await negocio.tx(async t => {
      const n = await t.get(`INSERT INTO proveedor(${cols.join(', ')}, creado_por, actualizado_por) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}, $${cols.length + 1}) RETURNING id`,
        [...vals, req.user.id]);
      await t.run("INSERT INTO auditoria(usuario_id, accion, entidad, entidad_id, detalle) VALUES ($1, 'proveedor_creado', 'proveedor', $2, $3)", [req.user.id, n.id, JSON.stringify(datos)]);
      return t.get(`SELECT ${U.SELECT} ${U.FROM} WHERE p.id = $1`, [n.id]);
    });
    res.status(201).json(fila);
  });

  r.put('/:id', requirePermiso('proveedores.editar'), async (req, res) => {
    const id = idValido(req.params.id);
    const actual = id && await negocio.get('SELECT id, categoria_id FROM proveedor WHERE id = $1', [id]);
    if (!actual) return res.status(404).json({ error: 'El proveedor no existe' });
    const { error, datos } = await U.validar(negocio, req.body || {}, U.CAMPOS_EDITOR, actual);
    if (error) return res.status(400).json({ error });
    if (!Object.keys(datos).length) return res.status(400).json({ error: 'No hay cambios para guardar' });
    res.json(await U.actualizar(negocio, req, id, datos));
  });
  return r;
};
