// Mensaje al proveedor: medio (WhatsApp o correo), correo de destino, plantilla, texto y vista previa. Lo usan
// «Enviar» y «Pasar a pedido» (Órdenes de compra) y «Recibir» (Recepción de pedidos).
// EN: Supplier message block (medium, recipient, template, text and preview), shared by orders and receiving.
import { esc, formatoTel } from './ui.js';
import { formatoWhatsapp, llenar } from './whatsapp.js';

// Sin nota (o sin faltantes), la línea de la plantilla donde iría se quita. | EN: Empty data drops its template line.
const OPCIONALES = ['nota', 'faltan'];
export const sinVacias = (texto, datos) => texto.split('\n').filter(l => !OPCIONALES.some(k => !datos[k] && l.includes(`{${k}}`))).join('\n').replace(/\n{3,}/g, '\n\n');

// Ni el mensaje ni el PDF llevan el número ni precios. sinMensaje: solo el aviso del sistema por correo (un
// proveedor inactivo no recibe mensajes).
// conPdf: false cuando el correo sale sin el PDF (al recibir).
// EN: No number and no prices; sinMensaje offers the system notice only; conPdf false when no PDF goes out.
export function htmlMensaje(info, { sinMensaje = false, conPdf = true } = {}) {
  const pv = info.proveedor;
  const medios = sinMensaje ? ['ninguno'] : [pv.whatsapp && 'whatsapp', pv.correos.length && 'correo'].filter(Boolean);
  const wa = !sinMensaje && pv.whatsapp, correo = !sinMensaje && pv.correos.length;
  return {
    medios,
    opciones: `<fieldset class="pedido-medios"><legend>${sinMensaje ? 'Avisarle al proveedor' : 'Enviar por'}</legend>
        ${sinMensaje ? '<label class="radio"><input type="radio" name="medio" value="ninguno" checked> Solo el aviso del sistema por correo</label>' : ''}
        ${wa ? `<label class="radio"><input type="radio" name="medio" value="whatsapp" ${medios[0] === 'whatsapp' ? 'checked' : ''}> WhatsApp <span class="muted">${esc(formatoTel(pv.whatsapp))}</span></label>` : ''}
        ${correo ? `<label class="radio"><input type="radio" name="medio" value="correo" ${medios[0] === 'correo' ? 'checked' : ''}> ${conPdf ? 'Correo con el PDF adjunto' : 'Correo'}</label>` : ''}
      </fieldset>
      ${correo ? `<div class="field" id="en-para-campo"><label for="en-para">Correo del proveedor</label><select class="input" id="en-para">${pv.correos.map(c => `<option>${esc(c)}</option>`).join('')}</select></div>` : ''}
      <div class="field" data-con-mensaje><label for="en-pla">Plantilla</label><select class="input" id="en-pla"></select></div>
      <div class="field" data-con-mensaje><label for="en-txt">Mensaje</label><textarea class="input" id="en-txt" rows="10" maxlength="${info.max_envio}"></textarea>
        <small class="hint" id="en-cuenta"></small><small class="hint">Lo que cambies aquí es solo para este envío: la plantilla no cambia.</small></div>`,
    previa: `<div class="wa-previa" aria-label="Así se verá" data-con-mensaje><span class="wa-previa-tit">Así se verá</span><div class="wa-burbuja" id="en-previa"></div></div>
      <p class="hint" id="en-ayuda"></p>`,
  };
}
// Conecta el bloque del mensaje. tipo(): qué se envía; extra(): datos que cambian (el lugar); ayuda(medio): texto.
// EN: Wires the message block. tipo(): kind of send; extra(): changing data (the place); ayuda(medio): help text.
export function conectarMensaje(d, info, { tipo, extra = () => ({}), ayuda, alPintar = () => {} }) {
  const $ = x => d.querySelector(x), txt = $('#en-txt'), sel = $('#en-pla');
  let editado = false, tipoPintado = null;
  const medio = () => d.querySelector('[name=medio]:checked')?.value || 'ninguno';
  const datos = () => ({ ...info.datos, ...extra() });
  const plantilla = () => info.plantillas.find(p => p.id === Number(sel.value)) || null;
  // Primero las plantillas de este tipo de envío. | EN: This kind's templates first.
  const opcionesPlantilla = () => {
    const t = tipo(), propias = info.plantillas.filter(p => p.uso === t), otras = info.plantillas.filter(p => p.uso !== t);
    sel.innerHTML = `${propias.map(p => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('')}${otras.length ? `<optgroup label="Otras">${otras.map(p => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('')}</optgroup>` : ''}
      <option value="">Sin plantilla (escribir libre)</option>`;
    sel.value = propias[0]?.id ?? otras[0]?.id ?? '';
    tipoPintado = t;
  };
  const pintar = () => {
    const t = txt.value, m = medio();
    d.querySelectorAll('[data-con-mensaje]').forEach(x => { x.hidden = m === 'ninguno'; });
    $('#en-previa').innerHTML = t.trim() ? formatoWhatsapp(t) : '<span class="muted">Escribe el mensaje…</span>';
    $('#en-cuenta').textContent = `${t.length.toLocaleString('es-CO')} de ${info.max_envio.toLocaleString('es-CO')} caracteres`;
    if ($('#en-para-campo')) $('#en-para-campo').hidden = m !== 'correo';
    $('#en-ayuda').textContent = ayuda(m);
    alPintar(m, t);
  };
  const llenarMensaje = () => { const p = plantilla(), x = datos(); txt.value = p ? llenar(sinVacias(p.texto, x), x) : `Hola ${x.contacto}, `; editado = false; pintar(); };
  sel.addEventListener('change', llenarMensaje);
  txt.addEventListener('input', () => { editado = true; pintar(); });
  d.querySelectorAll('[name=medio]').forEach(x => x.addEventListener('change', pintar));
  opcionesPlantilla(); llenarMensaje();
  return {
    medio, pintar, texto: () => txt.value.trim(),
    // Cambió el tipo o el lugar: se vuelve a llenar si la persona no escribió encima. | EN: Refill unless edited.
    actualizar: () => { if (tipo() !== tipoPintado) { opcionesPlantilla(); llenarMensaje(); } else if (!editado) llenarMensaje(); else pintar(); },
    cuerpo: () => { const m = medio(); return m === 'ninguno' ? { medio: m } : { medio: m, texto: txt.value.trim(), plantilla_id: plantilla()?.id ?? null, ...(m === 'correo' ? { para: $('#en-para').value } : {}) }; },
  };
}
