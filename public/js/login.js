import { api } from './api.js';
import { watchImages, ojosClave } from './ui.js';
import { aplicarMarca } from './marca.js';

watchImages();
aplicarMarca('Ingreso del personal');   // nombre y logo de la empresa (Parámetros)
const form = document.getElementById('form'), err = document.getElementById('err'), btn = document.getElementById('submit');
const email = document.getElementById('email'), pass = document.getElementById('password');

api('/me').then(() => location.replace('/app.html')).catch(() => {});   // si ya hay sesión, entra directo

ojosClave(form);   // el ojo para ver u ocultar la contraseña, con su globo de ayuda

form.addEventListener('submit', async e => {
  e.preventDefault();
  err.hidden = true; btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Ingresando…';
  try {
    await api('/auth/login', { method: 'POST', body: { email: email.value, password: pass.value } });
    // 5B.13: los filtros recordados son de la sesión anterior: quien entra empieza con los de siempre
    try { Object.keys(sessionStorage).filter(k => k.startsWith('filtros:')).forEach(k => sessionStorage.removeItem(k)); } catch { /* sin almacenamiento */ }
    location.replace('/app.html');
  } catch (ex) {
    err.textContent = ex.message; err.hidden = false;
    btn.disabled = false; btn.textContent = 'Ingresar';
    pass.select();
  }
});

// Cuentas de demostración: solo se muestran en un equipo local
if (['localhost', '127.0.0.1'].includes(location.hostname)) {
  const demo = document.getElementById('demo'); demo.hidden = false;
  demo.querySelectorAll('button').forEach(b => b.onclick = () => { email.value = b.dataset.email; pass.value = 'Vivero2026!'; pass.focus(); });
}
