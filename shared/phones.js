// Teléfonos en formato internacional E.164 (+573101234567): es lo que necesitan WhatsApp (https://wa.me/573101234567) y
// tel:. Reglas para Colombia (país por defecto): celular = 10 dígitos que empiezan por 3; fijo = 10 dígitos que
// empiezan por 60 (con indicativo de ciudad).
const PAIS = '57';
const E164 = /^\+[1-9][0-9]{7,14}$/;
const CELULAR_CO = /^\+573[0-9]{9}$/;
// Un número lleva como máximo 10 dígitos después del indicativo del país. El indicativo tiene 1 dígito (1, 7), 2 (los
// de esta lista, según la UIT) o 3 (los demás). La misma regla está en public/js/ui.js (largoIndicativo).
const DOS = /^(2[07]|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58])/;
const largoIndicativo = d => (/^[17]/.test(d) ? 1 : DOS.test(d) ? 2 : 3);
const NUEVO = d => /^[1-9][0-9]{7,12}$/.test(d) && d.length - largoIndicativo(d) <= 10;

const ok = digitos => ({ ok: true, e164: '+' + digitos });

// Devuelve { ok: true, e164 } (e164 null si estaba vacío) o { ok: false, motivo }.
// EN: Returns { ok: true, e164 } (e164 null when empty) or { ok: false, motivo }.
function normalizar(valor, pais = PAIS) {
  const s = String(valor ?? '').trim();
  if (!s) return { ok: true, e164: null };
  let d = s.replace(/[^0-9]/g, '');
  if (s.startsWith('+') || s.startsWith('00')) {   // Ya trae indicativo de país. | EN: Already has a country code.
    if (s.startsWith('00')) d = d.slice(2);
    // «+310 123 4567»: celular colombiano con «+» pero sin el 57.
    // EN: «+310 123 4567»: Colombian mobile with «+» but no 57.
    if (d.length === 10 && d[0] === '3') return ok(pais + d);
    // «+57 57 310…»: el 57 quedó repetido. | EN: «+57 57 310…»: the 57 is repeated.
    if (d.length === 14 && d.startsWith(pais + pais + '3')) return ok(d.slice(2));
    // +57 con sus 10 dígitos. | EN: +57 with its 10 digits.
    if (d.length === 12 && (d.startsWith(pais + '3') || d.startsWith(pais + '60'))) return ok(d);
    if (d.startsWith(pais)) return { ok: false, motivo: 'Un número de Colombia (+57) lleva 10 dígitos después del indicativo' };
    return NUEVO(d) ? ok(d) : { ok: false, motivo: 'El número internacional no es válido: indicativo del país y hasta 10 dígitos' };
  }
  // Celular sin indicativo. | EN: Mobile without country code.
  if (d.length === 10 && d[0] === '3') return ok(pais + d);
  // Trae el 57 pero sin «+». | EN: Has the 57 but no «+».
  if (d.length === 12 && d.startsWith(pais + '3')) return ok(d);
  // Fijo con indicativo de ciudad. | EN: Landline with city code.
  if (d.length === 10 && d.startsWith('60')) return ok(pais + d);
  if (d.length === 12 && d.startsWith(pais + '60')) return ok(d);
  if (d.length === 7) return { ok: false, motivo: 'Falta el indicativo de la ciudad' };
  return { ok: false, motivo: 'No reconozco ese formato; escríbelo con indicativo del país (+57 …)' };
}
const esE164 = v => typeof v === 'string' && E164.test(v);
// WhatsApp es de celulares; en Colombia se comprueba (fijos empiezan por 60), afuera se permite.
// EN: WhatsApp needs a mobile; checked in Colombia (landlines start with 60), allowed elsewhere.
const puedeWhatsapp = e164 => esE164(e164) && (!e164.startsWith('+' + PAIS) || CELULAR_CO.test(e164));

module.exports = { normalizar, esE164, puedeWhatsapp, E164 };
