// Catálogo público, sin sesión: usa GET /api/catalogo y, al abrir un producto, GET /api/catalogo/:id.
// EN: Public catalog, no session: uses GET /api/catalogo and, on opening a product, GET /api/catalogo/:id.
import { api } from './api.js';
import { esc, moneda, img, norm, conPausa, vigilarImagenes, marcarImagenesCargadas, dialogo, listaCaracteristicas, icon, formatoTel } from './ui.js';
import { galeria } from './gallery.js';
import { aplicarMarca, infoEmpresa } from './brand.js';

vigilarImagenes();
const DISP = { disponible: ['Disponible', 'ok'], pocas: ['Últimas unidades', 'warn'], agotado: ['Agotado', 'danger'] };
const cajaLista = document.getElementById('list'), contador = document.getElementById('count'), fichas = document.getElementById('chips');
const st = { q: '', cat: '' };
let info = {};

// ── Contacto de la empresa (lo define el administrador en Parámetros: datos de la empresa y redes sociales) ──
// Se muestra en el encabezado (WhatsApp y «Contacto»), en el banner y en el pie de página, que lo reúne todo.
// Un dato vacío simplemente no aparece (tampoco su columna).
const wa = (texto) => info.whatsapp ? `https://wa.me/${info.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(texto)}` : null;
const enlaceTel = t => `tel:${String(t).replace(/[^\d+]/g, '')}`;
function pintarContacto() {
  const nombre = info.nombre || '';
  const enlace = wa(`Hola ${nombre}, quiero consultar por los productos del catálogo.`);
  const lugar = [info.direccion, info.ciudad].filter(Boolean).join(', ');
  const mapa = lugar && `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${nombre}, ${lugar}`)}`;
  const boton = (href, texto, cls = '') => `<a class="btn ${cls}" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${texto}</a>`;

  if (enlace) document.getElementById('wa-slot').innerHTML = `<a class="btn sm primary" href="${esc(enlace)}" target="_blank" rel="noopener noreferrer">${icon('chat')}<span>WhatsApp</span></a>`;
  const fuera = 'target="_blank" rel="noopener noreferrer"';
  // Cada opción de contacto es una tarjeta pequeña y TODA la tarjeta es el enlace.
  // EN: Each contact option is a small card and the WHOLE card is the link.
  const tarjeta = (i, titulo, valor, href, attrs = '') => {
    const dentro = `<span class="pie-ico">${icon(i)}</span><span><small>${titulo}</small><b>${valor}</b></span>`;
    return href ? `<a class="pie-tarjeta" href="${esc(href)}" ${attrs}>${dentro}</a>` : `<div class="pie-tarjeta">${dentro}</div>`;
  };
  const tarjetas = [
    info.whatsapp && tarjeta('chat', 'WhatsApp', esc(formatoTel(info.whatsapp)), enlace, fuera),
    info.telefono && tarjeta('phone', 'Llámanos', esc(formatoTel(info.telefono)), enlaceTel(info.telefono)),
    info.correo && tarjeta('mail', 'Correo', esc(info.correo), `mailto:${info.correo}`),
    lugar && tarjeta('pin', 'Cómo llegar', esc(lugar), mapa, fuera),
  // El horario no es una acción: va como texto junto a la marca.
  // EN: Opening hours are not an action: shown as text next to the brand.
  ].filter(Boolean);
  // Las redes que eligió el administrador (máx. tres), ya validadas; sin enlace propio, la página de la red.
  // EN: Networks chosen by the admin (three max), already validated; no own link, the network's home page.
  const redes = (info.redes || []).slice(0, 3).filter(r => r.url?.startsWith('https://'))
    .map(r => `<a class="pie-red" href="${esc(r.url)}" ${fuera} aria-label="${esc(r.nombre)} de ${esc(nombre)}" title="${esc(r.nombre)}">${icon(r.red)}</a>`);

  // Banner: lo más importante a la vista apenas se abre el catálogo.
  // EN: Banner: the key info in view as soon as the catalog opens.
  const hayContacto = tarjetas.length > 0;
  document.getElementById('hero-contacto').innerHTML = [
    enlace && boton(enlace, `${icon('chat')}<span>Escríbenos por WhatsApp</span>`, 'primary'),
    hayContacto && `<a class="btn" href="#pie">${icon('pin')}<span>Dónde estamos</span></a>`,
    info.horario && `<span class="hero-horario">${icon('clock')}${esc(info.horario)}</span>`,
  ].filter(Boolean).join('');
  if (hayContacto) document.getElementById('ir-contacto').hidden = false;

  // Pie a todo el ancho: marca y redes a la izquierda; tarjetas de contacto en fila a la derecha.
  // EN: Full-width footer: brand and networks on the left; contact cards in a row on the right.
  document.getElementById('pie').innerHTML = `<div class="pie-in">
      <div class="pie-marca"><div class="pie-nombre"><img src="${esc(info.logo || '/api/catalogo/logo')}" alt=""><strong>${esc(nombre)}</strong></div>
        <p>Pregúntanos por disponibilidad, precios por cantidad o pedidos especiales.</p>
        ${info.horario ? `<p class="pie-horario">${icon('clock')}<span>${esc(info.horario)}</span></p>` : ''}
        ${redes.length ? `<div class="pie-redes">${redes.join('')}</div>` : ''}</div>
      ${hayContacto ? `<div class="pie-tarjetas">${tarjetas.join('')}</div>` : ''}
    </div>
    <div class="pie-base"><p>© ${new Date().getFullYear()}${nombre ? ` ${esc(nombre)}` : ''} · La disponibilidad puede cambiar durante el día.</p></div>`;
}
const infoLista = (async () => {
  aplicarMarca('Catálogo');   // nombre y logo en el encabezado y la pestaña
  info = await infoEmpresa();   // si falla llega vacío: el catálogo funciona sin estos datos
  pintarContacto();
  // Presentación bajo el título: la escribe el administrador en Parámetros (ninguna categoría queda escrita en el código)
  const pres = document.getElementById('hero-presentacion');
  pres.textContent = info.presentacion || ''; pres.hidden = !info.presentacion;
})();

// Detalle: foto grande, galería, descripción y consulta por WhatsApp. La foto grande solo se descarga al abrirlo.
async function detalle(id) {
  let p;
  try { p = await api(`/catalogo/${id}`); } catch (e) { return alert(e.message); }
  const [t, c] = DISP[p.disponibilidad] || ['', ''];
  const enlace = wa(`Hola, quiero consultar por: ${p.nombre} (${moneda(p.precio_venta)}).`);
  const d = dialogo(`<article class="detalle">
      <div class="detalle-galeria"></div>
      <div class="detalle-info">
        <span class="muted">${esc(p.categoria || '')}</span>
        <h2>${esc(p.nombre)}</h2>${p.alias ? `<span class="muted">Ref.: ${esc(p.alias)}</span>` : ''}
        <div class="row"><span class="price">${moneda(p.precio_venta)}</span><span class="badge ${c}">${esc(t)}</span></div>
        ${p.descripcion ? `<p class="detalle-desc">${esc(p.descripcion)}</p>` : '<p class="muted">Pregúntanos por más detalles de este producto.</p>'}
        ${listaCaracteristicas(p.caracteristicas)}
      </div></article>
    <div class="dlg-actions">${enlace ? `<a class="btn primary" href="${esc(enlace)}" target="_blank" rel="noopener">Preguntar por WhatsApp</a>` : ''}
      <button class="btn" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide' });
  galeria(d.querySelector('.detalle-galeria'), p.fotos, { alt: p.nombre, respaldo: p.imagen_url });
  d.querySelector('[data-cerrar]').onclick = () => d.close();
}

