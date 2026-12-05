// Administración de usuarios y permisos. Coordina las dos bases SIN mezclarlas:
// la cuenta (correo, rol, estado, contraseña) vive en identidad; el perfil (datos personales) vive en el negocio.
const express = require('express');
const logos = require('../logos');
const { requireAuth, requirePermiso } = require('../../compartido/auth');
const V = require('../../compartido/validaciones');
const { perfil } = require('../nombres');
const { col } = require('../../compartido/columnas');
const P = c => col('negocio', 'perfil', c);

const { identidad } = require('../identidad');
const E = require('../empresas');
const CAMPOS_PERFIL = ['nombre', 'apellidos', 'telefono', 'tipo_doc', 'numero_doc', 'cargo', 'ciudad', 'direccion'];
const CAMPOS_CUENTA = ['email', 'rol', 'activo'];
const COLUMNAS = ['cuenta_id', 'nombre', 'apellidos', 'telefono', 'foto_id', 'tipo_doc', 'numero_doc', 'cargo', 'ciudad', 'direccion'].map(P).join(', ');

// Valida los datos personales que vengan en el cuerpo. Devuelve { error } o { datos } con SOLO lo recibido ('' = dejar vacío).
function validarPerfil(b, { creando = false } = {}) {
  const datos = {}, falla = error => ({ error });
  if (creando || 'nombre' in b) { datos.nombre = V.texto(b.nombre, 1, 80); if (!datos.nombre) return falla('El nombre es obligatorio (máximo 80 caracteres)'); }
  if (creando || 'apellidos' in b) { datos.apellidos = V.texto(b.apellidos, 1, 80); if (!datos.apellidos) return falla('Los apellidos son obligatorios (máximo 80 caracteres)'); }
  if ('telefono' in b) { const t = V.telefono(b.telefono); if (t?.error) return falla(t.error); datos.telefono = t; }
  if ('tipo_doc' in b) { const t = V.tipoDoc(b.tipo_doc); if (t?.error) return falla(t.error); datos.tipo_doc = t; }
  if ('numero_doc' in b) { const t = V.numeroDoc(b.numero_doc); if (t?.error) return falla(t.error); datos.numero_doc = t; }
  if ('cargo' in b) { datos.cargo = V.opcional(b.cargo, 80); if (datos.cargo === null) return falla('El cargo admite hasta 80 caracteres'); }
  if ('ciudad' in b) { datos.ciudad = V.opcional(b.ciudad, 80); if (datos.ciudad === null) return falla('La ciudad admite hasta 80 caracteres'); }
  if ('direccion' in b) { datos.direccion = V.opcional(b.direccion, 160); if (datos.direccion === null) return falla('La dirección admite hasta 160 caracteres'); }
  if (datos.numero_doc && !(datos.tipo_doc ?? b.tipo_doc)) return falla('Indica el tipo de documento');
  return { datos };
}

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(requireAuth());
  const auditar = (req, accion, detalle) => negocio.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1,$2,'usuario',$3)`, [req.user.id, accion, detalle]);
  const columnasVacias = datos => Object.entries(datos).map(([c, v]) => [c, v === '' ? null : v]);

  // 5B: la cuenta de un proveedor es DE LA EMPRESA. 5B.4: cada empresa tiene hasta dos cuentas (ver src/empresas.js):
  // CONTACTO (PrvCueId; sus datos son los de la persona de contacto actual) y TITULAR (PrvTitCueId; cambia al contacto).
  // Valida el vínculo cuenta-empresa antes de tocar nada. empresaId null = sin empresa. Devuelve un mensaje de error o null.
  async function revisarEmpresa(cuentaId, empresaId, rol, tipo) {
    if (empresaId === null) return null;
    if (!Number.isInteger(empresaId) || empresaId < 1) return 'La empresa proveedora no es válida';
    if (!E.TIPOS.includes(tipo)) return 'El tipo de cuenta de la empresa debe ser «contacto» (Personal) o «titular»';
    if (rol !== 'proveedor') return 'Solo una cuenta con rol Proveedor se vincula a una empresa proveedora';
    const e = await negocio.get('SELECT "PrvId", "PrvNom", "PrvAct", "PrvCueId", "PrvTitCueId" FROM "Proveedor" WHERE "PrvId" = $1', [empresaId]);
    if (!e) return 'La empresa proveedora no existe';
    if (tipo === 'contacto' && e.cuenta_id && e.cuenta_id !== cuentaId) return `${e.nombre} ya tiene su personal. Si cambió la persona, usa «Cambiar personal» en esa cuenta.`;
    if (tipo === 'titular' && e.titular_id && e.titular_id !== cuentaId) return `${e.nombre} ya tiene su titular. Si cambió, quita primero la empresa de la cuenta del titular anterior.`;
    return null;
  }
  const yaTiene = msg => /ya tiene su/.test(msg);
  const leerEmpresaId = b => (!('empresa_id' in b) ? undefined : b.empresa_id === null || b.empresa_id === '' ? null : Number(b.empresa_id));
  const leerTipo = b => b.empresa_tipo ?? 'contacto';

  r.get('/usuarios', requirePermiso('usuarios.admin'), async (req, res) => {
    const [cuentas, perfiles, empresas] = await Promise.all([identidad(req, 'GET', '/cuentas'), negocio.all(`SELECT ${COLUMNAS} FROM "Perfil"`),
      negocio.all('SELECT "PrvId", "PrvNom", "PrvCueId", "PrvTitCueId", "PrvLogArc" FROM "Proveedor" WHERE "PrvCueId" IS NOT NULL OR "PrvTitCueId" IS NOT NULL')]);
    const p = new Map(perfiles.map(x => [x.cuenta_id, x])), e = new Map();
    for (const x of empresas) {
      const emp = { id: x.id, nombre: x.nombre, logo_url: logos.urlProveedor(x.logo_archivo) };
      if (x.cuenta_id) e.set(x.cuenta_id, { ...emp, tipo: 'contacto' });
      if (x.titular_id) e.set(x.titular_id, { ...emp, tipo: 'titular', sinPersonal: !x.cuenta_id });
    }
    // 5B.1: la cuenta de una empresa proveedora se muestra con el logo de la empresa
    const fotoDe = c => (c.rol === 'proveedor' ? { foto_id: null, foto_url: e.get(c.id)?.logo_url || null } : {});
    res.json(cuentas.map(c => ({ ...perfil({ ...(p.get(c.id) || {}), ...fotoDe(c), id: c.id, email: c.email, rol: c.rol, nombre: p.get(c.id)?.nombre || '', apellidos: p.get(c.id)?.apellidos || '' }),
      activo: c.activo, debeCambiarClave: c.debe_cambiar_clave, ultimoAcceso: c.ultimo_acceso, creadaEn: c.creada_en, bloqueadaHasta: c.bloqueado_hasta,
      empresa: e.get(c.id) ? { id: e.get(c.id).id, nombre: e.get(c.id).nombre, tipo: e.get(c.id).tipo, ...(e.get(c.id).tipo === 'titular' ? { sinPersonal: e.get(c.id).sinPersonal } : {}) } : null })));
  });

  // Empresas proveedoras (5B.12: también las inactivas: desactivar solo impide los pedidos), para vincular una cuenta (cuentaId y titularId: las que ya tienen, si tienen)
  r.get('/usuarios/empresas', requirePermiso('usuarios.admin'), async (req, res) =>
    res.json((await negocio.all('SELECT "PrvId", "PrvNom", "PrvAct", "PrvCueId", "PrvTitCueId" FROM "Proveedor" ORDER BY "PrvNom"'))
      .map(x => ({ id: x.id, nombre: x.nombre, activo: x.activo, cuentaId: x.cuenta_id, titularId: x.titular_id }))));

  // Cambió la persona que atiende por parte del proveedor: la cuenta (de la empresa) sigue, con la nueva persona de contacto.
  // 5B.4: la persona anterior queda inactiva en el historial (no se borra), se restablece la clave (se cierran sus sesiones),
  // la clave temporal le llega a la nueva persona y se avisa a quienes administran proveedores y al titular.
  r.post('/usuarios/:id/cambiar-contacto', requirePermiso('usuarios.admin'), async (req, res) => {
    const b = req.body || {};
    const extra = Object.keys(b).filter(k => !['nombre', 'apellidos', 'telefono', 'email'].includes(k));
    if (extra.length) return res.status(400).json({ error: `Campo no permitido: ${extra.join(', ')}` });
    const empresa = await E.empresaDeCuenta(negocio, req.params.id);
    if (!empresa || empresa.tipo_cuenta !== 'contacto') return res.status(400).json({ error: 'Solo se usa en la cuenta del personal de una empresa proveedora' });
    const { error, datos } = validarPerfil({ nombre: b.nombre, apellidos: b.apellidos, telefono: b.telefono ?? '' }, { creando: true });
    if (error) return res.status(400).json({ error });
    const out = await E.cambiarContacto(negocio, req, { empresa, datos, email: b.email });
    res.json({ ...out, empresa: { id: empresa.id, nombre: empresa.nombre } });
  });

  // 5B.10: el administrador agrega el Personal de una empresa que no lo tiene, o lo cambia si ya tiene (desde Usuarios o el
  // detalle del proveedor; igual que el titular desde Mi empresa). Agregar exige correo; al cambiar, el correo es opcional.
  r.post('/usuarios/empresas/:id/personal', requirePermiso('usuarios.admin'), async (req, res) => {
    const b = req.body || {};
    const extra = Object.keys(b).filter(k => !['nombre', 'apellidos', 'telefono', 'email'].includes(k));
    if (extra.length) return res.status(400).json({ error: `Campo no permitido: ${extra.join(', ')}` });
    const id = Number(req.params.id);
    const empresa = Number.isInteger(id) && id > 0 ? await negocio.get('SELECT "PrvId", "PrvNom", "PrvAct", "PrvCueId", "PrvTitCueId" FROM "Proveedor" WHERE "PrvId" = $1', [id]) : null;
    if (!empresa) return res.status(404).json({ error: 'La empresa proveedora no existe' });
    const { error, datos } = validarPerfil({ nombre: b.nombre, apellidos: b.apellidos, telefono: b.telefono ?? '' }, { creando: true });
    if (error) return res.status(400).json({ error });
    if (empresa.cuenta_id) {
      const out = await E.cambiarContacto(negocio, req, { empresa, datos, email: b.email });
      return res.json({ ...out, nueva: false, empresa: { id: empresa.id, nombre: empresa.nombre } });
    }
    if (!String(b.email || '').trim()) return res.status(400).json({ error: 'Escribe el correo de la persona: con él entrará al sistema' });
    const out = await E.agregarContacto(negocio, req, { empresa, datos, email: b.email });
    res.status(201).json({ ...out, nueva: true, empresa: { id: empresa.id, nombre: empresa.nombre } });
  });

  r.post('/usuarios', requirePermiso('usuarios.admin'), async (req, res) => {
    const b = req.body || {};
    const extra = Object.keys(b).filter(k => ![...CAMPOS_PERFIL, ...CAMPOS_CUENTA, 'empresa_id', 'empresa_tipo'].includes(k));
    if (extra.length) return res.status(400).json({ error: `Campo no permitido: ${extra.join(', ')}` });
    const { error, datos } = validarPerfil(b, { creando: true });
    if (error) return res.status(400).json({ error });
    const empresaId = leerEmpresaId(b) ?? null;
    const errEmpresa = await revisarEmpresa(null, empresaId, b.rol, leerTipo(b));
    if (errEmpresa) return res.status(empresaId && yaTiene(errEmpresa) ? 409 : 400).json({ error: errEmpresa });
    const c = await identidad(req, 'POST', '/cuentas', { email: b.email, rol: b.rol });
    try {
      const cols = ['cuenta_id', ...Object.keys(datos)], vals = [c.id, ...columnasVacias(datos).map(x => x[1])];
      await negocio.run(`INSERT INTO "Perfil"(${cols.map(P).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, vals);   // columnas de la lista fija
    } catch (e) {                                   // si falla el perfil no dejamos una cuenta huérfana con acceso
      await identidad(req, 'PATCH', `/cuentas/${c.id}`, { activo: false }).catch(() => {});
      throw e;
    }
    if (empresaId) await E.vincular(negocio, { cuentaId: c.id, empresaId, tipo: leerTipo(b), porId: req.user.id });
    await auditar(req, 'usuario_creado', `${c.email} (${c.rol})${empresaId ? ` · empresa ${empresaId} (${leerTipo(b)})` : ''}`);
    res.status(201).json({ id: c.id, email: c.email, rol: c.rol, claveTemporal: c.claveTemporal, correo: c.correo });
  });

  r.patch('/usuarios/:id', requirePermiso('usuarios.admin'), async (req, res) => {
    const b = req.body || {};
    const extra = Object.keys(b).filter(k => ![...CAMPOS_PERFIL, ...CAMPOS_CUENTA, 'empresa_id', 'empresa_tipo'].includes(k));
    if (extra.length) return res.status(400).json({ error: `Campo no permitido: ${extra.join(', ')}` });
    const { error, datos } = validarPerfil(b);
    if (error) return res.status(400).json({ error });
    const empresaId = leerEmpresaId(b);
    if (!Object.keys(datos).length && !CAMPOS_CUENTA.some(k => k in b) && empresaId === undefined) return res.status(400).json({ error: 'No hay cambios para guardar' });
    if (empresaId !== undefined) {   // se valida con el rol que quedará (el nuevo o el actual)
      const rol = b.rol ?? (await identidad(req, 'GET', '/cuentas')).find(c => c.id === req.params.id)?.rol;
      const errEmpresa = await revisarEmpresa(req.params.id, empresaId, rol, leerTipo(b));
      if (errEmpresa) return res.status(yaTiene(errEmpresa) ? 409 : 400).json({ error: errEmpresa });
    }
    const cuenta = {}; for (const k of CAMPOS_CUENTA) if (k in b) cuenta[k] = b[k];
    if (Object.keys(cuenta).length) await identidad(req, 'PATCH', `/cuentas/${req.params.id}`, cuenta);   // si identidad rechaza, el perfil no se toca
    if (Object.keys(datos).length) {
      const pares = columnasVacias(datos);
      const vals = [...pares.map(x => x[1]), req.params.id];
      await negocio.run(`UPDATE "Perfil" SET ${pares.map(([c], i) => `${P(c)} = $${i + 1}`).join(', ')} WHERE "PerCueId" = $${vals.length}`, vals);
    }
    if (empresaId !== undefined) await E.vincular(negocio, { cuentaId: req.params.id, empresaId, tipo: leerTipo(b), porId: req.user.id });
    else if ('rol' in b && b.rol !== 'proveedor') await E.vincular(negocio, { cuentaId: req.params.id, empresaId: null, porId: req.user.id });   // deja de ser proveedor: se desvincula
    await auditar(req, 'usuario_modificado', `${req.params.id}: ${Object.keys(b).join(', ')}`);
    res.json({ ok: true });
  });

  r.post('/usuarios/:id/reset-clave', requirePermiso('usuarios.admin'), async (req, res) => {
    const out = await identidad(req, 'POST', `/cuentas/${req.params.id}/reset-clave`);
    await auditar(req, 'clave_restablecida', req.params.id);
    res.json(out);
  });

  r.post('/usuarios/:id/desbloquear', requirePermiso('usuarios.admin'), async (req, res) => {
    const out = await identidad(req, 'POST', `/cuentas/${encodeURIComponent(req.params.id)}/desbloquear`);
    await auditar(req, 'cuenta_desbloqueada', out.email);
    res.json(out);
  });

  // Correo de avisos: lo envía identidad (la única que tiene la clave); aquí solo se consulta y se prueba
  r.get('/correo', requirePermiso('parametros.admin'), async (req, res) => res.json(await identidad(req, 'GET', '/correo')));
  r.post('/correo/prueba', requirePermiso('parametros.admin'), async (req, res) =>
    res.json(await identidad(req, 'POST', '/correo/prueba', { para: req.body?.para }, 40000)));   // el envío puede tardar hasta 15 s

  r.get('/permisos', requirePermiso('usuarios.admin', 'permisos.admin'), async (req, res) => res.json(await identidad(req, 'GET', '/permisos')));
  r.put('/permisos', requirePermiso('permisos.admin'), async (req, res) => {
    const out = await identidad(req, 'PUT', '/permisos', req.body);
    await auditar(req, 'permisos_modificados', JSON.stringify(req.body));
    res.json(out);
  });
  return r;
};
module.exports.validarPerfil = validarPerfil;   // 5B.4: también lo usa «Mi empresa» al cambiar la persona de contacto
