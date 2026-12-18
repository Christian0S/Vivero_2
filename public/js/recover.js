// «Olvidé mi contraseña» (6G). Sin enlace: se pide con el correo (siempre el mismo mensaje). Con enlace
// (recover.html#t=…, que no llega a los registros del servidor): las 3 preguntas y la contraseña nueva; al terminar, al
// ingreso con «Contraseña cambiada».
// EN: «Forgot my password» (6G): request the link, or with it answer 3 questions and set a new password.
import { api } from './api.js';
import { esc, vigilarImagenes, ojosClave } from './ui.js';
import { aplicarMarca } from './brand.js';

vigilarImagenes();
aplicarMarca('Recuperar contraseña');
const $ = s => document.querySelector(s);
const mostrar = id => ['#f-correo', '#enviado', '#f-recuperar', '#sin-enlace'].forEach(x => { $(x).hidden = x !== id; });
const token = new URLSearchParams(location.hash.slice(1)).get('t');

// Error de una caja; el campo indicado queda marcado y con el foco. | EN: Shows an error and marks the field.
const fallo = (caja, mensaje, campo) => {
  caja.textContent = mensaje; caja.hidden = false;
  if (campo) { campo.setAttribute('aria-invalid', 'true'); campo.focus(); }
};
document.addEventListener('input', e => e.target.removeAttribute?.('aria-invalid'));
const ocupado = (boton, si, texto) => { boton.disabled = si; boton.innerHTML = si ? `<span class="spinner"></span> ${esc(texto)}` : esc(texto); };

// ── Paso 1: pedir el enlace ── | EN: ── Step 1: request the link ──
function pedirEnlace() {
  mostrar('#f-correo');
  const email = $('#email'), err = $('#e-correo');
  email.value = new URLSearchParams(location.search).get('email') || '';
  email.focus();
  $('#f-correo').addEventListener('submit', async e => {
    e.preventDefault(); err.hidden = true;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) return fallo(err, 'Escribe un correo válido', email);
    const boton = e.submitter || $('#f-correo [type=submit]');
    if (boton.disabled) return;
    ocupado(boton, true, 'Enviando…');
    try {
      const r = await api('/auth/olvide', { method: 'POST', body: { email: email.value.trim() } });
      $('#m-enviado').textContent = r.mensaje;
      mostrar('#enviado');
    } catch (ex) { fallo(err, ex.message, email); ocupado(boton, false, 'Enviar enlace'); }
  });
}

// El enlace ya no sirve (vencido, usado) o la recuperación no se puede completar. | EN: Link no longer usable.
function sinEnlace(mensaje, codigo) {
  history.replaceState(null, '', '/recover.html');
  $('#m-sin-enlace').textContent = mensaje;
  // Si no es posible por este medio, pedir otro enlace no ayuda. | EN: A new link would not help.
  $('#otro').hidden = codigo === 'NO_POSIBLE';
  mostrar('#sin-enlace');
}

// ── Paso 2: responder y crear la contraseña ── | EN: ── Step 2: answer and set the password ──
async function recuperar() {
  let datos;
  try { datos = await api('/auth/recuperacion/abrir', { method: 'POST', body: { token } }); }
  catch (ex) { return sinEnlace(ex.message, ex.datos?.codigo); }
  $('#cuenta').textContent = datos.cuenta;
  $('#preguntas').innerHTML = datos.preguntas.map((p, i) => `<li class="field preg-item" data-id="${p.id}">
      <label for="r${i}">${esc(p.texto)}</label><input class="input" id="r${i}" maxlength="60" autocomplete="off" spellcheck="false" required></li>`).join('');
  mostrar('#f-recuperar');
  ojosClave($('#f-recuperar'));
  $('#r0').focus();
  const err = $('#e-recuperar');
  $('#f-recuperar').addEventListener('submit', async e => {
    e.preventDefault(); err.hidden = true;
    const filas = [...document.querySelectorAll('#preguntas li')];
    const vacia = filas.find(li => !li.querySelector('input').value.trim());
    if (vacia) return fallo(err, 'Responde las 3 preguntas', vacia.querySelector('input'));
    const nueva = $('#nueva').value;
    if (!nueva) return fallo(err, 'Escribe la contraseña nueva', $('#nueva'));
    if (nueva !== $('#repite').value) return fallo(err, 'Las contraseñas no coinciden', $('#repite'));
    const boton = e.submitter || $('#f-recuperar [type=submit]');
    if (boton.disabled) return;
    ocupado(boton, true, 'Cambiando…');
    try {
      await api('/auth/recuperacion/completar', { method: 'POST', body: { token, nueva,
        respuestas: filas.map(li => ({ pregunta_id: Number(li.dataset.id), respuesta: li.querySelector('input').value })) } });
      location.replace('/login.html?clave=cambiada');
    } catch (ex) {
      ocupado(boton, false, 'Cambiar contraseña');
      const codigo = ex.datos?.codigo;
      if (codigo === 'NO_POSIBLE' || codigo === 'ENLACE') return sinEnlace(ex.message, codigo);
      fallo(err, ex.message, ex.datos?.campo === 'nueva' ? $('#nueva') : codigo === 'RESPUESTAS' ? $('#r0') : null);
    }
  });
}

if (token) recuperar(); else pedirEnlace();
