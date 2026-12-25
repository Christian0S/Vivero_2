import { api } from '../api.js';
import { estadoProveedor } from '../order-status.js';
import { esc, moneda, icon, img, estrellas, fechaCorta, ESTADOS } from '../ui.js';
export const titulo = 'Inicio';

const saludo = () => { const h = new Date().getHours(); return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'; };
const fecha = (s => s[0].toUpperCase() + s.slice(1))(new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' }));
const indicador = (ico, valor, label, cls = '', href = '') =>
  `<${href ? `a href="${href}" style="text-decoration:none;color:inherit"` : 'div'} class="card kpi ${cls}"><span class="ico">${icon(ico)}</span><div><b>${valor}</b><span class="l">${esc(label)}</span></div></${href ? 'a' : 'div'}>`;

function pipeline(rows) {
  const max = Math.max(1, ...rows.map(r => r.n));
  const orden = Object.keys(ESTADOS);
  const ordenadas = [...rows].sort((a, b) => orden.indexOf(a.estado) - orden.indexOf(b.estado));
  if (!ordenadas.length) return '<p class="muted" style="padding:0 1.25rem 1.25rem">Aún no hay órdenes.</p>';
  return `<div class="pipeline">${ordenadas.map(r => `<div class="row"><span>${esc(ESTADOS[r.estado]?.[0] || r.estado)}</span>
    <div class="bar"><i style="width:${(r.n / max) * 100}%"></i></div><b>${r.n}</b></div>`).join('')}</div>`;
}

export async function mostrar(root, { usuario, vivo }) {
  const d = await api('/dashboard');
  if (!vivo()) return;
  const nombre = usuario.primerNombre;
  const encabezado = `<div class="page-head"><div><h1>${saludo()}${nombre ? ', ' + esc(nombre) : ''}</h1><p>${fecha}</p></div></div>`;

  if (d.externo) {
    if (!d.proveedor) { root.innerHTML = encabezado + '<div class="card empty"><h2>Tu cuenta aún no está vinculada a un proveedor</h2><p>Pide al gerente que la asocie para ver tus pedidos.</p></div>'; return; }
    const k = d.kpis;
    if (!k) { root.innerHTML = encabezado + `<div class="notice">Portal de <b>${esc(d.proveedor)}</b></div>`; return; }
    root.innerHTML = encabezado + `<div class="notice">Portal de <b>${esc(d.proveedor)}</b></div>
      <div class="grid kpis">${indicador('file', k.porResponder, 'Cotizaciones por responder', k.porResponder ? 'alert' : '', '#/pedidos')}
        ${indicador('alert', k.porConfirmar, 'Pedidos por confirmar', k.porConfirmar ? 'alert' : '', '#/pedidos')}
        ${indicador('cart', k.enCurso, 'En curso', '', '#/pedidos')}${indicador('box', k.recibidos, 'Recibidos')}</div>
      <section class="card" style="margin-top:1rem"><div class="card-head"><h2>Lo último que te pidieron</h2><a href="#/pedidos">Ver todos</a></div>
        <div class="list">${d.recientes.map(o => `<a class="item" href="#/pedidos?id=${o.id}" style="text-decoration:none;color:inherit"><div class="grow">
          <strong class="pedido-codigo">${esc(o.codigo)}</strong><small class="muted">${o.productos} producto${o.productos === 1 ? '' : 's'}${o.fecha_entrega ? ` · entrega ${esc(fechaCorta(o.fecha_entrega))}` : ''}</small></div>
          ${estadoProveedor(o)}</a>`).join('') || '<p class="empty">Aún no te han enviado pedidos.</p>'}</div></section>`;
    return;
  }

  const k = d.kpis;
  root.innerHTML = encabezado + `
    <section class="hero">${img('/api/catalogo/imagen/banner', '', '')}<div class="txt"><h2 style="font-size:1.35rem">Resumen de hoy</h2>
      <p>${k.bajoStock ? `${k.bajoStock} productos tienen pocas unidades (en su mínimo o por debajo).` : 'Todo el inventario está por encima del mínimo.'}</p></div></section>
    <div class="grid kpis">
      ${indicador('box', k.productos, 'Productos en inventario', '', '#/inventario')}
      ${indicador('alert', k.bajoStock, 'Con pocas unidades', k.bajoStock ? 'alert' : '', '#/inventario?bajo=1')}
      ${indicador('truck', k.proveedores, 'Proveedores activos', '', usuario.permisos.includes('proveedores.ver') ? '#/proveedores' : '')}
      ${indicador('cart', k.ordenesAbiertas, 'Órdenes en curso')}
    </div>
    <div class="grid two">
      <section class="card"><div class="card-head"><h2>Órdenes por estado</h2></div>${pipeline(d.ordenesPorEstado)}</section>
      ${d.topProveedores ? `<section class="card"><div class="card-head"><h2>Mejores proveedores</h2><a href="#/proveedores">Ver todos</a></div><div class="list">${d.topProveedores.map(p =>
        `<div class="item"><span class="avatar">${esc(p.nombre.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase())}</span><div class="grow"><strong>${esc(p.nombre)}</strong><small class="muted">${esc(p.categoria || '')}</small></div>${estrellas(p.promedio, p.n)}</div>`).join('') || '<p class="empty">Sin calificaciones todavía.</p>'}</div></section>` : ''}
    </div>
    <section class="card" style="margin-top:1rem"><div class="card-head"><h2>Productos por reponer</h2><a href="#/inventario?bajo=1">Ver todos</a></div>
      <div class="table-wrap"><table><thead><tr><th>Producto</th><th>Proveedor habitual</th><th class="num">Disponibles</th><th class="num">Mínimo</th></tr></thead><tbody>${d.bajoStock.map(p =>
        `<tr><td><div class="prod">${img(p.foto_mini_url || p.imagen_url, '')}<strong>${esc(p.nombre)}</strong></div></td><td>${esc(p.proveedor || '—')}</td>
        <td class="num"><span class="badge warn">${p.stock.toLocaleString('es-CO')} und.</span></td><td class="num">${p.stock_minimo.toLocaleString('es-CO')} und.</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Nada por reponer.</td></tr>'}</tbody></table></div></section>`;
}
