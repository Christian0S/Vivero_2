// Parámetros del sistema: solo el administrador los ve y cambia. Cada valor se valida según su tipo.
const express = require('express');
const { requireAuth, requirePermiso } = require('../../compartido/auth');

// Redes sociales: cada parámetro solo acepta enlaces de su propia red (evita enlazar a sitios ajenos desde el catálogo)
const DOMINIOS = { 'redes.instagram': ['instagram.com'], 'redes.facebook': ['facebook.com', 'fb.com'], 'redes.tiktok': ['tiktok.com'] };
function urlValida(clave, v) {
  let u; try { u = new URL(v); } catch { return false; }
  const host = u.hostname.replace(/^(www|m)\./, '');
  return u.protocol === 'https:' && !u.username && !u.password && v.length <= 120 && (DOMINIOS[clave] || []).includes(host);
}
const TEL = /^\+?[0-9 ()-]{7,20}$/, WA = /^\+[1-9][0-9]{7,14}$/, EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function validar(p, v) {
  switch (p.tipo) {
    case 'texto': return v.length > 120 ? 'Máximo 120 caracteres' : null;
    case 'parrafo': return v.length > 300 ? 'Máximo 300 caracteres' : /[<>]/.test(v) ? 'No uses los signos < ni >' : null;
    case 'telefono': return v === '' || TEL.test(v) ? null : 'Teléfono no válido';
    case 'whatsapp': return v === '' || WA.test(v) ? null : 'Escríbelo con indicativo, por ejemplo +57 300 123 4567';
    case 'correo': return v === '' || EMAIL.test(v) ? null : 'Correo no válido';
    case 'url': return v === '' || urlValida(p.clave, v) ? null : `Pega el enlace completo del perfil (ej. https://${(DOMINIOS[p.clave] || ['sitio.com'])[0]}/vivero)`;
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
  r.use(requireAuth(), requirePermiso('parametros.admin'));
  r.get('/', async (req, res) => res.json(await negocio.all('SELECT "ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParAyu", "ParMin", "ParMax", "ParPub", "ParOrd", "ParActEn" FROM "Parametro" ORDER BY "ParOrd", "ParCla"')));
  r.put('/:clave', async (req, res) => {
    const p = await negocio.get('SELECT "ParCla", "ParTip", "ParMin", "ParMax" FROM "Parametro" WHERE "ParCla" = $1', [req.params.clave]);
    if (!p) return res.status(404).json({ error: 'El parámetro no existe' });
    if (typeof req.body?.valor !== 'string') return res.status(400).json({ error: 'Falta el valor' });
    let valor = req.body.valor.trim();
    if (p.tipo === 'whatsapp') valor = valor.replace(/[\s()-]/g, '');   // se guarda compacto: +573001234567
    if (p.tipo === 'url' && valor && !/^[a-z]+:\/\//i.test(valor)) valor = `https://${valor}`;   // «instagram.com/vivero» también sirve
    const problema = validar(p, valor);
    if (problema) return res.status(400).json({ error: problema });
    await negocio.run('UPDATE "Parametro" SET "ParVal" = $1, "ParActPor" = $2, "ParActEn" = now() WHERE "ParCla" = $3', [valor, req.user.id, p.clave]);
    await negocio.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'parametro_modificado', 'parametro', $2)`, [req.user.id, `${p.clave} = ${valor}`]);
    res.json({ clave: p.clave, valor });
  });
  return r;
};
