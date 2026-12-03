// Prepara la base REAL para empezar a trabajar, sin datos de ejemplo:
//   - las 4 categorías del vivero (con su imagen genérica para el catálogo)
//   - UNA cuenta de administrador con clave temporal (se obliga a cambiarla al entrar)
// Uso:  npm run db:inicio -- tu@correo.com
//       npm run db:inicio -- tu@correo.com --vaciar   (borra TODO lo que haya: productos, proveedores, usuarios, archivos)
// Sin --vaciar, solo funciona si la base todavía no tiene usuarios (para no pisar datos reales por error).
const fs = require('fs'), path = require('path'), readline = require('readline');
const { Client } = require('pg');
const cfg = require('../src/config');
const { hash: hashClave, claveTemporal } = require('../identidad/lib/password');
cfg.exigir(['PG_ADMIN_PASSWORD', 'IDENTIDAD_DB', 'NEGOCIO_DB']);

const args = process.argv.slice(2), vaciar = args.includes('--vaciar');
const email = (args.find(a => !a.startsWith('--')) || '').trim().toLowerCase();
const CATEGORIAS = ['Plantas', 'Materas', 'Abonos-Tierra', 'Artesanías', 'Canastas'];
const ALMACEN = path.resolve(__dirname, '..', process.env.ALMACEN_DIR || 'almacenamiento');
const conectar = async c => { const cl = new Client({ ...cfg.pg, user: cfg.admin.user, password: cfg.admin.password, database: c.database }); await cl.connect(); return cl; };
const preguntar = q => new Promise(r => { const i = readline.createInterface({ input: process.stdin, output: process.stdout }); i.question(q, a => { i.close(); r(a); }); });

(async () => {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Indica el correo del administrador:  npm run db:inicio -- tu@correo.com'); process.exit(1);
  }
  if (vaciar && process.env.NODE_ENV === 'production') { console.error('--vaciar está bloqueado en producción.'); process.exit(1); }
  const idc = await conectar(cfg.identidad), neg = await conectar(cfg.negocio);
  try {
    const { n } = (await idc.query('SELECT count(*)::int n FROM cuenta')).rows[0];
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
      await neg.query('UPDATE categoria SET actualizado_por = NULL');   // las categorías se conservan; los usuarios no
      await idc.query('TRUNCATE evento_seguridad, sesion, cuenta RESTART IDENTITY CASCADE');
      await neg.query('TRUNCATE auditoria, calificacion, orden_item, orden_compra, producto_caracteristica, producto_foto, usuario_documento, producto, proveedor, empleado, archivo, perfil RESTART IDENTITY');
    }
    const clave = claveTemporal();
    const { rows: [c] } = await idc.query(`INSERT INTO cuenta(email, password_hash, rol, debe_cambiar_clave) VALUES ($1, $2, 'administrador', true) RETURNING id`,
      [email, await hashClave(clave)]);
    await neg.query("INSERT INTO perfil(cuenta_id, nombre, apellidos) VALUES ($1, 'Administrador', 'Vivero')", [c.id]);
    for (const nombre of CATEGORIAS) await neg.query('INSERT INTO categoria(nombre) SELECT $1 WHERE NOT EXISTS (SELECT 1 FROM categoria WHERE nombre = $1)', [nombre]);
    await neg.query("INSERT INTO auditoria(usuario_id, accion, entidad, detalle) VALUES ($1, 'sistema_iniciado', 'sistema', $2)",
      [c.id, vaciar ? 'Base vaciada y preparada para datos reales' : 'Base preparada para datos reales']);
    await neg.query('COMMIT'); await idc.query('COMMIT');
    // los archivos sin registro en la base ya no sirven (solo si el almacén está dentro del proyecto)
    if (vaciar && ALMACEN.startsWith(path.resolve(__dirname, '..') + path.sep)) fs.rmSync(ALMACEN, { recursive: true, force: true });

    console.log(`\nListo. Base real preparada con ${CATEGORIAS.length} categorías y sin datos de ejemplo.`);
    console.log(`Administrador: ${email}`);
    console.log(`Clave temporal: ${clave}   (se muestra UNA sola vez; al entrar te pedirá cambiarla)`);
    console.log('Siguiente: npm start, entra y crea los usuarios, proveedores y productos reales.');
  } catch (e) {
    await idc.query('ROLLBACK').catch(() => {}); await neg.query('ROLLBACK').catch(() => {});
    console.error('No se pudo preparar la base:', e.message); process.exitCode = 1;
  } finally { await idc.end(); await neg.end(); }
})();
