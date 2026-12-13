// Auditoría (6D), parte de identidad: la bitácora de seguridad con sus filtros y las cuentas (para poner nombre a
// quien hizo cada cosa). Solo lectura: la bitácora no se cambia ni se borra (la base solo deja agregar).
// EN: Audit (6D), identity side: the security log with filters and the accounts (to name who did what). Read only.
const express = require('express');
const db = require('../db');
const { exigirPermiso } = require('../../shared/auth');
const { equipo } = require('../lib/device');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
// Las fechas de los filtros son días de Colombia. | EN: Filter dates are Colombian days.
const ZONA = 'America/Bogota';
const MAX = 10000;

// Filtros de la bitácora: devuelve { error } o { where, params, limite }.
// EN: Security log filters: returns { error } or { where, params, limite }.
function filtros(q) {
  const where = [], params = [];
  const p = v => { params.push(v); return `$${params.length}`; };
  for (const [k, op] of [['desde', '>='], ['hasta', '<=']]) {
    if (!q[k]) continue;
    if (!FECHA.test(q[k]) || Number.isNaN(Date.parse(q[k]))) return { error: `La fecha «${k}» no es válida` };
    where.push(`("BitSegCreEn" AT TIME ZONE '${ZONA}')::date ${op} ${p(q[k])}::date`);
  }
  if (q.persona) {
    if (!UUID.test(q.persona)) return { error: 'La persona no es válida' };
    const x = p(q.persona);
    where.push(`("BitSegCueId" = ${x} OR "BitSegActCueId" = ${x})`);
  }
  if (q.accion) {
    if (!/^[a-z_]{2,40}$/.test(q.accion)) return { error: 'El evento no es válido' };
    where.push(`"BitSegTip" = ${p(q.accion)}`);
  }
  if (q.q) {
    const t = String(q.q).trim();
    if (t.length > 100) return { error: 'El texto a buscar admite hasta 100 caracteres' };
    if (t) {
      const x = p(`%${t.replace(/[\\%_]/g, c => `\\${c}`)}%`);
      where.push(`("BitSegEmaInt" ILIKE ${x} OR "BitSegDet" ILIKE ${x} OR "BitSegIp" ILIKE ${x} OR "BitSegTip" ILIKE ${x})`);
    }
  }
  if (q.antes) {
    if (!/^[1-9][0-9]{0,17}$/.test(q.antes)) return { error: 'El punto de la lista no es válido' };
    where.push(`"BitSegId" < ${p(q.antes)}`);
  }
  const limite = q.limite ? Number(q.limite) : 50;
  // Una más que el máximo: la exportación la usa para saber si se pasa. | EN: One extra: export uses it to detect overflow.
  if (!Number.isInteger(limite) || limite < 1 || limite > MAX + 1) return { error: `Se piden de 1 a ${MAX} filas` };
  return { where, params, limite };
}

const r = express.Router();

// Eventos de seguridad, del más nuevo al más viejo; «mas» dice si quedan otros. | EN: Newest first; «mas»: more left.
r.get('/auditoria/seguridad', exigirPermiso('auditoria.seguridad'), async (req, res) => {
  const f = filtros(req.query);
  if (f.error) return res.status(400).json({ error: f.error });
  const filas = await db.all(`SELECT "BitSegId", "BitSegCueId", "BitSegEmaInt", "BitSegTip", "BitSegIp", "BitSegAge", "BitSegCreEn", "BitSegActCueId", "BitSegDet"
    FROM "BitacoraSeguridad" ${f.where.length ? `WHERE ${f.where.join(' AND ')}` : ''} ORDER BY "BitSegId" DESC LIMIT ${f.limite + 1}`, f.params);
  res.json({ filas: filas.slice(0, f.limite).map(({ agente, ...x }) => ({ ...x, equipo: agente ? equipo(agente) : null })), mas: filas.length > f.limite });
});

// Tipos de evento que hay en la bitácora (para el filtro). | EN: Event types present in the log (for the filter).
r.get('/auditoria/seguridad/tipos', exigirPermiso('auditoria.seguridad'), async (req, res) =>
  res.json((await db.all('SELECT DISTINCT "BitSegTip" FROM "BitacoraSeguridad" ORDER BY 1')).map(x => x.tipo)));

// Todas las cuentas (también las inactivas) con su rol, para poner nombre a quien aparece en la auditoría.
// EN: All accounts (inactive too) with their role, to name whoever shows up in the audit.
r.get('/auditoria/cuentas', exigirPermiso('auditoria.ver', 'auditoria.seguridad'), async (req, res) =>
  res.json(await db.all(`SELECT c."CueId", c."CueEma", c."CueRolNom", c."CueAct", r."RolEti" AS "rolNombre"
    FROM "Cuenta" c JOIN "Rol" r ON r."RolNom" = c."CueRolNom" ORDER BY lower(c."CueEma")`)));

module.exports = r;
