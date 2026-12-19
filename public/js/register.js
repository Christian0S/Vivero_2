// «Solicita tu cuenta» (6H), para empleados nuevos. Sin enlace: el formulario (siempre el mismo mensaje al enviarlo).
// Con enlace (register.html#t=…, que no llega a los registros del servidor): confirma el correo y la solicitud queda en
// revisión.
// EN: «Request your account» (6H): the form, or with the emailed link the email confirmation.
import { api } from './api.js';
import { esc, vigilarImagenes, ojosClave } from './ui.js';
import { aplicarMarca } from './brand.js';

vigilarImagenes();
aplicarMarca('Solicitar cuenta');
const $ = s => document.querySelector(s);
const mostrar = id => ['#f-registro', '#enviado', '#confirmando', '#confirmado', '#sin-enlace'].forEach(x => { $(x).hidden = x !== id; });
const token = new URLSearchParams(location.hash.slice(1)).get('t');

// Error de la caja; el campo indicado queda marcado y con el foco. | EN: Shows an error and marks the field.
const fallo = (caja, mensaje, campo) => {
  caja.textContent = mensaje; caja.hidden = false;
  if (campo) { campo.setAttribute('aria-invalid', 'true'); campo.focus(); }
};
document.addEventListener('input', e => e.target.removeAttribute?.('aria-invalid'));
const ocupado = (boton, si, texto) => { boton.disabled = si; boton.innerHTML = si ? `<span class="spinner"></span> ${esc(texto)}` : esc(texto); };
const CAMPOS = ['nombre', 'apellidos', 'tipo_doc', 'numero_doc', 'telefono', 'email', 'clave'];

// ── Paso 1: la solicitud ── | EN: ── Step 1: the request ──
function solicitar() {
  mostrar('#f-registro');
  const f = $('#f-registro'), err = $('#e-registro');
  ojosClave(f);
  $('#nombre').focus();
  f.addEventListener('submit', async e => {
    e.preventDefault(); err.hidden = true;
    const vacio = CAMPOS.map(c => $('#' + c)).find(el => !el.value.trim());
    if (vacio) return fallo(err, 'Completa todos los datos', vacio);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test($('#email').value.trim())) return fallo(err, 'Escribe un correo válido', $('#email'));
    if ($('#clave').value !== $('#repite').value) return fallo(err, 'Las contraseñas no coinciden', $('#repite'));
    const boton = e.submitter || f.querySelector('[type=submit]');
    if (boton.disabled) return;
    ocupado(boton, true, 'Enviando…');
    try {
      const r = await api('/auth/registro', { method: 'POST', body: Object.fromEntries(CAMPOS.map(c => [c, $('#' + c).value])) });
      $('#m-enviado').textContent = r.mensaje;
      mostrar('#enviado');
    } catch (ex) {
      ocupado(boton, false, 'Enviar solicitud');
      const campo = ex.datos?.campo && $('#' + ex.datos.campo);
      fallo(err, ex.message, campo || null);
    }
  });
}

// ── Paso 2: confirmar el correo ── | EN: ── Step 2: confirm the email ──
async function confirmar() {
  mostrar('#confirmando');
  history.replaceState(null, '', '/register.html');
  try {
    const r = await api('/auth/registro/confirmar', { method: 'POST', body: { token } });
    $('#m-nombre').textContent = r.nombre;
    mostrar('#confirmado');
  } catch (ex) {
    $('#m-sin-enlace').textContent = ex.message;
    mostrar('#sin-enlace');
  }
}

if (token) confirmar(); else solicitar();
