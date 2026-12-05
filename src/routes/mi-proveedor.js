// "Mi empresa": el proveedor actualiza los datos de contacto de SU propia empresa, sin pasar por el administrador.
// No puede cambiar nombre, documento ni categoría, ni ve calificaciones.
// 5B.4: la empresa tiene una cuenta de CONTACTO y otra de TITULAR (ver src/empresas.js). Las dos ven y actualizan la empresa;
// solo el titular cambia a la persona de contacto y ve el historial de personas.
const express = require('express');
const { requireAuth, requirePermiso } = require('../../compartido/auth');
const U = require('../proveedores-util');
const E = require('../empresas');
const { validarPerfil } = require('./admin');

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(requireAuth(), requirePermiso('proveedor.editar_propio'));
  const propio = async cuentaId => {
    const e = await E.empresaDeCuenta(negocio, cuentaId);
    return e && negocio.get(`SELECT p."PrvId", p."PrvNom", p."PrvCatId", p."PrvTel", p."PrvWha", p."PrvCueId", p."PrvTitCueId", $2::text AS tipo_cuenta FROM "Proveedor" p WHERE p."PrvId" = $1`, [e.id, e.tipo_cuenta]);
  };
  const NO_VINCULADA = { error: 'Tu cuenta aún no está vinculada a un proveedor. Pídele al administrador que la asocie.' };
  const SOLO_TITULAR = { error: 'Solo el titular de la empresa cambia a la persona de contacto' };
  // Persona de contacto vigente (nombre y teléfono): la ven las dos cuentas de la empresa
  const contactoActual = async p => (p.cuenta_id ? negocio.get('SELECT "PerNom", "PerApe", "PerTel" FROM "Perfil" WHERE "PerCueId" = $1', [p.cuenta_id]) : null);

  r.get('/', async (req, res) => {
    const p = await propio(req.user.id);
    if (!p) return res.status(404).json(NO_VINCULADA);
    const fila = await negocio.get(`SELECT ${U.SELECT.replace(', p."PrvAct"', '')} ${U.FROM} WHERE p."PrvId" = $1`, [p.id]);
    const c = await contactoActual(p);
    res.json({ ...fila, tipo_cuenta: p.tipo_cuenta, contacto: c ? { nombre: c.nombre, apellidos: c.apellidos, telefono: c.telefono } : null });
  });

  r.put('/', async (req, res) => {
    const p = await propio(req.user.id);
    if (!p) return res.status(404).json(NO_VINCULADA);
    const { error, status, datos } = await U.validar(negocio, req.body || {}, U.CAMPOS_PROPIO, p);
    if (error) return res.status(status || 400).json({ error });
    if (!Object.keys(datos).length) return res.status(400).json({ error: 'No hay cambios para guardar' });
    const fila = await U.actualizar(negocio, req, p.id, datos);
    delete fila.activo;
    res.json(fila);
  });

  // 5B.4: historial de personas (titular y contactos), vigentes y anteriores. Solo el titular.
  r.get('/contactos', async (req, res) => {
    const p = await propio(req.user.id);
    if (!p) return res.status(404).json(NO_VINCULADA);
    if (p.tipo_cuenta !== 'titular') return res.status(403).json(SOLO_TITULAR);
    res.json(await E.historial(negocio, p.id));
  });

  // 5B.4: el titular cambia a la persona de contacto, o la agrega si la empresa aún no tiene (la cuenta de contacto recibe 403)
  r.post('/contacto', requirePermiso('proveedor.cambiar_contacto'), async (req, res) => {
    const p = await propio(req.user.id);
    if (!p) return res.status(404).json(NO_VINCULADA);
    if (p.tipo_cuenta !== 'titular') return res.status(403).json(SOLO_TITULAR);
    const b = req.body || {};
    const extra = Object.keys(b).filter(k => !['nombre', 'apellidos', 'telefono', 'email'].includes(k));
    if (extra.length) return res.status(400).json({ error: `Campo no permitido: ${extra.join(', ')}` });
    const { error, datos } = validarPerfil({ nombre: b.nombre, apellidos: b.apellidos, telefono: b.telefono ?? '' }, { creando: true });
    if (error) return res.status(400).json({ error });
    const empresa = { id: p.id, nombre: p.nombre, cuenta_id: p.cuenta_id, titular_id: p.titular_id };
    // Sin cuenta de contacto todavía: el titular la crea (con el correo de la persona); si ya hay, la cambia
    if (!p.cuenta_id && !String(b.email || '').trim()) return res.status(400).json({ error: 'Escribe el correo de la persona de contacto: con él entrará al sistema' });
    const out = p.cuenta_id ? await E.cambiarContacto(negocio, req, { empresa, datos, email: b.email })
      : { ...await E.agregarContacto(negocio, req, { empresa, datos, email: b.email }), nueva: true };
    // La clave le llega por correo a la persona nueva; el titular solo la ve si el correo no salió (para entregarla él)
    if (out.correo === 'enviado') delete out.claveTemporal;
    res.json(out);
  });

  // 5B.1: el proveedor sube o quita el logo de SU empresa (es la imagen con la que lo ven en el sistema)
  const logo = quitar => async (req, res) => {
    const p = await propio(req.user.id);
    if (!p) return res.status(404).json(NO_VINCULADA);
    const out = await U.cambiarLogo(negocio, req, p.id, quitar);
    if (out.error) return res.status(out.status).json({ error: out.error });
    delete out.fila.activo;
    res.json(out.fila);
  };
  r.put('/logo', require('../logos').cuerpo, logo(false));
  r.delete('/logo', logo(true));
  return r;
};
