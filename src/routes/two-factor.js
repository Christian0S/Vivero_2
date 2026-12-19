// Verificación en dos pasos propia (6I), para Mi perfil: todo vive en identidad (la clave secreta nunca pasa por aquí
// guardada); esta capa reenvía con el token de quien pide, así la sesión se renueva sola como en el resto de la API.
// El segundo paso al entrar va por /api/auth (lo atiende identidad directamente).
// EN: Own two-step verification (6I) for My profile: proxied to identity with the caller's token.
const express = require('express');
const { exigirSesion } = require('../../shared/auth');
const { identidad } = require('../identity');

module.exports = () => {
  const r = express.Router();
  r.use(exigirSesion());
  r.get('/', async (req, res) => res.json(await identidad(req, 'GET', '/mis-dos-pasos')));
  r.post('/iniciar', async (req, res) => res.json(await identidad(req, 'POST', '/mis-dos-pasos/iniciar')));
  r.post('/activar', async (req, res) => res.json(await identidad(req, 'POST', '/mis-dos-pasos/activar', { codigo: req.body?.codigo })));
  r.post('/codigos', async (req, res) => res.json(await identidad(req, 'POST', '/mis-dos-pasos/codigos', { codigo: req.body?.codigo })));
  r.post('/desactivar', async (req, res) => res.json(await identidad(req, 'POST', '/mis-dos-pasos/desactivar', { clave: req.body?.clave })));
  r.post('/olvidar-equipos', async (req, res) => res.json(await identidad(req, 'POST', '/mis-dos-pasos/olvidar-equipos')));
  return r;
};
