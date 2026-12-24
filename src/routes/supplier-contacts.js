// Historial de contacto con cada proveedor (WhatsApp, llamadas, visitas, correos…). Lo ven quienes ven Proveedores y lo
// anotan quienes pueden escribirles (proveedores.contactar); el proveedor NUNCA (es interno de la empresa). Los
// WhatsApp abiertos con «Abrir WhatsApp» entran
// solos (ver /api/plantillas/envio). Nada se borra: una anotación se ANULA con un motivo; la anula quien la anotó (el
// mismo día) o quien tenga «contactos.anular» (gerente; el administrador tiene todos). Los WhatsApp automáticos no se
// anulan: son el registro de lo que se abrió.
const express = require('express');
const { exigirSesion, exigirPermiso, soloInterno, tiene } = require('../../shared/auth');
const V = require('../../shared/validation');

const MEDIOS = [
  { clave: 'llamada', nombre: 'Llamada' },
  { clave: 'visita', nombre: 'Visita' },
  { clave: 'correo', nombre: 'Correo' },
  { clave: 'otro', nombre: 'Otro' },
// «whatsapp» no se anota a mano: lo registra «Abrir WhatsApp».
// EN: «whatsapp» is never entered by hand: «Abrir WhatsApp» records it.
];
const MAX_NOTA = 1000, MAX_MOTIVO = 300, DIAS_ATRAS = 365;
const HOY = `(now() AT TIME ZONE 'America/Bogota')::date`;

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion());
  const idValido = s => (/^[1-9][0-9]{0,9}$/.test(String(s)) && Number(s) <= 2147483647 ? Number(s) : null);
  // Interno de la empresa: un rol externo no entra aunque algún día tuviera el permiso.
  // EN: Company-internal: an external role never gets in, even with the permission.
  const interno = soloInterno('El historial de contacto es interno de la empresa');
  const ver = [exigirPermiso('proveedores.ver'), interno];
  const anotar = [exigirPermiso('proveedores.contactar'), interno];

  const FILAS = `SELECT c."ConPrvId", c."ConPrvPrvId", c."ConPrvMed", c."ConPrvFec", c."ConPrvPrvConId", c."ConPrvNot", c."ConPrvPla", c."ConPrvPro", c."ConPrvTex",
      c."ConPrvCreEn", c."ConPrvCrePor", c."ConPrvAnuEn", c."ConPrvAnuMot", c."ConPrvPedId",
      (SELECT o."PedCod" FROM "Pedido" o WHERE o."PedId" = c."ConPrvPedId") AS pedido,
      NULLIF(btrim(concat_ws(' ', pc."PrvConNom", pc."PrvConApe")), '') AS persona, pc."PrvConTip" AS persona_tipo,
      NULLIF(btrim(concat_ws(' ', pq."PerNom", pq."PerApe")), '') AS quien,
      NULLIF(btrim(concat_ws(' ', pa."PerNom", pa."PerApe")), '') AS anulado_quien,
      ((c."ConPrvCreEn" AT TIME ZONE 'America/Bogota')::date = ${HOY}) AS de_hoy
    FROM "ContactoProveedor" c
    LEFT JOIN "ProveedorContacto" pc ON pc."PrvConId" = c."ConPrvPrvConId"
    LEFT JOIN "Perfil" pq ON pq."PerCueId" = c."ConPrvCrePor"
    LEFT JOIN "Perfil" pa ON pa."PerCueId" = c."ConPrvAnuPor"`;
  // Puede anular: no es WhatsApp ni el envío de un pedido, no está anulada y (tiene el permiso o la anotó él hoy).
  // EN: Can void: not WhatsApp nor an order send, not voided, and (has the permission or wrote it today).
  const conPermisos = (req, f) => ({ ...f, puede_anular: f.medio !== 'whatsapp' && !f.pedido_id && !f.anulado_en
    && (tiene(req.usuario, 'contactos.anular') || (f.creado_por === req.usuario.id && f.de_hoy)) });
  const una = id => negocio.get(`${FILAS} WHERE c."ConPrvId" = $1`, [id]);

  // Historial de un proveedor, del más reciente al más antiguo (con anulados; la pantalla filtra).
  // EN: A supplier's history, newest first (voided included; the screen filters).
  r.get('/', ...ver, async (req, res) => {
    const pid = idValido(req.query.proveedor);
    if (!pid || !(await negocio.get('SELECT 1 FROM "Proveedor" WHERE "PrvId" = $1', [pid]))) return res.status(404).json({ error: 'El proveedor no existe' });
    const filas = await negocio.all(`${FILAS} WHERE c."ConPrvPrvId" = $1 ORDER BY c."ConPrvFec" DESC, c."ConPrvId" DESC`, [pid]);
    res.json({ medios: MEDIOS, max_nota: MAX_NOTA, max_motivo: MAX_MOTIVO, dias_atras: DIAS_ATRAS, contactos: filas.map(f => conPermisos(req, f)) });
  });

  // Anota un contacto por otro medio (la fecha puede ser pasada, nunca futura).
  // EN: Records a contact by another channel (past dates allowed, never future).
  r.post('/', ...anotar, async (req, res) => {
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
        VALUES ($1,$2,$3,$4,$5,$6) RETURNING "ConPrvId"`, [prv.id, b.medio, fecha, persona?.id ?? null, nota, req.usuario.id]);
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, 'contacto_anotado', 'proveedor', $2, $3)`,
        [req.usuario.id, prv.id, JSON.stringify({ contacto_id: n.id, medio: b.medio, fecha, persona_id: persona?.id ?? null, nota })]);
      return n.id;
    });
    res.status(201).json(conPermisos(req, await una(id)));
  });

  // Anula una anotación equivocada: sigue visible, tachada, con quién, cuándo y por qué.
  // EN: Voids a wrong entry: still visible, struck through, with who, when and why.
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
      const u = await t.run(`UPDATE "ContactoProveedor" SET "ConPrvAnuEn" = now(), "ConPrvAnuPor" = $2, "ConPrvAnuMot" = $3 WHERE "ConPrvId" = $1 AND "ConPrvAnuEn" IS NULL`, [id, req.usuario.id, motivo]);
      if (!u.rowCount) return;
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, 'contacto_anulado', 'proveedor', $2, $3)`,
        [req.usuario.id, f.proveedor_id, JSON.stringify({ contacto_id: id, motivo })]);
    });
    res.json(conPermisos(req, await una(id)));
  });

  return r;
};

// «Abrir WhatsApp» también deja su fila en el historial (misma transacción que la auditoría).
// EN: «Abrir WhatsApp» also adds a history row (same transaction as the audit).
module.exports.registrarWhatsapp = (t, req, { proveedorId, plantilla, producto, texto, pedidoId = null }) => t.run(`INSERT INTO "ContactoProveedor"
  ("ConPrvPrvId", "ConPrvMed", "ConPrvPlaMenId", "ConPrvPla", "ConPrvProId", "ConPrvPro", "ConPrvTex", "ConPrvPedId", "ConPrvCrePor") VALUES ($1, 'whatsapp', $2, $3, $4, $5, $6, $7, $8)`,
[proveedorId, plantilla?.id ?? null, plantilla?.nombre ?? null, producto?.id ?? null, producto?.nombre ?? null, texto, pedidoId, req.usuario.id]);
// Un pedido enviado por correo: la nota dice a quién; el texto es el del correo.
// EN: An order sent by email: the note says to whom; the text is the email body.
module.exports.registrarCorreo = (t, req, { proveedorId, plantilla, texto, nota, pedidoId }) => t.run(`INSERT INTO "ContactoProveedor"
  ("ConPrvPrvId", "ConPrvMed", "ConPrvPlaMenId", "ConPrvPla", "ConPrvNot", "ConPrvTex", "ConPrvPedId", "ConPrvCrePor") VALUES ($1, 'correo', $2, $3, $4, $5, $6, $7)`,
[proveedorId, plantilla?.id ?? null, plantilla?.nombre ?? null, nota, texto, pedidoId, req.usuario.id]);
