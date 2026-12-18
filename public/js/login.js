import { api } from './api.js';
import { vigilarImagenes, ojosClave } from './ui.js';
import { aplicarMarca } from './brand.js';

vigilarImagenes();
// Nombre y logo de la empresa (Parámetros). | EN: Company name and logo (Settings).
aplicarMarca('Ingreso del personal');
const formulario = document.getElementById('form'), err = document.getElementById('err'), boton = document.getElementById('submit');
const email = document.getElementById('email'), pass = document.getElementById('password');

// 6G: al volver de recuperar la contraseña. | EN: Back from recovering the password.
if (new URLSearchParams(location.search).get('clave') === 'cambiada') {
  const aviso = document.getElementById('aviso');
  aviso.textContent = 'Contraseña cambiada. Entra con la nueva.'; aviso.hidden = false;
  history.replaceState(null, '', '/login.html');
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

formulario.addEventListener('submit', async e => {
  e.preventDefault();
  err.hidden = true; boton.disabled = true;
  boton.innerHTML = '<span class="spinner"></span> Ingresando…';
  try {
    await api('/auth/login', { method: 'POST', body: { email: email.value, password: pass.value } });
    // Los filtros recordados son de la sesión anterior: quien entra empieza con los de siempre.
    // Remembered filters belong to the previous session: a new login starts with the defaults.
    /* Sin almacenamiento. | EN: No storage. */
    try { Object.keys(sessionStorage).filter(k => k.startsWith('filtros:')).forEach(k => sessionStorage.removeItem(k)); } catch { }
    location.replace('/app.html');
  } catch (ex) {
    err.textContent = ex.message; err.hidden = false;
    boton.disabled = false; boton.textContent = 'Ingresar';
    pass.select();
  }
});

// Cuentas de demostración: solo se muestran en un equipo local. | EN: Demo accounts: only shown on a local machine.
if (['localhost', '127.0.0.1'].includes(location.hostname)) {
  const demo = document.getElementById('demo'); demo.hidden = false;
  demo.querySelectorAll('button').forEach(b => b.onclick = () => { email.value = b.dataset.email; pass.value = 'Vivero2026!'; pass.focus(); });
}
