// Documentos de los usuarios (Fase 4D). PRIVADOS: los ve y los sube su dueño; quien administra usuarios ve, sube y quita los de todos.
// Formatos: PDF (hasta 5 MB) o imagen PNG/JPEG/WebP (p. ej. foto de la cédula). Se confía en los bytes, no en el nombre.
// Un PDF con código activo (JavaScript, acciones automáticas, archivos incrustados) se rechaza.
const express = require('express');
const { requireAuth } = require('../../compartido/auth');
const almacen = require('../almacen');

const TIPOS = { hoja_vida: 'Hoja de vida', identidad: 'Documento de identidad', certificado_estudio: 'Certificado de estudio',
  certificado_laboral: 'Certificado laboral', contrato: 'Contrato', otro: 'Otro' };
const MAX_BYTES = 5 * 1024 * 1024, MAX_DOCS = 15;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PELIGROSO = /\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction|AA|RichMedia|XFA)\b/;

function detectarPdf(b) {
  if (b.length < 64 || b.toString('latin1', 0, 5) !== '%PDF-') return null;
  if (!b.toString('latin1', Math.max(0, b.length - 1024)).includes('%%EOF')) return null;   // recortado o mal formado
  return PELIGROSO.test(b.toString('latin1')) ? { peligroso: true } : { mime: 'application/pdf', ext: 'pdf' };
}

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(requireAuth());
  const esAdmin = req => req.user.permisos.includes('usuarios.admin');
  const puede = (req, cuentaId) => cuentaId === req.user.id || esAdmin(req);
  const listar = cuentaId => negocio.all(`SELECT d.id, d.tipo, d.titulo, d.creado_en, a.mime, a.bytes, a.id AS archivo_id,
      (d.creado_por <> d.cuenta_id) AS subido_por_admin
    FROM usuario_documento d JOIN archivo a ON a.id = d.archivo_id
    WHERE d.cuenta_id = $1 AND d.eliminado_en IS NULL ORDER BY d.creado_en DESC`, [cuentaId])
    .then(rows => rows.map(d => ({ ...d, tipoTexto: TIPOS[d.tipo], url: `/api/archivos/${d.archivo_id}` })));
  const existe = id => negocio.get('SELECT 1 FROM perfil WHERE cuenta_id = $1', [id]);

  r.get('/tipos', (req, res) => res.json(Object.entries(TIPOS).map(([valor, texto]) => ({ valor, texto }))));

  r.get('/usuario/:cuentaId', async (req, res) => {
    const id = req.params.cuentaId;
    if (!UUID.test(id) || !(await existe(id))) return res.status(404).json({ error: 'El usuario no existe' });
    if (!puede(req, id)) return res.status(403).json({ error: 'No puedes ver los documentos de otra persona' });
    res.json(await listar(id));
  });

  // Subir: el archivo llega como bytes; tipo y título van en la URL (?tipo=hoja_vida&titulo=...)
  r.post('/usuario/:cuentaId', express.raw({ type: ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'], limit: MAX_BYTES }), async (req, res) => {
    const id = req.params.cuentaId;
    if (!UUID.test(id) || !(await existe(id))) return res.status(404).json({ error: 'El usuario no existe' });
    if (!puede(req, id)) return res.status(403).json({ error: 'No puedes subir documentos a otra persona' });
    const tipo = String(req.query.tipo || ''), titulo = String(req.query.titulo || '').trim();
    if (!TIPOS[tipo]) return res.status(400).json({ error: 'Elige el tipo de documento' });
    if (titulo.length < 2 || titulo.length > 80) return res.status(400).json({ error: 'El título debe tener entre 2 y 80 caracteres' });
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return res.status(415).json({ error: 'Sube un PDF o una imagen (JPG, PNG o WebP)' });
    const declarado = String(req.get('content-type')).split(';')[0];
    const pdf = declarado === 'application/pdf' ? detectarPdf(buf) : null;
    if (pdf?.peligroso) return res.status(400).json({ error: 'Ese PDF trae código o acciones automáticas y no se acepta por seguridad. Guárdalo de nuevo como PDF simple (Imprimir → Guardar como PDF).' });
    const real = pdf || almacen.detectarImagen(buf);
    if (!real || real.mime !== declarado) return res.status(400).json({ error: 'El archivo no es un PDF o una imagen válida' });

    const rel = `${await almacen.carpetaUsuario(negocio, id)}/documentos/${almacen.nombreArchivo(tipo, real.ext)}`;
    almacen.guardar(rel, buf);
    try {
      await negocio.tx(async t => {
        const { n } = await t.get('SELECT count(*)::int n FROM usuario_documento WHERE cuenta_id = $1 AND eliminado_en IS NULL', [id]);
        if (n >= MAX_DOCS) throw Object.assign(new Error(`Cada usuario admite hasta ${MAX_DOCS} documentos; quita alguno antes de subir otro`), { servicio: true, status: 409 });
        const a = await t.get(`INSERT INTO archivo(tipo, ruta, nombre_original, mime, bytes, sha256, subido_por, entidad, entidad_id)
          VALUES ('documento_usuario', $1, $2, $3, $4, $5, $6, 'usuario_doc', $7) RETURNING id`, [rel, titulo, real.mime, buf.length, almacen.sha256(buf), req.user.id, id]);
        const d = await t.get('INSERT INTO usuario_documento(cuenta_id, archivo_id, tipo, titulo, creado_por) VALUES ($1,$2,$3,$4,$5) RETURNING id', [id, a.id, tipo, titulo, req.user.id]);
        await t.run("INSERT INTO auditoria(usuario_id, accion, entidad, detalle) VALUES ($1, 'documento_subido', 'usuario', $2)", [req.user.id, JSON.stringify({ usuario: id, documento: d.id, tipo, titulo })]);
      });
    } catch (e) { almacen.borrarFisico(rel); throw e; }   // sin archivos huérfanos
    res.status(201).json(await listar(id));
  });

  // Quitar: deja de verse, pero el archivo se conserva marcado como eliminado (evidencia)
  r.delete('/:id', async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'El documento no existe' });
    const d = await negocio.get('SELECT * FROM usuario_documento WHERE id = $1 AND eliminado_en IS NULL', [req.params.id]);
    if (!d) return res.status(404).json({ error: 'El documento no existe' });
    if (!puede(req, d.cuenta_id)) return res.status(403).json({ error: 'No puedes quitar documentos de otra persona' });
    await negocio.tx(async t => {
      await t.run('UPDATE usuario_documento SET eliminado_en = now(), eliminado_por = $1 WHERE id = $2', [req.user.id, d.id]);
      await t.run('UPDATE archivo SET eliminado_en = now(), eliminado_por = $1 WHERE id = $2', [req.user.id, d.archivo_id]);
      await t.run("INSERT INTO auditoria(usuario_id, accion, entidad, detalle) VALUES ($1, 'documento_quitado', 'usuario', $2)", [req.user.id, JSON.stringify({ usuario: d.cuenta_id, documento: d.id, titulo: d.titulo })]);
    });
    res.json(await listar(d.cuenta_id));
  });
  return r;
};
