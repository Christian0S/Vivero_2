// Repositorios de archivos: su propia administración (permiso repositorios.admin, solo el administrador).
// Se crean con su código (la llave con la que el sistema y cada archivo encuentran su repositorio) y después se edita todo
// MENOS el código. La ubicación es obligatoria: no hay almacén por defecto.
// Si cambia la ubicación o la carpeta, los archivos existentes se trasladan y sus rutas se actualizan en la misma operación.
const express = require('express');
const { requireAuth, requirePermiso } = require('../../compartido/auth');
const repos = require('../repositorios');
const { col } = require('../../compartido/columnas');

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(requireAuth());
  const listar = async () => (await negocio.all(`SELECT r."RepSec", r."RepCod", r."RepNom", r."RepUbi", r."RepCar", r."RepMaxByt", r."RepTip", r."RepTipPos", r."RepDes", r."RepActEn",
      (SELECT count(*)::int FROM "Archivo" a WHERE a."ArcRepCod" = r."RepCod" AND a."ArcBorEn" IS NULL AND a."ArcEliEn" IS NULL) AS archivos,
      (SELECT coalesce(sum(a."ArcByt"), 0)::bigint FROM "Archivo" a WHERE a."ArcRepCod" = r."RepCod" AND a."ArcBorEn" IS NULL AND a."ArcEliEn" IS NULL) AS bytes_usados
    FROM "Repositorio" r ORDER BY r."RepSec"`)).map(x => ({ ...x, estado: repos.estadoUbicacion(x) }));

  // Lectura: también la ve quien administra Parámetros (allí se muestra un resumen)
  r.get('/', requirePermiso('repositorios.admin', 'parametros.admin'), async (req, res) =>
    res.json({ servidor: repos.SERVIDOR, formatos: Object.keys(repos.FORMATOS), repositorios: await listar() }));

  // Nuevo repositorio (para una tarea futura o para separar archivos en otra ubicación). El código queda fijo.
  r.post('/', requirePermiso('repositorios.admin'), async (req, res) => {
    const { error, datos } = repos.validar(req.body || {}, null);
    if (error) return res.status(400).json({ error });
    if (await negocio.get('SELECT 1 FROM "Repositorio" WHERE "RepCod" = $1', [datos.codigo])) return res.status(409).json({ error: `Ya existe un repositorio con el código ${datos.codigo}` });
    // Las carpetas se intentan dejar listas; si no se puede (otro sistema o disco aún no disponible) el registro igual se crea
    // y la grilla muestra el estado: guardar archivos sí lo exige.
    try { repos.prepararUbicacion(repos.rutaServidor(datos.ubicacion)); } catch { /* se informa en el estado */ }
    const cols = Object.keys(datos);   // columnas de la lista fija de repos.validar
    await negocio.tx(async t => {
      await t.run(`INSERT INTO "Repositorio"(${cols.map(c => col('negocio', 'repositorio', c)).join(', ')}, "RepActPor") VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1})`,
        [...cols.map(c => datos[c]), req.user.id]);
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'repositorio_creado', 'repositorio', $2)`, [req.user.id, JSON.stringify(datos)]);
    });
    repos.olvidar();
    res.status(201).json((await listar()).find(x => x.codigo === datos.codigo));
  });

  // Prueba real de la ubicación (antes de guardarla o en cualquier momento): crea, escribe, lee y borra; el disco queda como estaba
  r.post('/probar', requirePermiso('repositorios.admin'), (req, res) => {
    const u = typeof req.body?.ubicacion === 'string' ? req.body.ubicacion.trim() : '';
    if (!u || u.length > 260) return res.status(400).json({ error: 'Escribe la ubicación que quieres probar' });
    res.json(repos.probarUbicacion(u));
  });

  r.put('/:codigo', requirePermiso('repositorios.admin'), async (req, res) => {
    const antes = await negocio.get('SELECT * FROM "Repositorio" WHERE "RepCod" = $1', [req.params.codigo]);
    if (!antes) return res.status(404).json({ error: 'El repositorio no existe' });
    const { error, datos } = repos.validar(req.body || {}, antes);
    if (error) return res.status(400).json({ error });
    const cambios = {};
    for (const [k, v] of Object.entries(datos)) if (JSON.stringify(antes[k] ?? null) !== JSON.stringify(v ?? null)) cambios[k] = [antes[k] ?? null, v];
    if (!Object.keys(cambios).length) return res.json((await listar()).find(x => x.codigo === antes.codigo));
    const despues = { ...antes, ...datos };
    if (!despues.ubicacion) return res.status(400).json({ error: 'La ubicación es obligatoria: escribe la carpeta del servidor donde se guardan estos archivos' });
    let traslado;
    try { traslado = await repos.trasladar(negocio, antes, despues); }
    catch (e) { if (e.servicio) throw e; return res.status(400).json({ error: `No se puede usar esa ubicación: ${e.message}` }); }
    try {
      await negocio.tx(async t => {
        const cols = Object.keys(cambios);   // columnas de la lista fija de repos.validar
        await t.run(`UPDATE "Repositorio" SET ${cols.map((c, i) => `${col('negocio', 'repositorio', c)} = $${i + 1}`).join(', ')}, "RepActEn" = now(), "RepActPor" = $${cols.length + 1} WHERE "RepCod" = $${cols.length + 2}`,
          [...cols.map(c => despues[c]), req.user.id, antes.codigo]);
        for (const m of traslado.movidos) await t.run('UPDATE "Archivo" SET "ArcRut" = $1 WHERE "ArcId" = $2', [m.ruta, m.id]);
        await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'repositorio_modificado', 'repositorio', $2)`,
          [req.user.id, JSON.stringify({ codigo: antes.codigo, ...cambios, archivos_trasladados: traslado.movidos.length })]);
      });
    } catch (e) { traslado.deshacer(); throw e; }   // si la base falla, los archivos vuelven a su lugar
    repos.olvidar();   // la nueva configuración rige de inmediato
    res.json({ ...(await listar()).find(x => x.codigo === antes.codigo), trasladados: traslado.movidos.length });
  });
  return r;
};
