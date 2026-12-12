// Unidades de medida (6C): tabla paramétrica que usan los proveedores en su catálogo (Unidad, Docena, Bulto…) y, desde
// la 6C.1, las características de las categorías (cm, kg). Sus registros se crean y se editan; no se desactivan ni se
// borran. Al editar una, los artículos y las características que la usan la muestran corregida (apuntan a su id).
// Permisos: unidades.ver, unidades.crear y unidades.editar.
// EN: Units of measure (6C): parametric table used in supplier catalogs. Created and edited only; items point to the id.
const express = require('express');
const { exigirSesion, exigirPermiso } = require('../../shared/auth');

// Devuelve { error } o { datos } con lo recibido. | EN: Returns { error } or { datos } with what was sent.
function validar(b, creando) {
  const d = {};
  const limpio = v => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
  if (creando || 'nombre' in b) {
    d.nombre = limpio(b.nombre);
    if (d.nombre.length < 2 || d.nombre.length > 30) return { error: 'El nombre lleva entre 2 y 30 caracteres', campo: 'nombre' };
    if (/[<>]/.test(d.nombre)) return { error: 'No uses los signos < ni >', campo: 'nombre' };
  }
  if (creando || 'abreviatura' in b) {
    d.abreviatura = limpio(b.abreviatura);
    if (d.abreviatura.length < 1 || d.abreviatura.length > 8 || /[\s<>]/.test(d.abreviatura)) return { error: 'La abreviatura lleva de 1 a 8 caracteres, sin espacios (ej. und, kg)', campo: 'abreviatura' };
  }
  const extra = Object.keys(b).filter(k => !['nombre', 'abreviatura'].includes(k));
  if (extra.length) return { error: `No puedes cambiar: ${extra.join(', ')}` };
  return { datos: d };
}
// Nombre o abreviatura repetidos (índices únicos sin importar mayúsculas). | EN: Repeated name or abbreviation.
const repetido = e => (e.code !== '23505' ? null : /abreviatura/.test(e.constraint || '')
  ? { error: 'Ya hay una unidad con esa abreviatura', campo: 'abreviatura' } : { error: 'Ya hay una unidad con ese nombre', campo: 'nombre' });

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion());
  const SELECT = `SELECT u."UniMedId", u."UniMedNom", u."UniMedAbr", u."UniMedActEn",
    (SELECT count(*)::int FROM "ProveedorArticulo" a WHERE a."PrvArtUniMedId" = u."UniMedId") AS articulos,
    (SELECT count(*)::int FROM "Caracteristica" k WHERE k."CarUniMedId" = u."UniMedId") AS caracteristicas FROM "UnidadMedida" u`;
  const una = id => negocio.get(`${SELECT} WHERE u."UniMedId" = $1`, [id]);
  const auditar = (t, req, accion, id, detalle) => t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, $2, 'unidad_medida', $3, $4)`,
    [req.usuario.id, accion, id, JSON.stringify(detalle)]);

  r.get('/', exigirPermiso('unidades.ver'), async (req, res) => res.json(await negocio.all(`${SELECT} ORDER BY u."UniMedId"`)));

  r.post('/', exigirPermiso('unidades.crear'), async (req, res) => {
    const v = validar(req.body && typeof req.body === 'object' ? req.body : {}, true);
    if (v.error) return res.status(400).json({ error: v.error, campo: v.campo });
    try {
      const id = await negocio.tx(async t => {
        const n = await t.get('INSERT INTO "UnidadMedida" ("UniMedNom", "UniMedAbr", "UniMedCrePor", "UniMedActPor") VALUES ($1, $2, $3, $3) RETURNING "UniMedId"',
          [v.datos.nombre, v.datos.abreviatura, req.usuario.id]);
        await auditar(t, req, 'unidad_creada', n.id, v.datos);
        return n.id;
      });
      res.status(201).json(await una(id));
    } catch (e) { const x = repetido(e); if (x) return res.status(409).json(x); throw e; }
  });

  r.put('/:id', exigirPermiso('unidades.editar'), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(404).json({ error: 'La unidad no existe' });
    const v = validar(req.body && typeof req.body === 'object' ? req.body : {}, false);
    if (v.error) return res.status(400).json({ error: v.error, campo: v.campo });
    try {
      const salida = await negocio.tx(async t => {
        const antes = await t.get('SELECT "UniMedId", "UniMedNom", "UniMedAbr" FROM "UnidadMedida" WHERE "UniMedId" = $1 FOR UPDATE', [id]);
        if (!antes) return null;
        const cambios = Object.fromEntries(Object.entries(v.datos).filter(([k, x]) => antes[k] !== x));
        if (!Object.keys(cambios).length) return antes;
        const cols = { nombre: 'UniMedNom', abreviatura: 'UniMedAbr' }, ks = Object.keys(cambios);
        await t.run(`UPDATE "UnidadMedida" SET ${ks.map((k, i) => `"${cols[k]}" = $${i + 2}`).join(', ')}, "UniMedActEn" = now(), "UniMedActPor" = $${ks.length + 2}
          WHERE "UniMedId" = $1`, [id, ...ks.map(k => cambios[k]), req.usuario.id]);
        await auditar(t, req, 'unidad_modificada', id, Object.fromEntries(ks.map(k => [k, [antes[k], cambios[k]]])));
        return antes;
      });
      if (!salida) return res.status(404).json({ error: 'La unidad no existe' });
      res.json(await una(id));
    } catch (e) { const x = repetido(e); if (x) return res.status(409).json(x); throw e; }
  });
  return r;
};
