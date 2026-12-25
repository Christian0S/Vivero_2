// Tabla de una respuesta de cotización: por producto, cuántas puede entregar (o «No disponible») y el precio por
// unidad, con el subtotal y el total. Se puede ofrecer más de lo pedido: queda a la vista y la empresa decide. La usan
// el proveedor al responder (Mis pedidos) y la empresa al registrar una respuesta que llegó por fuera (Órdenes de
// compra).
// lineas: [{ producto_id, nombre, unidad, cantidad, cantidad_cotizada, precio_cotizado, precio_catalogo }]
// EN: Quotation answer table shared by the supplier portal and the company; offering more than asked is allowed.
import { esc, moneda } from './ui.js';
import { campoNumero, leerNumero, ponerNumero } from './numbers.js';

const MAX_CANTIDAD = 100000, MAX_PRECIO = 100000000;
const unidades = (n, u) => `${n.toLocaleString('es-CO')} <span class="muted">${esc(u)}</span>`;

// tercera: true = «puede» (la empresa registra), false = «puedes» (el proveedor). | EN: Wording by who fills it.
export function tablaCotizacion(lineas, { prefijo, tercera = false }) {
  const puede = tercera ? 'Puede entregar' : 'Puedes entregar';
  return `<div class="table-wrap"><table class="pedido-editor-tabla"><thead><tr><th>Producto</th><th class="num">${tercera ? 'Pedimos' : 'Te pedimos'}</th><th>${puede}</th>
      <th>Precio por unidad</th><th class="num">Subtotal</th></tr></thead>
    <tbody>${lineas.map(l => `<tr data-p="${l.producto_id}"><td><strong>${esc(l.nombre)}</strong></td><td class="num">${unidades(l.cantidad, l.unidad)}</td>
      <td><label class="sr-only" for="${prefijo}-can-${l.producto_id}">Cuántas ${tercera ? 'puede' : 'puedes'} entregar de ${esc(l.nombre)}</label>
        <input class="input pd-num" id="${prefijo}-can-${l.producto_id}" data-can maxlength="7">
        <small class="pd-cat" data-mas></small>
        <label class="check" style="display:flex;gap:.3rem;margin-top:.3rem"><input type="checkbox" data-no> No disponible</label></td>
      <td><label class="sr-only" for="${prefijo}-pre-${l.producto_id}">Precio por unidad de ${esc(l.nombre)}</label><input class="input pd-num" id="${prefijo}-pre-${l.producto_id}" data-pre maxlength="12"></td>
      <td class="num nowrap" data-sub></td></tr>`).join('')}</tbody></table></div>
    <p class="pedido-resumen" id="${prefijo}-total" role="status"></p>`;
}

// Conecta la tabla. Devuelve leer(): { error, foco } o { lineas } para enviar. | EN: Wires the table; leer() reads it.
export function conectarCotizacion(d, lineas, { prefijo, alCambiar = () => {} }) {
  const fila = new Map(lineas.map(l => [l.producto_id, {
    cantidad: l.cantidad_cotizada || l.cantidad, precio: l.precio_cotizado ?? l.precio_catalogo ?? null, no: l.cantidad_cotizada === 0 }]));
  const pintar = () => {
    let total = 0;
    d.querySelectorAll('tr[data-p]').forEach(tr => {
      const l = lineas.find(x => x.producto_id === Number(tr.dataset.p)), f = fila.get(l.producto_id);
      tr.querySelector('[data-can]').disabled = f.no; tr.querySelector('[data-pre]').disabled = f.no;
      tr.querySelector('[data-sub]').textContent = f.no ? 'No disponible' : f.cantidad > 0 && f.precio > 0 ? moneda(f.cantidad * f.precio) : '—';
      tr.querySelector('[data-mas]').textContent = !f.no && f.cantidad > l.cantidad ? `${(f.cantidad - l.cantidad).toLocaleString('es-CO')} más de lo pedido` : '';
      if (!f.no && f.cantidad > 0 && f.precio > 0) total += f.cantidad * f.precio;
    });
    d.querySelector(`#${prefijo}-total`).innerHTML = `<strong>Total cotizado: ${moneda(total)}</strong>`;
  };
  d.querySelectorAll('tr[data-p]').forEach(tr => {
    const f = fila.get(Number(tr.dataset.p));
    ponerNumero(campoNumero(tr.querySelector('[data-can]')), f.no ? null : f.cantidad);
    ponerNumero(campoNumero(tr.querySelector('[data-pre]')), f.precio);
    tr.querySelector('[data-no]').checked = f.no;
  });
  d.querySelector('tbody').addEventListener('input', e => {
    const tr = e.target.closest('tr[data-p]'); if (!tr) return;
    const f = fila.get(Number(tr.dataset.p));
    if (e.target.matches('[data-no]')) f.no = e.target.checked;
    else { const n = leerNumero(e.target.value); f[e.target.matches('[data-can]') ? 'cantidad' : 'precio'] = Number.isInteger(n) ? n : null; }
    pintar(); alCambiar();
  });
  pintar();
  return {
    leer: () => {
      const salida = [];
      for (const l of lineas) {
        const f = fila.get(l.producto_id);
        if (f.no) { salida.push({ producto_id: l.producto_id, cantidad: 0 }); continue; }
        if (!(f.cantidad >= 1 && f.cantidad <= MAX_CANTIDAD)) return { error: `En «${l.nombre}» escribe cuántas se pueden entregar o márcalo «No disponible»`, foco: `#${prefijo}-can-${l.producto_id}` };
        if (!(f.precio >= 1 && f.precio <= MAX_PRECIO)) return { error: `Escribe el precio por unidad de «${l.nombre}»`, foco: `#${prefijo}-pre-${l.producto_id}` };
        salida.push({ producto_id: l.producto_id, cantidad: f.cantidad, precio: f.precio });
      }
      return { lineas: salida };
    },
  };
}
