// Parámetros del sistema: solo el administrador los ve y cambia; cada valor se valida según su tipo.
// EN: System settings: only the admin sees and changes them; each value is validated by type.
const express = require('express');
const { exigirSesion, exigirPermiso } = require('../../shared/auth');
const logos = require('../logos');
// Las redes sociales tienen su tabla y su validación (ya no son parámetros).
// EN: Social networks have their own table and validation (no longer settings).
const redes = require('../social-networks');
const TEL = /^\+?[0-9 ()-]{7,20}$/, WA = /^\+[1-9][0-9]{7,14}$/, EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function validar(p, v) {
  switch (p.tipo) {
    case 'texto': return v.length > 120 ? 'Máximo 120 caracteres' : null;
    case 'parrafo': return v.length > 300 ? 'Máximo 300 caracteres' : /[<>]/.test(v) ? 'No uses los signos < ni >' : null;
    case 'telefono': return v === '' || TEL.test(v) ? null : 'Teléfono no válido';
    case 'whatsapp': return v === '' || WA.test(v) ? null : 'Escríbelo con indicativo, por ejemplo +57 300 123 4567';
    case 'correo': return v === '' || EMAIL.test(v) ? null : 'Correo no válido';
    case 'si_no': return v === 'si' || v === 'no' ? null : 'Elige «Sí» o «No»';
    case 'entero': case 'decimal': {
      if (!(p.tipo === 'entero' ? /^\d{1,5}$/ : /^\d{1,3}(\.\d{1,2})?$/).test(v)) return 'Número no válido';
      const n = Number(v);
      if (p.minimo !== null && n < p.minimo) return `Debe ser al menos ${p.minimo}`;
      if (p.maximo !== null && n > p.maximo) return `Debe ser como máximo ${p.maximo}`;
      return null;
    }
    default: return 'Tipo desconocido';
  }
}

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion(), exigirPermiso('parametros.admin'));
  r.get('/', async (req, res) => res.json(await negocio.all('SELECT "ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParAyu", "ParMin", "ParMax", "ParPub", "ParOrd", "ParActEn" FROM "Parametro" ORDER BY "ParOrd", "ParCla"')));
  // Imágenes de la empresa (parámetros de tipo «imagen»: logo, fondo del ingreso y banner): se suben o se quitan con su
  // botón. /logo es el nombre corto de /imagen/logo.
  const auditarImagen = (req, clave, detalle) => negocio.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'parametro_modificado', 'parametro', $2)`, [req.usuario.id, `${clave} = ${detalle}`]);
  const nombreDe = req => (req.params.nombre ?? 'logo');
  const subir = async (req, res) => {
    const e = logos.EMPRESA[nombreDe(req)];
    if (!e) return res.status(404).json({ error: 'Esa imagen no existe' });
    const salida = await logos.guardar(negocio, req, logos.deEmpresa(nombreDe(req)));
    if (salida.error) return res.status(salida.status).json({ error: salida.error });
    await auditarImagen(req, e.clave, salida.id);
    res.json({ clave: e.clave, valor: salida.id });
  };
  const sacar = async (req, res) => {
    const e = logos.EMPRESA[nombreDe(req)];
    if (!e) return res.status(404).json({ error: 'Esa imagen no existe' });
    await logos.quitar(negocio, req, logos.deEmpresa(nombreDe(req)));
    await auditarImagen(req, e.clave, '(la de instalación)');
    res.json({ clave: e.clave, valor: '' });
  };
  r.put('/logo', logos.cuerpo, subir);
  r.delete('/logo', sacar);
  r.put('/imagen/:nombre', logos.cuerpo, subir);
  r.delete('/imagen/:nombre', sacar);
  // Redes sociales (tabla propia): se guarda la lista completa: cuáles, en qué orden y cuáles ve el catálogo.
  // EN: Social networks (own table): the full list is saved: which, in what order and which the catalog shows.
  const listaRedes = async () => ({ redes: await negocio.all('SELECT "RedTip", "RedUrl", "RedVis" FROM "RedSocial" ORDER BY "RedOrd"'),
    catalogo: redes.catalogo(), maximo: redes.MAX_VISIBLES });
  r.get('/redes', async (req, res) => res.json(await listaRedes()));
  r.put('/redes', async (req, res) => {
    const salida = redes.revisar(req.body?.redes);
    if (salida.error) return res.status(400).json({ error: salida.error, red: salida.red });
    await negocio.tx(async t => {
      await t.run('DELETE FROM "RedSocial"');
      for (const [i, f] of salida.filas.entries())
        await t.run('INSERT INTO "RedSocial" ("RedTip", "RedUrl", "RedVis", "RedOrd", "RedActPor") VALUES ($1, $2, $3, $4, $5)', [f.red, f.url, f.visible, i + 1, req.usuario.id]);
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'redes_sociales', 'parametro', $2)`,
        [req.usuario.id, salida.filas.map(f => `${f.red}${f.visible ? ' (en el catálogo)' : ''}${f.url ? ` ${f.url}` : ''}`).join(', ') || '(ninguna)']);
    });
    res.json(await listaRedes());
  });
  r.put('/:clave', async (req, res) => {
    const p = await negocio.get('SELECT "ParCla", "ParTip", "ParMin", "ParMax" FROM "Parametro" WHERE "ParCla" = $1', [req.params.clave]);
    if (!p) return res.status(404).json({ error: 'El parámetro no existe' });
    if (p.tipo === 'imagen') return res.status(400).json({ error: 'Las imágenes se cambian con su botón «Cambiar»' });
    if (typeof req.body?.valor !== 'string') return res.status(400).json({ error: 'Falta el valor' });
    let valor = req.body.valor.trim();
    // Se guarda compacto: +573001234567. | EN: Stored compact: +573001234567.
    if (p.tipo === 'whatsapp') valor = valor.replace(/[\s()-]/g, '');
    const problema = validar(p, valor);
    if (problema) return res.status(400).json({ error: problema });
    await negocio.run('UPDATE "Parametro" SET "ParVal" = $1, "ParActPor" = $2, "ParActEn" = now() WHERE "ParCla" = $3', [valor, req.usuario.id, p.clave]);
    await negocio.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'parametro_modificado', 'parametro', $2)`, [req.usuario.id, `${p.clave} = ${valor}`]);
    res.json({ clave: p.clave, valor });
  });
  return r;
};
