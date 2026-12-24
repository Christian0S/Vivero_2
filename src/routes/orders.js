// Órdenes de compra: lista y detalle (ordenes.ver); armar y editar borradores, enviarlos a cotizar o como pedido
// urgente y pasar una cotización a pedido (ordenes.crear); anular con motivo (ordenes.anular). La lógica está en
// src/orders.js.
// EN: Purchase orders: list and detail, drafts, sending, quotation to order and cancelling. Logic in src/orders.js.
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
  // Envío al proveedor: lo necesario para armar el mensaje, el PDF (sin precios, solo de lo ya enviado) y el envío.
  // EN: Sending: data to build the message, the PDF (no prices, only once sent) and the send itself.
  r.get('/:id/envio', exigirPermiso('ordenes.crear'), async (req, res) => {
    const info = idDe(req) && await O.datosEnvio(negocio, req, idDe(req));
    if (!info) return res.status(404).json({ error: 'El pedido no existe' });
    const { pdf, prefijo, empresa_codigo, ...resto } = info;
    res.json(resto);
  });
  r.get('/:id/pdf', exigirPermiso('ordenes.ver'), async (req, res) => {
    const info = idDe(req) && await O.datosEnvio(negocio, req, idDe(req));
    if (!info) return res.status(404).json({ error: 'El pedido no existe' });
    if (!info.pedido.codigo) return res.status(409).json({ error: 'Un borrador no tiene PDF: se crea al enviarlo al proveedor' });
    if (info.pedido.estado === 'anulada') return res.status(409).json({ error: 'Un pedido anulado no tiene PDF para enviar' });
    const archivo = await O.pdfDe(negocio, info);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${info.pedido.codigo}.pdf"` }).send(archivo);
  });
  r.post('/:id/enviar', exigirPermiso('ordenes.crear'), async (req, res) => {
    if (!idDe(req)) return res.status(404).json({ error: 'El pedido no existe' });
    const s = await O.enviar(negocio, req, idDe(req), req.body);
    if (s.error) return responder(res, s);
    responder(res, { ...(await O.uno(negocio, idDe(req))), envio: { primera: s.primera, para: s.para, responder: s.responder } });
  });
  r.post('/:id/pedir', exigirPermiso('ordenes.crear'), async (req, res) => {
    if (!idDe(req)) return res.status(404).json({ error: 'El pedido no existe' });
    const s = await O.pedir(negocio, req, idDe(req), req.body);
    if (s.error) return responder(res, s);
    responder(res, { ...(await O.uno(negocio, idDe(req))), envio: { para: s.para, responder: s.responder } });
  });
  r.post('/:id/anular', exigirPermiso('ordenes.anular'), async (req, res) => {
    if (!idDe(req)) return res.status(404).json({ error: 'El pedido no existe' });
    const s = await O.anular(negocio, req, idDe(req), req.body);
    if (s.error) return responder(res, s);
    responder(res, await O.uno(negocio, idDe(req)));
  });
  return r;
};
