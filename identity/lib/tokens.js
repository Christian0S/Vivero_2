// Firma de tokens de acceso (EdDSA / Ed25519); la llave PRIVADA solo existe en este servicio.
// EN: Signs access tokens (EdDSA / Ed25519); the PRIVATE key exists only in this service.
const fs = require('fs'), crypto = require('crypto');
const { EMISOR, AUDIENCE, ruta } = require('../../shared/jwt');
let jose, privada;

// El token de acceso dura 10 minutos. | EN: The access token lasts 10 minutes.
const TTL_SEG = () => Number(process.env.ACCESS_TTL_SECONDS || 600);

async function iniciarFirmador() {
  jose = await import('jose');
  const f = ruta(process.env.JWT_PRIVATE_KEY_FILE, 'keys/jwt-private.pem');
  if (!fs.existsSync(f)) { console.error(`No se encuentra la llave privada (${f}). Corre: npm run setup:env`); process.exit(1); }
  privada = await jose.importPKCS8(fs.readFileSync(f, 'utf8'), 'EdDSA');
}
async function firmarAcceso({ id, email, rol, rolNombre, externo, permisos, debeCambiarClave, sesion }) {
  const ahora = Math.floor(Date.now() / 1000);
  return new jose.SignJWT({ email, rol, rn: rolNombre || rol, ext: !!externo, perm: permisos, dcc: !!debeCambiarClave, sid: sesion })
    .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
    .setSubject(id).setIssuer(EMISOR).setAudience(AUDIENCE)
    .setIssuedAt(ahora).setExpirationTime(ahora + TTL_SEG()).setJti(crypto.randomUUID())
    .sign(privada);
}
module.exports = { iniciarFirmador, firmarAcceso, TTL_SEG };
