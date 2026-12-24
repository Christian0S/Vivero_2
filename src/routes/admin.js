// Administración de usuarios y permisos. Coordina las dos bases SIN mezclarlas:
// la cuenta (correo, rol, estado, contraseña) vive en identidad; el perfil (datos personales) vive en el negocio.
const express = require('express');
const logos = require('../logos');
const { exigirSesion, exigirPermiso, tiene } = require('../../shared/auth');
const V = require('../../shared/validation');
const { perfil } = require('../names');
const { col } = require('../../shared/columns');
const P = c => col('negocio', 'perfil', c);

const { identidad } = require('../identity');
const E = require('../companies');
const D = require('../duplicates');
const CAMPOS_PERFIL = ['nombre', 'apellidos', 'telefono', 'tipo_doc', 'numero_doc', 'cargo', 'ciudad', 'direccion'];
const CAMPOS_CUENTA = ['email', 'rol', 'activo'];
const COLUMNAS = ['cuenta_id', 'nombre', 'apellidos', 'telefono', 'foto_id', 'tipo_doc', 'numero_doc', 'cargo', 'ciudad', 'direccion'].map(P).join(', ');

// Valida los datos personales del cuerpo; devuelve { error } o { datos } con SOLO lo recibido ('' = vaciar).
// EN: Validates personal data in the body; returns { error } or { datos } with ONLY what was sent ('' = clear).
function validarPerfil(b, { creando = false } = {}) {
  const datos = {}, falla = error => ({ error });
  if (creando || 'nombre' in b) { datos.nombre = V.nombrePersona(b.nombre, 1, 80); if (!datos.nombre) return falla('El nombre es obligatorio (máximo 80 caracteres)'); }
  if (creando || 'apellidos' in b) { datos.apellidos = V.nombrePersona(b.apellidos, 1, 80); if (!datos.apellidos) return falla('Los apellidos son obligatorios (máximo 80 caracteres)'); }
  if ('telefono' in b) { const t = V.telefono(b.telefono); if (t?.error) return falla(t.error); datos.telefono = t; }
  if ('tipo_doc' in b) { const t = V.tipoDoc(b.tipo_doc); if (t?.error) return falla(t.error); datos.tipo_doc = t; }
  if ('numero_doc' in b) { const t = V.numeroDoc(b.numero_doc, datos.tipo_doc); if (t?.error) return falla(t.error); datos.numero_doc = t; }
  if ('cargo' in b) { datos.cargo = V.opcional(b.cargo, 80); if (datos.cargo === null) return falla('El cargo admite hasta 80 caracteres'); }
  if ('ciudad' in b) { datos.ciudad = V.opcional(b.ciudad, 80); if (datos.ciudad === null) return falla('La ciudad admite hasta 80 caracteres'); }
  if ('direccion' in b) { datos.direccion = V.opcional(b.direccion, 160); if (datos.direccion === null) return falla('La dirección admite hasta 160 caracteres'); }
  if (datos.numero_doc && !(datos.tipo_doc ?? b.tipo_doc)) return falla('Indica el tipo de documento');
  return { datos };
}

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion());
  // Lo de roles y permisos va en su propio módulo de la auditoría. | EN: Roles and permissions get their own audit module.
  const auditar = (req, accion, detalle, entidad = 'usuario') => negocio.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1,$2,$3,$4)`,
    [req.usuario.id, accion, entidad, detalle]);
  const columnasVacias = datos => Object.entries(datos).map(([c, v]) => [c, v === '' ? null : v]);

  // La cuenta de un proveedor es DE LA EMPRESA, y cada empresa tiene hasta dos cuentas (ver src/companies.js): CONTACTO
  // (PrvCueId; sus datos son los de la persona de contacto actual) y TITULAR (PrvTitCueId; cambia al contacto). Valida
  // el vínculo cuenta-empresa antes de tocar nada. empresaId null = sin empresa. Devuelve un mensaje de error o null.
  // Un rol es externo (portal de proveedores) según identidad, que es donde viven los roles.
  // EN: Whether a role is external (supplier portal) comes from identity, where roles live.
  const esExterno = async (req, rol) => !!(await identidad(req, 'GET', '/roles')).find(x => x.nombre === rol)?.externo;
  async function revisarEmpresa(req, cuentaId, empresaId, rol, tipo) {
    if (empresaId === null) return null;
    if (!Number.isInteger(empresaId) || empresaId < 1) return 'La empresa proveedora no es válida';
    if (!E.TIPOS.includes(tipo)) return 'El tipo de cuenta de la empresa debe ser «contacto» (Personal) o «titular»';
    if (!(await esExterno(req, rol))) return 'Solo una cuenta con un rol externo (por ejemplo, Proveedor) se vincula a una empresa proveedora';
    const e = await negocio.get('SELECT "PrvId", "PrvNom", "PrvAct", "PrvCueId", "PrvTitCueId" FROM "Proveedor" WHERE "PrvId" = $1', [empresaId]);
    if (!e) return 'La empresa proveedora no existe';
    if (tipo === 'contacto' && e.cuenta_id && e.cuenta_id !== cuentaId) return `${e.nombre} ya tiene su personal. Si cambió la persona, usa «Cambiar personal» en esa cuenta.`;
    if (tipo === 'titular' && e.titular_id && e.titular_id !== cuentaId) return `${e.nombre} ya tiene su titular. Si cambió, quita primero la empresa de la cuenta del titular anterior.`;
    return null;
  }
  const yaTiene = msg => /ya tiene su/.test(msg);
  const leerEmpresaId = b => (!('empresa_id' in b) ? undefined : b.empresa_id === null || b.empresa_id === '' ? null : Number(b.empresa_id));
  const leerTipo = b => b.empresa_tipo ?? 'contacto';

  r.get('/usuarios', exigirPermiso('usuarios.ver', 'usuarios.desbloquear'), async (req, res) => {
    const [cuentas, perfiles, empresas, numeros, contactos] = await Promise.all([identidad(req, 'GET', '/cuentas'), negocio.all(`SELECT ${COLUMNAS} FROM "Perfil"`),
      negocio.all('SELECT "PrvId", "PrvNom", "PrvCueId", "PrvTitCueId", "PrvLogArc" FROM "Proveedor" WHERE "PrvCueId" IS NOT NULL OR "PrvTitCueId" IS NOT NULL'),
      negocio.all('SELECT "PrvId", "PrvTel", "PrvWha" FROM "Proveedor" WHERE "PrvTel" IS NOT NULL OR "PrvWha" IS NOT NULL'),
      negocio.all('SELECT DISTINCT "PrvConPrvId", "PrvConCueId" FROM "ProveedorContacto"')]);
    const p = new Map(perfiles.map(x => [x.cuenta_id, x])), e = new Map();
    for (const x of empresas) {
      const emp = { id: x.id, nombre: x.nombre, logo_url: logos.urlProveedor(x.logo_archivo) };
      if (x.cuenta_id) e.set(x.cuenta_id, { ...emp, tipo: 'contacto' });
      if (x.titular_id) e.set(x.titular_id, { ...emp, tipo: 'titular', sinPersonal: !x.cuenta_id });
    }
    // La cuenta de una empresa proveedora se muestra con el logo de la empresa.
    // EN: A supplier company's account is shown with the company logo.
    const fotoDe = c => (c.rolExterno ? { foto_id: null, foto_url: e.get(c.id)?.logo_url || null } : {});
    // Teléfono que también tiene otra persona o un proveedor que no es de su misma empresa: solo se avisa.
    // EN: Phone also held by another person or by a supplier outside their own company: warning only.
    const suyas = new Map();
    const deEmpresa = (cuenta, empresa) => { if (cuenta) suyas.set(cuenta, (suyas.get(cuenta) || new Set()).add(empresa)); };
    for (const x of empresas) { deEmpresa(x.cuenta_id, x.id); deEmpresa(x.titular_id, x.id); }
    for (const k of contactos) deEmpresa(k.cuenta_id, k.proveedor_id);
    const mismaEmpresa = (a, b) => [...(suyas.get(a) || [])].some(x => suyas.get(b)?.has(x));
    const telefonoRepetido = id => {
      const t = p.get(id)?.telefono;
      return !!t && (perfiles.some(o => o.telefono === t && o.cuenta_id !== id && !mismaEmpresa(id, o.cuenta_id))
        || numeros.some(x => (x.telefono === t || x.whatsapp === t) && !suyas.get(id)?.has(x.id)));
    };
    res.json(cuentas.map(c => ({ ...perfil({ ...(p.get(c.id) || {}), ...fotoDe(c), id: c.id, email: c.email, rol: c.rol, rolNombre: c.rolNombre, externo: c.rolExterno, nombre: p.get(c.id)?.nombre || '', apellidos: p.get(c.id)?.apellidos || '' }),
      activo: c.activo, telefonoRepetido: telefonoRepetido(c.id), debeCambiarClave: c.debe_cambiar_clave, preguntasCompletas: c.preguntasCompletas, recuperacionBloqueada: c.recuperacionBloqueada, dosPasos: c.dosPasos, ultimoAcceso: c.ultimo_acceso, creadaEn: c.creada_en, bloqueadaHasta: c.bloqueado_hasta,
      empresa: e.get(c.id) ? { id: e.get(c.id).id, nombre: e.get(c.id).nombre, tipo: e.get(c.id).tipo, ...(e.get(c.id).tipo === 'titular' ? { sinPersonal: e.get(c.id).sinPersonal } : {}) } : null })));
  });

  // Empresas proveedoras (también inactivas) para vincular una cuenta; cuentaId y titularId: las que ya tienen.
  // EN: Supplier companies (inactive too) to link an account; cuentaId and titularId: existing ones.
  r.get('/usuarios/empresas', exigirPermiso('usuarios.crear', 'usuarios.editar'), async (req, res) =>
    res.json((await negocio.all('SELECT "PrvId", "PrvNom", "PrvAct", "PrvCueId", "PrvTitCueId" FROM "Proveedor" ORDER BY "PrvNom"'))
      .map(x => ({ id: x.id, nombre: x.nombre, activo: x.activo, cuentaId: x.cuenta_id, titularId: x.titular_id }))));

  // Cambió la persona que atiende por parte del proveedor: la cuenta (de la empresa) sigue, con la nueva persona de
  // contacto. La persona anterior queda inactiva en el historial (no se borra), se restablece la clave (se cierran sus
  // sesiones), la clave temporal le llega a la nueva persona y se avisa a quienes administran proveedores y al Titular.
  r.post('/usuarios/:id/cambiar-contacto', exigirPermiso('usuarios.editar'), async (req, res) => {
    const b = req.body || {};
    const extra = Object.keys(b).filter(k => !['nombre', 'apellidos', 'telefono', 'email'].includes(k));
    if (extra.length) return res.status(400).json({ error: `Campo no permitido: ${extra.join(', ')}` });
    const empresa = await E.empresaDeCuenta(negocio, req.params.id);
    if (!empresa || empresa.tipo_cuenta !== 'contacto') return res.status(400).json({ error: 'Solo se usa en la cuenta del personal de una empresa proveedora' });
    const { error, datos } = validarPerfil({ nombre: b.nombre, apellidos: b.apellidos, telefono: b.telefono ?? '' }, { creando: true });
    if (error) return res.status(400).json({ error });
    const salida = await E.cambiarContacto(negocio, req, { empresa, datos, email: b.email });
    res.json({ ...salida, empresa: { id: empresa.id, nombre: empresa.nombre } });
  });

  // El administrador agrega el Personal de una empresa que no lo tiene, o lo cambia si ya tiene (desde Usuarios o la
  // ficha del proveedor; igual que el Titular desde Mi empresa). Agregar exige correo; al cambiar, el correo es
  // opcional.
  r.post('/usuarios/empresas/:id/personal', exigirPermiso('usuarios.editar'), async (req, res) => {
    const b = req.body || {};
    const extra = Object.keys(b).filter(k => !['nombre', 'apellidos', 'telefono', 'email'].includes(k));
    if (extra.length) return res.status(400).json({ error: `Campo no permitido: ${extra.join(', ')}` });
    const id = Number(req.params.id);
    const empresa = Number.isInteger(id) && id > 0 ? await negocio.get('SELECT "PrvId", "PrvNom", "PrvAct", "PrvCueId", "PrvTitCueId" FROM "Proveedor" WHERE "PrvId" = $1', [id]) : null;
    if (!empresa) return res.status(404).json({ error: 'La empresa proveedora no existe' });
    const { error, datos } = validarPerfil({ nombre: b.nombre, apellidos: b.apellidos, telefono: b.telefono ?? '' }, { creando: true });
    if (error) return res.status(400).json({ error });
    if (empresa.cuenta_id) {
      const salida = await E.cambiarContacto(negocio, req, { empresa, datos, email: b.email });
      return res.json({ ...salida, nueva: false, empresa: { id: empresa.id, nombre: empresa.nombre } });
    }
    if (!String(b.email || '').trim()) return res.status(400).json({ error: 'Escribe el correo de la persona: con él entrará al sistema' });
    const salida = await E.agregarContacto(negocio, req, { empresa, datos, email: b.email });
    res.status(201).json({ ...salida, nueva: true, empresa: { id: empresa.id, nombre: empresa.nombre } });
  });

  // ── Solicitudes de cuenta desde el ingreso ── | EN: ── Sign-up requests from the login page ──
  // Las ve y responde quien crea usuarios. A las pendientes se les agrega si su documento o teléfono ya es de otra
  // persona (solo se avisa a quien revisa).
  // EN: Seen and answered by user creators. Pending ones show whether their document or phone already belongs to
  // someone.
  r.get('/usuarios/solicitudes', exigirPermiso('usuarios.crear'), async (req, res) => {
    const x = await identidad(req, 'GET', '/solicitudes-cuenta');
    for (const s of x.solicitudes.filter(s => s.estado === 'pendiente')) {
      const doc = await negocio.all(`SELECT trim("PerNom" || ' ' || "PerApe") AS nombre FROM "Perfil" WHERE lower("PerNumDoc") = lower($1) ORDER BY 1`, [s.numero_doc]);
      const tel = await D.buscar(negocio, s.telefono);
      s.coincidencias = [...doc.map(d => `El documento ya lo tiene ${d.nombre}`),
        ...tel.usuarios.map(u => `El teléfono ya lo tiene ${u.nombre}${u.empresa ? ` (${u.empresa.nombre})` : ''}`),
        ...tel.proveedores.map(p => `El teléfono es el ${p.campo} del proveedor ${p.nombre}`)];
    }
    res.json(x);
  });

  r.post('/usuarios/solicitudes/:id/aprobar', exigirPermiso('usuarios.crear'), async (req, res) => {
    const cargo = V.opcional(req.body?.cargo, 80);
    if (cargo === null) return res.status(400).json({ error: 'El cargo admite hasta 80 caracteres', campo: 'cargo' });
    const c = await identidad(req, 'POST', `/solicitudes-cuenta/${encodeURIComponent(req.params.id)}/aprobar`, { rol: req.body?.rol });
    const datos = { ...c.perfil, cargo: cargo || null };
    try {
      const cols = ['cuenta_id', ...Object.keys(datos)];
      await negocio.run(`INSERT INTO "Perfil"(${cols.map(P).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, [c.id, ...Object.values(datos)]);
    // Si falla el perfil no queda una cuenta huérfana con acceso. | EN: No orphan account with access is left.
    } catch (e) {
      await identidad(req, 'PATCH', `/cuentas/${c.id}`, { activo: false }).catch(() => {});
      throw e;
    }
    await auditar(req, 'solicitud_cuenta_aprobada', `${c.email} (${c.rol}) · solicitud ${req.params.id}`);
    res.status(201).json({ id: c.id, email: c.email, rol: c.rol, rolNombre: c.rolNombre, correo: c.correo });
  });

  r.post('/usuarios/solicitudes/:id/rechazar', exigirPermiso('usuarios.crear'), async (req, res) => {
    const x = await identidad(req, 'POST', `/solicitudes-cuenta/${encodeURIComponent(req.params.id)}/rechazar`, { motivo: req.body?.motivo });
    await auditar(req, 'solicitud_cuenta_rechazada', `${x.email} · solicitud ${req.params.id}: ${String(req.body.motivo).trim()}`);
    res.json(x);
  });

  r.post('/usuarios', exigirPermiso('usuarios.crear'), async (req, res) => {
    const b = req.body || {};
    const extra = Object.keys(b).filter(k => ![...CAMPOS_PERFIL, ...CAMPOS_CUENTA, 'empresa_id', 'empresa_tipo'].includes(k));
    if (extra.length) return res.status(400).json({ error: `Campo no permitido: ${extra.join(', ')}` });
    const { error, datos } = validarPerfil(b, { creando: true });
    if (error) return res.status(400).json({ error });
    const empresaId = leerEmpresaId(b) ?? null;
    const errEmpresa = await revisarEmpresa(req, null, empresaId, b.rol, leerTipo(b));
    if (errEmpresa) return res.status(empresaId && yaTiene(errEmpresa) ? 409 : 400).json({ error: errEmpresa });
    const c = await identidad(req, 'POST', '/cuentas', { email: b.email, rol: b.rol });
    try {
      const cols = ['cuenta_id', ...Object.keys(datos)], vals = [c.id, ...columnasVacias(datos).map(x => x[1])];
      // Columnas de la lista fija. | EN: Columns from the fixed list.
      await negocio.run(`INSERT INTO "Perfil"(${cols.map(P).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, vals);
    // Si falla el perfil no queda una cuenta huérfana con acceso.
    // EN: If the profile fails, no orphan account with access is left.
    } catch (e) {
      await identidad(req, 'PATCH', `/cuentas/${c.id}`, { activo: false }).catch(() => {});
      throw e;
    }
    if (empresaId) await E.vincular(negocio, { cuentaId: c.id, empresaId, tipo: leerTipo(b), porId: req.usuario.id });
    await auditar(req, 'usuario_creado', `${c.email} (${c.rol})${empresaId ? ` · empresa ${empresaId} (${leerTipo(b)})` : ''}`);
    res.status(201).json({ id: c.id, email: c.email, rol: c.rol, claveTemporal: c.claveTemporal, correo: c.correo });
  });

  r.patch('/usuarios/:id', exigirPermiso('usuarios.editar', 'usuarios.desactivar'), async (req, res) => {
    const b = req.body || {};
    // Activar o desactivar pide «Desactivar usuarios»; lo demás, «Editar usuarios».
    // EN: Activating/deactivating needs «deactivate users»; anything else, «edit users».
    if ('activo' in b && !tiene(req.usuario, 'usuarios.desactivar')) return res.status(403).json({ error: 'No tienes permiso para desactivar o activar usuarios' });
    if (Object.keys(b).some(k => k !== 'activo') && !tiene(req.usuario, 'usuarios.editar')) return res.status(403).json({ error: 'No tienes permiso para editar usuarios' });
    const extra = Object.keys(b).filter(k => ![...CAMPOS_PERFIL, ...CAMPOS_CUENTA, 'empresa_id', 'empresa_tipo'].includes(k));
    if (extra.length) return res.status(400).json({ error: `Campo no permitido: ${extra.join(', ')}` });
    const { error, datos } = validarPerfil(b);
    if (error) return res.status(400).json({ error });
    const empresaId = leerEmpresaId(b);
    if (!Object.keys(datos).length && !CAMPOS_CUENTA.some(k => k in b) && empresaId === undefined) return res.status(400).json({ error: 'No hay cambios para guardar' });
    // Se valida con el rol que quedará (el nuevo o el actual).
    // EN: Validated against the resulting role (new or current).
    if (empresaId !== undefined) {
      const rol = b.rol ?? (await identidad(req, 'GET', '/cuentas')).find(c => c.id === req.params.id)?.rol;
      const errEmpresa = await revisarEmpresa(req, req.params.id, empresaId, rol, leerTipo(b));
      if (errEmpresa) return res.status(yaTiene(errEmpresa) ? 409 : 400).json({ error: errEmpresa });
    }
    const cuenta = {}; for (const k of CAMPOS_CUENTA) if (k in b) cuenta[k] = b[k];
    // Si identidad rechaza, el perfil no se toca. | EN: If identity refuses, the profile is untouched.
    if (Object.keys(cuenta).length) await identidad(req, 'PATCH', `/cuentas/${req.params.id}`, cuenta);
    if (Object.keys(datos).length) {
      const pares = columnasVacias(datos);
      const vals = [...pares.map(x => x[1]), req.params.id];
      await negocio.run(`UPDATE "Perfil" SET ${pares.map(([c], i) => `${P(c)} = $${i + 1}`).join(', ')} WHERE "PerCueId" = $${vals.length}`, vals);
    }
    if (empresaId !== undefined) await E.vincular(negocio, { cuentaId: req.params.id, empresaId, tipo: leerTipo(b), porId: req.usuario.id });
    // Deja de ser externo: se desvincula. | EN: No longer external: unlink it.
    else if ('rol' in b && !(await esExterno(req, b.rol))) await E.vincular(negocio, { cuentaId: req.params.id, empresaId: null, porId: req.usuario.id });
    await auditar(req, 'usuario_modificado', `${req.params.id}: ${Object.keys(b).join(', ')}`);
    res.json({ ok: true });
  });

  r.post('/usuarios/:id/reset-clave', exigirPermiso('usuarios.seguridad'), async (req, res) => {
    const salida = await identidad(req, 'POST', `/cuentas/${req.params.id}/reset-clave`);
    await auditar(req, 'clave_restablecida', req.params.id);
    res.json(salida);
  });

  // Deja sin efecto sus preguntas de seguridad; en su próximo ingreso responde otras.
  // EN: Voids their security questions; they answer new ones on next login.
  r.post('/usuarios/:id/reiniciar-preguntas', exigirPermiso('usuarios.seguridad'), async (req, res) => {
    const salida = await identidad(req, 'POST', `/cuentas/${encodeURIComponent(req.params.id)}/reiniciar-preguntas`);
    await auditar(req, 'preguntas_reiniciadas', salida.email);
    res.json(salida);
  });

  // Reinicia su verificación en dos pasos (perdió el celular y los códigos); nunca la propia.
  // EN: Resets their two-step verification (lost phone and codes); never one's own.
  r.post('/usuarios/:id/reiniciar-dos-pasos', exigirPermiso('usuarios.reiniciar_2fa'), async (req, res) => {
    const salida = await identidad(req, 'POST', `/cuentas/${encodeURIComponent(req.params.id)}/reiniciar-dos-pasos`);
    await auditar(req, 'dos_pasos_reiniciada', salida.email);
    res.json(salida);
  });

  r.post('/usuarios/:id/desbloquear', exigirPermiso('usuarios.seguridad', 'usuarios.desbloquear'), async (req, res) => {
    const salida = await identidad(req, 'POST', `/cuentas/${encodeURIComponent(req.params.id)}/desbloquear`);
    await auditar(req, 'cuenta_desbloqueada', salida.email);
    res.json(salida);
  });

  // Correo de avisos: lo envía identidad (la única con la clave); aquí solo se consulta y se prueba.
  // EN: Notice email: sent by identity (the only one with the password); here we only read and test.
  // Pantalla Correo. Quién lo cambió por última vez se muestra con su nombre (del perfil).
  // EN: Mail screen. The last editor is shown by name (from the profile).
  const conNombre = async c => ({ ...c, actualizadoPorNombre: c.actualizado_por ? (await nombres([c.actualizado_por])).get(c.actualizado_por) || null : null });
  r.get('/correo', exigirPermiso('correo.ver'), async (req, res) => res.json(await conNombre(await identidad(req, 'GET', '/correo'))));
  // Guardar prueba la conexión antes (hasta 15 s); la clave viaja solo hacia identidad y nunca vuelve.
  // EN: Saving tests the connection first (up to 15 s); the password only travels to identity and never comes back.
  r.put('/correo', exigirPermiso('correo.editar'), async (req, res) => {
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const cuerpo = Object.fromEntries(['servidor', 'puerto', 'usuario', 'remitente', 'clave', 'contrasena'].filter(k => k in b).map(k => [k, b[k]]));
    const salida = await identidad(req, 'PUT', '/correo', cuerpo, 40000);
    await auditar(req, 'correo_configurado', `servidor ${salida.servidor}:${salida.puerto}, cuenta ${salida.usuario}${String(b.clave || '').trim() ? ', clave cambiada' : ''}`);
    res.json(await conNombre(salida));
  });
  r.post('/correo/prueba', exigirPermiso('correo.probar'), async (req, res) =>
    // El envío puede tardar hasta 15 s. | EN: Sending may take up to 15 s.
    res.json(await identidad(req, 'POST', '/correo/prueba', { para: req.body?.para }, 40000)));

  // Nombre de cada cuenta (del perfil) o, si no tiene, su correo. | EN: Each account's name (profile) or its email.
  const nombres = async ids => {
    const filas = ids.length ? await negocio.all('SELECT "PerCueId", "PerNom", "PerApe" FROM "Perfil" WHERE "PerCueId" = ANY($1)', [[...new Set(ids)]]) : [];
    return new Map(filas.map(p => [p.cuenta_id, `${p.nombre || ''} ${p.apellidos || ''}`.trim()]));
  };
  r.get('/permisos', exigirPermiso('roles.ver', 'usuarios.ver', 'permisos.aprobar'), async (req, res) => {
    const datos = await identidad(req, 'GET', '/permisos');
    const n = await nombres(datos.solicitudes.flatMap(x => [x.pedida_por, x.respondida_por].filter(Boolean)));
    for (const x of datos.solicitudes) {
      x.pedidaPorNombre = n.get(x.pedida_por) || x.pedidaPorEmail;
      x.respondidaPorNombre = x.respondida_por ? n.get(x.respondida_por) || x.respondidaPorEmail : null;
    }
    res.json(datos);
  });
  r.put('/permisos', exigirPermiso('roles.permisos'), async (req, res) => {
    const salida = await identidad(req, 'PUT', '/permisos', req.body);
    // Lo que de verdad cambió, con el nombre de cada permiso. | EN: What actually changed, with each permission's name.
    const nombre = c => salida.nombres?.[c] || c, lista = l => (l?.length ? l.map(nombre) : undefined);
    await auditar(req, 'permisos_modificados', JSON.stringify({ rol: salida.etiqueta || salida.rol, agregar: lista(salida.otorgados), quitar: lista(salida.quitados),
      pedidos: lista(salida.solicitados) }), 'rol');
    res.json(salida);
  });
  // Solicitudes de permisos: identidad revisa quién puede responderlas. | EN: Permission requests.
  for (const [accion, permiso] of [['aprobar', 'permisos.aprobar'], ['rechazar', 'permisos.aprobar'], ['retirar', null]]) {
    r.post(`/solicitudes/:id/${accion}`, permiso ? exigirPermiso(permiso) : (req, res, next) => next(), async (req, res) => {
      const salida = await identidad(req, 'POST', `/solicitudes/${encodeURIComponent(req.params.id)}/${accion}`, req.body || {});
      await auditar(req, `permiso_${salida.estado}`, JSON.stringify({ solicitud: salida.id, rol: salida.rol, permiso: salida.permiso, motivo: req.body?.motivo || undefined }), 'rol');
      res.json(salida);
    });
  }

  // Roles: viven en identidad; aquí se reenvían y quedan en la auditoría del negocio.
  // EN: Roles: they live in identity; forwarded here and logged in the business audit.
  r.get('/roles', exigirPermiso('roles.ver', 'usuarios.ver'), async (req, res) => res.json(await identidad(req, 'GET', '/roles')));
  r.post('/roles', exigirPermiso('roles.crear'), async (req, res) => {
    const salida = await identidad(req, 'POST', '/roles', req.body);
    await auditar(req, 'rol_creado', JSON.stringify({ rol: salida.nombre, etiqueta: salida.etiqueta, padre: salida.padre }), 'rol');
    res.status(201).json(salida);
  });
  r.patch('/roles/:nombre', exigirPermiso('roles.editar', 'roles.desactivar'), async (req, res) => {
    const salida = await identidad(req, 'PATCH', `/roles/${encodeURIComponent(req.params.nombre)}`, req.body);
    await auditar(req, 'rol_modificado', JSON.stringify({ rol: req.params.nombre, ...req.body }), 'rol');
    res.json(salida);
  });
  return r;
};
// También lo usa «Mi empresa» al cambiar la persona de contacto.
// EN: Also used by «Mi empresa» when changing the contact person.
module.exports.validarPerfil = validarPerfil;
