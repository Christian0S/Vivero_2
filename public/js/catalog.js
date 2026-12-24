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

// Sin conexión con el servidor: un aviso arriba, hasta que vuelva (también si el equipo pierde la red).
// EN: No connection to the server: a notice on top until it comes back (also when the device goes offline).
const SIN_CONEXION = 'No pudimos conectar. Revisa tu conexión e inténtalo de nuevo.';
function avisoConexion(texto) {
  let a = document.getElementById('sin-conexion');
  if (!a) { a = document.createElement('div'); a.id = 'sin-conexion'; a.className = 'aviso-conexion'; a.setAttribute('role', 'alert'); document.body.prepend(a); }
  a.textContent = texto || ''; a.hidden = !texto;
}
window.addEventListener('offline', () => avisoConexion(SIN_CONEXION));
window.addEventListener('online', () => avisoConexion(''));
// «maceta» y «matera» son lo mismo para el buscador (también en plural).
// EN: «maceta» and «matera» are the same for the search (plural too).
const buscable = t => norm(t).replace(/macet(a|as)\b/g, 'mater$1');
// En el celular las tarjetas se muestran por partes («Ver más»); en pantallas grandes, todas.
// EN: On phones cards are shown in parts («Ver más»); on large screens, all of them.
const POR_PARTE = typeof matchMedia === 'function' && matchMedia('(max-width: 720px)').matches ? 12 : Infinity;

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
  // Las redes que eligió el administrador (máx. tres), ya validadas; una red sin enlace propio no se muestra.
  // EN: Networks chosen by the admin (three max), already validated; a network without its own link is hidden.
  const redes = (info.redes || []).slice(0, 3).filter(r => r.url?.startsWith('https://'))
    .map(r => `<a class="pie-red" href="${esc(r.url)}" ${fuera} aria-label="${esc(r.nombre)} de ${esc(nombre)}" title="${esc(r.nombre)}">${icon(r.red)}</a>`);

  // Banner: lo más importante a la vista apenas se abre el catálogo.
  // EN: Banner: the key info in view as soon as the catalog opens.
  const hayContacto = tarjetas.length > 0;
  document.getElementById('hero-contacto').innerHTML = [
    enlace && boton(enlace, `${icon('chat')}<span>Escríbenos por WhatsApp</span>`, 'primary'),
    // Con dirección abre el mapa (como «Cómo llegar»); sin ella, baja al contacto.
    // EN: With an address it opens the map (like «Cómo llegar»); without one, it scrolls to the contact.
    hayContacto && (mapa ? `<a class="btn" href="${esc(mapa)}" ${fuera}>${icon('pin')}<span>Dónde estamos</span></a>` : `<a class="btn" href="#pie">${icon('pin')}<span>Contacto</span></a>`),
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
  // nombre y logo en el encabezado y la pestaña | EN: name and logo in the header and the tab
  aplicarMarca('Catálogo');
  // si falla llega vacío: el catálogo funciona sin estos datos
  // EN: empty on failure: the catalog works without this data
  info = await infoEmpresa();
  pintarContacto();
  // Presentación bajo el título: la escribe el administrador en Parámetros (ninguna categoría queda escrita en el
  // código)
  // EN: Intro under the title: written by the administrator in Parámetros (no category hard-coded)
  const pres = document.getElementById('hero-presentacion');
  pres.textContent = info.presentacion || ''; pres.hidden = !info.presentacion;
})();

