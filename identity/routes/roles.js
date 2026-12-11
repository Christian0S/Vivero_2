// Roles y permisos administrables (6A). Nada se borra: un rol se desactiva y un permiso quitado queda inactivo.
// La jerarquía es opcional (6A.3): un rol nuevo nace sin padre; quien administra decide si es hijo de otro. El tipo
// (interno o externo) se elige al crearlo. El hijo no hereda permisos del padre: la cadena solo dice quién responde
// por quién.
// EN: Manageable roles and permissions (6A). Nothing is deleted: roles are deactivated, removed grants stay inactive.
// EN: Hierarchy is optional (6A.3): new roles have no parent; the type (internal/external) is chosen on creation.
// EN: Children never inherit their parent's permissions: the chain only says who answers to whom.
const express = require('express');
const db = require('../db');
const { evento } = require('../lib/events');
const { exigirPermiso, tiene } = require('../../shared/auth');
const { ROL_BASE } = require('../../shared/roles');

const r = express.Router();
// Ver: quien ve los roles o los usuarios (el formulario de usuarios elige el rol).
// EN: View: role viewers or user viewers (the user form picks the role).
const VER = exigirPermiso('roles.ver', 'usuarios.ver');
const texto = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

// Roles con su nivel en la cadena (1 = sin padre), sus cuentas activas y sus hijos activos.
// EN: Roles with their chain level (1 = no parent), active accounts and active children.
const LISTA = `WITH RECURSIVE cadena AS (
    SELECT "RolNom" AS n, 1 AS nivel FROM "Rol" WHERE "RolPadNom" IS NULL
    UNION ALL SELECT x."RolNom", c.nivel + 1 FROM "Rol" x JOIN cadena c ON x."RolPadNom" = c.n)
  SELECT r."RolNom", r."RolEti", r."RolDes", r."RolPadNom", r."RolExt", r."RolBas", r."RolAct", c.nivel,
    (SELECT COUNT(*)::int FROM "Cuenta" k WHERE k."CueRolNom" = r."RolNom" AND k."CueAct") AS cuentas,
    (SELECT COUNT(*)::int FROM "Rol" h WHERE h."RolPadNom" = r."RolNom" AND h."RolAct") AS hijos
  FROM "Rol" r JOIN cadena c ON c.n = r."RolNom"`;
const listar = () => db.all(`${LISTA} ORDER BY r."RolExt", r."RolNom" <> 'administrador', lower(r."RolEti")`);
const uno = nombre => db.get(`${LISTA} WHERE r."RolNom" = $1`, [nombre]);
// Se asignan a cuentas los roles activos, salvo Externo (solo agrupa).
// EN: Active roles can be assigned to accounts, except Externo (it only groups).
const asignable = x => !!x && x.activo && x.nombre !== ROL_BASE.EXTERNO;

