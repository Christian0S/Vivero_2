// Pantalla Auditoría (6D), solo lectura. Dos pestañas: «Cambios» (auditoría del negocio, auditoria.ver) y «Seguridad»
// (bitácora de identidad, auditoria.seguridad). Exportar a Excel o PDF pide auditoria.exportar y queda registrado con
// la huella SHA-256 del archivo; «Verificar archivo» compara la huella de un archivo con las exportaciones registradas.
// Nada aquí cambia ni borra la auditoría (la base tampoco lo deja: solo agregar y leer).
// EN: Audit screen (6D), read only: Changes and Security tabs, export with SHA-256 fingerprint and file verification.
const express = require('express');
const crypto = require('crypto');
const { exigirSesion, exigirPermiso, tiene } = require('../../shared/auth');
const { identidad } = require('../identity');
const A = require('../audit');
const X = require('../audit-export');

const ver = ['auditoria.ver', 'auditoria.seguridad'];
const HUELLA = /^[0-9a-f]{64}$/;

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion(), exigirPermiso(...ver));

  // Personas por id de cuenta (identidad tiene el correo y el rol; el negocio, el nombre).
  // EN: People by account id (identity has email and role; business has the name).
  const personas = async req => A.personasDe(negocio, await identidad(req, 'GET', '/auditoria/cuentas'));
  // Lo que pide identidad para la bitácora, sin campos vacíos. | EN: Query for identity's log, without empty fields.
  const consulta = q => new URLSearchParams(Object.entries(q).filter(([k, v]) => ['desde', 'hasta', 'persona', 'accion', 'q', 'antes', 'limite'].includes(k) && v !== undefined && v !== '')
    .map(([k, v]) => [k, String(v)])).toString();
  const eventos = async (req, q, p) => A.seguridad(await identidad(req, 'GET', `/auditoria/seguridad?${consulta(q)}`), p);

  // Opciones de los filtros y lo que puede hacer quien entra. | EN: Filter options and what the user may do.
  r.get('/opciones', async (req, res) => {
    const u = req.usuario, puede = { cambios: tiene(u, 'auditoria.ver'), seguridad: tiene(u, 'auditoria.seguridad'), exportar: tiene(u, 'auditoria.exportar') };
    const [p, modulos, acciones, tipos] = await Promise.all([personas(req),
      puede.cambios ? negocio.all('SELECT DISTINCT "AudEnt" FROM "Auditoria"') : [],
      puede.cambios ? negocio.all('SELECT DISTINCT "AudAcc" FROM "Auditoria"') : [],
      puede.seguridad ? identidad(req, 'GET', '/auditoria/seguridad/tipos') : []]);
    const orden = l => l.sort((a, b) => a.texto.localeCompare(b.texto, 'es'));
    res.json({
      puede,
      personas: [...p].map(([id, x]) => ({ id, nombre: x.nombre, email: x.email, rol: x.rol })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
      modulos: orden(modulos.map(m => ({ valor: m.entidad ?? '-', texto: A.MODULOS[m.entidad ?? ''] || m.entidad }))),
      acciones: orden(acciones.map(a => ({ valor: a.accion, texto: A.accionTexto(a.accion) }))),
      eventos: orden(tipos.map(t => ({ valor: t, texto: A.eventoTexto(t) }))),
    });
  });

  r.get('/cambios', exigirPermiso('auditoria.ver'), async (req, res) => {
    const salida = await A.cambios(negocio, req.query, await personas(req));
    if (salida.error) return res.status(400).json({ error: salida.error });
    res.json(salida);
  });

  r.get('/seguridad', exigirPermiso('auditoria.seguridad'), async (req, res) => res.json(await eventos(req, req.query, await personas(req))));

  // Exporta lo filtrado. body: { pestana: 'cambios' | 'seguridad', formato: 'excel' | 'pdf', filtros }.
  // EN: Exports the filtered rows.
  r.post('/exportar', exigirPermiso('auditoria.exportar'), async (req, res) => {
    const { pestana, formato, filtros = {} } = req.body || {};
    if (!['cambios', 'seguridad'].includes(pestana) || !['excel', 'pdf'].includes(formato) || typeof filtros !== 'object' || Array.isArray(filtros))
      return res.status(400).json({ error: 'Indica la pestaña (cambios o seguridad) y el formato (excel o pdf)' });
    if (!tiene(req.usuario, pestana === 'cambios' ? 'auditoria.ver' : 'auditoria.seguridad')) return res.status(403).json({ error: 'No tienes permiso para ver esa pestaña' });
    const q = { ...filtros, antes: undefined, limite: A.MAX + 1 };
    const p = await personas(req);
    const datos = pestana === 'cambios' ? await A.cambios(negocio, q, p) : await eventos(req, q, p);
    if (datos.error) return res.status(400).json({ error: datos.error });
    if (datos.filas.length > A.MAX) return res.status(400).json({ error: `Hay más de ${A.MAX.toLocaleString('es-CO')} filas: acota las fechas o los filtros para exportar` });
    const empresa = (await negocio.get(`SELECT "ParVal" FROM "Parametro" WHERE "ParCla" = 'empresa.nombre'`))?.valor || 'Empresa';
    const ahora = new Date(), yo = p.get(req.usuario.id);
    const meta = { empresa, persona: yo ? `${yo.nombre} (${yo.email})` : req.usuario.email || req.usuario.id, fecha: ahora,
      filtros: A.filtrosTexto({ ...filtros, pestana }, p), filas: datos.filas.length };
    const archivo = formato === 'excel' ? await X.excel(pestana, datos.filas, meta) : await X.pdf(pestana, datos.filas, meta);
    const huella = crypto.createHash('sha256').update(archivo).digest('hex');
    const sello = new Intl.DateTimeFormat('sv-SE', { timeZone: A.ZONA, dateStyle: 'short', timeStyle: 'medium' }).format(ahora).replace(/[-:]/g, '').replace(' ', '-');
    const nombre = `auditoria-${pestana}-${sello}.${formato === 'excel' ? 'xlsx' : 'pdf'}`;
    await negocio.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'auditoria_exportada', 'auditoria', $2)`,
      [req.usuario.id, JSON.stringify({ pestana, formato, filtros: meta.filtros, filas: meta.filas, archivo: nombre, huella })]);
    res.set({ 'Content-Type': formato === 'excel' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf',
      'Content-Disposition': `attachment; filename="${nombre}"`, 'X-Huella': huella, 'X-Archivo': nombre, 'Access-Control-Expose-Headers': 'X-Huella, X-Archivo' });
    res.send(archivo);
  });

  // Verifica un archivo: calcula su huella (sin abrirlo) y busca la exportación que la registró.
  // EN: Verifies a file: hashes it (without opening it) and looks up the export that recorded it.
  r.post('/verificar', express.raw({ type: () => true, limit: '30mb' }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Elige el archivo que quieres verificar' });
    const huella = crypto.createHash('sha256').update(req.body).digest('hex');
    if (!HUELLA.test(huella)) return res.status(500).json({ error: 'No se pudo calcular la huella' });
    const x = await negocio.get(`SELECT "AudId", "AudCueId", "AudDet", "AudCreEn" FROM "Auditoria" WHERE "AudAcc" = 'auditoria_exportada' AND "AudDet" LIKE $1 ORDER BY "AudId" LIMIT 1`,
      [`%"huella":"${huella}"%`]);
    if (!x) return res.json({ coincide: false, huella });
    const d = JSON.parse(x.detalle), p = (await personas(req)).get(x.usuario_id);
    res.json({ coincide: true, huella, exportacion: { fecha: x.creado_en, persona: p ? `${p.nombre} (${p.email})` : 'Cuenta desconocida', pestana: d.pestana,
      formato: d.formato, filtros: d.filtros, filas: d.filas, archivo: d.archivo } });
  });

  return r;
};
