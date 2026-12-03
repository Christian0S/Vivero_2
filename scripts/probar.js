// npm test: corre las pruebas en BASES DE PRUEBA propias (srm_identidad_test y srm_negocio_test) y con su propia carpeta
// de archivos. Cada corrida las crea desde cero con datos de ejemplo: tu base real nunca se toca.
const { spawnSync } = require('child_process');
const path = require('path');
const RAIZ = path.join(__dirname, '..');

const env = { ...process.env };
for (const k of ['IDENTIDAD_DB', 'NEGOCIO_DB']) {
  if (!env[k]) { console.error(`Falta ${k} en .env. Corre: npm run setup:env`); process.exit(1); }
  if (!env[k].endsWith('_test')) env[k] += '_test';
}
env.ALMACEN_DIR = 'almacenamiento-test';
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
