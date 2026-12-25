const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const cfg = require('./config');

cfg.exigir(['NEGOCIO_DB', 'NEGOCIO_USER', 'NEGOCIO_PASSWORD']);
const { negocio, cerrar } = require('./db');
const db = { negocio };
const { iniciarVerificador } = require('../shared/jwt');
const { verificarOrigen, alComprobarSesion } = require('../shared/auth');
// Cada acción con sesión le pregunta a identidad si la sesión sigue viva. | EN: Every action asks identity.
const guardia = require('./session-guard');
guardia.iniciar(negocio);
alComprobarSesion((req, u, token) => guardia.comprobar(req, u, token));

(async () => {
  await iniciarVerificador();
  try { await negocio.get('SELECT 1'); }
  catch (e) {
    console.error(`No se pudo conectar a PostgreSQL (${cfg.pg.host}:${cfg.pg.port}): ${e.message}`);
    console.error('¿Docker está abierto? Enciéndelo con npm run db:up (en una instalación nueva, prepara la base con npm run db:inicio -- tu@correo.com).');
    process.exit(1);
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      // blob: = vista previa de un archivo elegido en el navegador (foto o PDF) antes de guardarlo o al revisarlo.
      // EN: blob: = preview of a file picked in the browser (photo or PDF) before saving or while reviewing.
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; frame-src blob:; object-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'",
    });
    next();
  });
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  // Anti-CSRF: los cambios solo se aceptan desde nuestro propio origen.
  // EN: Anti-CSRF: changes are only accepted from our own origin.
  app.use(verificarOrigen());

  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  // Ingreso, renovación, salida y cambio de clave -> servicio de identidad.
  // EN: Login, refresh, logout and password change -> identity service.
  app.use('/api/auth', require('./routes/auth-proxy')());
  app.use('/api/me', require('./routes/me')(db));
  app.use('/api/archivos', require('./routes/files')(db));
  app.use('/api/documentos', require('./routes/documents')(db));
  app.use('/api/repositorios', require('./routes/repositories')(db));
  app.use('/api/parametros', require('./routes/settings')(db));
  // Pantallas que salieron de Parámetros. | EN: Screens split out of Settings.
  app.use('/api/empresa', require('./routes/company')(db));
  app.use('/api/unidades', require('./routes/units')(db));
  app.use('/api/ordenes', require('./routes/orders')(db));
  app.use('/api/recepcion', require('./routes/receiving')(db));
  app.use('/api/notificaciones', require('./routes/notifications')(db));
  app.use('/api/admin', require('./routes/admin')(db));
  app.use('/api/catalogo', require('./routes/catalog')(db));   // Público. | EN: Public.
  app.use('/api/proveedores', require('./routes/suppliers')(db));
  app.use('/api/mi-proveedor', require('./routes/my-supplier')(db));
  // «Mis artículos» del proveedor. | EN: The supplier's «Mis artículos».
  app.use('/api/mi-catalogo', require('./routes/my-catalog')(db));
  // «Mis pedidos» del proveedor. | EN: The supplier's «Mis pedidos».
  app.use('/api/mis-pedidos', require('./routes/my-orders')(db));
  // Confirmaciones que pide el servicio de identidad. | EN: Confirmations requested by the identity service.
  app.use('/api/interno', require('./routes/internal')(db));
  app.use('/api/telefonos', require('./routes/phones')(db));
  app.use('/api/productos', require('./routes/products')(db));
  app.use('/api/categorias', require('./routes/categories')(db));
  app.use('/api/dashboard', require('./routes/dashboard')(db));
  app.use('/api/auditoria', require('./routes/audit')(db));
  app.use('/api/menu', require('./routes/menu')(db));
  // Preguntas de seguridad. | EN: Security questions.
  const preguntas = require('./routes/questions')(db);
  app.use('/api/preguntas', preguntas.banco);
  app.use('/api/mis-preguntas', preguntas.mias);
  // Verificación en dos pasos propia. | EN: Own two-step verification.
  app.use('/api/mis-dos-pasos', require('./routes/two-factor')());
  // Sesión por inactividad. | EN: Inactivity timeout.
  app.use('/api/sesion', require('./routes/session')());
  // Mensajes de WhatsApp para proveedores. | EN: WhatsApp messages for suppliers.
  app.use('/api/plantillas', require('./routes/templates')(db));
  // Historial de contacto (interno). | EN: Contact history (internal).
  app.use('/api/contactos-proveedor', require('./routes/supplier-contacts')(db));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));

  const pub = path.join(__dirname, '..', 'public');
  // En desarrollo (y para el logo siempre) el navegador revalida con ETag: si cambias una imagen, se ve al recargar.
  // En producción las demás imágenes se guardan 7 días.
  const DEV = process.env.NODE_ENV !== 'production';
  // En pruebas las imágenes subidas viven en una carpeta temporal (ver src/logos.js).
  // EN: In tests uploaded images live in a temp folder (see src/logos.js).
  if (process.env.IMAGENES_SUBIDAS_DIR) app.use('/img', express.static(process.env.IMAGENES_SUBIDAS_DIR, { setHeaders: res => res.set('Cache-Control', 'no-cache') }));
  app.use('/img', express.static(path.join(pub, 'img'), {
    setHeaders: (res, file) => res.set('Cache-Control', DEV || /logo/i.test(file) ? 'no-cache' : 'public, max-age=604800'),
  }));
  // css/js/html se revalidan en cada carga (útil en desarrollo).
  // EN: css/js/html are revalidated on every load (handy in development).
  app.use(express.static(pub));

  // Errores: nunca se filtran detalles internos al cliente. | EN: Errors: internal details never leak to the client.
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Solicitud inválida' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'El archivo es demasiado grande' });
    if (err.servicio) return res.status(err.status).json({ error: err.message, ...(err.campo ? { campo: err.campo } : {}) });
    // La sesión es de una cuenta que ya no existe en esta base (p. ej. tras recrear las bases de prueba con el
    // navegador abierto): el token sigue bien firmado, pero no hay perfil al que atribuirle el cambio. Se pide entrar
    // de nuevo.
    if (err.code === '23503' && /_por_fkey$/.test(err.constraint || '')) {
      res.clearCookie('access', { path: '/' });
      return res.status(401).json({ error: 'Tu sesión ya no es válida. Vuelve a iniciar sesión.', codigo: 'CUENTA_INEXISTENTE' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  });

  const puerto = process.env.PORT || 3000;
  const servidor = app.listen(puerto, () => console.log(`API lista en http://localhost:${puerto}`));
  const apagar = () => servidor.close(() => cerrar().finally(() => process.exit(0)));
  process.on('SIGINT', apagar); process.on('SIGTERM', apagar);
})();
