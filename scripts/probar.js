// npm test: corre las pruebas en BASES DE PRUEBA propias (srm_identidad_test y srm_negocio_test) y con su propia carpeta
// de archivos. Cada corrida las crea desde cero con datos de ejemplo: tu base real nunca se toca.
const { spawnSync } = require('child_process');
const path = require('path'), os = require('os'), fs = require('fs');
const RAIZ = path.join(__dirname, '..');

const env = { ...process.env };
for (const k of ['IDENTIDAD_DB', 'NEGOCIO_DB']) {
  if (!env[k]) { console.error(`Falta ${k} en .env. Corre: npm run setup:env`); process.exit(1); }
  if (!env[k].endsWith('_test')) env[k] += '_test';
}
// Archivos de las pruebas: en la carpeta temporal del sistema (nunca dentro del proyecto); se vacía en cada corrida.
// El seed la pone como ubicación de los repositorios de la base de prueba (la app solo guarda donde diga el repositorio).
// Se puede indicar otra carpeta con ARCHIVOS_PRUEBAS_DIR (ej. un almacenamiento en red montado, al probar en Linux).
env.ARCHIVOS_PRUEBAS_DIR = env.ARCHIVOS_PRUEBAS_DIR || path.join(os.tmpdir(), 'srm-vivero-pruebas', 'archivos');
if (path.resolve(env.ARCHIVOS_PRUEBAS_DIR).startsWith(RAIZ + path.sep)) { console.error('ARCHIVOS_PRUEBAS_DIR no puede estar dentro del proyecto'); process.exit(1); }
fs.rmSync(env.ARCHIVOS_PRUEBAS_DIR, { recursive: true, force: true });
fs.mkdirSync(env.ARCHIVOS_PRUEBAS_DIR, { recursive: true });
// Las pruebas nunca envían correos de verdad, aunque el .env tenga el correo configurado (crean cuentas de ejemplo)
for (const k of ['SMTP_HOST', 'SMTP_USUARIO', 'SMTP_CLAVE', 'SMTP_REMITENTE']) env[k] = '';
// 5B.6: las imágenes de la empresa, categorías y proveedores van a la carpeta del proyecto; en pruebas, a una temporal
env.IMAGENES_SUBIDAS_DIR = path.join(path.dirname(env.ARCHIVOS_PRUEBAS_DIR), 'img');
fs.rmSync(env.IMAGENES_SUBIDAS_DIR, { recursive: true, force: true });
env.SRM_PRUEBAS = '1';   // el seed de ejemplo solo acepta escribir cuando esto está y la base termina en _test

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
