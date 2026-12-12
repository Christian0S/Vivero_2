// Configuración del servidor de correo (6C): vive en la tabla ServidorCorreo y se edita desde la pantalla Correo.
// La clave se guarda cifrada (lib/secret.js) y nunca sale de este servicio.
// EN: Mail server settings (6C): stored in ServidorCorreo and edited from the Mail screen. The password is encrypted
// (lib/secret.js) and never leaves this service.
const db = require('../db');
const { cifrar, descifrar } = require('./secret');
const { armarRemitente } = require('../../shared/mail');

const SERVIDOR = /^[a-z0-9.-]{3,120}$/;

// Configuración vigente: { servidor, puerto, usuario, clave, remitente, actualizado_en, actualizado_por, claveIlegible }.
// Se lee de la base en cada envío (una consulta corta): un cambio rige enseguida, sin reiniciar.
// EN: Current settings; {} when there are none. Read on every send (one short query): changes apply at once.
async function leer() {
  const f = await db.get('SELECT "SerCorHos", "SerCorPue", "SerCorUsu", "SerCorCla", "SerCorRem", "SerCorActEn", "SerCorActPor" FROM "ServidorCorreo" WHERE "SerCorId" = 1');
  if (!f) return {};
  const clave = descifrar(f.clave_cifrada);
  return { servidor: f.servidor, puerto: f.puerto, usuario: f.usuario, remitente: f.remitente, clave: clave || '', claveIlegible: clave === null,
    actualizado_en: f.actualizado_en, actualizado_por: f.actualizado_por };
}

// Revisa lo enviado desde la pantalla. La clave vacía conserva la guardada. Devuelve { error, campo } o { datos }.
// EN: Checks what the screen sent. An empty password keeps the stored one. Returns { error, campo } or { datos }.
function validar(b, actual) {
  const falla = (error, campo) => ({ error, campo });
  const texto = v => (typeof v === 'string' ? v.trim() : '');
  const servidor = texto(b.servidor).toLowerCase();
  if (!SERVIDOR.test(servidor) || (!servidor.includes('.') && servidor !== 'localhost')) return falla('Escribe el servidor de correo, por ejemplo smtp.gmail.com', 'servidor');
  // 465: conexión segura desde el inicio; cualquier otro (587, 2525…): pasa a segura con STARTTLS antes de la clave.
  // EN: 465: secure from the start; any other (587, 2525…): upgrades with STARTTLS before the password.
  const puerto = Number(b.puerto);
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) return falla('El puerto es un número: 465 (conexión segura directa) o 587 (STARTTLS)', 'puerto');
  const usuario = texto(b.usuario);
  if (!usuario || usuario.length > 120 || /\s/.test(usuario)) return falla('Escribe la cuenta con la que se entra al servidor (normalmente, el correo)', 'usuario');
  const remitente = texto(b.remitente);
  if (remitente.length > 160 || /[\r\n]/.test(remitente) || (remitente && !armarRemitente({ remitente }).deCorreo))
    return falla('El remitente lleva un correo, por ejemplo: Mi Empresa <cuenta@gmail.com>. Déjalo vacío para usar la cuenta.', 'remitente');
  if (!remitente && !armarRemitente({ usuario }).deCorreo) return falla('La cuenta no es un correo: escribe el remitente, por ejemplo Mi Empresa <cuenta@dominio.com>', 'remitente');
  const nueva = typeof b.clave === 'string' ? b.clave : '';
  if (nueva.length > 200 || /[\r\n]/.test(nueva)) return falla('La clave no es válida', 'clave');
  const clave = nueva.trim() ? nueva : actual.clave;
  if (!clave) return falla(actual.claveIlegible ? 'La clave guardada ya no se puede leer (cambió la llave de cifrado): escríbela de nuevo' : 'Escribe la clave de la cuenta', 'clave');
  return { datos: { servidor, puerto, usuario, remitente, clave }, claveNueva: !!nueva.trim() };
}

// Qué cambió, para la bitácora (nunca la clave). | EN: What changed, for the log (never the password).
function cambios(antes, despues, claveNueva) {
  const nombres = { servidor: 'servidor', puerto: 'puerto', usuario: 'cuenta', remitente: 'remitente' };
  const lista = Object.entries(nombres).filter(([k]) => String(antes[k] ?? '') !== String(despues[k] ?? ''))
    .map(([k, n]) => `${n} ${antes[k] || '(vacío)'}→${despues[k] || '(vacío)'}`);
  if (claveNueva) lista.push('clave cambiada');
  return lista.join('; ') || 'sin cambios';
}

async function guardar(datos, actorId) {
  await db.run(`INSERT INTO "ServidorCorreo" ("SerCorId", "SerCorHos", "SerCorPue", "SerCorUsu", "SerCorCla", "SerCorRem", "SerCorActPor")
    VALUES (1, $1, $2, $3, $4, $5, $6)
    ON CONFLICT ("SerCorId") DO UPDATE SET "SerCorHos" = EXCLUDED."SerCorHos", "SerCorPue" = EXCLUDED."SerCorPue", "SerCorUsu" = EXCLUDED."SerCorUsu",
      "SerCorCla" = EXCLUDED."SerCorCla", "SerCorRem" = EXCLUDED."SerCorRem", "SerCorActEn" = now(), "SerCorActPor" = EXCLUDED."SerCorActPor"`,
  [datos.servidor, datos.puerto, datos.usuario, cifrar(datos.clave), datos.remitente, actorId]);
}

// Instalaciones de antes de la 6C: si la tabla está vacía y el .env trae el correo, se copia una sola vez. Desde ahí
// el .env ya no se usa para el correo.
// EN: Pre-6C installs: if the table is empty and .env has mail settings, copy them once; .env is no longer used after.
async function importarDelEnv() {
  const { SMTP_HOST: servidor, SMTP_PUERTO: puerto, SMTP_USUARIO: usuario, SMTP_CLAVE: clave, SMTP_REMITENTE: remitente } = process.env;
  if (!servidor || !usuario || !clave) return false;
  if (await db.get('SELECT 1 AS hay FROM "ServidorCorreo" WHERE "SerCorId" = 1')) return false;
  const v = validar({ servidor, puerto: puerto || 465, usuario, remitente: remitente || '', clave }, {});
  if (v.error) { console.warn(`Identidad: el correo del .env no se copió a la base (${v.error}). Configúralo en la pantalla Correo.`); return false; }
  await guardar(v.datos, null);
  await db.run(`INSERT INTO "BitacoraSeguridad"("BitSegTip", "BitSegDet") VALUES ('correo_configurado', $1)`, [`copiado del .env: servidor ${v.datos.servidor}, puerto ${v.datos.puerto}, cuenta ${v.datos.usuario}`]);
  console.log('Identidad: el servidor de correo del .env quedó guardado en la base; desde ahora se cambia en la pantalla Correo.');
  return true;
}

module.exports = { leer, validar, cambios, guardar, importarDelEnv };
