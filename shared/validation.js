// Reglas de validación compartidas por las rutas de perfil, usuarios y proveedores.
// EN: Validation rules shared by the profile, user and supplier routes.
const { normalizar, puedeWhatsapp } = require('./phones');

const TIPOS_DOC = ['Cédula', 'Cédula de extranjería', 'NIT', 'Pasaporte', 'Otro'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DOC = /^[A-Za-z0-9.\-]{3,30}$/;

// Texto obligatorio: devuelve el texto recortado o null si no cumple.
// EN: Required text: returns the trimmed text, or null if invalid.
const texto = (v, min, max) => (typeof v === 'string' && v.trim().length >= min && v.trim().length <= max ? v.trim() : null);
// Nombre o apellidos de una persona: espacios de más fuera y mayúsculas arregladas solo donde se ven mal: todo en
// mayúsculas («ANTONIO»), todo en minúsculas («antonio») o dos mayúsculas al empezar («ANtonio»). «McDonald» y
// «de la Cruz» quedan como se escribieron (las partículas en minúscula, salvo al comienzo).
// EN: A person's name: extra spaces removed and capitals fixed only where they look wrong; «McDonald» stays as is.
const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e']);
const nombrePersona = (v, min, max) => {
  const t = texto(v, min, max);
  if (t === null) return null;
  return t.replace(/\s+/g, ' ').split(' ').map((palabra, i) => palabra.split(/(?=[-'’])|(?<=[-'’])/).map(p => {
    if (!/\p{L}/u.test(p)) return p;
    const minus = p.toLocaleLowerCase('es-CO');
    if (i > 0 && PARTICULAS.has(minus) && p === minus) return p;
    const mal = p === minus || (p === p.toLocaleUpperCase('es-CO') && p.length > 1) || /^\p{Lu}{2,}\p{Ll}/u.test(p);
    return mal ? minus.charAt(0).toLocaleUpperCase('es-CO') + minus.slice(1) : p;
  }).join('')).join(' ');
};
// Texto opcional: '' si viene vacío, null si es inválido. | EN: Optional text: '' when empty, null when invalid.
const opcional = (v, max) => (v == null || v === '' ? '' : (typeof v === 'string' && v.trim().length <= max ? v.trim() : null));

// Teléfono: '' (vacío), '+57…' o { error }. | EN: Phone: '' (empty), '+57…' or { error }.
function telefono(v, etiqueta = 'El teléfono') {
  const r = normalizar(v);
  return r.ok ? (r.e164 ?? '') : { error: `${etiqueta}: ${r.motivo}` };
}
function whatsapp(v) {
  const t = telefono(v, 'El WhatsApp');
  if (t && t.error) return t;
  return t && !puedeWhatsapp(t) ? { error: 'El WhatsApp: ese número es un fijo; WhatsApp necesita un celular' } : t;
}
function correo(v) {
  const c = opcional(v, 120);
  return c === null || (c !== '' && !EMAIL.test(c)) ? { error: 'El correo no es válido' } : c.toLowerCase();
}
const tipoDoc = v => (v == null || v === '' ? '' : TIPOS_DOC.includes(v) ? v : { error: 'El tipo de documento no es válido' });
// Número de documento según el tipo: cédulas solo números (6 a 10; los puntos y espacios se quitan); NIT de 8 a 10
// números con el dígito de verificación opcional (se guarda 900123456-7); pasaporte, otro o sin tipo: letras, números,
// puntos y guiones. Devuelve '' (vacío), el número limpio o { error }.
// EN: Document number by type: IDs digits only (6–10), NIT 8–10 digits plus optional check digit, others alphanumeric.
const CEDULAS = ['Cédula', 'Cédula de extranjería'];
function numeroDoc(v, tipo) {
  const n = opcional(v, 30);
  if (n === null) return { error: 'El número de documento admite hasta 30 caracteres' };
  if (n === '') return '';
  if (CEDULAS.includes(tipo)) {
    const limpio = n.replace(/[.\s]/g, '');
    return /^\d{6,10}$/.test(limpio) ? limpio : { error: `La ${tipo === 'Cédula' ? 'cédula' : 'cédula de extranjería'} debe tener solo números (de 6 a 10)` };
  }
  if (tipo === 'NIT') {
    // El dígito de verificación va tras un guion; sin guion, todo es el número. | EN: Check digit after a hyphen.
    const limpio = n.replace(/[.\s]/g, '');
    return /^\d{8,10}(-\d)?$/.test(limpio) ? limpio : { error: 'El NIT debe tener de 8 a 10 números, con el dígito de verificación opcional (ej. 900123456-7)' };
  }
  return DOC.test(n) ? n : { error: 'El número de documento no es válido (letras, números, puntos y guiones)' };
}

module.exports = { nombrePersona, TIPOS_DOC, EMAIL, texto, opcional, telefono, whatsapp, correo, tipoDoc, numeroDoc };
