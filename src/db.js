// La API del negocio SOLO conoce la base del negocio: no tiene credenciales de identidad.
// EN: The business API ONLY knows the business database: it has no identity credentials.
const { Pool, types } = require('pg');
const { traductor } = require('../shared/columns');
// «ProPreBas» -> precio_base: la API conserva sus nombres.
// EN: «ProPreBas» -> precio_base: the API keeps its own names.
const api = traductor('negocio');
const cfg = require('./config');

// date -> texto «2026-11-11» (evita corrimientos de zona horaria).
// EN: date -> text «2026-11-11» (avoids time zone shifts).
types.setTypeParser(1082, v => v);
types.setTypeParser(20, v => Number(v));   // bigint (COUNT) -> número. | EN: bigint (COUNT) -> number.
types.setTypeParser(1700, v => parseFloat(v));   // numeric (promedios) -> número. | EN: numeric (averages) -> number.

const pool = new Pool({ host: cfg.pg.host, port: cfg.pg.port, database: cfg.negocio.database, user: cfg.negocio.user, password: cfg.negocio.password,
  max: 10, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000 });
const sobre = q => ({
  all: async (sql, params = []) => (await q.query(sql, params)).rows.map(api),
  get: async (sql, params = []) => api((await q.query(sql, params)).rows[0]),
  run: async (sql, params = []) => { const r = await q.query(sql, params); r.rows = r.rows.map(api); return r; },
});
const negocio = {
  pool, ...sobre(pool),
  // Transacción: todo o nada. | EN: Transaction: all or nothing.
  async tx(fn) {
    const c = await pool.connect();
    try { await c.query('BEGIN'); const r = await fn(sobre(c)); await c.query('COMMIT'); return r; }
    catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
    finally { c.release(); }
  },
};
module.exports = { negocio, cerrar: () => pool.end() };
