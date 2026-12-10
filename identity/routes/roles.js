// Roles y permisos administrables (6A). Nada se borra: un rol se desactiva y un permiso quitado queda inactivo.
// Jerarquía: Administrador → Gerente → Empleado y los internos nuevos; Externo → Proveedor y los externos nuevos.
// El hijo no hereda permisos del padre: la cadena solo dice quién responde por quién.
// EN: Manageable roles and permissions (6A). Nothing is deleted: roles are deactivated, removed grants stay inactive.
// EN: Children never inherit their parent's permissions: the chain only says who answers to whom.
const express = require('express');
const db = require('../db');
const { evento } = require('../lib/events');
const { exigirPermiso } = require('../../shared/auth');
const { ROL_BASE } = require('../../shared/roles');

const r = express.Router();
const VER = exigirPermiso('usuarios.admin', 'permisos.admin'), CAMBIAR = exigirPermiso('permisos.admin');
const texto = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

// Roles con su nivel en la cadena (1 = Administrador o Externo), sus cuentas activas y sus hijos activos.
// EN: Roles with their chain level (1 = Administrador or Externo), active accounts and active children.
const LISTA = `WITH RECURSIVE cadena AS (
    SELECT "RolNom" AS n, 1 AS nivel FROM "Rol" WHERE "RolPadNom" IS NULL
    UNION ALL SELECT x."RolNom", c.nivel + 1 FROM "Rol" x JOIN cadena c ON x."RolPadNom" = c.n)
  SELECT r."RolNom", r."RolEti", r."RolDes", r."RolPadNom", r."RolExt", r."RolBas", r."RolAct", c.nivel,
    (SELECT COUNT(*)::int FROM "Cuenta" k WHERE k."CueRolNom" = r."RolNom" AND k."CueAct") AS cuentas,
    (SELECT COUNT(*)::int FROM "Rol" h WHERE h."RolPadNom" = r."RolNom" AND h."RolAct") AS hijos
  FROM "Rol" r JOIN cadena c ON c.n = r."RolNom"`;
const listar = () => db.all(`${LISTA} ORDER BY r."RolExt", c.nivel, lower(r."RolEti")`);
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
// El padre debe estar activo y ser del mismo tipo. Los internos nuevos van debajo de cualquier interno salvo el
// Administrador (el nivel 2 es solo el Gerente). Un rol no puede quedar debajo de sí mismo ni de sus descendientes.
// EN: The parent must be active and of the same type; internal roles never hang directly from Administrador; no cycles.
async function revisarPadre(padre, externo, propio = null) {
  const p = await uno(padre);
  if (!p) return 'El rol padre no existe';
  if (!p.activo) return `El rol padre «${p.etiqueta}» está desactivado`;
  if (p.externo !== externo) return externo ? 'Un rol externo va debajo de Externo o de otro rol externo' : 'Un rol interno va debajo de un rol interno';
  if (!externo && p.nombre === ROL_BASE.ADMIN) return 'Debajo del Administrador solo está el Gerente: elige el Gerente u otro rol interno como padre';
  if (propio) {
    const ciclo = await db.get(`WITH RECURSIVE sube AS (SELECT $1::text AS n UNION ALL SELECT x."RolPadNom" FROM "Rol" x JOIN sube s ON x."RolNom" = s.n WHERE x."RolPadNom" IS NOT NULL)
      SELECT 1 FROM sube WHERE n = $2`, [padre, propio]);
    if (ciclo) return 'Un rol no puede quedar debajo de sí mismo ni de uno de sus roles hijos';
  }
  return null;
}

r.get('/roles', VER, async (req, res) => res.json(await listar()));

r.post('/roles', CAMBIAR, async (req, res) => {
  const b = req.body || {};
  const etiqueta = texto(b.etiqueta, 41), descripcion = texto(b.descripcion, 201), padre = String(b.padre || '');
  const mal = await revisarEtiqueta(etiqueta);
  if (mal) return res.status(mal.startsWith('Ya existe') ? 409 : 400).json({ error: mal });
  if (descripcion.length > 200) return res.status(400).json({ error: 'La descripción admite hasta 200 caracteres' });
  const p = await uno(padre);
  if (!p) return res.status(400).json({ error: 'Elige el rol padre' });
  const malPadre = await revisarPadre(padre, p.externo);
  if (malPadre) return res.status(400).json({ error: malPadre });
  const nombre = await nuevoIdentificador(etiqueta);
  try {
    await db.run('INSERT INTO "Rol"("RolNom", "RolEti", "RolDes", "RolPadNom", "RolExt", "RolCrePor") VALUES ($1,$2,$3,$4,$5,$6)',
      [nombre, etiqueta, descripcion, padre, p.externo, req.usuario.id]);
  } catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'Ya existe un rol con ese nombre' }); throw e; }
  await evento(db, req, { tipo: 'rol_creado', actorId: req.usuario.id, detalle: `${nombre} «${etiqueta}» bajo ${padre}${p.externo ? ' (externo)' : ''}` });
  res.status(201).json(await uno(nombre));
});

