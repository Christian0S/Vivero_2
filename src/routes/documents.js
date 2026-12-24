// Documentos de los usuarios. PRIVADOS: los ve y los sube su dueño; quien administra usuarios ve, sube y quita los de
// todos. Formatos: PDF (hasta 5 MB) o imagen PNG/JPEG/WebP (p. ej. foto de la cédula). Se confía en los bytes, no en el
// nombre. Un PDF con código activo (JavaScript, acciones automáticas, archivos incrustados) se rechaza.
const express = require('express');
const { exigirSesion, tiene } = require('../../shared/auth');
const almacen = require('../storage');
const repos = require('../repositories');

const TIPOS = { hoja_vida: 'Hoja de vida', identidad: 'Documento de identidad', certificado_estudio: 'Certificado de estudio',
  certificado_laboral: 'Certificado laboral', contrato: 'Contrato', otro: 'Otro' };
// Tamaño y tipos permitidos: repositorio DOCUSU. | EN: Size and allowed types: DOCUSU repository.
const MAX_DOCS = 15;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PELIGROSO = /\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction|AA|RichMedia|XFA)\b/;

function detectarPdf(b) {
  if (b.length < 64 || b.toString('latin1', 0, 5) !== '%PDF-') return null;
  // Recortado o mal formado. | EN: Truncated or malformed.
  if (!b.toString('latin1', Math.max(0, b.length - 1024)).includes('%%EOF')) return null;
  return PELIGROSO.test(b.toString('latin1')) ? { peligroso: true } : { mime: 'application/pdf', ext: 'pdf' };
}

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion());
  // Los propios, siempre; los de otra persona: ver con usuarios.ver, subir con usuarios.editar y quitar con
  // usuarios.eliminar.
  // EN: Own ones always; someone else's: view (usuarios.ver), upload (usuarios.editar), remove (usuarios.eliminar).
  const puede = (req, cuentaId, permiso) => cuentaId === req.usuario.id || tiene(req.usuario, permiso);
  const listar = cuentaId => negocio.all(`SELECT d."UsuDocId", d."UsuDocTip", d."UsuDocTit", d."UsuDocCreEn", a."ArcMim", a."ArcByt", a."ArcId" AS archivo_id,
      (d."UsuDocCrePor" <> d."UsuDocCueId") AS subido_por_admin
    FROM "UsuarioDocumento" d JOIN "Archivo" a ON a."ArcId" = d."UsuDocArcId"
    WHERE d."UsuDocCueId" = $1 AND d."UsuDocEliEn" IS NULL ORDER BY d."UsuDocCreEn" DESC`, [cuentaId])
    .then(rows => rows.map(d => ({ ...d, tipoTexto: TIPOS[d.tipo], url: `/api/archivos/${d.archivo_id}` })));
  const existe = id => negocio.get('SELECT 1 FROM "Perfil" WHERE "PerCueId" = $1', [id]);
  // Subir documentos es solo para personal interno: ni sube el proveedor ni se le suben a su cuenta.
  // EN: Document upload is internal only: suppliers neither upload nor receive documents.
  const esCuentaProveedor = async id => !!(await negocio.get('SELECT 1 FROM "Proveedor" WHERE $1 IN ("PrvCueId", "PrvTitCueId")', [id]));
  const NO_PROVEEDOR = 'La carga de documentos es solo para el personal interno; los proveedores no suben documentos.';

  r.get('/tipos', (req, res) => res.json(Object.entries(TIPOS).map(([valor, texto]) => ({ valor, texto }))));

  r.get('/usuario/:cuentaId', async (req, res) => {
    const id = req.params.cuentaId;
    if (!UUID.test(id) || !(await existe(id))) return res.status(404).json({ error: 'El usuario no existe' });
    if (!puede(req, id, 'usuarios.ver')) return res.status(403).json({ error: 'No puedes ver los documentos de otra persona' });
    res.json(await listar(id));
  });

  // Subir: el archivo llega como bytes; tipo y título van en la URL (?tipo=hoja_vida&titulo=...).
  // EN: Upload: the file comes as bytes; type and title go in the URL (?tipo=hoja_vida&titulo=...).
  r.post('/usuario/:cuentaId', express.raw({ type: [...new Set(Object.values(repos.FORMATOS).map(x => x.mime))], limit: repos.TECHO }), async (req, res) => {
    const id = req.params.cuentaId;
    if (!UUID.test(id) || !(await existe(id))) return res.status(404).json({ error: 'El usuario no existe' });
    if (!puede(req, id, 'usuarios.editar')) return res.status(403).json({ error: 'No puedes subir documentos a otra persona' });
    if (req.usuario.externo || await esCuentaProveedor(id)) return res.status(403).json({ error: NO_PROVEEDOR });
    const tipo = String(req.query.tipo || ''), titulo = String(req.query.titulo || '').trim();
    if (!TIPOS[tipo]) return res.status(400).json({ error: 'Elige el tipo de documento' });
    if (titulo.length < 2 || titulo.length > 80) return res.status(400).json({ error: 'El título debe tener entre 2 y 80 caracteres' });
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return res.status(415).json({ error: 'Ese tipo de archivo no se acepta' });
    const declarado = String(req.get('content-type')).split(';')[0];
    const repo = await repos.obtener(negocio, 'DOCUSU');
    const mal = repos.comprobar(repo, buf.length, declarado);
    if (mal) return res.status(mal.status).json({ error: mal.error });
    const pdf = declarado === 'application/pdf' ? detectarPdf(buf) : null;
    if (pdf?.peligroso) return res.status(400).json({ error: 'Ese PDF trae código o acciones automáticas y no se acepta por seguridad. Guárdalo de nuevo como PDF simple (Imprimir → Guardar como PDF).' });
    const office = declarado.includes('openxmlformats') ? repos.detectarOffice(buf, declarado) : null;
    if (office?.peligroso) return res.status(400).json({ error: 'Ese archivo de Office trae macros y no se acepta por seguridad. Guárdalo sin macros (docx o xlsx).' });
    const real = pdf || office || almacen.detectarImagen(buf);
    if (!real || real.mime !== declarado) return res.status(400).json({ error: 'El contenido del archivo no corresponde a su tipo' });

    const rel = `${await almacen.carpetaUsuario(negocio, id, repo.carpeta)}/documentos/${almacen.nombreArchivo(tipo, real.ext)}`;
    const raiz = repos.raiz(repo);
    almacen.guardar(rel, buf, raiz);
    try {
      await negocio.tx(async t => {
        const { n } = await t.get('SELECT count(*)::int n FROM "UsuarioDocumento" WHERE "UsuDocCueId" = $1 AND "UsuDocEliEn" IS NULL', [id]);
        if (n >= MAX_DOCS) throw Object.assign(new Error(`Cada usuario admite hasta ${MAX_DOCS} documentos; quita alguno antes de subir otro`), { servicio: true, status: 409 });
        const a = await t.get(`INSERT INTO "Archivo"("ArcRepCod", "ArcRepSec", "ArcTip", "ArcRut", "ArcNomOri", "ArcMim", "ArcByt", "ArcSha", "ArcSubPor", "ArcEnt", "ArcEntId")
          VALUES ('DOCUSU', ${Number(repo.secuencia)}, 'documento_usuario', $1, $2, $3, $4, $5, $6, 'usuario_doc', $7) RETURNING "ArcId"`, [rel, titulo, real.mime, buf.length, almacen.sha256(buf), req.usuario.id, id]);
        const d = await t.get('INSERT INTO "UsuarioDocumento"("UsuDocCueId", "UsuDocArcId", "UsuDocTip", "UsuDocTit", "UsuDocCrePor") VALUES ($1,$2,$3,$4,$5) RETURNING "UsuDocId"', [id, a.id, tipo, titulo, req.usuario.id]);
        await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'documento_subido', 'usuario', $2)`, [req.usuario.id, JSON.stringify({ usuario: id, documento: d.id, tipo, titulo })]);
      });
    } catch (e) { almacen.borrarFisico(rel, raiz); throw e; }   // Sin archivos huérfanos. | EN: No orphan files.
    res.status(201).json(await listar(id));
  });

  // Quitar: el archivo se BORRA del disco; el registro (quién, cuándo, huella) queda como historial.
  // EN: Remove: the file is DELETED from disk; the record (who, when, hash) stays as history.
  r.delete('/:id', async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'El documento no existe' });
    const d = await negocio.get('SELECT * FROM "UsuarioDocumento" WHERE "UsuDocId" = $1 AND "UsuDocEliEn" IS NULL', [req.params.id]);
    if (!d) return res.status(404).json({ error: 'El documento no existe' });
    if (!puede(req, d.cuenta_id, 'usuarios.eliminar')) return res.status(403).json({ error: 'No puedes quitar documentos de otra persona' });
    await negocio.tx(async t => {
      await t.run('UPDATE "UsuarioDocumento" SET "UsuDocEliEn" = now(), "UsuDocEliPor" = $1 WHERE "UsuDocId" = $2', [req.usuario.id, d.id]);
      await t.run('UPDATE "Archivo" SET "ArcEliEn" = now(), "ArcEliPor" = $1 WHERE "ArcId" = $2', [req.usuario.id, d.archivo_id]);
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'documento_quitado', 'usuario', $2)`, [req.usuario.id, JSON.stringify({ usuario: d.cuenta_id, documento: d.id, titulo: d.titulo })]);
    });
    // Se borra del disco; el registro queda como historial. | EN: Deleted from disk; the record stays as history.
    await repos.purgar(negocio, [d.archivo_id]);
    res.json(await listar(d.cuenta_id));
  });
  return r;
};
