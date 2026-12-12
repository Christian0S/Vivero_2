// npm test: corre las pruebas en BASES DE PRUEBA propias (srm_identidad_test y srm_negocio_test) y con su propia
// carpeta de archivos. Cada corrida las crea desde cero con datos de ejemplo: la base real nunca se toca.
const { spawnSync } = require('child_process');
const path = require('path'), os = require('os'), fs = require('fs');
const RAIZ = path.join(__dirname, '..');

const env = { ...process.env };
for (const k of ['IDENTIDAD_DB', 'NEGOCIO_DB']) {
  if (!env[k]) { console.error(`Falta ${k} en .env. Corre: npm run setup:env`); process.exit(1); }
  if (!env[k].endsWith('_test')) env[k] += '_test';
}
// Archivos de las pruebas: en la carpeta temporal del sistema (nunca dentro del proyecto); se vacía en cada corrida. El
// seed la pone como ubicación de los repositorios de la base de prueba (la aplicación solo guarda donde diga el
// repositorio). Se puede indicar otra carpeta con ARCHIVOS_PRUEBAS_DIR (ej. un almacenamiento en red montado, al probar
// en Linux).
env.ARCHIVOS_PRUEBAS_DIR = env.ARCHIVOS_PRUEBAS_DIR || path.join(os.tmpdir(), 'srm-vivero-pruebas', 'archivos');
if (path.resolve(env.ARCHIVOS_PRUEBAS_DIR).startsWith(RAIZ + path.sep)) { console.error('ARCHIVOS_PRUEBAS_DIR no puede estar dentro del proyecto'); process.exit(1); }
fs.rmSync(env.ARCHIVOS_PRUEBAS_DIR, { recursive: true, force: true });
fs.mkdirSync(env.ARCHIVOS_PRUEBAS_DIR, { recursive: true });
// Las pruebas nunca envían correos de verdad, aunque el .env tenga el correo configurado.
// EN: Tests never send real email, even if .env has mail configured.
for (const k of ['SMTP_HOST', 'SMTP_USUARIO', 'SMTP_CLAVE', 'SMTP_REMITENTE']) env[k] = '';
// La llave que cifra la clave del correo: una propia de las pruebas, nueva en cada corrida (nunca la de keys/).
// EN: The key that encrypts the mail password: a test-only one, new on every run (never the one in keys/).
env.CORREO_KEY_FILE = path.join(path.dirname(env.ARCHIVOS_PRUEBAS_DIR), 'correo-pruebas.key');
fs.rmSync(env.CORREO_KEY_FILE, { force: true });
// Imágenes de empresa, categorías y proveedores: en el proyecto; en pruebas, en una carpeta temporal.
// EN: Company, category and supplier images: in the project; during tests, in a temp folder.
env.IMAGENES_SUBIDAS_DIR = path.join(path.dirname(env.ARCHIVOS_PRUEBAS_DIR), 'img');
fs.rmSync(env.IMAGENES_SUBIDAS_DIR, { recursive: true, force: true });
// El seed solo escribe con esto puesto y si la base termina en _test.
// EN: The seed only writes with this set and a database ending in _test.
env.SRM_PRUEBAS = '1';

const pasos = [
  ['Creando las bases de prueba', 'scripts/db-setup.js', ['--reset']],
  ['Aplicando migraciones', 'scripts/migrate.js', []],
  ['Cargando datos de ejemplo', 'scripts/seed.js', []],
  ['Pruebas', 'test/smoke.js', []],
];
console.log(`Bases de prueba: ${env.IDENTIDAD_DB} y ${env.NEGOCIO_DB} (tu base real no se toca)\n`);
for (const [titulo, archivo, args] of pasos) {
  console.log(`── ${titulo} ──`);
  const r = spawnSync(process.execPath, [path.join(RAIZ, archivo), ...args], { cwd: RAIZ, env, stdio: 'inherit' });
  if (r.status !== 0) { console.error(`\nSe detuvo en: ${titulo}`); process.exit(r.status || 1); }
}
