// Historial de contacto con un proveedor (pestaña «Contactos» de su ficha). Interno: el proveedor no lo ve.
//   - Los WhatsApp abiertos con «Abrir WhatsApp» entran solos (con la plantilla y el texto, que se ven al tocar la
//     fila).
//   - «Anotar contacto»: llamadas, visitas, correos u otros; la fecha puede ser de antes, nunca del futuro.
//   - Nada se borra: una anotación se ANULA con un motivo y sigue visible, tachada. La anula quien la anotó (el mismo
//     día) o quien tenga «contactos.anular» (el servidor decide y lo indica en puede_anular).
import { api } from './api.js';
import { esc, icon, mostrarAviso, dialogo, fechaHora } from './ui.js';
import { filtroEstado } from './filters.js';
import { formatoWhatsapp } from './whatsapp.js';

const NOMBRE = { whatsapp: 'WhatsApp', llamada: 'Llamada', visita: 'Visita', correo: 'Correo', otro: 'Otro' };
const ICONO = { whatsapp: 'chat', llamada: 'phone', visita: 'pin', correo: 'mail', otro: 'clipboard' };

// «hoy», «ayer», «hace 3 días», «hace 2 meses»… (para el último contacto).
// EN: «today», «yesterday», «3 days ago», «2 months ago»… (for the last contact).
export function hace(fecha) {
  const dia = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const n = Math.round((dia(Date.now()) - dia(fecha)) / 864e5);
  if (n <= 0) return 'hoy';
  if (n === 1) return 'ayer';
  if (n < 30) return `hace ${n} días`;
  const m = Math.floor(n / 30);
  return m < 12 ? `hace ${m} ${m === 1 ? 'mes' : 'meses'}` : `hace ${Math.floor(m / 12)} ${m < 24 ? 'año' : 'años'}`;
}
// Texto del último contacto vigente (o null si no hay ninguno). | EN: Text of the last valid contact (or null if none).
export const ultimoContacto = lista => {
  const u = lista.find(c => !c.anulado_en);
  return u ? { texto: `${hace(u.fecha)}, por ${NOMBRE[u.medio] || u.medio}`, fecha: u.fecha } : null;
};

// Fecha y hora local para <input type="datetime-local"> (sin segundos).
// EN: Local date and time for <input type="datetime-local"> (no seconds).
const local = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
const nombrePersona = h => `${h.nombre} ${h.apellidos}`.trim();

