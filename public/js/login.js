import { api } from './api.js';
import { esc, vigilarImagenes, ojosClave } from './ui.js';
import { aplicarMarca } from './brand.js';
import { PASOS, htmlQr, enlazarQr, htmlCodigos, enlazarCodigos } from './two-factor.js';

vigilarImagenes();
// Nombre y logo de la empresa (Parámetros). | EN: Company name and logo (Settings).
aplicarMarca('Ingreso del personal');
const formulario = document.getElementById('form'), err = document.getElementById('err'), boton = document.getElementById('submit');
const email = document.getElementById('email'), pass = document.getElementById('password');

// Al volver de recuperar la contraseña. | EN: Back from recovering the password.
// La sesión se cerró por inactividad. | EN: The session closed after inactivity.
{
  const q = new URLSearchParams(location.search), aviso = document.getElementById('aviso');
  const texto = q.get('clave') === 'cambiada' ? 'Contraseña cambiada. Entra con la nueva.'
    : q.get('motivo') === 'inactividad' ? 'Tu sesión se cerró por inactividad. Entra de nuevo para seguir donde ibas.' : '';
  if (texto) { aviso.textContent = texto; aviso.hidden = false; history.replaceState(null, '', '/login.html'); }
}
// El enlace «¿Olvidaste tu contraseña?» lleva el correo ya escrito. | EN: The link carries the typed email.
document.getElementById('olvide').addEventListener('click', e => {
  if (email.value.trim()) { e.preventDefault(); location.href = `/recover.html?email=${encodeURIComponent(email.value.trim())}`; }
});

// Si ya hay sesión, entra directo. | EN: If already logged in, go straight in.
api('/me').then(() => location.replace('/app.html')).catch(() => {});

// El ojo para ver u ocultar la contraseña, con su globo de ayuda.
// EN: The eye to show or hide the password, with its tooltip.
ojosClave(formulario);

