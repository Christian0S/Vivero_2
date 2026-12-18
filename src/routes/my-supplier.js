// «Mi empresa»: el proveedor actualiza los datos de contacto de SU propia empresa, sin pasar por el administrador. No
// puede cambiar nombre, documento ni categoría, ni ve calificaciones. La empresa tiene una cuenta de CONTACTO y otra de
// TITULAR (ver src/companies.js). Las dos ven y actualizan la empresa; solo el Titular cambia a la persona de contacto
// y ve el historial de personas.
const express = require('express');
const { exigirSesion, exigirPermiso } = require('../../shared/auth');
const U = require('../supplier-utils');
const E = require('../companies');
const { validarPerfil } = require('./admin');
const { identidad } = require('../identity');

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion(), exigirPermiso('proveedor.editar_propio'));
  const propio = async cuentaId => {
    const e = await E.empresaDeCuenta(negocio, cuentaId);
    return e && negocio.get(`SELECT p."PrvId", p."PrvNom", p."PrvCatId", p."PrvTel", p."PrvWha", p."PrvCueId", p."PrvTitCueId", $2::text AS tipo_cuenta FROM "Proveedor" p WHERE p."PrvId" = $1`, [e.id, e.tipo_cuenta]);
  };
  const NO_VINCULADA = { error: 'Tu cuenta aún no está vinculada a un proveedor. Pídele al administrador que la asocie.' };
  const SOLO_TITULAR = { error: 'Solo el titular de la empresa agrega o cambia a su personal' };
  // Persona de contacto vigente (nombre y teléfono): la ven las dos cuentas de la empresa.
  // EN: Current contact person (name and phone): both company accounts see it.
  const contactoActual = async p => (p.cuenta_id ? negocio.get('SELECT "PerNom", "PerApe", "PerTel" FROM "Perfil" WHERE "PerCueId" = $1', [p.cuenta_id]) : null);

  r.get('/', async (req, res) => {
    const p = await propio(req.usuario.id);
    if (!p) return res.status(404).json(NO_VINCULADA);
    const fila = await negocio.get(`SELECT ${U.SELECT.replace(', p."PrvAct"', '')} ${U.FROM} WHERE p."PrvId" = $1`, [p.id]);
    const c = await contactoActual(p);
    res.json({ ...fila, tipo_cuenta: p.tipo_cuenta, contacto: c ? { nombre: c.nombre, apellidos: c.apellidos, telefono: c.telefono } : null });
  });

  r.put('/', async (req, res) => {
    const p = await propio(req.usuario.id);
    if (!p) return res.status(404).json(NO_VINCULADA);
    const { error, status, datos } = await U.validar(negocio, req.body || {}, U.CAMPOS_PROPIO, p);
    if (error) return res.status(status || 400).json({ error });
    if (!Object.keys(datos).length) return res.status(400).json({ error: 'No hay cambios para guardar' });
    const fila = await U.actualizar(negocio, req, p.id, datos);
    delete fila.activo;
    res.json(fila);
  });

  // Historial de personas (Titular y contactos), vigentes y anteriores; solo el Titular.
  // EN: People history (Titular and contacts), current and past; Titular only.
  r.get('/contactos', async (req, res) => {
    const p = await propio(req.usuario.id);
    if (!p) return res.status(404).json(NO_VINCULADA);
    if (p.tipo_cuenta !== 'titular') return res.status(403).json(SOLO_TITULAR);
    res.json(await E.historial(negocio, p.id));
  });

  // El Titular cambia a la persona de contacto, o la agrega si no hay (la cuenta de contacto recibe 403).
  // EN: The Titular changes the contact person, or adds one if none (the contact account gets 403).
  r.post('/contacto', exigirPermiso('proveedor.cambiar_contacto'), async (req, res) => {
    const p = await propio(req.usuario.id);
    if (!p) return res.status(404).json(NO_VINCULADA);
    if (p.tipo_cuenta !== 'titular') return res.status(403).json(SOLO_TITULAR);
    const b = req.body || {};
    const extra = Object.keys(b).filter(k => !['nombre', 'apellidos', 'telefono', 'email'].includes(k));
    if (extra.length) return res.status(400).json({ error: `Campo no permitido: ${extra.join(', ')}` });
    const { error, datos } = validarPerfil({ nombre: b.nombre, apellidos: b.apellidos, telefono: b.telefono ?? '' }, { creando: true });
    if (error) return res.status(400).json({ error });
    const empresa = { id: p.id, nombre: p.nombre, cuenta_id: p.cuenta_id, titular_id: p.titular_id };
    // Sin cuenta de contacto todavía: el Titular la crea (con el correo de la persona); si ya hay, la cambia.
    // EN: No contact account yet: the Titular creates it (with the person's email); otherwise changes it.
    if (!p.cuenta_id && !String(b.email || '').trim()) return res.status(400).json({ error: 'Escribe el correo de la persona: con él entrará al sistema' });
    const salida = p.cuenta_id ? await E.cambiarContacto(negocio, req, { empresa, datos, email: b.email })
      : { ...await E.agregarContacto(negocio, req, { empresa, datos, email: b.email }), nueva: true };
    // La clave llega por correo a la persona nueva; el Titular solo la ve si el correo no salió.
    // EN: The password is emailed to the new person; the Titular only sees it if the email failed.
    if (salida.correo === 'enviado') delete salida.claveTemporal;
    res.json(salida);
  });

  // 6G: el Titular restablece la contraseña de su Personal: le llega una clave temporal y al entrar crea una propia.
  // Identidad vuelve a confirmar aquí que quien pide es el Titular. El Titular solo ve la clave si el correo no salió.
  // EN: 6G: the Titular resets their Personal's password (temporary password by email).
  r.post('/personal/restablecer-clave', exigirPermiso('proveedor.cambiar_contacto'), async (req, res) => {
    const p = await propio(req.usuario.id);
    if (!p) return res.status(404).json(NO_VINCULADA);
    if (p.tipo_cuenta !== 'titular') return res.status(403).json({ error: 'Solo el titular de la empresa restablece la contraseña de su personal' });
    if (!p.cuenta_id) return res.status(409).json({ error: 'Tu empresa aún no tiene personal' });
    const salida = await identidad(req, 'POST', `/cuentas/${p.cuenta_id}/reset-clave`);
    await negocio.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, 'personal_clave_restablecida', 'proveedor', $2, $3)`,
      [req.usuario.id, p.id, JSON.stringify({ empresa: p.nombre, cuenta: salida.email })]);
    if (salida.correo === 'enviado') delete salida.claveTemporal;
    res.json(salida);
  });

  // El proveedor sube o quita el logo de SU empresa (su imagen dentro del sistema).
  // EN: The supplier uploads or removes ITS company logo (its image inside the system).
  const logo = quitar => async (req, res) => {
    const p = await propio(req.usuario.id);
    if (!p) return res.status(404).json(NO_VINCULADA);
    const salida = await U.cambiarLogo(negocio, req, p.id, quitar);
    if (salida.error) return res.status(salida.status).json({ error: salida.error });
    delete salida.fila.activo;
    res.json(salida.fila);
  };
  r.put('/logo', require('../logos').cuerpo, logo(false));
  r.delete('/logo', logo(true));
  return r;
};