// Detalle: foto grande, galería, descripción y consulta por WhatsApp. La foto grande solo se descarga al abrirlo.
// EN: Detail: large photo, gallery, description and WhatsApp inquiry. The large photo downloads only when opened.
async function detalle(id) {
  let p;
  try { p = await api(`/catalogo/${id}`); avisoConexion(''); } catch (e) { return avisoConexion(e.status === 0 ? SIN_CONEXION : e.message); }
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
  catch (e) {
    if (e.status === 0) avisoConexion(SIN_CONEXION);
    cajaLista.innerHTML = `<div class="card empty" style="grid-column:1/-1"><h2>No pudimos cargar el catálogo</h2><p>${esc(e.status === 0 ? SIN_CONEXION : e.message)}</p></div>`; return;
  }

  // Filtros desde las categorías activas (también las nuevas, aún sin productos); respaldo: las de los productos
  // EN: Filters from active categories (new ones too, even without products); fallback: those of the products
  const cats = categorias.length ? categorias.map(c => c.nombre) : [...new Set(productos.map(p => p.categoria).filter(Boolean))].sort();
  // La descripción para buscadores y el ejemplo del buscador se arman con las categorías activas
  // EN: The search-engine description and the search example are built from active categories
  if (cats.length) {
    await infoLista;
    const lista = new Intl.ListFormat('es', { type: 'conjunction' }).format(cats);
    document.querySelector('meta[name="description"]').content = `${lista} disponibles${info.nombre ? ` en ${info.nombre}` : ''}.`;
    // ejemplo del buscador: las tres categorías con más productos
    // EN: search example: the three categories with most products
    const masVendidas = categorias.length ? [...categorias].sort((a, b) => b.productos - a.productos).map(c => c.nombre) : cats;
    document.getElementById('q').placeholder = `Buscar ${masVendidas.slice(0, 3).map(c => c.toLowerCase()).join(', ')}…`;
  }
  // El ejemplo del buscador sigue a la categoría elegida («Buscar en» y el nombre de la categoría); con «Todo» vuelve
  // el general
  // EN: The search example follows the chosen category; with «Todo» the general one returns
  const ejemploGeneral = document.getElementById('q').placeholder;
  const ponerEjemplo = () => { document.getElementById('q').placeholder = st.cat ? `Buscar en ${st.cat}…` : ejemploGeneral; };
  fichas.innerHTML = ['', ...cats].map(c => `<button class="chip" type="button" data-c="${esc(c)}" aria-pressed="${c === ''}">${esc(c || 'Todo')}</button>`).join('');

  // Categoría sin productos todavía: se presenta y se invita a preguntar, en vez de un «sin resultados» seco
  // EN: Category without products yet: it is presented with an invitation to ask, instead of a bare «no results»
  const vacio = () => {
    const c = !st.q && categorias.find(x => x.nombre === st.cat);
    if (c && !c.productos) {
      const enlace = wa(`Hola, quiero consultar por productos de ${c.nombre}.`);
      return `<div class="card empty cat-pronto" style="grid-column:1/-1">${c.imagen_url ? img(c.imagen_url, c.nombre) : ''}<h2>${esc(c.nombre)}</h2>
        <p>${esc(c.descripcion || '')} Muy pronto los verás aquí; mientras tanto, pregúntanos qué tenemos disponible.</p>${enlace ? `<a class="btn primary" href="${esc(enlace)}" target="_blank" rel="noopener">Preguntar por WhatsApp</a>` : ''}</div>`;
    }
    return '<div class="card empty" style="grid-column:1/-1"><h2>Sin resultados</h2><p>Prueba con otra búsqueda o categoría.</p></div>';
  };
  let mostrados = POR_PARTE;
  function repintar() {
    const q = buscable(st.q);
    const todas = productos.filter(p => (!st.cat || p.categoria === st.cat) && (!q || buscable(p.nombre + ' ' + (p.alias || '') + ' ' + (p.categoria || '')).includes(q)));
    const filas = todas.slice(0, mostrados), faltan = todas.length - filas.length;
    contador.textContent = `${todas.length} ${todas.length === 1 ? 'producto' : 'productos'}`;
    // Toda la tarjeta abre el detalle: foto real si la tiene; si no, la de su categoría.
    // EN: The whole card opens the detail: real photo if any; otherwise its category's.
    cajaLista.innerHTML = filas.map(p => { const [t, c] = DISP[p.disponibilidad] || ['', '']; return `<article class="card pcard">
      <button class="pcard-abrir" type="button" data-detalle="${p.id}" aria-label="Ver detalle de ${esc(p.nombre)}">
      ${img(p.foto_mini || p.imagen_url, p.nombre)}<div class="body"><span class="muted" style="font-size:.8rem">${esc(p.categoria || '')}</span><h3>${esc(p.nombre)}</h3>
      <div class="row"><span class="price">${moneda(p.precio_venta)}</span><span class="badge ${c}">${esc(t)}</span></div></div></button></article>`; }).join('')
      || vacio();
    if (faltan > 0) cajaLista.insertAdjacentHTML('beforeend', `<div class="ver-mas"><button class="btn" type="button" data-ver-mas>Ver más productos (${faltan})</button></div>`);
    marcarImagenesCargadas(cajaLista);
  }
  cajaLista.addEventListener('click', e => {
    if (e.target.closest('[data-ver-mas]')) { mostrados += POR_PARTE; return repintar(); }
    const b = e.target.closest('[data-detalle]'); if (b) detalle(b.dataset.detalle);
  });
  // Otra búsqueda o categoría empieza de nuevo por la primera parte. | EN: A new search or category starts over.
  document.getElementById('q').addEventListener('input', conPausa(e => { st.q = e.target.value; mostrados = POR_PARTE; repintar(); }));
  fichas.addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    st.cat = b.dataset.c; mostrados = POR_PARTE; fichas.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === b))); ponerEjemplo(); repintar();
  });
  repintar();
})();