// Cambia nombre visible, descripción, padre o estado. Los de base no cambian de padre ni se desactivan.
// EN: Changes visible name, description, parent or status. Base roles never change parent nor get deactivated.
r.patch('/roles/:nombre', CAMBIAR, async (req, res) => {
  const actual = await uno(req.params.nombre);
  if (!actual) return res.status(404).json({ error: 'El rol no existe' });
  const b = req.body || {}, cambios = {}, detalle = [];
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
  if ('padre' in b && b.padre !== actual.padre) {
    if (actual.base) return res.status(400).json({ error: `«${actual.etiqueta}» es un rol de base: su lugar en la cadena no cambia` });
    const mal = await revisarPadre(String(b.padre || ''), actual.externo, actual.nombre);
    if (mal) return res.status(400).json({ error: mal });
    cambios.RolPadNom = b.padre; detalle.push(`padre ${actual.padre}→${b.padre}`);
  }
  let tipo = 'rol_modificado';
  if ('activo' in b && b.activo !== actual.activo) {
    if (typeof b.activo !== 'boolean') return res.status(400).json({ error: 'Estado inválido' });
    if (!b.activo) {
      if (actual.base) return res.status(400).json({ error: `«${actual.etiqueta}» es un rol de base: no se desactiva` });
      if (actual.cuentas) return res.status(409).json({ error: `«${actual.etiqueta}» tiene ${actual.cuentas === 1 ? 'una cuenta activa' : `${actual.cuentas} cuentas activas`}: cámbiales el rol o desactívalas primero` });
      if (actual.hijos) return res.status(409).json({ error: `«${actual.etiqueta}» tiene roles hijos activos: muévelos a otro padre o desactívalos primero` });
    } else {
      const padre = await uno(cambios.RolPadNom ?? actual.padre);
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

// Roles, permisos (por pantalla) y asignaciones activas. Ven usuarios.admin o permisos.admin.
// EN: Roles, permissions (by screen) and active grants. usuarios.admin or permisos.admin can view.
r.get('/permisos', VER, async (req, res) => {
  const [roles, permisos, asignados] = await Promise.all([listar(),
    db.all('SELECT "PrmCod", "PrmDes", "PrmPan", "PrmCla", "PrmAlc", "PrmOrd" FROM "Permiso" ORDER BY "PrmOrd", "PrmCod"'),
    db.all('SELECT "RolPrmRolNom", "RolPrmPrmCod" FROM "RolPermiso" WHERE "RolPrmAct"')]);
  res.json({ roles, permisos, asignados });
});

// Da o quita uno o varios permisos a un rol («Control total» manda los de una pantalla). Todo o nada.
// EN: Grants or removes one or several permissions («Control total» sends a whole screen). All or nothing.
r.put('/permisos', CAMBIAR, async (req, res) => {
  const b = req.body || {}, otorgado = b.otorgado;
  const lista = [...new Set(Array.isArray(b.permisos) ? b.permisos.map(String) : [String(b.permiso || '')])];
  if (typeof otorgado !== 'boolean') return res.status(400).json({ error: 'Falta indicar si se otorga o se quita' });
  if (!lista.length || lista.length > 50) return res.status(400).json({ error: 'Indica los permisos' });
  const rol = await uno(String(b.rol || ''));
  if (!rol) return res.status(400).json({ error: 'Rol o permiso inexistente' });
  if (rol.nombre === ROL_BASE.ADMIN) return res.status(400).json({ error: 'El administrador siempre tiene todos los permisos' });
  if (!rol.activo) return res.status(400).json({ error: `«${rol.etiqueta}» está desactivado: actívalo para cambiar sus permisos` });
  const permisos = await db.all('SELECT "PrmCod", "PrmDes", "PrmAlc" FROM "Permiso" WHERE "PrmCod" = ANY($1)', [lista]);
  if (permisos.length !== lista.length) return res.status(400).json({ error: 'Rol o permiso inexistente' });
  if (otorgado) {
    const fuera = permisos.filter(p => p.alcance !== 'ambos' && p.alcance !== (rol.externo ? 'portal' : 'interno'));
    if (fuera.length) return res.status(400).json({ error: rol.externo
      ? `«${rol.etiqueta}» es un rol externo: no recibe permisos del apartado principal (darían acceso a los productos, las categorías y los datos de todos los proveedores). No se otorga: ${fuera.map(p => p.descripcion).join('; ')}`
      : `«${rol.etiqueta}» es un rol interno: los permisos del portal de proveedores no aplican. No se otorga: ${fuera.map(p => p.descripcion).join('; ')}` });
  }
  const cambiados = await db.tx(async t => {
    const hechos = [];
    for (const p of lista) {
      const f = otorgado
        ? await t.run(`INSERT INTO "RolPermiso"("RolPrmRolNom", "RolPrmPrmCod", "RolPrmCrePor") VALUES ($1,$2,$3)
            ON CONFLICT ("RolPrmRolNom", "RolPrmPrmCod") DO UPDATE SET "RolPrmAct" = true, "RolPrmActEn" = now(), "RolPrmActPor" = $3 WHERE NOT "RolPermiso"."RolPrmAct"`, [rol.nombre, p, req.usuario.id])
        : await t.run(`UPDATE "RolPermiso" SET "RolPrmAct" = false, "RolPrmActEn" = now(), "RolPrmActPor" = $3 WHERE "RolPrmRolNom" = $1 AND "RolPrmPrmCod" = $2 AND "RolPrmAct"`, [rol.nombre, p, req.usuario.id]);
      if (f.rowCount) hechos.push(p);
    }
    return hechos;
  });
  if (cambiados.length) await evento(db, req, { tipo: 'permisos_modificados', actorId: req.usuario.id, detalle: `${otorgado ? 'otorgó' : 'quitó'} ${cambiados.join(', ')} a ${rol.nombre}` });
  // Rige para quien entre o renueve desde ahora (máx. 10 min).
  // EN: Applies to anyone who logs in or refreshes from now on (10 min max).
  res.json({ rol: rol.nombre, permiso: lista.length === 1 ? lista[0] : undefined, permisos: lista, otorgado, cambiados });
});

module.exports = { router: r, uno, asignable };
