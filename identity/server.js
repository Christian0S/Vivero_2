// SERVICIO DE IDENTIDAD: ingreso, sesiones, roles y permisos; único que ve contraseñas y la llave privada.
// EN: IDENTITY SERVICE: login, sessions, roles and permissions; the only one that sees passwords and the private key.
const express = require('express');
const cookieParser = require('cookie-parser');
const cfg = require('../src/config');
cfg.exigir(['IDENTIDAD_DB', 'IDENTIDAD_USER', 'IDENTIDAD_PASSWORD']);
const db = require('./db');
const { iniciarVerificador } = require('../shared/jwt');
const { iniciarFirmador } = require('./lib/tokens');
const { verificarOrigen, alComprobarSesion } = require('../shared/auth');
// Cada acción con sesión comprueba en la base que siga viva. | EN: Every action checks the session in the DB.
const inactividad = require('./lib/inactivity');
alComprobarSesion((req, u) => inactividad.comprobar(db, req, u));

(async () => {
  await iniciarVerificador(); await iniciarFirmador();
  try { await db.get('SELECT 1'); }
  catch (e) { console.error(`Identidad: no se pudo conectar a PostgreSQL: ${e.message}\n¿Docker está abierto? Enciéndelo con npm run db:up (en una instalación nueva, prepara la base con npm run db:inicio -- tu@correo.com).`); process.exit(1); }
  // El correo del .env pasa a la base una sola vez; si la base aún no tiene la tabla, se avisa y se sigue.
  // EN: The .env mail settings move to the DB once; if the table is missing yet, warn and continue.
  await require('./lib/mail-settings').importarDelEnv().catch(e => console.warn(`Identidad: no se pudo revisar el correo del .env (${e.message}). ¿Falta npm run db:migrate?`));

  const appPort = process.env.APP_PORT || 3000;
  const origenes = (process.env.APP_ORIGENES || `http://localhost:${appPort},http://127.0.0.1:${appPort}`).split(',');

  const app = express();
  app.disable('x-powered-by');
  // La IP real llega en X-Forwarded-For desde el proxy local.
  // EN: The real IP arrives in X-Forwarded-For from the local proxy.
  app.set('trust proxy', 'loopback');
  app.use((req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }); next(); });
  // El pedido y sus avisos traen el PDF (en base64): solo esas rutas admiten más. | EN: Only order emails carry a PDF.
  app.use(['/interno/correo/pedido', '/interno/correo/aviso-pedido'], express.json({ limit: '3mb' }));
  app.use(express.json({ limit: '20kb' }));
  app.use(cookieParser());
  app.use(verificarOrigen(origenes));

  app.use('/api/auth', require('./routes/auth'));
  app.use('/interno', require('./routes/internal'));
  app.use((req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Solicitud inválida' });
    console.error(err); res.status(500).json({ error: 'Error interno del servidor' });
  });

  // Solo accesible desde este equipo. | EN: Only reachable from this machine.
  const puerto = process.env.PORT || 3001, host = process.env.HOST || '127.0.0.1';
  const servidor = app.listen(puerto, host, () => console.log(`Identidad lista en http://${host}:${puerto}`));
  const apagar = () => servidor.close(() => db.cerrar().finally(() => process.exit(0)));
  process.on('SIGINT', apagar); process.on('SIGTERM', apagar);
})();
