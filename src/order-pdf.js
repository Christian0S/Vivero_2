// PDF del pedido para el proveedor, que nace al enviarlo: título según el envío (solicitud de cotización, pedido
// urgente o pedido), el código (dice de quién salió y cuándo), la fecha y hora en que se hizo, logo y datos de la
// empresa y del proveedor, el lugar de entrega si es urgente, la nota y los productos con cantidad y unidad.
// No lleva precios: el del catálogo es solo una referencia y el proveedor confirma el suyo. La excepción es la
// «Cotización del proveedor» (d.cotizacion): lo que ofreció, con su precio, el subtotal y el total.
// EN: Order PDF for the supplier, born when sent: title by kind, code, date and time made; no prices.
const PDFDocument = require('pdfkit');
const { pdfTexto } = require('./audit-export');

const VERDE = '#237a4d', TEXTO = '#1d2b22', SUAVE = '#5b6b60', LINEA = '#c9d6cd';
const num = n => Number(n).toLocaleString('es-CO');

// d = { titulo, codigo, realizado, pedido (cuándo pasó a pedido, o null), lugar (o null), nota, pie, logo (o null),
//       empresa: { nombre, nit, direccion, ciudad, telefono, correo },
//       proveedor: { nombre, documento, ciudad, direccion, telefono, correo, contacto },
//       lineas: [{ articulo, producto, cantidad, unidad, ofrece?, precio? }],
//       cotizacion: { ronda, entrega, total } (o nada) }
function pdfPedido(d) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 40, bottom: 48, left: 44, right: 44 }, bufferPages: true,
      info: { Title: pdfTexto(`${d.titulo} ${d.codigo}`), Author: pdfTexto(d.empresa.nombre), Creator: pdfTexto(d.empresa.nombre) } });
    const partes = [];
    doc.on('data', b => partes.push(b)); doc.on('end', () => resolve(Buffer.concat(partes))); doc.on('error', reject);
    const izq = 44, ancho = doc.page.width - 88, pie = doc.page.height - 48;
    const t = (s, x, y, o = {}) => doc.text(pdfTexto(s), x, y, o);
    const der = izq + ancho - 230;

    // Encabezado: logo y empresa a la izquierda; título, código y fechas a la derecha. | EN: Header.
    let x = izq;
    if (d.logo) { try { doc.image(d.logo, izq, 40, { fit: [64, 64] }); x = izq + 76; } catch { /* Logo ilegible: sin logo. | EN: Unreadable logo. */ } }
    doc.fillColor(TEXTO).font('Helvetica-Bold').fontSize(14); t(d.empresa.nombre, x, 42, { width: der - x - 12 });
    doc.font('Helvetica').fontSize(8.5).fillColor(SUAVE);
    const datosEmpresa = [d.empresa.nit && `NIT ${d.empresa.nit}`, [d.empresa.direccion, d.empresa.ciudad].filter(Boolean).join(', '),
      [d.empresa.telefono, d.empresa.correo].filter(Boolean).join(' · ')].filter(Boolean);
    for (const linea of datosEmpresa) t(linea, x, doc.y + 1, { width: der - x - 12 });
    const yEmpresa = doc.y;
    doc.font('Helvetica-Bold').fontSize(16).fillColor(VERDE); t(d.titulo, der, 42, { width: 230, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(TEXTO); t(d.codigo, der, doc.y + 3, { width: 230, align: 'right' });
    doc.font('Helvetica').fontSize(9).fillColor(SUAVE); t(`Realizado: ${d.realizado}`, der, doc.y + 2, { width: 230, align: 'right' });
    if (d.pedido) t(`Pasó a pedido: ${d.pedido}`, der, doc.y + 1, { width: 230, align: 'right' });
    if (d.cotizacion) {
      t(`Ronda ${d.cotizacion.ronda} de la negociación`, der, doc.y + 1, { width: 230, align: 'right' });
      doc.font('Helvetica-Bold').fillColor(TEXTO); t(`Podría entregar: ${d.cotizacion.entrega}`, der, doc.y + 1, { width: 230, align: 'right' });
    }
    doc.y = Math.max(doc.y, yEmpresa, 110);
    doc.moveTo(izq, doc.y + 6).lineTo(izq + ancho, doc.y + 6).lineWidth(1).strokeColor(VERDE).stroke();

    // Proveedor a la izquierda; lugar de entrega (urgente) y nota a la derecha. | EN: Supplier, place and note.
    const y0 = doc.y + 18, mitad = ancho / 2 - 10;
    doc.font('Helvetica-Bold').fontSize(9).fillColor(SUAVE); t('PROVEEDOR', izq, y0);
    doc.font('Helvetica-Bold').fontSize(11).fillColor(TEXTO); t(d.proveedor.nombre, izq, doc.y + 2, { width: mitad });
    doc.font('Helvetica').fontSize(9).fillColor(TEXTO);
    for (const linea of [d.proveedor.documento, d.proveedor.contacto && `Atiende: ${d.proveedor.contacto}`,
      [d.proveedor.direccion, d.proveedor.ciudad].filter(Boolean).join(', '), [d.proveedor.telefono, d.proveedor.correo].filter(Boolean).join(' · ')].filter(Boolean)) {
      t(linea, izq, doc.y + 1, { width: mitad });
    }
    const yIzq = doc.y;
    doc.y = y0 - 8;
    if (d.lugar) {
      doc.font('Helvetica-Bold').fontSize(9).fillColor(SUAVE); t('LUGAR DE ENTREGA (URGENTE)', izq + ancho / 2 + 10, doc.y + 8);
      doc.font('Helvetica-Bold').fontSize(10).fillColor(TEXTO); t(d.lugar, izq + ancho / 2 + 10, doc.y + 2, { width: mitad });
    }
    if (d.nota) {
      doc.font('Helvetica-Bold').fontSize(9).fillColor(SUAVE); t('NOTA', izq + ancho / 2 + 10, doc.y + 8);
      doc.font('Helvetica').fontSize(9.5).fillColor(TEXTO); t(d.nota, izq + ancho / 2 + 10, doc.y + 2, { width: mitad });
    }
    doc.y = Math.max(yIzq, doc.y) + 20;

    // Tabla: #, producto, cantidad y unidad; en la cotización también lo que ofrece, el precio y el subtotal.
    // EN: Table: #, product, quantity and unit; the quotation adds the offer, price and subtotal.
    const cot = !!d.cotizacion;
    const cols = cot ? [['#', 22, 'left'], ['Producto', ancho - 22 - 62 - 62 - 44 - 74 - 82, 'left'], ['Pedimos', 62, 'right'], ['Ofrece', 62, 'right'], ['Unidad', 44, 'left'],
      ['Precio', 74, 'right'], ['Subtotal', 82, 'right']]
      : [['#', 26, 'left'], ['Producto', ancho - 26 - 80 - 70, 'left'], ['Cantidad', 80, 'right'], ['Unidad', 70, 'left']];
    const fila = (valores, cabecera) => {
      doc.font(cabecera ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5);
      const alto = Math.max(...valores.map((v, i) => doc.heightOfString(pdfTexto(v), { width: cols[i][1] - 10 }))) + 10;
      if (doc.y + alto > pie - 60) { doc.addPage(); if (!cabecera) fila(cols.map(c => c[0]), true); doc.font('Helvetica').fontSize(9.5); }
      const y = doc.y;
      if (cabecera) doc.save().rect(izq, y, ancho, alto).fill('#e3efe7').restore();
      let cx = izq;
      valores.forEach((v, i) => { doc.fillColor(TEXTO); t(v, cx + 5, y + 5, { width: cols[i][1] - 10, align: cols[i][2] }); cx += cols[i][1]; });
      doc.moveTo(izq, y + alto).lineTo(izq + ancho, y + alto).lineWidth(0.5).strokeColor(LINEA).stroke();
      doc.x = izq; doc.y = y + alto;
    };
    fila(cols.map(c => c[0]), true);
    d.lineas.forEach((l, i) => {
      const nombre = l.articulo && l.articulo !== l.producto ? `${l.articulo}\n(nuestro nombre: ${l.producto})` : l.producto;
      if (cot) fila([String(i + 1), nombre, num(l.cantidad), l.ofrece ? num(l.ofrece) : 'No disponible', l.unidad || 'und',
        l.precio ? `$${num(l.precio)}` : '—', l.ofrece && l.precio ? `$${num(l.ofrece * l.precio)}` : '—'], false);
      else fila([String(i + 1), nombre, num(l.cantidad), l.unidad || 'und'], false);
    });
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(TEXTO);
    if (cot) t(`Total cotizado: $${num(d.cotizacion.total)}`, izq, doc.y + 8, { width: ancho, align: 'right' });
    else t(`${d.lineas.length === 1 ? '1 producto' : `${num(d.lineas.length)} productos`} · ${num(d.lineas.reduce((s, l) => s + l.cantidad, 0))} unidades en total`, izq, doc.y + 8, { width: ancho, align: 'right' });
    doc.font('Helvetica').fontSize(10).fillColor(TEXTO);
    t(d.pie, izq, doc.y + 18, { width: ancho });

    // Número de página en cada hoja. | EN: Page number on every page.
    const { start, count } = doc.bufferedPageRange();
    for (let i = start; i < start + count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(8).fillColor(SUAVE);
      t(`${d.codigo} · página ${i + 1} de ${count}`, izq, doc.page.height - 30, { width: ancho, align: 'right', lineBreak: false });
    }
    doc.end();
  });
}

// Manda un PDF que generamos nosotros para VERLO en el navegador (inline), con su nombre al guardarlo. Quita la
// política de contenido general: su object-src 'none' bloquea el visor de PDF del navegador y obliga a descargar.
// Solo para PDF propios (pdfkit, sin scripts); los archivos que suben los usuarios se siguen descargando.
// EN: Sends one of our own PDFs inline (viewable); drops the global CSP, whose object-src 'none' blocks the viewer.
function verPdf(res, archivo, nombre) {
  res.removeHeader('Content-Security-Policy');
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${nombre}"` }).send(archivo);
}

// Nombre del PDF de la cotización: el número del pedido con «COT» en lugar del prefijo; desde la ronda 2, «-R2».
// EN: Quote file name: the order number with COT instead of its prefix; from round 2 on, -R2.
const nombreCotizacion = (codigo, ronda) => `COT${codigo.slice(codigo.indexOf('-'))}${ronda > 1 ? `-R${ronda}` : ''}.pdf`;

module.exports = { pdfPedido, verPdf, nombreCotizacion };
