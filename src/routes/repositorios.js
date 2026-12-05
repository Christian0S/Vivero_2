// Repositorios de archivos: su propia administración (permiso repositorios.admin, solo el administrador).
// Se crean con su código (máximo 6 letras: la clase de archivo con la que el sistema encuentra su repositorio) y después se
// edita todo MENOS el código. La ubicación es obligatoria: no hay almacén por defecto.
// 5B.7: cada repositorio se identifica por su secuencia (es un lugar físico). Eliminar NO borra nada: queda «eliminado», sus
// archivos se siguen leyendo de allí y ya no recibe nuevos; otro repositorio con el mismo código toma su lugar.
// Si cambia la ubicación o la carpeta, los archivos existentes se trasladan y sus rutas se actualizan en la misma operación.
const express = require('express');
const { requireAuth, requirePermiso } = require('../../compartido/auth');
const repos = require('../repositorios');
const { col } = require('../../compartido/columnas');

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(requireAuth());
  const listar = async () => (await negocio.all(`SELECT r."RepSec", r."RepCod", r."RepNom", r."RepUbi", r."RepCar", r."RepMaxByt", r."RepTip", r."RepTipPos", r."RepDes", r."RepActEn", r."RepEliEn",
      (SELECT count(*)::int FROM "Archivo" a WHERE a."ArcRepSec" = r."RepSec" AND a."ArcBorEn" IS NULL AND a."ArcEliEn" IS NULL) AS archivos,
      (SELECT coalesce(sum(a."ArcByt"), 0)::bigint FROM "Archivo" a WHERE a."ArcRepSec" = r."RepSec" AND a."ArcBorEn" IS NULL AND a."ArcEliEn" IS NULL) AS bytes_usados
    FROM "Repositorio" r ORDER BY r."RepEliEn" NULLS FIRST, r."RepSec"`)).map(x => ({ ...x, eliminado: !!x.eliminado_en, estado: repos.estadoUbicacion(x) }));
  const uno = async sec => (await listar()).find(x => x.secuencia === sec);
  const secDe = s => (/^[1-9][0-9]{0,8}$/.test(s) ? Number(s) : null);

  // Lectura: también la ve quien administra Parámetros (allí se muestra un resumen)
  r.get('/', requirePermiso('repositorios.admin', 'parametros.admin'), async (req, res) =>
    res.json({ servidor: repos.SERVIDOR, formatos: Object.keys(repos.FORMATOS), repositorios: await listar() }));

  // Nuevo repositorio (para una tarea futura o para separar archivos en otra ubicación). El código queda fijo.
  r.post('/', requirePermiso('repositorios.admin'), async (req, res) => {
    const { error, datos } = repos.validar(req.body || {}, null);
    if (error) return res.status(400).json({ error });
    // Solo un repositorio ACTIVO por código; si el anterior está eliminado, este lo reemplaza (lo nuevo llega aquí)
    if (await negocio.get('SELECT 1 FROM "Repositorio" WHERE "RepCod" = $1 AND "RepEliEn" IS NULL', [datos.codigo]))
      return res.status(409).json({ error: `Ya hay un repositorio activo con el código ${datos.codigo}. Para reemplazarlo, elimínalo primero (sus archivos se conservan).` });
    // Las carpetas se intentan dejar listas; si no se puede (otro sistema o disco aún no disponible) el registro igual se crea
    // y la grilla muestra el estado: guardar archivos sí lo exige.
    try { repos.prepararUbicacion(repos.rutaServidor(datos.ubicacion)); } catch { /* se informa en el estado */ }
    const cols = Object.keys(datos);   // columnas de la lista fija de repos.validar
    let sec;
    await negocio.tx(async t => {
      sec = (await t.get(`INSERT INTO "Repositorio"(${cols.map(c => col('negocio', 'repositorio', c)).join(', ')}, "RepActPor") VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}) RETURNING "RepSec"`,
        [...cols.map(c => datos[c]), req.user.id])).secuencia;
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'repositorio_creado', 'repositorio', $2)`, [req.user.id, JSON.stringify(datos)]);
    });
    repos.olvidar();
    res.status(201).json(await uno(sec));
  });

  // Prueba real de la ubicación (antes de guardarla o en cualquier momento): crea, escribe, lee y borra; el disco queda como estaba
  r.post('/probar', requirePermiso('repositorios.admin'), (req, res) => {
    const u = typeof req.body?.ubicacion === 'string' ? req.body.ubicacion.trim() : '';
    if (!u || u.length > 260) return res.status(400).json({ error: 'Escribe la ubicación que quieres probar' });
    res.json(repos.probarUbicacion(u));
  });

  r.put('/:sec', requirePermiso('repositorios.admin'), async (req, res) => {
    const antes = secDe(req.params.sec) && await negocio.get('SELECT * FROM "Repositorio" WHERE "RepSec" = $1', [secDe(req.params.sec)]);
    if (!antes) return res.status(404).json({ error: 'El repositorio no existe' });
    const { error, datos } = repos.validar(req.body || {}, antes);
    if (error) return res.status(400).json({ error });
    const cambios = {};
    for (const [k, v] of Object.entries(datos)) if (JSON.stringify(antes[k] ?? null) !== JSON.stringify(v ?? null)) cambios[k] = [antes[k] ?? null, v];
    if (!Object.keys(cambios).length) return res.json(await uno(antes.secuencia));
    const despues = { ...antes, ...datos };
    if (!despues.ubicacion) return res.status(400).json({ error: 'La ubicación es obligatoria: escribe la carpeta del servidor donde se guardan estos archivos' });
    let traslado;
    try { traslado = await repos.trasladar(negocio, antes, despues); }
    catch (e) { if (e.servicio) throw e; return res.status(400).json({ error: `No se puede usar esa ubicación: ${e.message}` }); }
    try {
      await negocio.tx(async t => {
        const cols = Object.keys(cambios);   // columnas de la lista fija de repos.validar
        await t.run(`UPDATE "Repositorio" SET ${cols.map((c, i) => `${col('negocio', 'repositorio', c)} = $${i + 1}`).join(', ')}, "RepActEn" = now(), "RepActPor" = $${cols.length + 1} WHERE "RepSec" = $${cols.length + 2}`,
          [...cols.map(c => despues[c]), req.user.id, antes.secuencia]);
        for (const m of traslado.movidos) await t.run('UPDATE "Archivo" SET "ArcRut" = $1 WHERE "ArcId" = $2', [m.ruta, m.id]);
        await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'repositorio_modificado', 'repositorio', $2)`,
          [req.user.id, JSON.stringify({ codigo: antes.codigo, secuencia: antes.secuencia, ...cambios, archivos_trasladados: traslado.movidos.length })]);
      });
    } catch (e) { traslado.deshacer(); throw e; }   // si la base falla, los archivos vuelven a su lugar
    repos.olvidar();   // la nueva configuración rige de inmediato
    res.json({ ...(await uno(antes.secuencia)), trasladados: traslado.movidos.length });
  });

  // Eliminar: no se borra nada. Sus archivos se siguen leyendo de su ubicación; los nuevos irán al repositorio activo del mismo código.
  r.delete('/:sec', requirePermiso('repositorios.admin'), async (req, res) => {
    const rep = secDe(req.params.sec) && await negocio.get('SELECT "RepSec", "RepCod", "RepNom", "RepEliEn" FROM "Repositorio" WHERE "RepSec" = $1', [secDe(req.params.sec)]);
    if (!rep) return res.status(404).json({ error: 'El repositorio no existe' });
    if (rep.eliminado_en) return res.status(409).json({ error: 'Ese repositorio ya está eliminado' });
    await negocio.tx(async t => {
      await t.run('UPDATE "Repositorio" SET "RepEliEn" = now(), "RepEliPor" = $1 WHERE "RepSec" = $2', [req.user.id, rep.secuencia]);
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'repositorio_eliminado', 'repositorio', $2)`,
        [req.user.id, JSON.stringify({ secuencia: rep.secuencia, codigo: rep.codigo, nombre: rep.nombre })]);
    });
    repos.olvidar();
    res.json(await uno(rep.secuencia));
  });
  // Restaurar uno eliminado (por ejemplo, si se eliminó por error): solo si no hay otro activo con su código
  r.post('/:sec/restaurar', requirePermiso('repositorios.admin'), async (req, res) => {
    const rep = secDe(req.params.sec) && await negocio.get('SELECT "RepSec", "RepCod", "RepNom", "RepEliEn" FROM "Repositorio" WHERE "RepSec" = $1', [secDe(req.params.sec)]);
    if (!rep) return res.status(404).json({ error: 'El repositorio no existe' });
    if (!rep.eliminado_en) return res.status(409).json({ error: 'Ese repositorio está activo' });
    if (await negocio.get('SELECT 1 FROM "Repositorio" WHERE "RepCod" = $1 AND "RepEliEn" IS NULL', [rep.codigo]))
      return res.status(409).json({ error: `Ya hay un repositorio activo con el código ${rep.codigo}: elimínalo primero si quieres volver a este` });
    await negocio.tx(async t => {
      await t.run('UPDATE "Repositorio" SET "RepEliEn" = NULL, "RepEliPor" = NULL, "RepActEn" = now(), "RepActPor" = $1 WHERE "RepSec" = $2', [req.user.id, rep.secuencia]);
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'repositorio_restaurado', 'repositorio', $2)`,
        [req.user.id, JSON.stringify({ secuencia: rep.secuencia, codigo: rep.codigo, nombre: rep.nombre })]);
    });
    repos.olvidar();
    res.json(await uno(rep.secuencia));
  });
  return r;
};
