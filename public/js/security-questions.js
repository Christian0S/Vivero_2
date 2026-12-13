// Preguntas de seguridad (6F): el formulario para responderlas. Lo usan el diálogo obligatorio al ingresar (si faltan o
// alguna se desactivó) y «Cambiar» en Mi perfil. La persona elige sus 5 preguntas de una lista con las activas del
// banco (una misma no se elige dos veces). Guardar pide la contraseña actual. Las respuestas no se muestran nunca después.
// EN: Security questions (6F): the form to answer them. The person picks their 5 from the active bank; saving asks
// for the current password. Answers are never shown afterwards.
import { api } from './api.js';
import { esc, dialogo, mostrarAviso, ojosClave } from './ui.js';

// Abre el formulario. obligatorio: no se puede cerrar (solo cerrar sesión con salir()). actuales: ids con que arrancan
// las listas (las vigentes); las que falten arrancan en «Elige una pregunta». Resuelve true si se guardaron.
// EN: Opens the form. actuales: ids the lists start with; missing ones start empty. Resolves true if saved.
export async function responderPreguntas({ obligatorio = false, salir, motivo = '', actuales = [] } = {}) {
  const opciones = await api('/mis-preguntas/opciones');
  const validas = new Set(opciones.map(p => p.id));
  const inicio = [...new Set(actuales.filter(id => validas.has(id)))].slice(0, 5);
  while (inicio.length < 5) inicio.push(null);
  return new Promise(resolve => {
    const intro = motivo || (obligatorio
      ? 'Para proteger tu cuenta, elige 5 preguntas y respóndelas. Servirán para confirmar que eres tú si olvidas la contraseña.'
      : 'Puedes cambiar las preguntas que quieras. Escribe de nuevo las 5 respuestas: las anteriores dejan de servir al guardar.');
    const lista = sel => `<option value="">Elige una pregunta</option>${opciones.map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.texto)}</option>`).join('')}`;
    const d = dialogo(`<h2>Preguntas de seguridad</h2>
      <p class="muted" style="margin:.4rem 0 1rem">${esc(intro)}</p>
      <form id="f-preguntas" class="form-grid preg-form" novalidate>
        <div class="form-error" id="e-preg" role="alert" hidden></div>
        <ol class="preg-lista" id="preg-lista">${inicio.map((id, i) => `<li class="field preg-item">
          <label for="p-q${i}" class="preg-num">Pregunta ${i + 1}</label>
          <select class="input" id="p-q${i}" name="pregunta${i}" required>${lista(id)}</select>
          <input class="input" id="p-r${i}" name="respuesta${i}" maxlength="60" autocomplete="off" spellcheck="false" placeholder="Tu respuesta" aria-label="Respuesta a la pregunta ${i + 1}" required></li>`).join('')}</ol>
        <p class="muted preg-nota">No importan las mayúsculas ni las tildes. Usa respuestas que recuerdes y que no sean fáciles de adivinar.</p>
        <div class="field"><label for="p-clave">Tu contraseña actual</label><input class="input" id="p-clave" name="clave" type="password" autocomplete="current-password" required></div>
        <div class="dlg-actions">${obligatorio ? '<button class="btn" type="button" id="p-salir">Cerrar sesión</button>' : '<button class="btn" type="button" data-cancel>Cancelar</button>'}
          <button class="btn primary" type="submit">Guardar preguntas</button></div>
      </form>`, { cerrable: !obligatorio, clase: 'dlg-preguntas' });
    const err = d.querySelector('#e-preg'), selects = [...d.querySelectorAll('#preg-lista select')];
    // Una pregunta elegida en una fila no se ofrece en las demás. | EN: A question chosen in one row is disabled in the others.
    const bloquear = () => {
      const usadas = selects.map(s => s.value);
      selects.forEach((s, i) => [...s.options].forEach(o => { o.disabled = !!o.value && usadas.some((u, j) => j !== i && u === o.value); }));
    };
    bloquear();
    selects.forEach(s => s.addEventListener('change', () => { bloquear(); s.closest('li').querySelector('input').focus(); }));
    ojosClave(d);
    d.querySelector(inicio[0] ? '#p-r0' : '#p-q0')?.focus();
    d.querySelector('#p-salir')?.addEventListener('click', () => salir?.());
    d.querySelector('[data-cancel]')?.addEventListener('click', () => d.close());
    d.addEventListener('close', () => resolve(d.guardado === true));
    const marcar = (campo, mensaje) => {
      err.textContent = mensaje; err.hidden = false;
      const c = campo && d.querySelector(`[name="${campo}"]`);
      if (c) { c.setAttribute('aria-invalid', 'true'); c.focus(); }
    };
    const limpiarMarca = e => e.target.removeAttribute?.('aria-invalid');
    d.addEventListener('input', limpiarMarca); d.addEventListener('change', limpiarMarca);

    d.querySelector('#f-preguntas').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      const sinElegir = selects.findIndex(s => !s.value);
      if (sinElegir >= 0) return marcar(`pregunta${sinElegir}`, 'Elige las 5 preguntas');
      const items = selects.map((s, i) => ({ pregunta_id: Number(s.value), respuesta: d.querySelector(`#p-r${i}`).value }));
      const vacia = items.findIndex(x => !x.respuesta.trim());
      if (vacia >= 0) return marcar(`respuesta${vacia}`, 'Responde las 5 preguntas');
      const clave = d.querySelector('#p-clave').value;
      if (!clave) return marcar('clave', 'Escribe tu contraseña actual');
      const boton = e.submitter || e.target.querySelector('[type="submit"]'), txt = boton.textContent;
      if (boton.disabled) return;
      boton.disabled = true; boton.textContent = 'Guardando…';
      try {
        await api('/mis-preguntas', { method: 'PUT', body: { clave, respuestas: items } });
        d.guardado = true; d.close(true);
        mostrarAviso('Preguntas de seguridad guardadas');
      } catch (ex) {
        marcar(ex.datos?.campo, ex.message);
        if (ex.datos?.campo === 'clave') d.querySelector('#p-clave').value = '';
        boton.disabled = false; boton.textContent = txt;
      }
    });
  });
}