// anotar: false oculta «Anotar contacto» (sin el permiso proveedores.contactar).
// EN: Anotar: false hides «Anotar contacto».
export function panelContactos(caja, { proveedor, personas = [], datos, alCambiar, anotar: puedeAnotar = true }) {
  let { contactos, medios, max_nota: maxNota, max_motivo: maxMotivo, dias_atras: diasAtras } = datos;
  caja.innerHTML = `<div class="hc-barra">
      <div class="hc-filtros"><div class="filtro"><label for="hc-medio">Medio</label><select class="input" id="hc-medio"><option value="">Todos</option>
        ${Object.entries(NOMBRE).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></div><div id="hc-estado"></div></div>
      ${puedeAnotar ? `<button class="btn primary sm" type="button" id="hc-anotar">${icon('plus')}<span>Anotar contacto</span></button>` : ''}</div>
    <ol class="hc-lista" aria-live="polite"></ol>`;
  const lista = caja.querySelector('.hc-lista'), medioSel = caja.querySelector('#hc-medio');
  const fEstado = filtroEstado(caja.querySelector('#hc-estado'), { pantalla: 'contactos-proveedor', etiquetas: ['Vigentes', 'Anuladas', 'Todas'], alCambiar: () => pintar() });
  medioSel.addEventListener('change', () => pintar());

  const fila = c => {
    const pedido = c.pedido ? ` · pedido ${esc(c.pedido)}` : '';
    const titulo = c.medio === 'whatsapp' ? `WhatsApp${pedido}${c.plantilla ? ` · ${esc(c.plantilla)}` : ' · sin plantilla'}${c.producto ? ` · ${esc(c.producto)}` : ''}`
      : `${NOMBRE[c.medio] || esc(c.medio)}${pedido}${c.persona ? ` · con ${esc(c.persona)}` : ''}`;
    // Si se anotó bastante después de que pasó, se dice cuándo se anotó.
    // EN: If recorded well after it happened, show when it was recorded.
    const tarde = Math.abs(new Date(c.creado_en) - new Date(c.fecha)) > 3600e3;
    const cuerpo = c.medio === 'whatsapp'
      ? `<details class="hc-msg"><summary>Ver el mensaje</summary><div class="wa-burbuja">${formatoWhatsapp(c.texto || '')}</div></details>`
      : `<p class="hc-nota">${esc(c.nota || '').replace(/\n/g, '<br>')}</p>${c.texto ? `<details class="hc-msg"><summary>Ver el mensaje</summary><div class="wa-burbuja">${formatoWhatsapp(c.texto)}</div></details>` : ''}`;
    return `<li class="hc-item${c.anulado_en ? ' anulado' : ''}" data-id="${c.id}">
      <span class="hc-ico ${c.medio}" aria-hidden="true">${icon(ICONO[c.medio] || 'clipboard')}</span>
      <div class="hc-cuerpo">
        <div class="hc-cab"><strong>${titulo}</strong>${c.anulado_en ? ' <span class="badge danger">Anulada</span>' : ''}
          <time datetime="${esc(c.fecha)}">${esc(fechaHora(c.fecha))}</time></div>
        ${cuerpo}
        <small class="muted">${c.medio === 'whatsapp' ? 'Lo abrió' : c.pedido_id ? 'Lo envió' : 'Lo anotó'} ${esc(c.quien || 'alguien')}${tarde ? ` el ${esc(fechaHora(c.creado_en))}` : ''}${c.medio === 'whatsapp' ? ' (WhatsApp no informa si se envió)' : ''}</small>
        ${c.anulado_en ? `<p class="hc-anulacion">Anulada por ${esc(c.anulado_quien || 'alguien')} el ${esc(fechaHora(c.anulado_en))}. Motivo: ${esc(c.anulado_motivo)}</p>` : ''}
      </div>
      ${c.puede_anular ? `<button class="btn sm" type="button" data-anular="${c.id}" title="Anular esta anotación (sigue visible, tachada)">Anular</button>` : ''}</li>`;
  };
  function pintar() {
    const m = medioSel.value;
    fEstado.contar(contactos.filter(c => c.anulado_en).length);
    const filas = contactos.filter(c => fEstado.coincide(!c.anulado_en) && (!m || c.medio === m));
    lista.innerHTML = filas.map(fila).join('') || `<li class="hc-vacio muted">${contactos.length
      ? 'Nada con este filtro.'
      : `Aún no hay contactos con ${esc(proveedor.nombre)}.${puedeAnotar ? ' Los WhatsApp que abras aparecen aquí solos; las llamadas o visitas, anótalas con «Anotar contacto».' : ''}`}</li>`;
  }
  async function recargar() {
    try { ({ contactos } = await api(`/contactos-proveedor?proveedor=${proveedor.id}`)); } catch (ex) { mostrarAviso(ex.message, 'error'); return; }
    pintar(); alCambiar?.(contactos);
  }

  caja.querySelector('#hc-anotar')?.addEventListener('click', anotar);
  lista.addEventListener('click', e => {
    const b = e.target.closest('[data-anular]');
    if (b) anular(contactos.find(c => c.id === Number(b.dataset.anular)));
  });

  function anotar() {
    const ahora = new Date(), min = new Date(Date.now() - diasAtras * 864e5);
    // Personas de la empresa: las vigentes primero (como vienen del historial).
    // EN: Company people: current ones first (as the history returns them).
    const opcionesPersona = personas.map(h => `<option value="${h.id}">${esc(nombrePersona(h))} (${h.tipo === 'titular' ? 'Titular' : 'Personal'}${h.vigente ? '' : ', anterior'})</option>`).join('');
    const d = dialogo(`<h2>Anotar contacto con ${esc(proveedor.nombre)}</h2>
      <p class="muted" style="margin:.3rem 0 1rem">Para llamadas, visitas, correos u otros. Los WhatsApp se registran solos al tocar «Abrir WhatsApp».</p>
      <form class="form-grid" novalidate>
        <div class="form-error" role="alert" hidden></div>
        <fieldset class="field"><legend class="field-label">Medio</legend><div class="hc-medios">
          ${medios.map((m, i) => `<label class="radio"><input type="radio" name="medio" value="${m.clave}" ${i === 0 ? 'checked' : ''}> ${esc(m.nombre)}</label>`).join('')}</div></fieldset>
        <div class="pla-dos">
          <div class="field"><label for="hc-fecha">¿Cuándo fue?</label><input class="input" id="hc-fecha" type="datetime-local" value="${local(ahora)}" max="${local(ahora)}" min="${local(min)}" required></div>
          <div class="field"><label for="hc-persona">¿Con quién? <span class="muted">(opcional)</span></label><select class="input" id="hc-persona"><option value="">Sin indicar</option>${opcionesPersona}</select></div>
        </div>
        <div class="field"><label for="hc-nota">¿Qué se habló?</label><textarea class="input" id="hc-nota" rows="4" maxlength="${maxNota}" placeholder="Ej.: confirmó que entrega el jueves en la mañana" required></textarea>
          <small class="muted" id="hc-cuenta">0 / ${maxNota}</small></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">Guardar</button></div>
      </form>`);
    const $ = s => d.querySelector(s), err = $('.form-error');
    $('#hc-nota').addEventListener('input', () => { $('#hc-cuenta').textContent = `${$('#hc-nota').value.length} / ${maxNota}`; });
    $('[data-cancel]').onclick = () => d.close();
    $('#hc-nota').focus();
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      const fallar = (m, foco) => { err.textContent = m; err.hidden = false; foco?.focus(); };
      // Si no se cambió la fecha va la hora exacta (sin segundos quedaría antes que un WhatsApp del mismo minuto).
      // EN: Unchanged date sends the exact time (without seconds it would sort before a same-minute WhatsApp).
      const v = $('#hc-fecha').value, nota = $('#hc-nota').value.trim(), f = !v ? null : v === local(ahora) ? new Date() : new Date(v);
      if (nota.length < 3) return fallar('Escribe qué se habló (al menos 3 letras)', $('#hc-nota'));
      if (!f || Number.isNaN(f.getTime())) return fallar('Escribe la fecha y la hora', $('#hc-fecha'));
      if (f.getTime() > Date.now() + 60e3) return fallar('La fecha no puede ser del futuro', $('#hc-fecha'));
      if (f < min) return fallar(`La fecha no puede ser de hace más de ${diasAtras} días`, $('#hc-fecha'));
      const boton = e.submitter || $('[type=submit]'); boton.disabled = true;
      try {
        await api('/contactos-proveedor', { method: 'POST', body: { proveedor_id: proveedor.id, medio: d.querySelector('[name=medio]:checked').value,
          fecha: f.toISOString(), persona_id: $('#hc-persona').value ? Number($('#hc-persona').value) : null, nota } });
      } catch (ex) { boton.disabled = false; return fallar(ex.message); }
      d.close(true); mostrarAviso('Contacto anotado');
      if (fEstado.valor() === 'inactivos') fEstado.poner('activos');
      await recargar();
    });
  }

  function anular(c) {
    if (!c) return;
    const d = dialogo(`<h2>¿Anular esta anotación?</h2>
      <p class="muted" style="margin:.3rem 0 1rem">${esc(NOMBRE[c.medio])} del ${esc(fechaHora(c.fecha))}: «${esc((c.nota || '').slice(0, 120))}${(c.nota || '').length > 120 ? '…' : ''}».
        No se borra: sigue en el historial, tachada, con tu nombre y el motivo.</p>
      <form class="form-grid" novalidate>
        <div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="hc-motivo">Motivo</label><textarea class="input" id="hc-motivo" rows="2" maxlength="${maxMotivo}" placeholder="Ej.: la anoté en el proveedor equivocado" required></textarea></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn danger-solid" type="submit">Anular</button></div>
      </form>`);
    const $ = s => d.querySelector(s), err = $('.form-error');
    $('[data-cancel]').onclick = () => d.close();
    $('#hc-motivo').focus();
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      const motivo = $('#hc-motivo').value.trim();
      if (motivo.length < 3) { err.textContent = 'Escribe el motivo (al menos 3 letras)'; err.hidden = false; $('#hc-motivo').focus(); return; }
      const boton = e.submitter || $('[type=submit]'); boton.disabled = true;
      try { await api(`/contactos-proveedor/${c.id}/anular`, { method: 'PATCH', body: { motivo } }); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; return; }
      d.close(true); mostrarAviso('Anotación anulada');
      await recargar();
    });
  }

  pintar();
  return { recargar };
}
