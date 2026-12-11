// Control de permisos propios (6B). Quien se da permisos a su propio rol, o da «Aprobar permisos» a cualquier rol, no
// los recibe de inmediato: queda una solicitud que aprueba otra persona con «Aprobar permisos». El Administrador queda
// fuera de la regla (ya tiene todos los permisos y siempre hay al menos uno activo).
// Puede aprobar quien tenga el permiso desde hace los días de Parámetros (30 al empezar), sin cambio de rol en ese
// tiempo; si nadie cumple, quien lo tenga hace más tiempo. Nunca quien pidió.
// EN: Self-granted permissions (or granting «Aprobar permisos» to any role) become a request approved by someone else
// with «Aprobar permisos». The Administrador is exempt. Approvers: holders for N days (Parámetros, 30 by default) with
// no role change; if nobody qualifies, the longest holder. Never the requester.
const S = require('./sessions');
const { ROL_BASE } = require('../../shared/roles');

const APROBAR = 'permisos.aprobar';
const DIAS_POR_DEFECTO = 30;

// ¿Este permiso para este rol necesita aprobación si lo da esta persona? | EN: Does this grant need approval?
const necesitaAprobacion = (usuario, rol, permiso) => usuario.rol !== ROL_BASE.ADMIN && (rol === usuario.rol || permiso === APROBAR);

// Días de Parámetros, que viven en el negocio; se piden con el token de quien hace la petición.
// EN: Days from Parámetros (in the business service), requested with the caller's token.
async function diasParaAprobar(req) {
  try {
    const token = req.get('authorization') || (req.cookies?.access ? `Bearer ${req.cookies.access}` : '');
    const r = await fetch(`http://127.0.0.1:${process.env.APP_PORT || 3000}/api/interno/dias-aprobar-permisos`,
      { headers: { Authorization: token }, signal: AbortSignal.timeout(3000) });
    const n = r.ok ? Number((await r.json()).dias) : NaN;
    return Number.isInteger(n) && n >= 1 ? n : DIAS_POR_DEFECTO;
  } catch { return DIAS_POR_DEFECTO; }
}

// Cuentas activas con «Aprobar permisos» y desde cuándo lo tienen (lo último entre su rol actual y el permiso en ese rol).
// EN: Active accounts holding «Aprobar permisos» and since when (latest of current role and the grant to that role).
async function poseedores(db) {
  const roles = await S.rolesConPermiso(db, APROBAR);
  if (!roles.length) return [];
  return db.all(`SELECT c."CueId", c."CueEma", c."CueRolNom",
      GREATEST(c."CueRolDes", COALESCE((SELECT COALESCE(rp."RolPrmActEn", rp."RolPrmCreEn") FROM "RolPermiso" rp
        WHERE rp."RolPrmRolNom" = c."CueRolNom" AND rp."RolPrmPrmCod" = $2 AND rp."RolPrmAct"), c."CueRolDes")) AS desde
    FROM "Cuenta" c WHERE c."CueAct" AND c."CueRolNom" = ANY($1) ORDER BY 4, c."CueCreEn"`, [roles, APROBAR]);
}

// Quiénes pueden aprobar una solicitud de esta persona. | EN: Who may approve a request made by this account.
async function aprobadores(db, dias, pidio) {
  const otros = (await poseedores(db)).filter(c => c.id !== pidio);
  const limite = Date.now() - dias * 864e5;
  const antiguos = otros.filter(c => new Date(c.desde).getTime() <= limite);
  return antiguos.length ? antiguos : otros.slice(0, 1);
}

// Solicitudes con sus nombres; con «para» (id de cuenta) dice cuáles puede aprobar esa cuenta.
// EN: Requests with names; with «para» (account id) flags which ones that account may approve.
async function listar(db, { dias, para, desdeDias = 30 }) {
  const filas = await db.all(`SELECT s."SolPrmId", s."SolPrmRolNom", s."SolPrmPrmCod", s."SolPrmCrePor", s."SolPrmCreEn", s."SolPrmEst",
      s."SolPrmResPor", s."SolPrmResEn", s."SolPrmMot", r."RolEti" AS "rolNombre", p."PrmDes" AS "permisoNombre",
      cp."CueEma" AS "pedidaPorEmail", cr."CueEma" AS "respondidaPorEmail"
    FROM "SolicitudPermiso" s JOIN "Rol" r ON r."RolNom" = s."SolPrmRolNom" JOIN "Permiso" p ON p."PrmCod" = s."SolPrmPrmCod"
    JOIN "Cuenta" cp ON cp."CueId" = s."SolPrmCrePor" LEFT JOIN "Cuenta" cr ON cr."CueId" = s."SolPrmResPor"
    WHERE s."SolPrmEst" = 'pendiente' OR s."SolPrmResEn" > now() - ($1 || ' days')::interval
    ORDER BY s."SolPrmEst" <> 'pendiente', COALESCE(s."SolPrmResEn", s."SolPrmCreEn") DESC LIMIT 200`, [desdeDias]);
  if (!para) return filas;
  const cache = new Map();
  for (const f of filas) {
    f.mia = f.pedida_por === para;
    if (f.estado !== 'pendiente') { f.puedoAprobar = false; continue; }
    if (!cache.has(f.pedida_por)) cache.set(f.pedida_por, new Set((await aprobadores(db, dias, f.pedida_por)).map(c => c.id)));
    f.puedoAprobar = cache.get(f.pedida_por).has(para);
  }
  return filas;
}

module.exports = { APROBAR, necesitaAprobacion, diasParaAprobar, aprobadores, listar };
