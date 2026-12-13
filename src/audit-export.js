// Exportación de la auditoría (6D) a Excel (exceljs) y PDF (pdfkit), con las mismas filas y textos de la pantalla.
// Cada archivo lleva quién lo generó, cuándo, con qué filtros y cuántas filas; su huella SHA-256 la calcula y la
// registra la ruta (routes/audit.js). Solo se ESCRIBEN archivos: nunca se abre un Excel o un zip recibido.
// EN: Audit export (6D) to Excel and PDF with the same rows and texts as the screen. Files are only written, never read.
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { ZONA } = require('./audit');

const fechaHora = d => new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
  .format(new Date(d));

// Columnas de cada pestaña: [título, ancho en Excel, ancho relativo en PDF, valor].
// EN: Columns per tab: [title, Excel width, relative PDF width, value].
const COLUMNAS = {
  cambios: [
    ['Fecha y hora', 20, 11, f => fechaHora(f.fecha)], ['Persona', 24, 13, f => f.persona], ['Rol', 16, 9, f => f.rol], ['Módulo', 20, 10, f => f.modulo],
    ['Acción', 34, 17, f => f.accion_texto], ['Registro', 28, 13, f => f.registro], ['Detalle', 70, 27, f => f.detalle.join('\n')],
  ],
  seguridad: [
    ['Fecha y hora', 20, 11, f => fechaHora(f.fecha)], ['Cuenta', 30, 15, f => f.cuenta], ['Persona', 24, 12, f => f.persona], ['Evento', 34, 16, f => f.accion_texto],
    ['Hecho por', 22, 11, f => f.hecho_por], ['IP', 16, 8, f => f.ip], ['Equipo', 20, 10, f => f.equipo], ['Detalle', 50, 17, f => f.detalle.join('\n')],
  ],
};
const TITULOS = { cambios: 'Auditoría de cambios', seguridad: 'Bitácora de seguridad' };

// Encabezado común: qué es, quién lo generó, cuándo, filtros y filas. | EN: Common header.
const encabezado = (pestana, meta) => [
  `${TITULOS[pestana]} · ${meta.empresa}`,
  `Generado por ${meta.persona} el ${fechaHora(meta.fecha)} (hora de Colombia)`,
  `Filtros: ${meta.filtros}`,
  `Filas: ${meta.filas.toLocaleString('es-CO')}`,
];
const NOTA = 'La huella SHA-256 de este archivo queda registrada en la auditoría. Para comprobar que no fue alterado: Auditoría → Verificar archivo.';

async function excel(pestana, filas, meta) {
  const libro = new ExcelJS.Workbook();
  libro.creator = meta.persona; libro.created = new Date(meta.fecha);
  const hoja = libro.addWorksheet(pestana === 'seguridad' ? 'Seguridad' : 'Cambios');
  const cols = COLUMNAS[pestana];
  hoja.columns = cols.map(([, ancho]) => ({ width: ancho }));
  const cab = encabezado(pestana, meta);
  cab.forEach((t, i) => { const c = hoja.getCell(i + 1, 1); c.value = t; c.font = i === 0 ? { bold: true, size: 14 } : { size: 10 }; });
  hoja.getCell(cab.length + 1, 1).value = NOTA; hoja.getCell(cab.length + 1, 1).font = { italic: true, size: 9 };
  const inicio = cab.length + 3;
  const titulo = hoja.getRow(inicio);
  cols.forEach(([t], i) => { const c = titulo.getCell(i + 1); c.value = t; c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2E6B4A' } }; c.alignment = { vertical: 'middle' }; });
  filas.forEach((f, n) => {
    const fila = hoja.getRow(inicio + 1 + n);
    cols.forEach(([, , , valor], i) => { const c = fila.getCell(i + 1); c.value = valor(f) || ''; c.alignment = { vertical: 'top', wrapText: true }; });
  });
  hoja.autoFilter = { from: { row: inicio, column: 1 }, to: { row: inicio, column: cols.length } };
  hoja.views = [{ state: 'frozen', ySplit: inicio }];
  return Buffer.from(await libro.xlsx.writeBuffer());
}

// Helvetica (la que trae pdfkit) solo tiene los caracteres de Windows-1252: los demás se cambian.
// EN: Built-in Helvetica only has Windows-1252 characters: others are replaced.
const EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
const pdfTexto = s => String(s ?? '').replace(/→/g, '->').replace(/[^\n\x20-\xFF]/gu, c => (EXTRA.has(c) ? c : '?'));

function pdf(pestana, filas, meta) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margins: { top: 36, bottom: 40, left: 32, right: 32 }, bufferPages: true,
      info: { Title: TITULOS[pestana], Author: pdfTexto(meta.persona), Creator: 'SRM Vivero' } });
    const partes = [];
    doc.on('data', b => partes.push(b)); doc.on('end', () => resolve(Buffer.concat(partes))); doc.on('error', reject);
    const cols = COLUMNAS[pestana], ancho = doc.page.width - 64, total = cols.reduce((s, c) => s + c[2], 0);
    const anchos = cols.map(c => (c[2] / total) * ancho), izq = 32, pie = doc.page.height - 40;
    const [t1, ...resto] = encabezado(pestana, meta);
    doc.font('Helvetica-Bold').fontSize(14).text(pdfTexto(t1), izq);
    doc.font('Helvetica').fontSize(9); for (const t of resto) doc.text(pdfTexto(t), izq);
    doc.font('Helvetica-Oblique').fontSize(8).text(pdfTexto(NOTA), izq).moveDown(0.6);
    const fila = (valores, negrita) => {
      doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5);
      const alto = Math.max(...valores.map((v, i) => doc.heightOfString(pdfTexto(v), { width: anchos[i] - 6 }))) + 6;
      if (doc.y + alto > pie) { doc.addPage(); if (!negrita) fila(cols.map(c => c[0]), true); doc.font('Helvetica').fontSize(7.5); }
      const y = doc.y;
      if (negrita) doc.save().rect(izq, y, ancho, alto).fill('#e3efe7').restore();
      let x = izq;
      valores.forEach((v, i) => { doc.fillColor('#1d2b22').text(pdfTexto(v), x + 3, y + 3, { width: anchos[i] - 6 }); x += anchos[i]; });
      doc.moveTo(izq, y + alto).lineTo(izq + ancho, y + alto).lineWidth(0.4).strokeColor('#c9d6cd').stroke();
      doc.x = izq; doc.y = y + alto;
    };
    fila(cols.map(c => c[0]), true);
    for (const f of filas) fila(cols.map(c => c[3](f) || ''), false);
    if (!filas.length) doc.font('Helvetica-Oblique').fontSize(9).text('No hay registros con estos filtros.', izq, doc.y + 6);
    // Número de página en cada hoja. | EN: Page number on every page.
    const { start, count } = doc.bufferedPageRange();
    for (let i = start; i < start + count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0;   // escribir en el margen sin abrir otra hoja | EN: write in the margin without a new page
      doc.font('Helvetica').fontSize(7.5).fillColor('#5b6b60').text(pdfTexto(`${TITULOS[pestana]} · página ${i + 1} de ${count}`), izq, doc.page.height - 28, { width: ancho, align: 'right', lineBreak: false });
    }
    doc.end();
  });
}

module.exports = { excel, pdf, fechaHora };