(async () => {
  let productos, categorias;
  try { [productos, categorias] = await Promise.all([api('/catalogo'), api('/catalogo/categorias').catch(() => [])]); }
  catch (e) { cajaLista.innerHTML = `<div class="card empty" style="grid-column:1/-1"><h2>No pudimos cargar el catálogo</h2><p>${esc(e.message)}</p></div>`; return; }

  // Filtros desde las categorías activas (también las nuevas, aún sin productos); respaldo: las de los productos
  const cats = categorias.length ? categorias.map(c => c.nombre) : [...new Set(productos.map(p => p.categoria).filter(Boolean))].sort();
  // La descripción para buscadores y el ejemplo del buscador se arman con las categorías activas
  if (cats.length) {
    await infoLista;
    const lista = new Intl.ListFormat('es', { type: 'conjunction' }).format(cats);
    document.querySelector('meta[name="description"]').content = `${lista} disponibles${info.nombre ? ` en ${info.nombre}` : ''}.`;
    // ejemplo del buscador: las tres categorías con más productos
    const masVendidas = categorias.length ? [...categorias].sort((a, b) => b.productos - a.productos).map(c => c.nombre) : cats;
    document.getElementById('q').placeholder = `Buscar ${masVendidas.slice(0, 3).map(c => c.toLowerCase()).join(', ')}…`;
  }
  // 5B.13: el ejemplo del buscador sigue a la categoría elegida («Buscar en» y el nombre de la categoría); con «Todo» vuelve el general
  const ejemploGeneral = document.getElementById('q').placeholder;
  const ponerEjemplo = () => { document.getElementById('q').placeholder = st.cat ? `Buscar en ${st.cat}…` : ejemploGeneral; };
  fichas.innerHTML = ['', ...cats].map(c => `<button class="chip" type="button" data-c="${esc(c)}" aria-pressed="${c === ''}">${esc(c || 'Todo')}</button>`).join('');

  // Categoría sin productos todavía: se presenta y se invita a preguntar, en vez de un «sin resultados» seco
  const vacio = () => {
    const c = !st.q && categorias.find(x => x.nombre === st.cat);
    if (c && !c.productos) {
      const enlace = wa(`Hola, quiero consultar por productos de ${c.nombre}.`);
      return `<div class="card empty cat-pronto" style="grid-column:1/-1">${c.imagen_url ? img(c.imagen_url, c.nombre) : ''}<h2>${esc(c.nombre)}</h2>
        <p>${esc(c.descripcion || '')} Muy pronto los verás aquí; mientras tanto, pregúntanos qué tenemos disponible.</p>${enlace ? `<a class="btn primary" href="${esc(enlace)}" target="_blank" rel="noopener">Preguntar por WhatsApp</a>` : ''}</div>`;
    }
    return '<div class="card empty" style="grid-column:1/-1"><h2>Sin resultados</h2><p>Prueba con otra búsqueda o categoría.</p></div>';
  };
  function repintar() {
    const q = norm(st.q);
    const filas = productos.filter(p => (!st.cat || p.categoria === st.cat) && (!q || norm(p.nombre + ' ' + (p.alias || '') + ' ' + (p.categoria || '')).includes(q)));
    contador.textContent = `${filas.length} productos`;
    // Toda la tarjeta abre el detalle: foto real si la tiene; si no, la de su categoría.
    // EN: The whole card opens the detail: real photo if any; otherwise its category's.
    cajaLista.innerHTML = filas.map(p => { const [t, c] = DISP[p.disponibilidad] || ['', '']; return `<article class="card pcard">
      <button class="pcard-abrir" type="button" data-detalle="${p.id}" aria-label="Ver detalle de ${esc(p.nombre)}">
      ${img(p.foto_mini || p.imagen_url, p.nombre)}<div class="body"><span class="muted" style="font-size:.8rem">${esc(p.categoria || '')}</span><h3>${esc(p.nombre)}</h3>
      <div class="row"><span class="price">${moneda(p.precio_venta)}</span><span class="badge ${c}">${esc(t)}</span></div></div></button></article>`; }).join('')
      || vacio();
    marcarImagenesCargadas(cajaLista);
  }
  cajaLista.addEventListener('click', e => { const b = e.target.closest('[data-detalle]'); if (b) detalle(b.dataset.detalle); });
  document.getElementById('q').addEventListener('input', conPausa(e => { st.q = e.target.value; repintar(); }));
  fichas.addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    st.cat = b.dataset.c; fichas.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === b))); ponerEjemplo(); repintar();
  });
  repintar();
})();