// Identificador fijo a partir del nombre: «Jefe de Bodega» -> jefe_de_bodega (con _2, _3... si ya existe).
// EN: Fixed id from the name: «Jefe de Bodega» -> jefe_de_bodega (with _2, _3... if taken).
async function nuevoIdentificador(etiqueta) {
  let base = etiqueta.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 34);
  if (!/^[a-z]/.test(base)) base = `rol_${base}`.slice(0, 34);
  if (base.length < 2) base = 'rol';
  for (let i = 1; ; i++) {
    const id = i === 1 ? base : `${base}_${i}`;
    if (!(await db.get('SELECT 1 FROM "Rol" WHERE "RolNom" = $1', [id]))) return id;
  }
}
async function revisarEtiqueta(etiqueta, propio = null) {
  if (etiqueta.length < 2 || etiqueta.length > 40) return 'El nombre del rol debe tener entre 2 y 40 caracteres';
  const otro = await db.get('SELECT "RolEti" FROM "Rol" WHERE lower("RolEti") = lower($1) AND "RolNom" IS DISTINCT FROM $2', [etiqueta, propio]);
  return otro ? `Ya existe un rol llamado «${otro.etiqueta}» (activo o desactivado)` : null;
}
// El padre (opcional) debe estar activo y ser del mismo tipo. Un rol no puede quedar debajo de sí mismo ni de sus
// descendientes.
// EN: The (optional) parent must be active and of the same type; no cycles.
async function revisarPadre(padre, externo, propio = null) {
  const p = await uno(padre);
  if (!p) return 'El rol padre no existe';
  if (!p.activo) return `El rol padre «${p.etiqueta}» está desactivado`;
  if (p.externo !== externo) return externo ? `«${p.etiqueta}» es un rol interno: un rol externo solo puede ser hijo de otro rol externo` : `«${p.etiqueta}» es un rol externo: un rol interno solo puede ser hijo de otro rol interno`;
  if (propio) {
    const ciclo = await db.get(`WITH RECURSIVE sube AS (SELECT $1::text AS n UNION ALL SELECT x."RolPadNom" FROM "Rol" x JOIN sube s ON x."RolNom" = s.n WHERE x."RolPadNom" IS NOT NULL)
      SELECT 1 FROM sube WHERE n = $2`, [padre, propio]);
    if (ciclo) return 'Un rol no puede quedar debajo de sí mismo ni de uno de sus roles hijos';
  }
  return null;
}

r.get('/roles', VER, async (req, res) => res.json(await listar()));

// Nuevo rol: nace sin permisos. Tipo: externo true/false (por defecto interno). Padre: opcional.
// EN: New role: starts with no permissions. Type: externo true/false (internal by default). Parent: optional.
r.post('/roles', exigirPermiso('roles.crear'), async (req, res) => {
  const b = req.body || {};
  const etiqueta = texto(b.etiqueta, 41), descripcion = texto(b.descripcion, 201), padre = b.padre ? String(b.padre) : null;
  if ('externo' in b && typeof b.externo !== 'boolean') return res.status(400).json({ error: 'Indica si el rol es interno o externo' });
  const externo = b.externo === true;
  const mal = await revisarEtiqueta(etiqueta);
  if (mal) return res.status(mal.startsWith('Ya existe') ? 409 : 400).json({ error: mal });
  if (descripcion.length > 200) return res.status(400).json({ error: 'La descripción admite hasta 200 caracteres' });
  if (padre) {
    const malPadre = await revisarPadre(padre, externo);
    if (malPadre) return res.status(400).json({ error: malPadre });
  }
  const nombre = await nuevoIdentificador(etiqueta);
  try {
    await db.run('INSERT INTO "Rol"("RolNom", "RolEti", "RolDes", "RolPadNom", "RolExt", "RolCrePor") VALUES ($1,$2,$3,$4,$5,$6)',
      [nombre, etiqueta, descripcion, padre, externo, req.usuario.id]);
  } catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'Ya existe un rol con ese nombre' }); throw e; }
  await evento(db, req, { tipo: 'rol_creado', actorId: req.usuario.id, detalle: `${nombre} «${etiqueta}» ${externo ? 'externo' : 'interno'}${padre ? `, hijo de ${padre}` : ', sin padre'}` });
  res.status(201).json(await uno(nombre));
});

