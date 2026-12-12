// Parámetros del sistema (6C): solo valores sueltos (inventario, pedidos, alertas y seguridad). Los datos, la imagen
// y las redes de la empresa están en su pantalla (routes/company.js); el correo, en Correo; las unidades, en
// Unidades de medida.
// EN: System settings (6C): standalone values only. Company data, image and networks live in routes/company.js.
const express = require('express');
const { exigirSesion, exigirPermiso } = require('../../shared/auth');
const P = require('../parameters');

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion(), exigirPermiso('parametros.admin'));
  r.get('/', async (req, res) => res.json(await P.listar(negocio, false)));
  r.put('/:clave', async (req, res) => {
    const salida = await P.guardar(negocio, req, req.params.clave, req.body, false);
    if (salida.error) return res.status(salida.status).json({ error: salida.error });
    res.json(salida);
  });
  return r;
};
