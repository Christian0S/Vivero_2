// Preguntas de seguridad: el banco del que cada persona responde 5. Se crean, se corrigen y se desactivan (no se
// borran). Siempre quedan al menos 8 activas. Quien tenía una pregunta desactivada responde otra en su próximo ingreso.
// Permisos: preguntas.ver, preguntas.crear, preguntas.editar y preguntas.desactivar.
// EN: Security questions: the bank each person answers 5 from. Created, fixed and deactivated; at least 8 active.
import { api } from '../api.js';
import { esc, norm, conPausa, dialogo, mostrarAviso, confirmar, botonIcono, fechaDia, guardarSoloConCambios, plural } from '../ui.js';
import { filtroEstado } from '../filters.js';
export const titulo = 'Preguntas de seguridad';

export async function mostrar(root, { usuario, vivo }) {
  const puede = p => usuario.permisos.includes(p);
  const crear = puede('preguntas.crear'), editar = puede('preguntas.editar'), desactivar = puede('preguntas.desactivar');
  let { preguntas: lista, minimo, cuantas } = await api('/preguntas');
  if (!vivo()) return;
  let q = '';
  root.innerHTML = `<div class="page-head"><div><h1>Preguntas de seguridad</h1>
      <p>Cada persona responde ${cuantas} de estas preguntas, las que ella elija. Sirven para confirmar que es ella si olvida la contraseña. Las respuestas no las ve nadie.</p></div>
      ${crear ? '<button class="btn primary" id="nueva" type="button">Nueva pregunta</button>' : ''}</div>
    <p class="notice" id="minimo" style="margin-bottom:1rem"></p>
    <div class="toolbar"><input class="input" id="q" type="search" placeholder="Buscar una pregunta…" aria-label="Buscar preguntas"><div id="estados"></div></div>
    <div class="card"><div class="table-wrap"><table><thead><tr><th class="acts-col"><span class="sr-only">Acciones</span></th><th>Pregunta</th>
      <th class="num">Personas que la usan</th><th>Estado</th><th>Actualizada</th></tr></thead><tbody id="filas"></tbody></table></div></div>`;
  const cuerpo = root.querySelector('#filas');
  const fEstado = filtroEstado(root.querySelector('#estados'), { pantalla: 'preguntas', femenino: true, alCambiar: () => repintar() });
  const activas = () => lista.filter(p => p.activa).length;

  const repintar = () => {
    const t = norm(q), n = activas();
    fEstado.contar(lista.length - n);
    root.querySelector('#minimo').textContent = `${plural(n, 'pregunta activa', 'preguntas activas')}. Deben quedar al menos ${minimo} para que cada persona tenga de dónde elegir.`;
    const filas = lista.filter(p => fEstado.coincide(p.activa) && (!t || norm(p.texto).includes(t)));
    cuerpo.innerHTML = filas.map(p => `<tr data-id="${p.id}"><td class="acts-col"><div class="acts">${editar ? botonIcono('edit', 'Corregir', 'data-acc="editar"', `Corregir la pregunta ${p.texto}`) : ''}${
        !desactivar ? '' : p.activa ? botonIcono('eyeOff', 'Desactivar', `data-acc="estado" data-peligro${n <= minimo ? ` disabled title="Deben quedar al menos ${minimo} activas"` : ''}`, `Desactivar la pregunta ${p.texto}`)
        : botonIcono('eye', 'Activar', 'data-acc="estado"', `Activar la pregunta ${p.texto}`)}</div></td>
        <td data-et="Pregunta"><strong>${esc(p.texto)}</strong></td><td class="num" data-et="Personas">${p.cuentas.toLocaleString('es-CO')}</td>
        <td data-et="Estado"><span class="badge ${p.activa ? 'ok' : 'danger'}">${p.activa ? 'Activa' : 'Inactiva'}</span></td><td data-et="Actualizada">${esc(fechaDia(p.actualizada_en))}</td></tr>`).join('')
      || `<tr><td colspan="5" class="muted">${t ? 'Sin resultados: prueba con otra búsqueda.' : fEstado.valor() === 'inactivos' ? 'No hay preguntas inactivas.' : 'Aún no hay preguntas.'}</td></tr>`;
  };
  const reemplazar = p => { lista = lista.some(x => x.id === p.id) ? lista.map(x => (x.id === p.id ? p : x)) : [...lista, p]; repintar(); };

  function formulario(p) {
    const d = dialogo(`<h2>${p ? 'Corregir la pregunta' : 'Nueva pregunta de seguridad'}</h2>
      ${p?.cuentas ? `<p class="notice" style="margin-top:.8rem">${p.cuentas === 1 ? 'La respondió 1 persona' : `La respondieron ${p.cuentas} personas`} y su respuesta se conserva. Corrige solo la forma (una tilde, una palabra); si cambia el sentido, desactívala y crea otra.</p>` : ''}
      <form class="form-grid" novalidate style="margin-top:1rem"><div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="p-tex">Pregunta</label><input class="input" id="p-tex" maxlength="118" value="${esc(p?.texto || '')}" placeholder="¿Cuál fue tu primer trabajo?" required>
          <span class="hint">Que tenga una sola respuesta, fácil de recordar y difícil de adivinar. Los signos ¿ ? se agregan solos.</span>
          <span class="field-error" data-err="texto" hidden></span></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${p ? 'Guardar cambios' : 'Crear pregunta'}</button></div>
      </form>`);
    const $ = s => d.querySelector(s), err = $('.form-error');
    const limpiar = () => { err.hidden = true; d.querySelectorAll('[data-err]').forEach(x => { x.hidden = true; }); };
    $('form').addEventListener('input', limpiar);
    $('[data-cancel]').onclick = () => d.close();
    if (p) guardarSoloConCambios($('form'));
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); limpiar();
      const boton = e.submitter || $('[type=submit]'); boton.disabled = true;
      try {
        const r = await api(p ? `/preguntas/${p.id}` : '/preguntas', { method: p ? 'PUT' : 'POST', body: { texto: $('#p-tex').value } });
        d.close(true); reemplazar(r); mostrarAviso(p ? 'Pregunta guardada' : 'Pregunta creada');
      } catch (ex) {
        const caja = ex.datos?.campo && d.querySelector(`[data-err="${ex.datos.campo}"]`);
        if (caja) { caja.textContent = ex.message; caja.hidden = false; $('#p-tex').focus(); }
        else { err.textContent = ex.message; err.hidden = false; }
        boton.disabled = false;
      }
    });
    $('#p-tex').focus();
  }

  async function cambiarEstado(p) {
    const ok = await confirmar(p.activa
      ? `Ya no saldrá para nadie más.${p.cuentas ? (p.cuentas === 1 ? ' La persona que la tiene responderá otra en su próximo ingreso.' : ` Las ${p.cuentas} personas que la tienen responderán otra en su próximo ingreso.`) : ''}`
      : 'Volverá a salir entre las preguntas para elegir.',
    { titulo: p.activa ? '¿Desactivar esta pregunta?' : '¿Activar esta pregunta?', aceptar: p.activa ? 'Desactivar' : 'Activar', peligro: p.activa });
    if (!ok) return;
    try {
      reemplazar(await api(`/preguntas/${p.id}`, { method: 'PATCH', body: { activa: !p.activa } }));
      mostrarAviso(p.activa ? 'Pregunta desactivada' : 'Pregunta activada');
    } catch (ex) { mostrarAviso(ex.message, 'error'); }
  }

  cuerpo.addEventListener('click', e => {
    const b = e.target.closest('[data-acc]'); if (!b || b.disabled) return;
    const p = lista.find(x => x.id === Number(b.closest('[data-id]').dataset.id)); if (!p) return;
    if (b.dataset.acc === 'editar') formulario(p); else cambiarEstado(p);
  });
  if (crear) root.querySelector('#nueva').onclick = () => formulario(null);
  root.querySelector('#q').addEventListener('input', conPausa(e => { q = e.target.value; repintar(); }));
  repintar();
}
