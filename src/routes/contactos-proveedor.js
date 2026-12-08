// Paso 5D: historial de contacto con cada proveedor (WhatsApp, llamadas, visitas, correos…).
// Lo ven y lo anotan todos los que ven Proveedores; el proveedor NUNCA (es interno de la empresa).
// Los WhatsApp abiertos desde la 5C entran solos (ver /api/plantillas/envio). Nada se borra: una anotación se ANULA con un
// motivo; la anula quien la anotó (el mismo día) o quien tenga «contactos.anular» (gerente; el administrador tiene todos).
// Los WhatsApp automáticos no se anulan: son el registro de lo que se abrió.
const express = require('express');
const { requireAuth, requirePermiso, tiene } = require('../../compartido/auth');
const V = require('../../compartido/validaciones');

const MEDIOS = [
  { clave: 'llamada', nombre: 'Llamada' },
  { clave: 'visita', nombre: 'Visita' },
  { clave: 'correo', nombre: 'Correo' },
  { clave: 'otro', nombre: 'Otro' },
];   // «whatsapp» no se anota a mano: lo registra «Abrir WhatsApp»
const MAX_NOTA = 1000, MAX_MOTIVO = 300, DIAS_ATRAS = 365;
const HOY = `(now() AT TIME ZONE 'America/Bogota')::date`;

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(requireAuth());
  const idValido = s => (/^[1-9][0-9]{0,9}$/.test(String(s)) && Number(s) <= 2147483647 ? Number(s) : null);
  // Interno de la empresa: el proveedor no entra aunque algún día tuviera el permiso
  const interno = (req, res, next) => (req.user.rol === 'proveedor' ? res.status(403).json({ error: 'El historial de contacto es interno de la empresa' }) : next());
  const ver = [requirePermiso('proveedores.ver'), interno];

  const FILAS = `SELECT c."ConPrvId", c."ConPrvPrvId", c."ConPrvMed", c."ConPrvFec", c."ConPrvPrvConId", c."ConPrvNot", c."ConPrvPla", c."ConPrvPro", c."ConPrvTex",
      c."ConPrvCreEn", c."ConPrvCrePor", c."ConPrvAnuEn", c."ConPrvAnuMot",
      NULLIF(btrim(concat_ws(' ', pc."PrvConNom", pc."PrvConApe")), '') AS persona, pc."PrvConTip" AS persona_tipo,
      NULLIF(btrim(concat_ws(' ', pq."PerNom", pq."PerApe")), '') AS quien,
      NULLIF(btrim(concat_ws(' ', pa."PerNom", pa."PerApe")), '') AS anulado_quien,
      ((c."ConPrvCreEn" AT TIME ZONE 'America/Bogota')::date = ${HOY}) AS de_hoy
    FROM "ContactoProveedor" c
    LEFT JOIN "ProveedorContacto" pc ON pc."PrvConId" = c."ConPrvPrvConId"
    LEFT JOIN "Perfil" pq ON pq."PerCueId" = c."ConPrvCrePor"
    LEFT JOIN "Perfil" pa ON pa."PerCueId" = c."ConPrvAnuPor"`;
  // Puede anular: no es WhatsApp, no está anulada y (tiene el permiso o la anotó él mismo hoy)
  const conPermisos = (req, f) => ({ ...f, puede_anular: f.medio !== 'whatsapp' && !f.anulado_en
    && (tiene(req.user, 'contactos.anular') || (f.creado_por === req.user.id && f.de_hoy)) });
  const una = id => negocio.get(`${FILAS} WHERE c."ConPrvId" = $1`, [id]);

  // Historial de un proveedor, del más reciente al más antiguo (incluye los anulados; la pantalla los filtra)
  r.get('/', ...ver, async (req, res) => {
    const pid = idValido(req.query.proveedor);
    if (!pid || !(await negocio.get('SELECT 1 FROM "Proveedor" WHERE "PrvId" = $1', [pid]))) return res.status(404).json({ error: 'El proveedor no existe' });
    const filas = await negocio.all(`${FILAS} WHERE c."ConPrvPrvId" = $1 ORDER BY c."ConPrvFec" DESC, c."ConPrvId" DESC`, [pid]);
    res.json({ medios: MEDIOS, max_nota: MAX_NOTA, max_motivo: MAX_MOTIVO, dias_atras: DIAS_ATRAS, contactos: filas.map(f => conPermisos(req, f)) });
  });

  // Anotar un contacto hecho por otro medio (la fecha puede ser de antes, nunca del futuro)
  r.post('/', ...ver, async (req, res) => {
    const b = req.body || {};
    const extra = Object.keys(b).filter(k => !['proveedor_id', 'medio', 'fecha', 'persona_id', 'nota'].includes(k));
    if (extra.length) return res.status(400).json({ error: `Campo no permitido: ${extra.join(', ')}` });
    const pid = idValido(b.proveedor_id);
    const prv = pid && await negocio.get('SELECT "PrvId", "PrvNom" FROM "Proveedor" WHERE "PrvId" = $1', [pid]);
    if (!prv) return res.status(404).json({ error: 'El proveedor no existe' });
    if (!MEDIOS.some(m => m.clave === b.medio)) return res.status(400).json({ error: b.medio === 'whatsapp' ? 'Los WhatsApp se registran solos al tocar «Abrir WhatsApp»' : 'Elige el medio: llamada, visita, correo u otro' });
    const nota = V.texto(typeof b.nota === 'string' ? b.nota.replace(/\r\n?/g, '\n') : null, 3, MAX_NOTA);
    if (!nota) return res.status(400).json({ error: `Escribe qué se habló (entre 3 y ${MAX_NOTA} caracteres)` });
    let fecha = new Date();
    if (b.fecha != null && b.fecha !== '') {
      fecha = typeof b.fecha === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(b.fecha) ? new Date(b.fecha) : new Date(NaN);
      if (Number.isNaN(fecha.getTime())) return res.status(400).json({ error: 'La fecha no es válida' });
      if (fecha.getTime() > Date.now() + 5 * 60 * 1000) return res.status(400).json({ error: 'La fecha no puede ser del futuro' });
      if (fecha.getTime() < Date.now() - DIAS_ATRAS * 864e5) return res.status(400).json({ error: `La fecha no puede ser de hace más de ${DIAS_ATRAS} días` });
    }
    let persona = null;
    if (b.persona_id != null && b.persona_id !== '') {
      const perId = idValido(b.persona_id);
      persona = perId && await negocio.get('SELECT "PrvConId" FROM "ProveedorContacto" WHERE "PrvConId" = $1 AND "PrvConPrvId" = $2', [perId, prv.id]);
      if (!persona) return res.status(400).json({ error: 'Esa persona no es de este proveedor' });
    }
    const id = await negocio.tx(async t => {
      const n = await t.get(`INSERT INTO "ContactoProveedor" ("ConPrvPrvId", "ConPrvMed", "ConPrvFec", "ConPrvPrvConId", "ConPrvNot", "ConPrvCrePor")
        VALUES ($1,$2,$3,$4,$5,$6) RETURNING "ConPrvId"`, [prv.id, b.medio, fecha, persona?.id ?? null, nota, req.user.id]);
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, 'contacto_anotado', 'proveedor', $2, $3)`,
        [req.user.id, prv.id, JSON.stringify({ contacto_id: n.id, medio: b.medio, fecha, persona_id: persona?.id ?? null, nota })]);
      return n.id;
    });
    res.status(201).json(conPermisos(req, await una(id)));
  });

  // Anular una anotación equivocada: sigue visible, tachada, con quién la anuló, cuándo y por qué
  r.patch('/:id/anular', ...ver, async (req, res) => {
    const id = idValido(req.params.id);
    const f = id && await una(id);
    if (!f) return res.status(404).json({ error: 'La anotación no existe' });
    const b = req.body || {};
    const extra = Object.keys(b).filter(k => k !== 'motivo');
    if (extra.length) return res.status(400).json({ error: `Campo no permitido: ${extra.join(', ')}` });
    if (f.medio === 'whatsapp') return res.status(409).json({ error: 'Los WhatsApp registrados solos no se anulan' });
    if (f.anulado_en) return res.status(409).json({ error: 'Esta anotación ya está anulada' });
    if (!conPermisos(req, f).puede_anular) return res.status(403).json({ error: 'Solo quien la anotó (el mismo día) o el gerente pueden anularla' });
    const motivo = V.texto(b.motivo, 3, MAX_MOTIVO);
    if (!motivo) return res.status(400).json({ error: `Escribe el motivo (entre 3 y ${MAX_MOTIVO} caracteres)` });
    await negocio.tx(async t => {
      const u = await t.run(`UPDATE "ContactoProveedor" SET "ConPrvAnuEn" = now(), "ConPrvAnuPor" = $2, "ConPrvAnuMot" = $3 WHERE "ConPrvId" = $1 AND "ConPrvAnuEn" IS NULL`, [id, req.user.id, motivo]);
      if (!u.rowCount) return;
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, 'contacto_anulado', 'proveedor', $2, $3)`,
        [req.user.id, f.proveedor_id, JSON.stringify({ contacto_id: id, motivo })]);
    });
    res.json(conPermisos(req, await una(id)));
  });

  return r;
};

// «Abrir WhatsApp» (5C) también deja su fila en el historial (misma transacción que la auditoría)
module.exports.registrarWhatsapp = (t, req, { proveedorId, plantilla, producto, texto }) => t.run(`INSERT INTO "ContactoProveedor"
  ("ConPrvPrvId", "ConPrvMed", "ConPrvPlaMenId", "ConPrvPla", "ConPrvProId", "ConPrvPro", "ConPrvTex", "ConPrvCrePor") VALUES ($1, 'whatsapp', $2, $3, $4, $5, $6, $7)`,
[proveedorId, plantilla?.id ?? null, plantilla?.nombre ?? null, producto?.id ?? null, producto?.nombre ?? null, texto, req.user.id]);
