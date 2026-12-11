// Rutas que llama el servicio de identidad, con el token de la persona que hizo la petición (Authorization: Bearer).
// Antes de cambiar la clave de la cuenta de contacto de una empresa, identidad confirma aquí que quien lo pide es el
// Titular de esa empresa (ese vínculo vive en el negocio, no en identidad). Igual cuando el Titular crea la cuenta de
// contacto de una empresa que aún no la tiene.
const express = require('express');
const { exigirSesion } = require('../../shared/auth');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.get('/titular-de/:cuenta', exigirSesion({ bearer: true }), async (req, res) => {
    if (!UUID.test(req.params.cuenta)) return res.status(400).json({ error: 'Identificador inválido' });
    const e = await negocio.get('SELECT "PrvNom", "PrvTitCueId" FROM "Proveedor" WHERE "PrvCueId" = $1', [req.params.cuenta]);
    if (!e || e.titular_id !== req.usuario.id) return res.status(403).json({ error: 'No eres el titular de esa empresa' });
    res.json({ empresa: e.nombre, titularId: e.titular_id });
  });
  // Empresa de la que quien pide es Titular y que aún NO tiene cuenta de contacto (el Titular la crea).
  // EN: Company the requester is Titular of, still WITHOUT a contact account (the Titular creates it).
  r.get('/empresa-sin-contacto', exigirSesion({ bearer: true }), async (req, res) => {
    const e = await negocio.get('SELECT "PrvNom", "PrvTitCueId" FROM "Proveedor" WHERE "PrvTitCueId" = $1 AND "PrvCueId" IS NULL', [req.usuario.id]);
    if (!e) return res.status(403).json({ error: 'No eres el titular de una empresa sin persona de contacto' });
    res.json({ empresa: e.nombre, titularId: e.titular_id });
  });
  // Días con «Aprobar permisos» para poder aprobar (6B); el valor vive en Parámetros.
  // EN: Days holding «Aprobar permisos» needed to approve (6B); the value lives in Parámetros.
  r.get('/dias-aprobar-permisos', exigirSesion({ bearer: true }), async (req, res) => {
    const p = await negocio.get(`SELECT "ParVal" FROM "Parametro" WHERE "ParCla" = 'seguridad.dias_aprobar_permisos'`);
    const dias = Number(p?.valor);
    res.json({ dias: Number.isInteger(dias) && dias >= 1 ? dias : 30 });
  });
  return r;
};
