// Recepción de pedidos: lista y detalle de lo que espera mercancía y de lo recibido, y registrar una entrega con su
// mensaje al proveedor (recepcion.ver); cerrar un pedido recibido en parte, con faltantes (recepcion.cerrar). La
// lógica está en src/receiving.js.
// EN: Order receiving: list, detail and recording a delivery; closing with shortages. Logic in src/receiving.js.
const express = require('express');
const { exigirSesion, exigirPermiso } = require('../../shared/auth');
const R = require('../receiving');

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion());
  const idDe = req => { const n = Number(req.params.id); return Number.isInteger(n) && n > 0 ? n : null; };
  const responder = (res, s) => (s.error ? res.status(s.status).json({ error: s.error, ...(s.campo ? { campo: s.campo } : {}) }) : null);
  const detalle = async (req, res) => {
    const o = await R.uno(negocio, req, idDe(req));
    if (!o) return res.status(404).json({ error: 'El pedido no existe' });
    res.json(o);
  };

  r.get('/', exigirPermiso('recepcion.ver'), async (req, res) => res.json(await R.listar(negocio, req)));
  r.get('/:id', exigirPermiso('recepcion.ver'), async (req, res) => (idDe(req) ? detalle(req, res) : res.status(404).json({ error: 'El pedido no existe' })));
  // Datos del mensaje al proveedor (WhatsApp o correo) al registrar una entrega. | EN: Supplier message data.
  r.get('/:id/aviso', exigirPermiso('recepcion.ver'), async (req, res) => {
    if (!idDe(req)) return res.status(404).json({ error: 'El pedido no existe' });
    const s = await R.aviso(negocio, req, idDe(req));
    if (s.error) return responder(res, s);
    res.json(s);
  });
  r.post('/:id/recibir', exigirPermiso('recepcion.ver'), async (req, res) => {
    if (!idDe(req)) return res.status(404).json({ error: 'El pedido no existe' });
    const s = await R.recibir(negocio, req, idDe(req), req.body);
    if (s.error) return responder(res, s);
    res.json({ ...(await R.uno(negocio, req, idDe(req))), aviso: s.aviso, medio: s.medio, para: s.para });
  });
  r.post('/:id/cerrar', exigirPermiso('recepcion.cerrar'), async (req, res) => {
    if (!idDe(req)) return res.status(404).json({ error: 'El pedido no existe' });
    const s = await R.cerrar(negocio, req, idDe(req), req.body);
    if (s.error) return responder(res, s);
    detalle(req, res);
  });
  return r;
};
