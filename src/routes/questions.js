// Preguntas de seguridad (6F) en la API del negocio. Todo vive en identidad (las respuestas nunca pasan por aquí
// guardadas); esta capa reenvía con el token de quien pide y deja en la auditoría los cambios al banco.
//   /api/preguntas: el banco (pantalla Configuración → Preguntas de seguridad);
//   /api/mis-preguntas: las propias (diálogo obligatorio y Mi perfil).
// EN: Security questions (6F) in the business API: proxied to identity; bank changes go to the audit log.
const express = require('express');
const { exigirSesion, exigirPermiso } = require('../../shared/auth');
const { identidad } = require('../identity');

module.exports = ({ negocio }) => {
  const auditar = (req, accion, id, detalle) => negocio.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, $2, 'pregunta_seguridad', $3, $4)`,
    [req.usuario.id, accion, id, JSON.stringify(detalle)]);

  // ── El banco ── | EN: ── The bank ──
  const banco = express.Router();
  banco.use(exigirSesion());
  banco.get('/', exigirPermiso('preguntas.ver'), async (req, res) => res.json(await identidad(req, 'GET', '/preguntas')));
  banco.post('/', exigirPermiso('preguntas.crear'), async (req, res) => {
    const p = await identidad(req, 'POST', '/preguntas', { texto: req.body?.texto });
    await auditar(req, 'pregunta_creada', p.id, { pregunta: p.texto });
    res.status(201).json(p);
  });
  banco.put('/:id', exigirPermiso('preguntas.editar'), async (req, res) => {
    const { antes, ...p } = await identidad(req, 'PUT', `/preguntas/${encodeURIComponent(req.params.id)}`, { texto: req.body?.texto });
    if (antes !== p.texto) await auditar(req, 'pregunta_modificada', p.id, { pregunta: p.texto, texto: [antes, p.texto] });
    res.json(p);
  });
  banco.patch('/:id', exigirPermiso('preguntas.desactivar'), async (req, res) => {
    const { cambio, ...p } = await identidad(req, 'PATCH', `/preguntas/${encodeURIComponent(req.params.id)}`, { activa: req.body?.activa });
    if (cambio) await auditar(req, p.activa ? 'pregunta_activada' : 'pregunta_desactivada', p.id, { pregunta: p.texto });
    res.json(p);
  });

  // ── Las propias ── | EN: ── Own questions ──
  const mias = express.Router();
  mias.use(exigirSesion());
  mias.get('/', async (req, res) => res.json(await identidad(req, 'GET', '/mis-preguntas')));
  mias.get('/opciones', async (req, res) => res.json(await identidad(req, 'GET', '/mis-preguntas/opciones')));
  mias.put('/', async (req, res) => res.json(await identidad(req, 'PUT', '/mis-preguntas', { clave: req.body?.clave, respuestas: req.body?.respuestas })));

  return { banco, mias };
};