// Entra a la aplicación. Los filtros recordados son de la sesión anterior: quien entra empieza con los de siempre.
// EN: Enters the app. Remembered filters belong to the previous session: a new login starts with the defaults.
function entrarAlSistema(aviso = null) {
  try {
    Object.keys(sessionStorage).filter(k => k.startsWith('filtros:')).forEach(k => sessionStorage.removeItem(k));
    // Un aviso para mostrar al llegar (p. ej. se usó un código de respaldo). | EN: A notice to show on arrival.
    if (aviso) sessionStorage.setItem('aviso:ingreso', aviso);
  } catch {   /* Sin almacenamiento. | EN: No storage. */ }
  // Vuelve a la pantalla donde se cerró la sesión. | EN: Back to the screen where the session closed.
  let volver = '';
  try { volver = sessionStorage.getItem('volver') || ''; sessionStorage.removeItem('volver'); } catch {   /* Sin almacenamiento. | EN: No storage. */ }
  location.replace('/app.html' + (/^#\/[\w/?=&%.-]*$/.test(volver) ? volver : ''));
}

// Un paso a la vez: el ingreso, el código, la configuración o los códigos de respaldo.
// EN: One step at a time: login, code, set-up or backup codes.
const $ = s => document.querySelector(s);
const mostrar = id => ['#form', '#f-codigo', '#f-configurar', '#listo'].forEach(x => { $(x).hidden = x !== id; });
const ocupado = (b, si, texto) => { b.disabled = si; b.innerHTML = si ? `<span class="spinner"></span> ${esc(texto)}` : esc(texto); };
const fallo = (caja, mensaje, campo) => { caja.textContent = mensaje; caja.hidden = false; if (campo) { campo.setAttribute('aria-invalid', 'true'); campo.select(); campo.focus(); } };
document.addEventListener('input', e => e.target.removeAttribute?.('aria-invalid'));
// Volver al ingreso (el paso pendiente vence solo). | EN: Back to login (the pending step expires by itself).
function volver(mensaje = '') {
  mostrar('#form'); boton.disabled = false; boton.textContent = 'Ingresar';
  if (mensaje) { err.textContent = mensaje; err.hidden = false; }
  pass.value = ''; pass.focus();
}
document.querySelectorAll('[data-volver]').forEach(b => b.addEventListener('click', () => volver()));
// El paso pendiente venció o se gastaron sus intentos: de vuelta a la contraseña.
// EN: Challenge gone: back to password.
const vencido = ex => ex.datos?.codigo === 'DESAFIO';

// Al cambiar los datos, el error anterior ya no aplica. | EN: Once the data changes, the previous error no longer applies.
formulario.addEventListener('input', () => { err.hidden = true; });
formulario.addEventListener('submit', async e => {
  e.preventDefault();
  err.hidden = true;
  // Vacíos: se dice qué falta y el foco va al primero (el correo antes que la contraseña).
  // EN: Empty: say what is missing and focus the first one (email before password).
  const faltan = [[email, 'tu correo'], [pass, 'tu contraseña']].filter(([c]) => !c.value.trim());
  if (faltan.length) return fallo(err, `Escribe ${faltan.map(([, t]) => t).join(' y ')}.`, faltan[0][0]);
  boton.disabled = true;
  boton.innerHTML = '<span class="spinner"></span> Ingresando…';
  try {
    const r = await api('/auth/login', { method: 'POST', body: { email: email.value, password: pass.value } });
    if (r.dosPasos === 'codigo') return pedirCodigo();
    if (r.dosPasos === 'configurar') return configurar();
    entrarAlSistema();
  } catch (ex) {
    err.textContent = ex.message; err.hidden = false;
    boton.disabled = false; boton.textContent = 'Ingresar';
    pass.select();
  }
});

// ── El código ── | EN: ── The code ──
let conRespaldo = false;
function modoRespaldo(si) {
  conRespaldo = si;
  $('#l-codigo').textContent = si ? 'Código de respaldo' : 'Código de 6 dígitos';
  $('#m-codigo').textContent = si ? 'Escribe uno de tus códigos de respaldo (por ejemplo, 7k3m-q9tz). Cada uno sirve una sola vez.'
    : 'Escribe el código de 6 dígitos que muestra tu aplicación autenticadora.';
  $('#codigo').inputMode = si ? 'text' : 'numeric';
  $('#usar-respaldo').textContent = si ? 'Usar el código de la aplicación' : '¿No tienes el celular? Usa un código de respaldo';
  $('#codigo').value = ''; $('#e-codigo').hidden = true; $('#codigo').focus();
}
function pedirCodigo() {
  mostrar('#f-codigo'); modoRespaldo(false);
}
$('#usar-respaldo').addEventListener('click', () => modoRespaldo(!conRespaldo));
// Con los 6 dígitos escritos se envía solo. | EN: Sends by itself once 6 digits are typed.
$('#codigo').addEventListener('input', e => {
  if (!conRespaldo && /^\d{6}$/.test(e.target.value.replace(/\s/g, '')) && !$('#b-codigo').disabled) $('#f-codigo').requestSubmit();
});
$('#f-codigo').addEventListener('submit', async e => {
  e.preventDefault();
  const caja = $('#e-codigo'), campo = $('#codigo'), b = $('#b-codigo'); caja.hidden = true;
  const valor = campo.value.trim();
  if (!valor) return fallo(caja, conRespaldo ? 'Escribe un código de respaldo' : 'Escribe el código de 6 dígitos', campo);
  if (!conRespaldo && !/^\d{6}$/.test(valor.replace(/\s/g, ''))) return fallo(caja, 'El código tiene 6 dígitos', campo);
  if (b.disabled) return;
  ocupado(b, true, 'Verificando…');
  try {
    const r = await api('/auth/dos-pasos/verificar', { method: 'POST', body: { codigo: valor, recordar: $('#recordar').checked } });
    const n = r.respaldoRestantes;
    entrarAlSistema(n === undefined ? null : n === 0 ? 'Usaste tu último código de respaldo: genera otros en Mi perfil.'
      : `Entraste con un código de respaldo. Te ${n === 1 ? 'queda 1 código' : `quedan ${n} códigos`}.`);
  } catch (ex) {
    ocupado(b, false, 'Verificar');
    if (vencido(ex)) return volver(ex.message);
    fallo(caja, ex.message, campo);
  }
});

// ── Configurarla al entrar ── | EN: ── Set-up at login ──
let correoCuenta = '';
async function configurar() {
  mostrar('#f-configurar');
  const caja = $('#e-configurar'); caja.hidden = true;
  try {
    const d = await api('/auth/dos-pasos/configurar/iniciar', { method: 'POST' });
    correoCuenta = d.email;
    $('#cfg-qr').innerHTML = PASOS + htmlQr(d);
    enlazarQr($('#cfg-qr'));
    $('#cfg-codigo').focus();
  } catch (ex) {
    if (vencido(ex)) return volver(ex.message);
    fallo(caja, ex.message);
  }
}
$('#f-configurar').addEventListener('submit', async e => {
  e.preventDefault();
  const caja = $('#e-configurar'), campo = $('#cfg-codigo'), b = $('#b-configurar'); caja.hidden = true;
  if (!/^\d{6}$/.test(campo.value.replace(/\s/g, ''))) return fallo(caja, 'Escribe los 6 dígitos que muestra la aplicación', campo);
  if (b.disabled) return;
  ocupado(b, true, 'Activando…');
  try {
    const r = await api('/auth/dos-pasos/configurar/confirmar', { method: 'POST', body: { codigo: campo.value } });
    // La sesión ya está abierta: antes de entrar, los códigos de respaldo. | EN: Session open: backup codes first.
    $('#cod-lista').innerHTML = htmlCodigos(r.codigos);
    enlazarCodigos($('#cod-lista'), r.codigos, correoCuenta || email.value.trim());
    mostrar('#listo');
    $('#guarde').focus();
  } catch (ex) {
    ocupado(b, false, 'Activar y entrar');
    if (vencido(ex)) return volver(ex.message);
    fallo(caja, ex.message, campo);
  }
});
$('#guarde').addEventListener('change', e => { $('#b-entrar').disabled = !e.target.checked; });
$('#b-entrar').addEventListener('click', () => entrarAlSistema());

// Cuentas de demostración: solo se muestran en un equipo local. | EN: Demo accounts: only shown on a local machine.
if (['localhost', '127.0.0.1'].includes(location.hostname)) {
  const demo = document.getElementById('demo'); demo.hidden = false;
  demo.querySelectorAll('button').forEach(b => b.onclick = () => { email.value = b.dataset.email; pass.value = 'Vivero2026!'; err.hidden = true; pass.focus(); });
}
