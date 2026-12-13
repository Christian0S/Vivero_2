// Menú (6E). GET /api/menu: el menú de quien pregunta, ya filtrado por sus permisos y su tipo de cuenta.
// GET /api/menu/configuracion y PUT /api/menu (menu.organizar): organizarlo (grupos, orden y en qué grupo va cada pantalla).
// Nada se borra: un grupo se desactiva, y para eso debe quedar sin pantallas. Cada cambio queda en la auditoría.
// EN: Menu (6E). GET /api/menu: the caller's menu, filtered by permissions and account type. GET /configuracion and
// PUT (menu.organizar): organize it. Groups are deactivated (only when empty), never deleted. Every change is audited.
const express = require('express');
const { exigirSesion, exigirPermiso } = require('../../shared/auth');
const { PANTALLAS, POR_RUTA, puedeVer } = require('../../shared/screens');
const M = require('../menu');
const { identidad } = require('../identity');

const ficha = p => ({ ruta: p.ruta, titulo: p.titulo, icono: p.icono, ...(p.pronto ? { pronto: true } : {}) });

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion());

  r.get('/', async (req, res) => {
    const { arriba, grupos } = M.componer(await M.leer(negocio));
    const ve = ruta => puedeVer(POR_RUTA.get(ruta), req.usuario.permisos || [], req.usuario.externo);
    res.json({
      arriba: arriba.filter(ve).map(x => ficha(POR_RUTA.get(x))),
      // Un grupo sin pantallas visibles no se muestra. | EN: Groups with no visible screens are left out.
      grupos: grupos.filter(g => g.activo).map(g => ({ id: g.id, nombre: g.nombre, pantallas: g.pantallas.filter(ve).map(x => ficha(POR_RUTA.get(x))) }))
        .filter(g => g.pantallas.length),
    });
  });

  r.get('/configuracion', exigirPermiso('menu.organizar'), async (req, res) => {
    // Los roles son para la vista previa: si identidad no responde, la pantalla funciona sin ella.
    // EN: Roles feed the preview: if identity is down, the screen still works without it.
    const [cfg, roles] = await Promise.all([M.configuracion(negocio), identidad(req, 'GET', '/menu/roles').catch(() => null)]);
    res.json({ ...cfg, pantallas: PANTALLAS.map(p => ({ ...ficha(p), permiso: [].concat(p.permiso || []), externo: p.externo ?? null })), roles });
  });

  r.put('/', exigirPermiso('menu.organizar'), async (req, res) => {
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    if (!(await M.leer(negocio))) return res.status(503).json({ error: 'Falta aplicar la migración del menú (negocio 024)' });
    const salida = await negocio.tx(async t => {
      // Uno a la vez: el segundo espera y ve lo que guardó el primero. | EN: One at a time.
      await t.run('LOCK TABLE "MenuGrupo", "MenuPantalla" IN SHARE ROW EXCLUSIVE MODE');
      const datos = await M.leer(t);
      if (b.version !== M.version(datos)) return { status: 409, error: 'Otra persona cambió el menú mientras lo editabas. Recarga para ver lo último.' };
      const antes = M.componer(datos);
      const v = M.validar(b, new Map(datos.grupos.map(g => [g.id, g.nombre])));
      if (v.error) return { status: 400, error: v.error, grupo: v.grupo };
      const despues = { arriba: v.arriba, grupos: v.grupos.map(g => ({ ...g })) };
      const cambios = M.diferencias(antes, despues);
      if (!cambios) return { cambios: null };
      const yo = req.usuario.id, previo = new Map(datos.grupos.map(g => [g.id, g]));
      // Primero un nombre provisional a los renombrados: así dos grupos pueden intercambiar su nombre.
      // EN: Renamed groups get a temporary name first, so two groups can swap names.
      for (const g of despues.grupos) if (g.id && previo.get(g.id).nombre !== g.nombre)
        await t.run('UPDATE "MenuGrupo" SET "MenGruNom" = $2 WHERE "MenGruId" = $1', [g.id, `~${g.id}~`]);
      for (const [i, g] of despues.grupos.entries()) {
        if (!g.id) {
          g.id = (await t.get('INSERT INTO "MenuGrupo" ("MenGruNom", "MenGruOrd", "MenGruAct", "MenGruCrePor", "MenGruActPor") VALUES ($1, $2, $3, $4, $4) RETURNING "MenGruId"',
            [g.nombre, i + 1, g.activo, yo])).id;
          continue;
        }
        const p = previo.get(g.id);
        if (p.nombre !== g.nombre || p.orden !== i + 1 || p.activo !== g.activo)
          await t.run('UPDATE "MenuGrupo" SET "MenGruNom" = $2, "MenGruOrd" = $3, "MenGruAct" = $4, "MenGruActEn" = now(), "MenGruActPor" = $5 WHERE "MenGruId" = $1',
            [g.id, g.nombre, i + 1, g.activo, yo]);
      }
      // Cada pantalla con su grupo y su orden; solo se toca la que cambió. | EN: Each screen's group and order; only changed rows.
      const lugares = [...despues.arriba.map((x, i) => [x, null, i + 1]), ...despues.grupos.flatMap(g => g.pantallas.map((x, i) => [x, g.id, i + 1]))];
      for (const [ruta, grupo, orden] of lugares)
        await t.run(`INSERT INTO "MenuPantalla" ("MenPanRut", "MenPanGruId", "MenPanOrd", "MenPanActPor") VALUES ($1, $2, $3, $4)
          ON CONFLICT ("MenPanRut") DO UPDATE SET "MenPanGruId" = EXCLUDED."MenPanGruId", "MenPanOrd" = EXCLUDED."MenPanOrd", "MenPanActEn" = now(), "MenPanActPor" = EXCLUDED."MenPanActPor"
          WHERE "MenuPantalla"."MenPanGruId" IS DISTINCT FROM EXCLUDED."MenPanGruId" OR "MenuPantalla"."MenPanOrd" <> EXCLUDED."MenPanOrd"`, [ruta, grupo, orden, yo]);
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'menu_modificado', 'menu', $2)`, [yo, JSON.stringify(cambios)]);
      return { cambios };
    });
    if (salida.error) return res.status(salida.status).json({ error: salida.error, ...(salida.grupo !== undefined ? { grupo: salida.grupo } : {}) });
    res.json({ ...(await M.configuracion(negocio)), cambios: salida.cambios });
  });
  return r;
};
