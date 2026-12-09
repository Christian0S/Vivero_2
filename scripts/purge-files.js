// Borra del disco los archivos que los usuarios ya quitaron (marcados en la base pero aún en disco) y anota cuándo.
// La aplicación ya los borra sola al quitarlos; esto limpia lo que quedó de versiones anteriores o de un fallo. También
// informa los archivos del almacén que no tienen registro (huérfanos); con --huerfanos los borra.
// Uso: node --env-file=.env scripts/purge-files.js [--huerfanos]
const fs = require('fs'), path = require('path');
const { Client } = require('pg');
const cfg = require('../src/config');
const almacen = require('../src/storage');
cfg.exigir(['PG_ADMIN_PASSWORD', 'NEGOCIO_DB']);

(async () => {
  const c = new Client({ ...cfg.pg, user: cfg.admin.user, password: cfg.admin.password, database: cfg.negocio.database });
  await c.connect();
  try {
    // Cada repositorio vive en su ubicación; sin ubicación (o sin disco) se salta: no hay almacén por defecto.
    // EN: Each repository has its own location; none (or no disk) is skipped: there is no default store.
    const reps = (await c.query('SELECT "RepSec" AS sec, "RepCod" AS codigo, "RepUbi" AS ubicacion, "RepCar" AS carpeta FROM "Repositorio"')).rows
      .filter(r => { const ok = r.ubicacion && fs.existsSync(r.ubicacion); if (!ok) console.warn(`  repositorio ${r.codigo} sin ubicación disponible: se omite`); return ok; });
    // Por repositorio físico (secuencia). | EN: Per physical repository (sequence).
    const raices = new Map(reps.map(r => [r.sec, path.resolve(r.ubicacion)]))
    // Solo se revisan las carpetas de los repositorios (nunca el resto de un disco compartido).
    // EN: Only repository folders are checked (never the rest of a shared disk).
    const carpetas = new Set(reps.map(r => path.join(raices.get(r.sec), r.carpeta)));
    const quitados = (await c.query('SELECT "ArcId" AS id, "ArcRut" AS ruta, "ArcRepSec" AS repositorio FROM "Archivo" WHERE "ArcEliEn" IS NOT NULL AND "ArcBorEn" IS NULL ORDER BY "ArcEliEn"')).rows;
    let borrados = 0;
    for (const a of quitados) {
      if (!raices.has(a.repositorio)) continue;
      try { almacen.borrar(a.ruta, raices.get(a.repositorio)); } catch (e) { console.error(`  no se pudo borrar ${a.ruta}: ${e.message}`); continue; }
      await c.query('UPDATE "Archivo" SET "ArcBorEn" = now() WHERE "ArcId" = $1', [a.id]);
      borrados++; console.log(`  borrado ${a.ruta}`);
    }
    if (borrados) await c.query(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES (NULL, 'archivos_purgados', 'sistema', $1)`, [JSON.stringify({ archivos: borrados })]);
    console.log(`Archivos quitados borrados del disco: ${borrados}`);

    const conRegistro = new Set((await c.query('SELECT "ArcRut" AS ruta, "ArcRepSec" AS repositorio FROM "Archivo" WHERE "ArcBorEn" IS NULL')).rows.filter(r => raices.has(r.repositorio)).map(r => path.join(raices.get(r.repositorio), r.ruta)));
    const huerfanos = [];
    const recorrer = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) recorrer(p); else if (!conRegistro.has(p) && !path.basename(p).startsWith('.')) huerfanos.push(p);
    } };
    for (const d of carpetas) if (fs.existsSync(d)) recorrer(d);
    console.log(`Archivos sin registro (huérfanos): ${huerfanos.length}`);
    for (const h of huerfanos) {
      if (process.argv.includes('--huerfanos')) { fs.unlinkSync(h); console.log(`  borrado ${h}`); } else console.log(`  ${h}`);
    }
    // Carpetas que quedaron vacías. | EN: Folders left empty.
    const vaciar = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) vaciar(path.join(d, e.name));
      if (!carpetas.has(d) && !fs.readdirSync(d).length) fs.rmdirSync(d); };
    for (const d of carpetas) if (fs.existsSync(d)) vaciar(d);
  } finally { await c.end(); }
})().catch(e => { console.error(e.message); process.exit(1); });
