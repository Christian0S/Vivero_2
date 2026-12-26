// Órdenes de compra: lista y detalle (ordenes.ver); armar y editar borradores, enviarlos a cotizar o como pedido
// urgente, registrar la respuesta que el proveedor dio por fuera (con su archivo), pedirle cambios y pasar una
// cotización a pedido (ordenes.crear); anular con motivo (ordenes.anular); confirmar el costo final de un pedido
// recibido (ordenes.costo). La lógica está en src/orders.js y src/final-cost.js.
// EN: Purchase orders: list and detail, drafts, sending, quotation to order, cancelling and the final cost.
const express = require('express');
const { exigirSesion, exigirPermiso } = require('../../shared/auth');
const O = require('../orders');
const Q = require('../quotes');
const C = require('../final-cost');
const { verPdf, nombreCotizacion } = require('../order-pdf');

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
    verPdf(res, archivo, `${info.pedido.codigo}.pdf`);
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
    responder(res, { ...(await O.uno(negocio, idDe(req))), envio: { para: s.para, responder: s.responder, aviso: s.aviso } });
  });
  // Negociación de la cotización (ver src/quotes.js). | EN: Quotation negotiation (see src/quotes.js).
  const docDe = req => (/^[1-9][0-9]{0,9}$/.test(req.params.doc) ? Number(req.params.doc) : null);
  r.get('/:id/cotizacion/:doc/pdf', exigirPermiso('ordenes.ver'), async (req, res) => {
    const p = idDe(req) && docDe(req) && await Q.pdfCotizacion(negocio, req, idDe(req), docDe(req));
    if (!p) return res.status(404).json({ error: 'La cotización no existe' });
    verPdf(res, p.archivo, nombreCotizacion(p.codigo, p.ronda));
  });
  r.post('/:id/respuesta', exigirPermiso('ordenes.crear'), async (req, res) => {
    if (!idDe(req)) return res.status(404).json({ error: 'El pedido no existe' });
    const s = await O.registrarRespuesta(negocio, req, idDe(req), req.body);
    if (s.error) return responder(res, s);
    responder(res, { ...(await O.uno(negocio, idDe(req))), documento: s.documento });
  });
  // El archivo llega como bytes (PDF o imagen), después de registrar la respuesta. | EN: Raw bytes, after the answer.
  const repos = require('../repositories');
  r.post('/:id/cotizacion/:doc/archivo', exigirPermiso('ordenes.crear'),
    express.raw({ type: [...new Set(Object.values(repos.FORMATOS).map(x => x.mime))], limit: repos.TECHO }), async (req, res) => {
      if (!idDe(req) || !docDe(req)) return res.status(404).json({ error: 'La respuesta registrada no existe' });
      const s = await O.adjuntar(negocio, req, idDe(req), docDe(req), req.body, String(req.get('content-type') || '').split(';')[0]);
      if (s.error) return responder(res, s);
      responder(res, await O.uno(negocio, idDe(req)), 201);
    });
  r.post('/:id/cambios', exigirPermiso('ordenes.crear'), async (req, res) => {
    if (!idDe(req)) return res.status(404).json({ error: 'El pedido no existe' });
    const s = await O.pedirCambios(negocio, req, idDe(req), req.body);
    if (s.error) return responder(res, s);
    responder(res, { ...(await O.uno(negocio, idDe(req))), aviso: s.aviso });
  });
  r.post('/:id/anular', exigirPermiso('ordenes.anular'), async (req, res) => {
    if (!idDe(req)) return res.status(404).json({ error: 'El pedido no existe' });
    const s = await O.anular(negocio, req, idDe(req), req.body);
    if (s.error) return responder(res, s);
    responder(res, await O.uno(negocio, idDe(req)));
  });
  // Costo final de un pedido recibido: lo que pide el formulario, la vista previa y la confirmación (una sola vez).
  // EN: Final cost of a received order: form data, preview and confirmation (once).
  r.get('/:id/costo-final', exigirPermiso('ordenes.costo'), async (req, res) => {
    if (!idDe(req)) return res.status(404).json({ error: 'El pedido no existe' });
    responder(res, await C.formulario(negocio, idDe(req)));
  });
  r.post('/:id/costo-final/simular', exigirPermiso('ordenes.costo'), async (req, res) => {
    if (!idDe(req)) return res.status(404).json({ error: 'El pedido no existe' });
    responder(res, await C.simular(negocio, req, idDe(req), req.body));
  });
  r.post('/:id/costo-final', exigirPermiso('ordenes.costo'), async (req, res) => {
    if (!idDe(req)) return res.status(404).json({ error: 'El pedido no existe' });
    const s = await C.confirmar(negocio, req, idDe(req), req.body);
    if (s.error) return responder(res, s);
    responder(res, await O.uno(negocio, idDe(req)));
  });
  return r;
};