// Cambia nombre visible, descripción, tipo, padre (o lo quita con null) o estado. Nombre, descripción, tipo y padre
// piden «Editar roles»; el estado, «Desactivar roles». Los de base no cambian de tipo ni se desactivan; el
// Administrador nunca tiene padre.
// EN: Changes visible name, description, type, parent (null removes it) or status. Base roles keep their type and are
// never deactivated; Administrador never has a parent.
r.patch('/roles/:nombre', exigirPermiso('roles.editar', 'roles.desactivar'), async (req, res) => {
  const actual = await uno(req.params.nombre);
  if (!actual) return res.status(404).json({ error: 'El rol no existe' });
  const b = req.body || {}, cambios = {}, detalle = [];
  if (['etiqueta', 'descripcion', 'padre', 'externo'].some(k => k in b) && !tiene(req.usuario, 'roles.editar')) return res.status(403).json({ error: 'No tienes permiso para editar roles' });
  if ('activo' in b && !tiene(req.usuario, 'roles.desactivar')) return res.status(403).json({ error: 'No tienes permiso para desactivar o activar roles' });
  if ('etiqueta' in b) {
    const etiqueta = texto(b.etiqueta, 41), mal = await revisarEtiqueta(etiqueta, actual.nombre);
    if (mal) return res.status(mal.startsWith('Ya existe') ? 409 : 400).json({ error: mal });
    if (etiqueta !== actual.etiqueta) { cambios.RolEti = etiqueta; detalle.push(`nombre «${actual.etiqueta}»→«${etiqueta}»`); }
  }
  if ('descripcion' in b) {
    const d = texto(b.descripcion, 201);
    if (d.length > 200) return res.status(400).json({ error: 'La descripción admite hasta 200 caracteres' });
    if (d !== actual.descripcion) { cambios.RolDes = d; detalle.push('descripción'); }
  }
  let externo = actual.externo;
  if ('externo' in b && b.externo !== actual.externo) {
    if (typeof b.externo !== 'boolean') return res.status(400).json({ error: 'Indica si el rol es interno o externo' });
    if (actual.base) return res.status(400).json({ error: `«${actual.etiqueta}» es un rol de base: su tipo no cambia` });
    if (actual.cuentas) return res.status(409).json({ error: `«${actual.etiqueta}» tiene ${actual.cuentas === 1 ? 'una cuenta activa' : `${actual.cuentas} cuentas activas`}: cámbiales el rol antes de cambiar el tipo` });
    if (actual.hijos) return res.status(409).json({ error: `«${actual.etiqueta}» tiene roles hijos activos: quítalos de la jerarquía antes de cambiar el tipo` });
    // Sus permisos del otro tipo no se pueden quedar. | EN: Permissions of the other type cannot stay.
    const otros = await db.all(`SELECT p."PrmDes" FROM "RolPermiso" rp JOIN "Permiso" p ON p."PrmCod" = rp."RolPrmPrmCod"
      WHERE rp."RolPrmRolNom" = $1 AND rp."RolPrmAct" AND p."PrmAlc" = $2`, [actual.nombre, b.externo ? 'interno' : 'portal']);
    if (otros.length) return res.status(409).json({ error: `Quita primero los permisos que no aplican a un rol ${b.externo ? 'externo' : 'interno'}: ${otros.map(p => p.descripcion).join('; ')}` });
    externo = b.externo; cambios.RolExt = externo; detalle.push(`tipo ${actual.externo ? 'externo' : 'interno'}→${externo ? 'externo' : 'interno'}`);
  }
  const padreNuevo = 'padre' in b ? (b.padre ? String(b.padre) : null) : actual.padre;
  if (padreNuevo !== actual.padre) {
    if (actual.nombre === ROL_BASE.ADMIN) return res.status(400).json({ error: 'El Administrador está arriba de todos: no tiene rol padre' });
    if (padreNuevo) {
      const mal = await revisarPadre(padreNuevo, externo, actual.nombre);
      if (mal) return res.status(400).json({ error: mal });
    }
    cambios.RolPadNom = padreNuevo; detalle.push(`padre ${actual.padre || 'ninguno'}→${padreNuevo || 'ninguno'}`);
  } else if (padreNuevo && externo !== actual.externo) {
    return res.status(400).json({ error: 'Su rol padre es del otro tipo: quítale el padre o elige uno del mismo tipo' });
  }
  let tipo = 'rol_modificado';
  if ('activo' in b && b.activo !== actual.activo) {
    if (typeof b.activo !== 'boolean') return res.status(400).json({ error: 'Estado inválido' });
    if (!b.activo) {
      if (actual.base) return res.status(400).json({ error: `«${actual.etiqueta}» es un rol de base: no se desactiva` });
      if (actual.cuentas) return res.status(409).json({ error: `«${actual.etiqueta}» tiene ${actual.cuentas === 1 ? 'una cuenta activa' : `${actual.cuentas} cuentas activas`}: cámbiales el rol o desactívalas primero` });
      if (actual.hijos) return res.status(409).json({ error: `«${actual.etiqueta}» tiene roles hijos activos: muévelos a otro padre o desactívalos primero` });
    } else {
      const padre = await uno('RolPadNom' in cambios ? cambios.RolPadNom : actual.padre);
      if (padre && !padre.activo) return res.status(409).json({ error: `Su rol padre «${padre.etiqueta}» está desactivado: actívalo primero o cambia el padre` });
    }
    cambios.RolAct = b.activo; tipo = b.activo ? 'rol_activado' : 'rol_desactivado';
  }
  if (!Object.keys(cambios).length) return res.status(400).json({ error: 'No hay cambios para guardar' });
  const cols = Object.keys(cambios), vals = Object.values(cambios);
  // Las columnas salen de la lista fija de arriba. | EN: Columns come from the fixed list above.
  await db.run(`UPDATE "Rol" SET ${cols.map((c, i) => `"${c}" = $${i + 1}`).join(', ')}, "RolActEn" = now(), "RolActPor" = $${vals.length + 1} WHERE "RolNom" = $${vals.length + 2}`,
    [...vals, req.usuario.id, actual.nombre]);
  await evento(db, req, { tipo, actorId: req.usuario.id, detalle: `${actual.nombre}: ${[...detalle, ...('RolAct' in cambios ? [cambios.RolAct ? 'activado' : 'desactivado'] : [])].join('; ')}` });
  res.json(await uno(actual.nombre));
});

