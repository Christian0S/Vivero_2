// Campos numéricos con formato colombiano MIENTRAS se escribe: miles con punto y decimales con coma ("1.234.567,5").
// El campo es de texto (inputmode numérico, para el teclado del celular); leerNumero() devuelve el número real.
// No se usa toLocaleString porque en español no agrupa los números de 4 cifras (daría "5000" y no "5.000").

const miles = s => s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

// Número -> texto («59000» -> «59.000»; 9.36 -> «9,36»). | EN: Number -> text («59000» -> «59.000»; 9.36 -> «9,36»).
export function formatear(n, decimales = 0) {
  if (n === null || n === undefined || n === '' || !Number.isFinite(Number(n))) return '';
  const [ent, dec] = Math.abs(Number(n)).toFixed(decimales).split('.');
  const d = dec ? dec.replace(/0+$/, '') : '';
  return (Number(n) < 0 ? '-' : '') + miles(ent) + (d ? ',' + d : '');
}

// Texto -> número (null si está vacío; NaN si no es un número).
// EN: Text -> number (null if empty; NaN if not a number).
export function leerNumero(texto) {
  const t = String(texto ?? '').trim().replace(/\./g, '').replace(',', '.');
  if (!t) return null;
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

// Limpia lo escrito: solo cifras y una coma decimal (si el campo admite decimales).
// EN: Cleans the input: digits only plus one decimal comma (if decimals are allowed).
function limpiar(texto, decimales) {
  let t = String(texto).replace(/[^\d,]/g, '');
  if (!decimales) return t.replace(/,/g, '');
  const i = t.indexOf(',');
  if (i >= 0) t = t.slice(0, i + 1) + t.slice(i + 1).replace(/,/g, '').slice(0, decimales);
  return t;
}
const formatearTexto = (t, decimales) => {
  const [ent, dec] = t.split(',');
  const e = ent.replace(/^0+(?=\d)/, '');
  return miles(e) + (decimales && dec !== undefined ? ',' + dec : '');
};

// Prepara un <input>: lo vuelve de texto y lo formatea en cada tecla sin mover el cursor.
// EN: Prepares an <input>: makes it text and formats it on each key without moving the cursor.
export function campoNumero(input, { decimales = 0 } = {}) {
  input.type = 'text';
  input.inputMode = decimales ? 'decimal' : 'numeric';
  input.autocomplete = 'off';
  input.value = formatear(leerNumero(input.value.replace('.', ',')), decimales);
  input.addEventListener('input', () => {
    const pos = input.selectionStart ?? input.value.length;
    // Cuántas cifras quedan antes del cursor. | EN: How many digits are before the cursor.
    const antes = limpiar(input.value.slice(0, pos), decimales).length;
    const nuevo = formatearTexto(limpiar(input.value, decimales), decimales);
    if (nuevo === input.value) return;
    input.value = nuevo;
    let p = 0, vistos = 0;
    while (p < nuevo.length && vistos < antes) { if (nuevo[p] !== '.') vistos++; p++; }
    input.setSelectionRange(p, p);
  });
  return input;
}
// Escribe un número en un campo ya preparado. | EN: Writes a number into a prepared field.
export const ponerNumero = (input, n, decimales = 0) => { input.value = formatear(n, decimales); };
