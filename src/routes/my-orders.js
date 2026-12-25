// «Mis pedidos» del proveedor: ver lo que le pidieron (pedidos.ver), responder las cotizaciones (o decir que no puede
// cotizar) y confirmar los pedidos (pedidos.responder). Solo los de su empresa. La lógica está en
// src/supplier-orders.js.
// EN: The supplier's orders: view, answer quotations and confirm orders; only their company's.
const express = require('express');
const { exigirSesion, exigirPermiso } = require('../../shared/auth');
const E = require('../companies');
const M = require('../supplier-orders');
const O = require('../orders');
const { verPdf, nombreCotizacion } = require('../order-pdf');

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion(), exigirPermiso('pedidos.ver'));
  r.use(async (req, res, next) => {
    const e = await E.empresaDeCuenta(negocio, req.usuario.id);
    if (!e) return res.status(404).json({ error: 'Tu cuenta aún no está vinculada a un proveedor. Pídele al administrador que la asocie.' });
    req.empresa = e; next();
  });
  const idDe = req => (/^[1-9][0-9]{0,9}$/.test(req.params.id) && Number(req.params.id) <= 2147483647 ? Number(req.params.id) : null);
  const responder = (res, s) => (s.error ? res.status(s.status).json({ error: s.error, ...(s.campo ? { campo: s.campo } : {}) }) : res.json(s));

  r.get('/', async (req, res) => res.json({ empresa: { id: req.empresa.id, nombre: req.empresa.nombre }, pedidos: await M.listar(negocio, req.empresa.id) }));
  r.get('/:id', async (req, res) => {
    const o = idDe(req) && await M.uno(negocio, req.empresa.id, idDe(req));
    if (!o) return res.status(404).json({ error: 'El pedido no existe' });
    res.json(o);
  });
  // El mismo PDF que recibió (sin precios). | EN: The same PDF they received (no prices).
  r.get('/:id/pdf', async (req, res) => {
    const o = idDe(req) && await M.uno(negocio, req.empresa.id, idDe(req));
    if (!o) return res.status(404).json({ error: 'El pedido no existe' });
    if (o.estado === 'anulada') return res.status(409).json({ error: 'Este pedido fue anulado: ya no tiene PDF' });
    const info = await O.datosEnvio(negocio, req, o.id);
    const archivo = await O.pdfDe(negocio, info);
    verPdf(res, archivo, `${o.codigo}.pdf`);
  });
  // Cada cotización que dio, en PDF. | EN: Each quotation they gave, as a PDF.
  r.get('/:id/cotizacion/:doc/pdf', async (req, res) => {
    const doc = /^[1-9][0-9]{0,9}$/.test(req.params.doc) ? Number(req.params.doc) : null;
    const o = idDe(req) && doc && await M.uno(negocio, req.empresa.id, idDe(req));
    const p = o && await M.pdfCotizacion(negocio, req, o.id, doc);
    if (!p) return res.status(404).json({ error: 'La cotización no existe' });
    verPdf(res, p.archivo, nombreCotizacion(p.codigo, p.ronda));
  });
  const accion = fn => async (req, res) => {
    // Primero que sea suyo: lo ajeno no existe. | EN: Ownership first: others' orders do not exist.
    if (!idDe(req) || !(await M.uno(negocio, req.empresa.id, idDe(req)))) return res.status(404).json({ error: 'El pedido no existe' });
    const s = await fn(negocio, req, req.empresa, idDe(req), req.body);
    if (s.error) return responder(res, s);
    res.json({ ...(await M.uno(negocio, req.empresa.id, idDe(req))), resultado: s });
  };
  r.post('/:id/responder', exigirPermiso('pedidos.responder'), accion(M.responder));
  r.post('/:id/rechazar', exigirPermiso('pedidos.responder'), accion(M.rechazar));
  r.post('/:id/confirmar', exigirPermiso('pedidos.responder'), accion(M.confirmar));
  return r;
};
