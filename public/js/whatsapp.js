// Escribir a un proveedor por WhatsApp con una plantilla. Se elige la plantilla, el mensaje aparece lleno con los datos
// del proveedor (y del producto, si se escribe desde el Inventario), se puede ajustar solo para ese envío y «Abrir
// WhatsApp» abre el chat con el mensaje listo: la persona lo envía desde su WhatsApp. Cada mensaje abierto queda en la
// auditoría y en el historial de contacto del proveedor (POST /plantillas/envio).
import { api } from './api.js';
import { esc, dialogo, formatoTel, urlWhatsapp, mostrarAviso } from './ui.js';

// { variables, usos, plantillas, ... } mientras dure la página.
// EN: { variables, usos, plantillas, ... } for the page's lifetime.
let cache = null;
export const olvidarPlantillas = () => { cache = null; };
const cargarPlantillas = async () => (cache ??= await api('/plantillas'));
let empresa = null;
const nombreEmpresa = async () => (empresa ??= (await api('/catalogo/info').catch(() => ({}))).nombre || 'nuestra empresa');

// *negrita*, _cursiva_ y ~tachado~ como los muestra WhatsApp; el texto se escapa primero.
// EN: *bold*, _italic_ and ~strike~ as WhatsApp shows them; text is escaped first.
export const formatoWhatsapp = t => esc(t)
  .replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>').replace(/(^|[^\w])_([^_\n]+)_(?=[^\w]|$)/g, '$1<em>$2</em>').replace(/~([^~\n]+)~/g, '<s>$1</s>')
  .replace(/\n/g, '<br>');
// Reemplaza {dato} por su valor; un dato sin valor se deja tal cual (se ve y se puede corregir).
// EN: Replaces {dato} with its value; missing ones stay as is (visible and fixable).
export const llenar = (texto, datos) => texto.replace(/\{(\w+)\}/g, (m, k) => (datos[k] != null && datos[k] !== '' ? datos[k] : m));
export const usaProducto = (texto, variables) => variables.filter(v => v.producto).some(v => texto.includes(`{${v.clave}}`));
export const usaPedido = (texto, variables) => variables.filter(v => v.pedido).some(v => texto.includes(`{${v.clave}}`));
export const fechaHoy = () => new Date().toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
const primerNombre = s => String(s || '').trim().split(/\s+/)[0] || '';

// proveedor: { id, nombre, whatsapp, activo }; producto (opcional): { id, nombre, articulo }.
// EN: proveedor: { id, nombre, whatsapp, activo }; producto (optional): { id, nombre, articulo }.
export async function escribirWhatsapp({ proveedor, producto = null, usuario }) {
  let datosBase, personas;
  try {
    [datosBase, personas] = await Promise.all([cargarPlantillas(), api(`/proveedores/${proveedor.id}/contactos`).catch(() => [])]);
  } catch (ex) { mostrarAviso(ex.message, 'error'); return; }
  const { variables, plantillas, max_envio: maximo } = datosBase;
  const quien = personas.find(h => h.tipo === 'contacto' && h.vigente) || personas.find(h => h.tipo === 'titular' && h.vigente);
  const datos = {
    proveedor: proveedor.nombre, contacto: primerNombre(quien?.nombre) || proveedor.nombre, empresa: await nombreEmpresa(),
    mi_nombre: usuario?.nombreCorto || usuario?.nombre || '', fecha: fechaHoy(),
    producto: producto?.nombre || '', articulo: producto?.articulo || producto?.nombre || '',
  };
  // Sin producto no se ofrecen las plantillas que lo necesitan (quedaría «{producto}» sin llenar); las de un pedido se
  // usan al enviarlo desde Órdenes de compra.
  // EN: Without a product, templates needing one are hidden; order templates are used from Purchase orders.
  const usables = plantillas.filter(p => (producto || !usaProducto(p.texto, variables)) && !usaPedido(p.texto, variables));
  const inicial = (producto && usables.find(p => p.uso === 'disponibilidad')) || usables.find(p => p.uso === 'saludo') || usables[0];
  const d = dialogo(`<h2>Escribir a ${esc(proveedor.nombre)}</h2>
    <p class="muted" style="margin:.2rem 0 .8rem">WhatsApp ${esc(formatoTel(proveedor.whatsapp))}${producto ? ` · sobre <strong>${esc(producto.nombre)}</strong>` : ''}</p>
    ${proveedor.activo === false ? '<p class="notice warn" style="margin-bottom:.8rem">Este proveedor está <strong>inactivo</strong>: no se le pueden hacer pedidos. Puedes escribirle igual.</p>' : ''}
    <div class="form-grid wa-escribir" data-sin-aviso>
      <div class="field"><label for="wa-pla">Plantilla</label><select class="input" id="wa-pla">
        ${usables.map(p => `<option value="${p.id}" ${p === inicial ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}
        <option value="">Sin plantilla (escribir libre)</option></select></div>
      <div class="field"><label for="wa-txt">Mensaje</label><textarea class="input" id="wa-txt" rows="7" maxlength="${maximo}"></textarea>
        <small class="hint" id="wa-cuenta"></small><small class="hint">Lo que cambies aquí es solo para este mensaje: la plantilla no cambia.</small></div>
      <div class="wa-previa" aria-label="Así se verá en WhatsApp"><span class="wa-previa-tit">Así se verá</span><div class="wa-burbuja" id="wa-previa"></div></div>
    </div>
    <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button>
      <a class="btn primary" id="wa-abrir" target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a></div>`, { clase: 'wide' });
  const $ = s => d.querySelector(s), txt = $('#wa-txt'), sel = $('#wa-pla'), abrir = $('#wa-abrir');
  const plantilla = () => plantillas.find(p => p.id === Number(sel.value)) || null;
  const pintar = () => {
    const t = txt.value;
    $('#wa-previa').innerHTML = t.trim() ? formatoWhatsapp(t) : '<span class="muted">Escribe el mensaje…</span>';
    $('#wa-cuenta').textContent = `${t.length.toLocaleString('es-CO')} de ${maximo.toLocaleString('es-CO')} caracteres`;
    abrir.href = urlWhatsapp(proveedor.whatsapp, t.trim());
    abrir.classList.toggle('disabled', !t.trim()); abrir.setAttribute('aria-disabled', String(!t.trim()));
  };
  const poner = () => { const p = plantilla(); txt.value = p ? llenar(p.texto, datos) : `Hola ${datos.contacto}, `; pintar(); };
  sel.addEventListener('change', poner);
  txt.addEventListener('input', pintar);
  $('[data-cancel]').onclick = () => d.close(true);
  abrir.addEventListener('click', e => {
    const texto = txt.value.trim();
    if (!texto) { e.preventDefault(); txt.focus(); return; }
    // el enlace abre WhatsApp por sí solo; el registro va aparte y, si falla, no lo impide
    // D.registro deja esperar el registro (la ficha del proveedor recarga su historial de contacto al cerrar)
    d.registro = api('/plantillas/envio', { method: 'POST', body: { proveedor_id: proveedor.id, plantilla_id: plantilla()?.id ?? null, producto_id: producto?.id ?? null, texto } })
      .catch(ex => mostrarAviso(`El mensaje se abrió, pero no quedó registrado: ${ex.message}`, 'error'));
    setTimeout(() => d.close(true), 0);
  });
  poner();
  txt.focus();
  return d;
}
