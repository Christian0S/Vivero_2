// Revisión de números repetidos mientras se llena un formulario (al salir del campo).
// La regla definitiva la aplica el servidor al guardar (ver src/duplicates.js); esto solo avisa a tiempo.
//   GET /api/telefonos/duplicados?numero=…&para=proveedor|usuario&proveedor=ID&cuenta=UUID
const express = require('express');
const { exigirSesion } = require('../../shared/auth');
const V = require('../../shared/validation');
const D = require('../duplicates');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const lista = (xs, n = 2) => (xs.length > n ? `${xs.slice(0, n).join(', ')} y ${xs.length - n} más` : xs.join(' y '));

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion());

  r.get('/duplicados', async (req, res) => {
    const p = req.usuario.permisos, staff = ['proveedores.crear', 'proveedores.editar', 'usuarios.crear', 'usuarios.editar'].some(x => p.includes(x));
    const propio = !staff && p.includes('proveedor.editar_propio');
    if (!staff && !propio) return res.status(403).json({ error: 'No tienes permiso para esto' });
    const para = req.query.para === 'usuario' ? 'usuario' : 'proveedor';
    const t = V.telefono(String(req.query.numero || '').slice(0, 30));
    // Vacío o mal escrito: lo dice la validación del campo. | EN: Empty or malformed: the field validation reports it.
    if (!t || t.error) return res.json({ numero: null, bloquea: false, mensaje: '', proveedores: [], usuarios: [] });

    let proveedorId = /^[1-9][0-9]{0,9}$/.test(req.query.proveedor || '') ? Number(req.query.proveedor) : null;
    const cuentaId = UUID.test(req.query.cuenta || '') ? req.query.cuenta : null;
    // El proveedor solo revisa su propia empresa y no ve nombres de otras.
    // EN: Suppliers only check their own company and never see other names.
    if (propio) {
      proveedorId = (await negocio.get('SELECT "PrvId" FROM "Proveedor" WHERE $1 IN ("PrvCueId", "PrvTitCueId")', [req.usuario.id]))?.id ?? null;
      const { proveedores } = await D.buscar(negocio, t, { proveedorId });
      return res.json({ numero: t, bloquea: proveedores.length > 0, mensaje: proveedores.length ? 'Este número ya está registrado para otro proveedor: no se podrá guardar.' : '', proveedores: [], usuarios: [] });
    }

    const { proveedores, usuarios } = await D.buscar(negocio, t, { proveedorId, cuentaId });
    // En un formulario de usuario, su propia empresa proveedora no cuenta como repetido.
    // EN: In a user form, the user's own supplier company does not count as a duplicate.
    const empresaDe = cuentaId ? (await negocio.get('SELECT "PrvId" FROM "Proveedor" WHERE $1 IN ("PrvCueId", "PrvTitCueId")', [cuentaId]))?.id : null;
    const otrosPrv = proveedores.filter(x => x.id !== empresaDe);
    // El Personal o el Titular de esta misma empresa: normal. | EN: Personal or Titular of this same company: expected.
    const otrosUsu = usuarios.filter(u => !(proveedorId && u.empresa?.id === proveedorId));
    const bloquea = para === 'proveedor' && otrosPrv.length > 0;
    const partes = [];
    if (otrosPrv.length) partes.push(`${otrosPrv.length === 1 ? 'el proveedor' : 'los proveedores'} ${lista(otrosPrv.map(x => `${x.nombre} (${x.campo})`))}`);
    if (otrosUsu.length) partes.push(`${otrosUsu.length === 1 ? 'el usuario' : 'los usuarios'} ${lista(otrosUsu.map(u => (u.empresa ? `${u.nombre} (cuenta de ${u.empresa.nombre})` : u.nombre)))}`);
    const verbo = otrosPrv.length + otrosUsu.length > 1 ? 'lo tienen' : 'lo tiene';   // Concordancia. | EN: Verb agreement.
    const mensaje = !partes.length ? '' : `Este número ya ${verbo} ${partes.join(' y ')}.${bloquea ? ' Cada empresa debe tener sus propios números: no se podrá guardar.' : ' Revisa que no sea un duplicado.'}`;
    res.json({ numero: t, bloquea, mensaje, proveedores: otrosPrv, usuarios: otrosUsu });
  });
  return r;
};
