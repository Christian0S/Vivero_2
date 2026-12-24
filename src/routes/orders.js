// Órdenes de compra: lista y detalle (ordenes.ver), armar y editar borradores (ordenes.crear) y anular con motivo
// (ordenes.anular). La lógica está en src/orders.js.
// EN: Purchase orders: list and detail, drafts and cancelling. Logic lives in src/orders.js.
const express = require('express');
const { exigirSesion, exigirPermiso } = require('../../shared/auth');
const O = require('../orders');

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion());
  const idDe = req => { const n = Number(req.params.id); return Number.isInteger(n) && n > 0 ? n : null; };
  const responder = async (res, salida, okStatus = 200) => {
    if (salida.error) return res.status(salida.status).json({ error: salida.error, ...(salida.campo ? { campo: salida.campo } : {}) });
    res.status(okStatus).json(salida);
  };

  r.get('/', exigirPermiso('ordenes.ver'), async (req, res) => res.json(await O.listar(negocio)));
  // Productos y proveedores para armar un pedido. | EN: Products and suppliers to build an order.
  r.get('/opciones', exigirPermiso('ordenes.crear'), async (req, res) => res.json(await O.opciones(negocio)));
  r.get('/:id', exigirPermiso('ordenes.ver'), async (req, res) => {
    const o = idDe(req) && await O.uno(negocio, idDe(req));
    if (!o) return res.status(404).json({ error: 'El pedido no existe' });
    res.json(o);
  });
  r.post('/', exigirPermiso('ordenes.crear'), async (req, res) => {
    const s = await O.crear(negocio, req, req.body);
    if (s.error) return responder(res, s);
    responder(res, { pedidos: await Promise.all(s.pedidos.map(id => O.uno(negocio, id))) }, 201);
  });
  r.put('/:id', exigirPermiso('ordenes.crear'), async (req, res) => {
    if (!idDe(req)) return res.status(404).json({ error: 'El pedido no existe' });
    const s = await O.editar(negocio, req, idDe(req), req.body);
    if (s.error) return responder(res, s);
    responder(res, await O.uno(negocio, idDe(req)));
  });
  r.post('/:id/anular', exigirPermiso('ordenes.anular'), async (req, res) => {
    if (!idDe(req)) return res.status(404).json({ error: 'El pedido no existe' });
    const s = await O.anular(negocio, req, idDe(req), req.body);
    if (s.error) return responder(res, s);
    responder(res, await O.uno(negocio, idDe(req)));
  });
  return r;
};
