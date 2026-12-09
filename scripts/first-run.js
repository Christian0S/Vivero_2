// Prepara la base REAL para empezar a trabajar, sin datos de ejemplo:
//   - las 4 categorías iniciales (con su imagen genérica para el catálogo)
//   - UNA cuenta de administrador con clave temporal (se obliga a cambiarla al entrar)
// Uso:  npm run db:inicio -- tu@correo.com
//       npm run db:inicio -- tu@correo.com --vaciar
//       (--vaciar borra TODO lo que haya en la base: productos, proveedores, usuarios; los archivos de los
//       repositorios se revisan con purge-files)
// Sin --vaciar, solo funciona si la base todavía no tiene usuarios (para no pisar datos reales por error).
const fs = require('fs'), path = require('path');
const readline = require('readline');
const { Client } = require('pg');
const cfg = require('../src/config');
const { hash: hashClave, claveTemporal } = require('../identity/lib/password');
cfg.exigir(['PG_ADMIN_PASSWORD', 'IDENTIDAD_DB', 'NEGOCIO_DB']);

const argumentos = process.argv.slice(2), vaciar = argumentos.includes('--vaciar');
const email = (argumentos.find(a => !a.startsWith('--')) || '').trim().toLowerCase();
const conectar = async c => { const cl = new Client({ ...cfg.pg, user: cfg.admin.user, password: cfg.admin.password, database: c.database }); await cl.connect(); return cl; };
const preguntar = q => new Promise(r => { const i = readline.createInterface({ input: process.stdin, output: process.stdout }); i.question(q, a => { i.close(); r(a); }); });

(async () => {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Indica el correo del administrador:  npm run db:inicio -- tu@correo.com'); process.exit(1);
  }
  if (vaciar && process.env.NODE_ENV === 'production') { console.error('--vaciar está bloqueado en producción.'); process.exit(1); }
  const idc = await conectar(cfg.identidad), neg = await conectar(cfg.negocio);
  try {
    const { n } = (await idc.query('SELECT count(*)::int n FROM "Cuenta"')).rows[0];
    if (n && !vaciar) {
      console.error(`La base ${cfg.identidad.database} ya tiene ${n} usuario(s). No se toca nada.\n`
        + 'Si quieres empezar de cero (se BORRA todo: productos, proveedores, usuarios y archivos), agrega --vaciar.');
      process.exit(1);
    }
    if (vaciar) {
      const r = await preguntar(`Se BORRARÁ todo en ${cfg.identidad.database} y ${cfg.negocio.database} y la carpeta de archivos. Escribe BORRAR para seguir: `);
      if (r.trim() !== 'BORRAR') { console.log('Cancelado. No se tocó nada.'); process.exit(0); }
    }

    await idc.query('BEGIN'); await neg.query('BEGIN');
    if (vaciar) {
      // Las categorías se conservan; los usuarios no. | EN: Categories are kept; users are not.
      await neg.query('UPDATE "Categoria" SET "CatActPor" = NULL');
      await idc.query('TRUNCATE "BitacoraSeguridad", "Sesion", "Cuenta" RESTART IDENTITY CASCADE');
      await neg.query('TRUNCATE "Auditoria", "NotificacionQuitada", "CalificacionProveedor", "OrdenCompraDetalle", "OrdenCompra", "ProductoCaracteristica", "ProductoFoto", "UsuarioDocumento", "Producto", "ProveedorCategoria", "Proveedor", "Archivo", "Perfil" RESTART IDENTITY');
      // Imágenes subidas de la empresa y de las categorías. | EN: Uploaded company and category images.
      await neg.query(`UPDATE "Parametro" SET "ParVal" = '' WHERE "ParTip" = 'imagen'`);
      await neg.query('UPDATE "Categoria" SET "CatImaArc" = NULL');
      for (const t of ['identidad', 'categorias', 'proveedores']) fs.rmSync(path.join(__dirname, '..', 'public', 'img', t, 'subidas'), { recursive: true, force: true });
    }
    const clave = claveTemporal();
    const { rows: [c] } = await idc.query(`INSERT INTO "Cuenta"("CueEma", "CuePas", "CueRolNom", "CueDebCamCla") VALUES ($1, $2, 'administrador', true) RETURNING "CueId" AS id`,
      [email, await hashClave(clave)]);
    await neg.query(`INSERT INTO "Perfil"("PerCueId", "PerNom", "PerApe") VALUES ($1, 'Administrador', 'Principal')`, [c.id]);
    // Las categorías las crea la migración inicial (con imagen y características) y se manejan en Categorías.
    // EN: Categories come from the first migration (with image and features) and are managed in Categories.
    const { n: nCategorias } = (await neg.query('SELECT count(*)::int AS n FROM "Categoria" WHERE "CatAct"')).rows[0];
    await neg.query(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'sistema_iniciado', 'sistema', $2)`,
      [c.id, vaciar ? 'Base vaciada y preparada para datos reales' : 'Base preparada para datos reales']);
    await neg.query('COMMIT'); await idc.query('COMMIT');
    // Los archivos de los repositorios no se borran aquí (pueden ser valiosos): se revisan con purge-files.
    // EN: Repository files are not deleted here (they may be valuable): review them with purge-files.
    if (vaciar) console.log('Los archivos que quedaron sin registro se listan con: node --env-file=.env scripts/purge-files.js (y se borran con --huerfanos)');

    console.log(`\nListo. Base real preparada con ${nCategorias} categorías activas y sin datos de ejemplo.`);
    console.log(`Administrador: ${email}`);
    console.log(`Clave temporal: ${clave}   (se muestra UNA sola vez; al entrar te pedirá cambiarla)`);
    console.log('Siguiente: npm start, entra y crea los usuarios, proveedores y productos reales.');
  } catch (e) {
    await idc.query('ROLLBACK').catch(() => {}); await neg.query('ROLLBACK').catch(() => {});
    console.error('No se pudo preparar la base:', e.message); process.exitCode = 1;
  } finally { await idc.end(); await neg.end(); }
})();