// Roles, permisos vigentes (por pantalla, con su grupo y si es el general) y asignaciones activas con su fecha.
// EN: Roles, current permissions (by screen, with group and whether general) and active grants with their date.
r.get('/permisos', VER, async (req, res) => {
  const [roles, permisos, asignados] = await Promise.all([listar(),
    db.all('SELECT "PrmCod", "PrmDes", "PrmPan", "PrmCla", "PrmAlc", "PrmOrd", "PrmGrp", "PrmTot" FROM "Permiso" WHERE "PrmAct" ORDER BY "PrmOrd", "PrmCod"'),
    db.all(`SELECT rp."RolPrmRolNom", rp."RolPrmPrmCod", COALESCE(rp."RolPrmActEn", rp."RolPrmCreEn") AS desde
      FROM "RolPermiso" rp JOIN "Permiso" p ON p."PrmCod" = rp."RolPrmPrmCod" AND p."PrmAct" WHERE rp."RolPrmAct"`)]);
  res.json({ roles, permisos, asignados });
});

// Da y quita permisos a un rol, todo o nada. Dos formas:
//   { rol, otorgar: [...], quitar: [...] }  — «Agregar permisos» y «Quitar» de la pantalla Roles;
//   { rol, permiso | permisos, otorgado }   — un permiso o varios en un sentido.
// EN: Grants and removes permissions for a role, all or nothing. Two shapes (see above).
const lista = v => [...new Set((Array.isArray(v) ? v : []).map(String))];
r.put('/permisos', exigirPermiso('roles.permisos'), async (req, res) => {
  const b = req.body || {};
  let otorgar, quitar;
  if ('otorgar' in b || 'quitar' in b) { otorgar = lista(b.otorgar); quitar = lista(b.quitar); }
  else {
    if (typeof b.otorgado !== 'boolean') return res.status(400).json({ error: 'Falta indicar si se otorga o se quita' });
    const l = Array.isArray(b.permisos) ? lista(b.permisos) : [String(b.permiso || '')];
    [otorgar, quitar] = b.otorgado ? [l, []] : [[], l];
  }
  const todos = [...otorgar, ...quitar];
  if (!todos.length || todos.length > 60 || todos.some(p => !p)) return res.status(400).json({ error: 'Indica los permisos' });
  if (otorgar.some(p => quitar.includes(p))) return res.status(400).json({ error: 'Un mismo permiso no se puede dar y quitar a la vez' });
  const rol = await uno(String(b.rol || ''));
  if (!rol) return res.status(400).json({ error: 'Rol o permiso inexistente' });
  if (rol.nombre === ROL_BASE.ADMIN) return res.status(400).json({ error: 'El administrador siempre tiene todos los permisos' });
  if (rol.nombre === ROL_BASE.EXTERNO) return res.status(400).json({ error: 'El rol Externo solo agrupa a los roles externos: no tiene permisos' });
  if (!rol.activo) return res.status(400).json({ error: `«${rol.etiqueta}» está desactivado: actívalo para cambiar sus permisos` });
  const permisos = await db.all('SELECT "PrmCod", "PrmDes", "PrmAlc", "PrmAct" FROM "Permiso" WHERE "PrmCod" = ANY($1)', [todos]);
  if (permisos.length !== todos.length) return res.status(400).json({ error: 'Rol o permiso inexistente' });
  const retirados = permisos.filter(p => otorgar.includes(p.codigo) && !p.vigente);
  if (retirados.length) return res.status(400).json({ error: `Ya no se usa (se reemplazó por los permisos de cada acción): ${retirados.map(p => p.codigo).join(', ')}` });
  const fuera = permisos.filter(p => otorgar.includes(p.codigo) && p.alcance !== 'ambos' && p.alcance !== (rol.externo ? 'portal' : 'interno'));
  if (fuera.length) return res.status(400).json({ error: rol.externo
    ? `«${rol.etiqueta}» es un rol externo: no recibe permisos del apartado principal (darían acceso a los productos, las categorías y los datos de todos los proveedores). No se otorga: ${fuera.map(p => p.descripcion).join('; ')}`
    : `«${rol.etiqueta}» es un rol interno: los permisos del portal de proveedores no aplican. No se otorga: ${fuera.map(p => p.descripcion).join('; ')}` });
  const hecho = await db.tx(async t => {
    const dados = [], quitados = [];
    for (const p of otorgar) {
      const f = await t.run(`INSERT INTO "RolPermiso"("RolPrmRolNom", "RolPrmPrmCod", "RolPrmCrePor") VALUES ($1,$2,$3)
        ON CONFLICT ("RolPrmRolNom", "RolPrmPrmCod") DO UPDATE SET "RolPrmAct" = true, "RolPrmActEn" = now(), "RolPrmActPor" = $3 WHERE NOT "RolPermiso"."RolPrmAct"`, [rol.nombre, p, req.usuario.id]);
      if (f.rowCount) dados.push(p);
    }
    for (const p of quitar) {
      const f = await t.run(`UPDATE "RolPermiso" SET "RolPrmAct" = false, "RolPrmActEn" = now(), "RolPrmActPor" = $3 WHERE "RolPrmRolNom" = $1 AND "RolPrmPrmCod" = $2 AND "RolPrmAct"`, [rol.nombre, p, req.usuario.id]);
      if (f.rowCount) quitados.push(p);
    }
    return { dados, quitados };
  });
  const detalle = [hecho.dados.length && `otorgó ${hecho.dados.join(', ')}`, hecho.quitados.length && `quitó ${hecho.quitados.join(', ')}`].filter(Boolean).join('; ');
  if (detalle) await evento(db, req, { tipo: 'permisos_modificados', actorId: req.usuario.id, detalle: `${detalle} a ${rol.nombre}` });
  // Rige para quien entre o renueve desde ahora (máx. 10 min).
  // EN: Applies to anyone who logs in or refreshes from now on (10 min max).
  res.json({ rol: rol.nombre, otorgados: hecho.dados, quitados: hecho.quitados, cambiados: [...hecho.dados, ...hecho.quitados] });
});

module.exports = { router: r, uno, asignable };
