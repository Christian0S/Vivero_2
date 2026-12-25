// Estado de un pedido visto por el proveedor (qué le falta hacer o en qué quedó) y el historial de la negociación de
// la cotización, que ven los dos lados. Lo usan «Mis pedidos», su Inicio y Órdenes de compra.
// EN: An order's state as the supplier sees it, and the quotation negotiation history both sides see.
import { esc, moneda, fechaHora, icon } from './ui.js';
import { verArchivo } from './documents.js';

// Nombre del PDF de la cotización (el mismo que da el servidor): «COT» en lugar del prefijo; desde la ronda 2, «-R2».
// EN: Quote PDF file name, as the server names it.
export const nombreCotizacion = (codigo, ronda) => `COT${codigo.slice(codigo.indexOf('-'))}${ronda > 1 ? `-R${ronda}` : ''}.pdf`;

// Los enlaces con data-visor abren el PDF o la imagen dentro de la app, como los documentos de usuarios.
// EN: Links with data-visor open the PDF or image in the in-app viewer.
export function conectarVisor(d) {
  d.addEventListener('click', e => {
    const a = e.target.closest('a[data-visor]'); if (!a) return;
    e.preventDefault();
    verArchivo({ titulo: a.dataset.visor, subtitulo: a.dataset.sub || '', url: a.getAttribute('href'), nombre: a.dataset.nombre || '' });
  });
}

export function estadoProveedor(o) {
  const [t, c] = o.estado === 'cotizacion' ? (o.respondido_en ? ['Cotización respondida', 'ok'] : o.rechazado_en ? ['No cotizada', 'danger']
    : o.ronda > 1 ? ['Por responder: piden cambios', 'warn'] : ['Por responder', 'warn'])
    : o.estado === 'pedido' ? (o.confirmado_en ? (o.faltantes ? ['Confirmado con faltantes', 'warn'] : ['Confirmado', 'ok']) : ['Por confirmar', 'warn'])
      : o.estado === 'recibida_parcial' ? ['Recibido en parte', 'info'] : o.estado === 'recibida' ? ['Recibido', 'ok'] : ['Anulado', 'danger'];
  return `<span class="badge ${c}">${esc(t)}</span>${o.tipo === 'urgente' && o.estado !== 'anulada' ? ' <span class="badge warn">Urgente</span>' : ''}`;
}

const MEDIO = { app: 'en el sistema', whatsapp: 'por WhatsApp', correo: 'por correo', llamada: 'por llamada', presencial: 'en persona' };
const fechaLarga = f => new Date(`${f}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });

// Historial de la negociación, del más viejo al más nuevo. base: '/api/ordenes' o '/api/mis-pedidos'.
// paraProveedor: habla de «tú» y no nombra a la gente de la empresa.
// EN: Negotiation history, oldest first; base is the API prefix for the PDFs.
// La última respuesta vigente de la cotización, para el botón «Ver cotización». | EN: Current answer, for its PDF button.
export function cotizacionVigente(o) {
  if (!o.respondido_en) return null;
  return [...(o.negociacion || [])].reverse().find(n => n.tipo === 'respuesta' && n.ronda === o.ronda) || null;
}

export function historialHtml(o, { base, proveedor = '', paraProveedor = false }) {
  const pasos = o.negociacion || [];
  if (!pasos.length) return '';
  const quien = paraProveedor ? 'Tú' : esc(proveedor);
  const linea = n => {
    const cuando = esc(fechaHora(n.creado_en)), por = n.creado_por ? ` (${esc(n.creado_por)})` : '';
    if (n.tipo === 'cambios') return `${icon('edit')}<span><strong>Ronda ${n.ronda}.</strong> ${paraProveedor ? 'La empresa te pidió cambios' : `Se pidieron cambios${por}`} el ${cuando}: ${esc(n.nota)}</span>`;
    if (n.tipo === 'rechazo') return `${icon('cerrar')}<span><strong>Ronda ${n.ronda}.</strong> ${quien} ${paraProveedor ? 'dijiste' : 'dijo'} que no ${paraProveedor ? 'puedes' : 'puede'} cotizar el ${cuando}${paraProveedor ? '' : por}: ${esc(n.nota)}</span>`;
    const registro = n.origen === 'empresa' ? (paraProveedor ? ` · la empresa la registró (llegó ${MEDIO[n.medio]})` : ` · llegó ${MEDIO[n.medio]}, la registró${por}`) : paraProveedor ? por : ` ${MEDIO.app}${por}`;
    const no = n.lineas.filter(l => !l.cantidad).length, mas = n.lineas.filter(l => l.cantidad > l.pedida).length;
    return `${icon('chat')}<span><strong>Ronda ${n.ronda}.</strong> ${quien} ${paraProveedor ? 'cotizaste' : 'cotizó'} ${moneda(n.total)} el ${cuando}${registro}.
      Entrega posible: ${esc(fechaLarga(n.fecha_entrega))}.${no ? ` ${no} no disponible${no === 1 ? '' : 's'}.` : ''}${mas ? ` Ofrece más de lo pedido en ${mas}.` : ''}${n.nota ? ` Nota: ${esc(n.nota)}` : ''}
      <a href="${base}/${o.id}/cotizacion/${n.id}/pdf" data-visor="Cotización del proveedor" data-sub="${esc(o.codigo)} · ronda ${n.ronda}" data-nombre="${esc(nombreCotizacion(o.codigo, n.ronda))}">Ver la cotización (PDF)</a>${n.archivo ? ` · <a href="/api/archivos/${esc(n.archivo.id)}" data-visor="Archivo que mandó el proveedor" data-sub="${esc(o.codigo)} · ronda ${n.ronda}">Archivo que mandó</a>` : ''}</span>`;
  };
  return `<details class="pedido-historial" ${o.estado === 'cotizacion' ? 'open' : ''}><summary>Negociación de la cotización (${pasos.length} ${pasos.length === 1 ? 'paso' : 'pasos'})</summary>
    <ol class="pedido-pasos">${pasos.map(n => `<li class="pedido-enviado">${linea(n)}</li>`).join('')}</ol></details>`;
}
