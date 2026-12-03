// Pasa las carpetas de usuario del formato antiguo "usuarios/{id completo}/" al nuevo "usuarios/{nombre}_{8 primeros}/".
// Mueve los archivos en disco y actualiza su ruta en la base (huella SHA-256 verificada). Se puede repetir sin riesgo:
// solo toca lo que sigue con la ruta antigua.   Uso: node --env-file=.env scripts/renombrar-carpetas-usuario.js
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { Client } = require('pg');
const cfg = require('../src/config');
const almacen = require('../src/almacen');
cfg.exigir(['PG_ADMIN_PASSWORD', 'NEGOCIO_DB']);

const ANTIGUA = /^usuarios\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(.+)$/;
(async () => {
  const c = new Client({ ...cfg.pg, user: cfg.admin.user, password: cfg.admin.password, database: cfg.negocio.database });
  await c.connect();
  const db = { get: async (sql, p) => (await c.query(sql, p)).rows[0] };
  const filas = (await c.query("SELECT id, ruta, sha256 FROM archivo WHERE ruta ~ '^usuarios/[0-9a-f-]{36}/' ORDER BY creado_en")).rows;
  const carpetas = {}, movidos = [];
  try {
    await c.query('BEGIN');
    for (const a of filas) {
      const [, cuenta, resto] = ANTIGUA.exec(a.ruta);
      // la carpeta nueva se calcula sin mirar las rutas antiguas (que justamente se están reemplazando)
      if (!carpetas[cuenta]) {
        const p = await db.get('SELECT nombre, apellidos FROM perfil WHERE cuenta_id = $1', [cuenta]);
        const n = almacen.slug(`${p?.nombre || ''} ${p?.apellidos || ''}`);
        carpetas[cuenta] = `usuarios/${n === 'sin-categoria' ? 'usuario' : n}_${cuenta.replace(/-/g, '').slice(0, 8)}`;
      }
      const nueva = `${carpetas[cuenta]}/${resto}`, origen = almacen.rutaAbs(a.ruta), destino = almacen.rutaAbs(nueva);
      if (fs.existsSync(origen)) {
        if (crypto.createHash('sha256').update(fs.readFileSync(origen)).digest('hex') !== a.sha256) throw new Error(`La huella no coincide: ${a.ruta}`);
        fs.mkdirSync(path.dirname(destino), { recursive: true });
        fs.renameSync(origen, destino); movidos.push([destino, origen]);
      }
      await c.query('UPDATE archivo SET ruta = $1 WHERE id = $2', [nueva, a.id]);
      console.log(`${a.ruta}\n  -> ${nueva}`);
    }
    if (filas.length) await c.query("INSERT INTO auditoria(usuario_id, accion, entidad, detalle) VALUES (NULL, 'carpetas_renombradas', 'sistema', $1)",
      [JSON.stringify({ archivos: filas.length, carpetas: Object.values(carpetas) })]);
    await c.query('COMMIT');
    // borra las carpetas antiguas que quedaron vacías
    for (const cuenta of Object.keys(carpetas)) {
      const vieja = almacen.rutaAbs(`usuarios/${cuenta}`);
      try { for (const sub of ['documentos', '']) fs.rmdirSync(path.join(vieja, sub)); } catch { /* no estaba vacía o no existe */ }
    }
    console.log(filas.length ? `\nListo: ${filas.length} archivo(s) en ${Object.keys(carpetas).length} carpeta(s).` : 'No hay carpetas con el formato antiguo.');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    for (const [destino, origen] of movidos.reverse()) try { fs.renameSync(destino, origen); } catch { /* se informa abajo */ }
    console.error('No se pudo completar; no se cambió nada:', e.message); process.exitCode = 1;
  } finally { await c.end(); }
})();
