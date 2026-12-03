// Importa fotos ya preparadas (WebP grande y mini) como foto PRINCIPAL de productos que aún no tienen fotos.
// Pensado para fotos de referencia de bancos libres: guarda el crédito (autor · licencia · fuente) que el catálogo muestra.
// Uso:  node --env-file=.env scripts/importar-fotos.js <carpeta>      (la carpeta trae manifiesto.json)
// manifiesto.json: [{ "producto": "Poto", "grande": "20_grande.webp", "mini": "20_mini.webp", "credito": "...", "credito_url": "https://..." }]
// Nunca reemplaza: si el producto ya tiene fotos, lo salta. Pasa por las mismas validaciones del servidor (WebP limpio, medidas).
const fs = require('fs'), path = require('path');
const { Client } = require('pg');
const cfg = require('../src/config');
const almacen = require('../src/almacen');
cfg.exigir(['PG_ADMIN_PASSWORD', 'IDENTIDAD_DB', 'NEGOCIO_DB']);

const dir = process.argv[2];
if (!dir || !fs.existsSync(path.join(dir, 'manifiesto.json'))) { console.error('Indica la carpeta con manifiesto.json'); process.exit(1); }
const lista = JSON.parse(fs.readFileSync(path.join(dir, 'manifiesto.json'), 'utf8').replace(/^﻿/, ''));
const conectar = async db => { const c = new Client({ ...cfg.pg, user: cfg.admin.user, password: cfg.admin.password, database: db }); await c.connect(); return c; };
const seguro = n => path.basename(String(n)) === String(n) && /^[\w-]+\.webp$/.test(n);   // nada de rutas: solo nombres de archivo

(async () => {
  const idc = await conectar(cfg.identidad.database), neg = await conectar(cfg.negocio.database);
  // Quién figura como autor de la carga: el primer administrador activo
  const adm = (await idc.query("SELECT id FROM cuenta WHERE rol = 'administrador' AND activo ORDER BY creada_en LIMIT 1")).rows[0];
  if (!adm || !(await neg.query('SELECT 1 FROM perfil WHERE cuenta_id = $1', [adm.id])).rowCount) { console.error('No hay un administrador activo con perfil.'); process.exit(1); }
  const res = { importadas: 0, saltadas: [], errores: [] };
  for (const f of lista) {
    const prods = (await neg.query(`SELECT p.id, c.nombre AS categoria FROM producto p LEFT JOIN categoria c ON c.id = p.categoria_id WHERE p.nombre = $1`, [f.producto])).rows;
    if (!prods.length) { res.saltadas.push(`${f.producto} (no existe)`); continue; }
    if (!seguro(f.grande) || !seguro(f.mini)) { res.errores.push(`${f.producto}: nombre de archivo no válido`); continue; }
    const grande = almacen.limpiarWebp(fs.readFileSync(path.join(dir, f.grande))), mini = almacen.limpiarWebp(fs.readFileSync(path.join(dir, f.mini)));
    if (!grande || !mini || Math.max(grande.ancho, grande.alto) > 1200 || Math.max(mini.ancho, mini.alto) > 400 || grande.buf.length > 400 * 1024 || mini.buf.length > 80 * 1024) {
      res.errores.push(`${f.producto}: la foto no cumple formato o medidas`); continue;
    }
    for (const p of prods) {
      if ((await neg.query('SELECT 1 FROM producto_foto WHERE producto_id = $1 AND eliminado_en IS NULL', [p.id])).rowCount) { res.saltadas.push(`${f.producto} (ya tiene fotos)`); continue; }
      const base = `imagenes/${almacen.slug(p.categoria)}/${p.id}/${almacen.nombreBase('producto')}`;
      const rutas = { grande: `${base}_grande.webp`, mini: `${base}_mini.webp` };
      almacen.guardar(rutas.grande, grande.buf); almacen.guardar(rutas.mini, mini.buf);
      try {
        await neg.query('BEGIN');
        const arch = async (ruta, img) => (await neg.query(`INSERT INTO archivo(tipo, ruta, nombre_original, mime, bytes, sha256, subido_por, entidad, entidad_id)
          VALUES ('foto_producto', $1, $2, 'image/webp', $3, $4, $5, 'producto', $6) RETURNING id`, [ruta, f.grande, img.buf.length, almacen.sha256(img.buf), adm.id, String(p.id)])).rows[0].id;
        const g = await arch(rutas.grande, grande), m = await arch(rutas.mini, mini);
        const ft = (await neg.query(`INSERT INTO producto_foto(producto_id, grande_id, mini_id, ancho, alto, principal, creado_por, credito, credito_url)
          VALUES ($1,$2,$3,$4,$5,true,$6,$7,$8) RETURNING id`, [p.id, g, m, grande.ancho, grande.alto, adm.id, f.credito || null, f.credito_url || null])).rows[0].id;
        await neg.query(`INSERT INTO auditoria(usuario_id, accion, entidad, entidad_id, detalle) VALUES ($1, 'foto_producto_agregada', 'producto', $2, $3)`,
          [adm.id, p.id, JSON.stringify({ foto: ft, ruta: rutas.grande, principal: true, origen: 'importación de foto de referencia', credito: f.credito })]);
        await neg.query('COMMIT'); res.importadas++;
      } catch (e) { await neg.query('ROLLBACK'); almacen.borrarFisico(rutas.grande); almacen.borrarFisico(rutas.mini); res.errores.push(`${f.producto}: ${e.message}`); }
    }
  }
  console.log(`Importadas: ${res.importadas}`);
  if (res.saltadas.length) console.log(`Saltadas: ${res.saltadas.join(', ')}`);
  if (res.errores.length) { console.log(`Con error: ${res.errores.join(' | ')}`); process.exitCode = 1; }
  await idc.end(); await neg.end();
})().catch(e => { console.error(e.message); process.exit(1); });
