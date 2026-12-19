// Verifica tokens de acceso con la llave PÚBLICA: puede verificar, jamás fabricar.
// EN: Verifies access tokens with the PUBLIC key: it can verify, never forge.
const fs = require('fs'), path = require('path');
const EMISOR = 'srm-identidad', AUDIENCE = 'srm-vivero';
const RAIZ = path.join(__dirname, '..');
let jose, publica;

const ruta = (v, def) => path.resolve(RAIZ, v || def);

async function iniciarVerificador() {
  jose = await import('jose');
  const f = ruta(process.env.JWT_PUBLIC_KEY_FILE, 'keys/jwt-public.pem');
  if (!fs.existsSync(f)) { console.error(`No se encuentra la llave pública (${f}). Corre: npm run setup:env`); process.exit(1); }
  publica = await jose.importSPKI(fs.readFileSync(f, 'utf8'), 'EdDSA');
}

// Solo EdDSA: rechaza «none», HS256 y otros (evita la confusión de algoritmo).
// EN: EdDSA only: rejects «none», HS256 and others (prevents algorithm confusion).
async function verificar(token) {
  const { payload } = await jose.jwtVerify(token, publica, { issuer: EMISOR, audience: AUDIENCE, algorithms: ['EdDSA'] });
  return {
    id: payload.sub, email: payload.email, rol: payload.rol, rolNombre: payload.rn || payload.rol, externo: payload.ext === true,
    permisos: Array.isArray(payload.perm) ? payload.perm : [], debeCambiarClave: !!payload.dcc,
    sesion: typeof payload.sid === 'string' ? payload.sid : null,   // 6J: la sesión (familia) del token. | EN: the token's session.
  };
}
module.exports = { iniciarVerificador, verificar, EMISOR, AUDIENCE, ruta };
