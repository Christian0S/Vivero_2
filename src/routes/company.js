// Pantalla Empresa: datos (nombre, NIT, contacto y presentación), imagen (logo, fondo del ingreso y banner) y
// redes sociales. Antes eran pestañas de Parámetros; los valores siguen en Parametro y RedSocial.
// Permisos: empresa.ver para ver; empresa.editar para cambiar.
// EN: Company screen: data, image and social networks. Values stay in Parametro and RedSocial.
const express = require('express');
const { exigirSesion, exigirPermiso } = require('../../shared/auth');
const logos = require('../logos');
const P = require('../parameters');
// Las redes sociales tienen su tabla y su validación. | EN: Social networks have their own table and validation.
const redes = require('../social-networks');

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion());
  const ver = exigirPermiso('empresa.ver'), editar = exigirPermiso('empresa.editar');

  r.get('/', ver, async (req, res) => res.json(await P.listar(negocio, true)));

  // Imágenes de la empresa (tipo «imagen»: logo, fondo del ingreso y banner): se suben o se quitan con su botón.
  // /logo es el nombre corto de /imagen/logo.
  // EN: Company images (logo, login background and banner): uploaded or removed with their button.
  const nombreDe = req => (req.params.nombre ?? 'logo');
  const subir = async (req, res) => {
    const e = logos.EMPRESA[nombreDe(req)];
    if (!e) return res.status(404).json({ error: 'Esa imagen no existe' });
    const salida = await logos.guardar(negocio, req, logos.deEmpresa(nombreDe(req)));
    if (salida.error) return res.status(salida.status).json({ error: salida.error });
    await P.auditarImagen(negocio, req, e.clave, false);
    res.json({ clave: e.clave, valor: salida.id });
  };
  const sacar = async (req, res) => {
    const e = logos.EMPRESA[nombreDe(req)];
    if (!e) return res.status(404).json({ error: 'Esa imagen no existe' });
    await logos.quitar(negocio, req, logos.deEmpresa(nombreDe(req)));
    await P.auditarImagen(negocio, req, e.clave, true);
    res.json({ clave: e.clave, valor: '' });
  };
  r.put('/logo', editar, logos.cuerpo, subir);
  r.delete('/logo', editar, sacar);
  r.put('/imagen/:nombre', editar, logos.cuerpo, subir);
  r.delete('/imagen/:nombre', editar, sacar);

  // Redes sociales (tabla propia): se guarda la lista completa: cuáles, en qué orden y cuáles ve el catálogo.
  // EN: Social networks (own table): the full list is saved: which, in what order and which the catalog shows.
  const listaRedes = async () => ({ redes: await negocio.all('SELECT "RedTip", "RedUrl", "RedVis" FROM "RedSocial" ORDER BY "RedOrd"'),
    catalogo: redes.catalogo(), maximo: redes.MAX_VISIBLES });
  r.get('/redes', ver, async (req, res) => res.json(await listaRedes()));
  r.put('/redes', editar, async (req, res) => {
    const salida = redes.revisar(req.body?.redes);
    if (salida.error) return res.status(400).json({ error: salida.error, red: salida.red });
    // Se guarda la lista completa (es configuración, no historia): lo de antes queda en la auditoría.
    // EN: The full list is saved (settings, not history): the previous one stays in the audit log.
    const texto = filas => filas.map(f => `${f.red}${f.visible ? ' (en el catálogo)' : ''}${f.url ? ` ${f.url}` : ''}`).join(', ') || '(ninguna)';
    await negocio.tx(async t => {
      const antes = await t.all('SELECT "RedTip", "RedUrl", "RedVis" FROM "RedSocial" ORDER BY "RedOrd" FOR UPDATE');
      await t.run('DELETE FROM "RedSocial"');
      for (const [i, f] of salida.filas.entries())
        await t.run('INSERT INTO "RedSocial" ("RedTip", "RedUrl", "RedVis", "RedOrd", "RedActPor") VALUES ($1, $2, $3, $4, $5)', [f.red, f.url, f.visible, i + 1, req.usuario.id]);
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'redes_sociales', 'parametro', $2)`,
        [req.usuario.id, JSON.stringify({ redes: [texto(antes), texto(salida.filas)] })]);
    });
    res.json(await listaRedes());
  });

  r.put('/:clave', editar, async (req, res) => {
    const salida = await P.guardar(negocio, req, req.params.clave, req.body, true);
    if (salida.error) return res.status(salida.status).json({ error: salida.error });
    res.json(salida);
  });
  return r;
};
