// Preguntas de seguridad: el formulario para responderlas. Lo usan el diálogo obligatorio al ingresar (si faltan o
// alguna se desactivó) y «Cambiar» en Mi perfil. La persona elige sus 5 preguntas de una lista con las activas del
// banco (una misma no se elige dos veces). Guardar pide la contraseña actual. Las respuestas no se muestran nunca
// después.
// EN: Security questions: the form to answer them. The person picks their 5 from the active bank; saving asks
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
    // Una pregunta elegida en una fila no se ofrece en las demás (ni sale en su lista).
    // EN: A question chosen in one row is not offered (nor listed) in the others.
    const bloquear = () => {
      const usadas = selects.map(s => s.value);
      selects.forEach((s, i) => [...s.options].forEach(o => { o.disabled = o.hidden = !!o.value && usadas.some((u, j) => j !== i && u === o.value); }));
    };
    bloquear();
    selects.forEach(s => s.addEventListener('change', () => { bloquear(); s.closest('li').querySelector('input').focus(); }));
    ojosClave(d);
    d.querySelector(inicio[0] ? '#p-r0' : '#p-q0')?.focus();
    d.querySelector('#p-salir')?.addEventListener('click', () => salir?.());
    d.querySelector('[data-cancel]')?.addEventListener('click', () => d.close());
    d.addEventListener('close', () => resolve(d.guardado === true));
    // Todos los errores juntos: cada mensaje en una línea, cada campo marcado y el foco en el primero.
    // EN: All errors at once: one message per line, every field marked and focus on the first one.
    const marcar = (campos, mensajes) => {
      err.innerHTML = [].concat(mensajes).map(m => `<div>${esc(m)}</div>`).join(''); err.hidden = false;
      const lista = [].concat(campos || []).map(c => d.querySelector(`[name="${c}"]`)).filter(Boolean);
      lista.forEach(c => c.setAttribute('aria-invalid', 'true'));
      lista[0]?.focus();
    };
    const limpiarMarca = e => e.target.removeAttribute?.('aria-invalid');
    d.addEventListener('input', limpiarMarca); d.addEventListener('change', limpiarMarca);

    d.querySelector('#f-preguntas').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      const items = selects.map((s, i) => ({ pregunta_id: Number(s.value), respuesta: d.querySelector(`#p-r${i}`).value }));
      const clave = d.querySelector('#p-clave').value;
      const campos = [], mensajes = [];
      const revisar = (malos, mensaje) => { if (malos.length) { campos.push(...malos); mensajes.push(mensaje); } };
      revisar(selects.filter(s => !s.value).map(s => s.name), 'Elige las 5 preguntas');
      revisar(selects.filter((s, i) => s.value && selects.findIndex(o => o.value === s.value) !== i).map(s => s.name), 'No repitas preguntas: elige 5 distintas');
      revisar(items.map((x, i) => (x.respuesta.trim() ? null : `respuesta${i}`)).filter(Boolean), 'Responde las 5 preguntas');
      revisar(clave ? [] : ['clave'], 'Escribe tu contraseña actual');
      // El orden del formulario: el foco va al primer campo con error. | EN: Form order: focus goes to the first error.
      const orden = [...d.querySelectorAll('[name]')].map(c => c.name);
      if (mensajes.length) return marcar(campos.sort((a, b) => orden.indexOf(a) - orden.indexOf(b)), mensajes);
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
