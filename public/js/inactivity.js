// Sesión que se cierra por inactividad. Usar la pantalla (clic, tecla, rueda o toque) es actividad: se le avisa al
// servidor como máximo una vez por minuto. Un minuto antes del cierre sale «Tu sesión se cerrará por inactividad» con
// «Seguir aquí». El plazo lo lleva identidad; aquí solo se muestra, y antes de avisar o de cerrar se le pregunta al
// servidor (otra pestaña pudo tener actividad). Al cerrarse, api.js lleva al ingreso y recuerda la pantalla.
// EN: Inactivity timeout. Using the screen counts as activity, reported at most once a minute. One minute before
// closing, a warning offers «Seguir aquí». Identity owns the countdown; before warning or closing, the server is asked.
import { api } from './api.js';

const REPORTE_MS = 60 * 1000, AVISO_SEG = 60;
let venceEn = 0, ultimoReporte = 0, pendiente = false, consultando = false, aviso = null;

const programar = r => { if (r && Number.isFinite(r.restanteSeg)) venceEn = Date.now() + r.restanteSeg * 1000; };
const quedanSeg = () => Math.max(0, Math.ceil((venceEn - Date.now()) / 1000));
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// Pregunta cuánto queda (no cuenta como actividad). Una sesión cerrada responde 401 y api.js lleva al ingreso.
// EN: Asks how long is left (not activity). A closed session answers 401 and api.js goes to login.
async function consultar() {
  if (consultando) return;
  consultando = true;
  try { programar(await api('/sesion')); } catch {   /* api.js ya llevó al ingreso. | EN: api.js already went to login. */ }
  finally { consultando = false; }
}
// Vuelve a preguntar (p. ej. después de cambiar los minutos en Parámetros). | EN: Asks again (e.g. after changing the minutes).
export const revisarSesion = () => consultar();
async function reportar() {
  pendiente = false; ultimoReporte = Date.now();
  try { programar(await api('/sesion/actividad', { method: 'POST', sinBloqueo: true })); } catch {   /* api.js ya llevó al ingreso. */ }
}

function cerrarAviso() { if (aviso) { const d = aviso; aviso = null; d.close(); d.remove(); } }
function mostrarAvisoDeCierre() {
  aviso = document.createElement('dialog');
  aviso.className = 'dlg dlg-sesion';
  aviso.setAttribute('aria-labelledby', 'ses-titulo');
  aviso.innerHTML = `<div class="dlg-in"><h2 id="ses-titulo">Tu sesión se cerrará por inactividad</h2>
    <p>Por seguridad, la sesión se cierra si no se usa. Se cerrará en <strong id="ses-quedan" aria-live="off">${mmss(quedanSeg())}</strong>.</p>
    <div class="dlg-actions"><button class="btn primary" type="button" id="ses-seguir">Seguir aquí</button></div></div>`;
  // Esc también es seguir (es actividad). | EN: Escape also means stay (it is activity).
  aviso.addEventListener('cancel', e => { e.preventDefault(); seguir(); });
  aviso.querySelector('#ses-seguir').addEventListener('click', seguir);
  document.body.append(aviso); aviso.showModal();
  aviso.querySelector('#ses-seguir').focus();
}
function seguir() { cerrarAviso(); reportar(); }

// Cualquier uso de la pantalla: con el aviso abierto cuenta al instante; si no, una vez por minuto.
// EN: Any use of the screen: counts at once while warning; otherwise once a minute.
function actividad() {
  pendiente = true;
  // Con el aviso abierto, solo «Seguir aquí» (o Esc) lo cierra. | EN: While warning, only the button closes it.
  if (aviso) return;
  if (Date.now() - ultimoReporte >= REPORTE_MS) reportar();
}

async function cadaSegundo() {
  if (!venceEn || consultando) return;
  if (pendiente && !aviso && Date.now() - ultimoReporte >= REPORTE_MS) return reportar();
  const quedan = quedanSeg();
  if (aviso) {
    const q = aviso.querySelector('#ses-quedan'); if (q) q.textContent = mmss(quedan);
    if (quedan <= 0) { await consultar(); if (quedanSeg() > AVISO_SEG) cerrarAviso(); }
    return;
  }
  if (quedan <= AVISO_SEG) {
    // Antes de avisar, el servidor confirma (otra pestaña pudo seguir usándola).
    // EN: Confirm first (another tab may be active).
    await consultar();
    if (quedanSeg() <= AVISO_SEG && !aviso) mostrarAvisoDeCierre();
  }
}

// Arranca después de entrar. | EN: Starts after login.
export function vigilarInactividad() {
  for (const tipo of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(tipo, actividad, { capture: true, passive: true });
  // Al volver a la pestaña (o despertar el equipo) se pregunta de nuevo. | EN: Re-ask when the tab comes back.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') consultar(); });
  consultar();
  setInterval(cadaSegundo, 1000);
}
