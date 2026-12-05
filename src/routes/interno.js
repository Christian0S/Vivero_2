// Rutas que llama el servicio de identidad, con el token de la persona que hizo la petición (Authorization: Bearer).
// 5B.4: antes de cambiar la clave de la cuenta de contacto de una empresa, identidad confirma aquí que quien lo pide
// es el TITULAR de esa empresa (ese vínculo vive en el negocio, no en identidad). Igual cuando el titular crea la
// cuenta de contacto de una empresa que aún no la tiene.
const express = require('express');
const { requireAuth } = require('../../compartido/auth');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.get('/titular-de/:cuenta', requireAuth({ bearer: true }), async (req, res) => {
    if (!UUID.test(req.params.cuenta)) return res.status(400).json({ error: 'Identificador inválido' });
    const e = await negocio.get('SELECT "PrvNom", "PrvTitCueId" FROM "Proveedor" WHERE "PrvCueId" = $1 AND "PrvAct"', [req.params.cuenta]);
    if (!e || e.titular_id !== req.user.id) return res.status(403).json({ error: 'No eres el titular de esa empresa' });
    res.json({ empresa: e.nombre, titularId: e.titular_id });
  });
  // La empresa de la que quien pide es titular y que aún NO tiene cuenta de contacto (el titular la crea)
  r.get('/empresa-sin-contacto', requireAuth({ bearer: true }), async (req, res) => {
    const e = await negocio.get('SELECT "PrvNom", "PrvTitCueId" FROM "Proveedor" WHERE "PrvTitCueId" = $1 AND "PrvAct" AND "PrvCueId" IS NULL', [req.user.id]);
    if (!e) return res.status(403).json({ error: 'No eres el titular de una empresa sin persona de contacto' });
    res.json({ empresa: e.nombre, titularId: e.titular_id });
  });
  return r;
};
