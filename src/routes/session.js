// Sesión por inactividad (6J): el navegador pregunta cuánto le queda a la sesión y avisa que hubo actividad (como
// máximo una vez por minuto). Preguntar no cuenta como actividad.
// EN: Inactivity (6J): the browser asks how long the session has left and reports activity (at most once a minute).
// Asking does not count as activity.
const express = require('express');
const { exigirSesion } = require('../../shared/auth');
const { identidad, ErrorServicio } = require('../identity');

module.exports = () => {
  const r = express.Router();
  r.use(exigirSesion());
  r.get('/', (req, res) => res.json({ minutos: req.sesion.minutos, restanteSeg: req.sesion.restanteSeg }));
  r.post('/actividad', async (req, res) => {
    try { res.json(await identidad(req, 'POST', '/sesion/actividad')); }
    catch (e) { if (e instanceof ErrorServicio) return res.status(e.status).json({ error: e.message }); throw e; }
  });
  return r;
};
