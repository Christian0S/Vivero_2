// Catálogo público: no requiere sesión. Consume GET /api/catalogo y, al abrir un producto, GET /api/catalogo/:id
import { api } from './api.js';
import { esc, money, img, norm, debounce, watchImages, settleImages, dialogo, listaCaracteristicas } from './ui.js';
import { galeria } from './galeria.js';

watchImages();
const DISP = { disponible: ['Disponible', 'ok'], pocas: ['Últimas unidades', 'warn'], agotado: ['Agotado', 'danger'] };
const list = document.getElementById('list'), count = document.getElementById('count'), chips = document.getElementById('chips');
const st = { q: '', cat: '' };
let info = {};

// Créditos de las imágenes genéricas de categoría (Wikimedia Commons). CC BY-SA exige mostrarlos; las CC0 se acreditan por cortesía.
const CREDITOS_CATEGORIA = [
  ['Plantas', 'Jothisettu', 'CC0', 'https://commons.wikimedia.org/wiki/File:Flower_nursery_or_garden,_located_in_a_hilly_area,_with_many_potted_plants_arranged_on_tiered_shelves.jpg'],
  ['Materas', 'Annie Spratt', 'CC0', 'https://commons.wikimedia.org/wiki/File:Terracotta_Pots_(Unsplash).jpg'],
  ['Abonos', 'Neslihan Gunaydin', 'CC0', 'https://commons.wikimedia.org/wiki/File:Trowel.jpg'],
  ['Canastas', 'Kolforn', 'CC BY-SA 4.0', 'https://commons.wikimedia.org/wiki/File:-2022-06-23_Hanging_basket,_Trimingham,_Norfolk_(2).JPG'],
  ['Artesanías', 'Raúl Joya', 'CC BY-SA 3.0', 'https://commons.wikimedia.org/wiki/File:R%C3%A1quira_boyac%C3%A1_f%C3%A1brica_de_artesan%C3%ADas_materas_etc..._tradicional_de_la_regi%C3%B3n_-_panoramio_(3).jpg'],
];
const creditosHtml = () => `<p class="creditos">Imágenes de categoría (Wikimedia Commons): ${CREDITOS_CATEGORIA
  .map(([cat, autor, lic, url]) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(cat)}: ${esc(autor)}, ${esc(lic)}</a>`).join(' · ')}</p>`;

// Datos del vivero (los define el administrador en Parámetros): botón de WhatsApp y pie de página
const wa = (texto) => info.whatsapp ? `https://wa.me/${info.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(texto)}` : null;
(async () => {
  try {
    info = await api('/catalogo/info');
    const nombre = info.nombre || 'Vivero Las Magnolias';
    const enlace = wa(`Hola ${nombre}, quiero consultar por los productos del catálogo.`);
    if (enlace) document.getElementById('wa-slot').innerHTML = `<a class="btn sm primary" href="${esc(enlace)}" target="_blank" rel="noopener">Escríbenos por WhatsApp</a>`;
    const partes = [`© ${esc(nombre)}`, info.direccion && esc(info.direccion), info.telefono && `Tel. ${esc(info.telefono)}`, 'La disponibilidad puede cambiar durante el día.'].filter(Boolean);
    document.getElementById('pie').innerHTML = partes.join(' · ') + creditosHtml();
  } catch { document.getElementById('pie').innerHTML = creditosHtml(); }   // el catálogo funciona sin estos datos
})();

// Detalle: foto grande, galería, descripción y consulta por WhatsApp. La foto grande solo se descarga al abrirlo.
async function detalle(id) {
  let p;
  try { p = await api(`/catalogo/${id}`); } catch (e) { return alert(e.message); }
  const [t, c] = DISP[p.disponibilidad] || ['', ''];
  const enlace = wa(`Hola, quiero consultar por: ${p.nombre} (${money(p.precio_venta)}).`);
  const d = dialogo(`<article class="detalle">
      <div class="detalle-galeria"></div>
      <div class="detalle-info">
        <span class="muted">${esc(p.categoria || '')}</span>
        <h2>${esc(p.nombre)}</h2>
        <div class="row"><span class="price">${money(p.precio_venta)}</span><span class="badge ${c}">${esc(t)}</span></div>
        ${p.descripcion ? `<p class="detalle-desc">${esc(p.descripcion)}</p>` : '<p class="muted">Pregúntanos por más detalles de este producto.</p>'}
        ${listaCaracteristicas(p.caracteristicas)}
      </div></article>
    <div class="dlg-actions">${enlace ? `<a class="btn primary" href="${esc(enlace)}" target="_blank" rel="noopener">Preguntar por WhatsApp</a>` : ''}
      <button class="btn" type="button" data-cerrar>Cerrar</button></div>`, { clase: 'wide' });
  galeria(d.querySelector('.detalle-galeria'), p.fotos, { alt: p.nombre, respaldo: p.imagen_url });
  d.querySelector('[data-cerrar]').onclick = () => d.close();
}

(async () => {
  let data, categorias;
  try { [data, categorias] = await Promise.all([api('/catalogo'), api('/catalogo/categorias').catch(() => [])]); }
  catch (e) { list.innerHTML = `<div class="card empty" style="grid-column:1/-1"><h2>No pudimos cargar el catálogo</h2><p>${esc(e.message)}</p></div>`; return; }

  // Filtros desde las categorías activas (también las nuevas, aún sin productos); respaldo: las de los productos
  const cats = categorias.length ? categorias.map(c => c.nombre) : [...new Set(data.map(p => p.categoria).filter(Boolean))].sort();
  chips.innerHTML = ['', ...cats].map(c => `<button class="chip" type="button" data-c="${esc(c)}" aria-pressed="${c === ''}">${esc(c || 'Todo')}</button>`).join('');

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
  function draw() {
    const q = norm(st.q);
    const rows = data.filter(p => (!st.cat || p.categoria === st.cat) && (!q || norm(p.nombre + ' ' + (p.categoria || '')).includes(q)));
    count.textContent = `${rows.length} productos`;
    // Toda la tarjeta abre el detalle (con o sin foto propia): foto real si la tiene, si no la de su categoría
    list.innerHTML = rows.map(p => { const [t, c] = DISP[p.disponibilidad] || ['', '']; return `<article class="card pcard">
      <button class="pcard-abrir" type="button" data-detalle="${p.id}" aria-label="Ver detalle de ${esc(p.nombre)}">
      ${img(p.foto_mini || p.imagen_url, p.nombre)}<div class="body"><span class="muted" style="font-size:.8rem">${esc(p.categoria || '')}</span><h3>${esc(p.nombre)}</h3>
      <div class="row"><span class="price">${money(p.precio_venta)}</span><span class="badge ${c}">${esc(t)}</span></div></div></button></article>`; }).join('')
      || vacio();
    settleImages(list);
  }
  list.addEventListener('click', e => { const b = e.target.closest('[data-detalle]'); if (b) detalle(b.dataset.detalle); });
  document.getElementById('q').addEventListener('input', debounce(e => { st.q = e.target.value; draw(); }));
  chips.addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    st.cat = b.dataset.c; chips.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === b))); draw();
  });
  draw();
})();
