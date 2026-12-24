// Diseño de los correos del sistema: una sola plantilla para todos (encabezado con logo, contenido, pie de «no
// responder»). HTML de correo: tablas y estilos en línea (Gmail, Outlook y los celulares ignoran las hojas de estilo y
// el CSS moderno). Cada correo sale también en texto plano, para los programas que no muestran HTML.
const VERDE = '#237a4d', VERDE_OSCURO = '#1b6040', VERDE_CLARO = '#f0f8f3', BORDE = '#dcf0e3', TEXTO = '#1f2a24', SUAVE = '#5b6b62';
// Nombre y logo de la empresa llegan de Parámetros (ver brand.js); el logo va en línea con este cid.
// EN: Company name and logo come from Settings (see brand.js); the logo is inline with this cid.
const CID_LOGO = 'logo@empresa';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fuente = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

// Bloques de contenido (todo lo variable se escapa aquí). | EN: Content blocks (everything variable is escaped here).
const B = {
  parrafo: t => `<p style="margin:0 0 14px;${fuente};font-size:14px;line-height:1.55;color:${TEXTO}">${esc(t)}</p>`,
  // Datos en una caja: [['Correo', 'a@b.co'], ['Clave temporal', 'X', { clave: true }]].
  // EN: Data in a box: [['Correo', 'a@b.co'], ['Clave temporal', 'X', { clave: true }]].
  datos: filas => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:2px 0 18px;background:${VERDE_CLARO};border:1px solid ${BORDE};border-radius:10px">
    ${filas.map(([k, v, o = {}]) => `<tr><td style="padding:10px 16px;${fuente};font-size:12px;color:${SUAVE};width:24%;vertical-align:top">${esc(k)}</td>
      <td style="padding:10px 16px;${o.clave ? "font-family:Consolas,'Courier New',monospace;font-size:18px;letter-spacing:1px;font-weight:700" : `${fuente};font-size:14px;font-weight:600`};color:${TEXTO};word-break:break-all">${esc(v)}</td></tr>`).join('')}
  </table>`,
  boton: (texto, url) => `<!--boton--><table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 18px"><tr>
    <td style="border-radius:8px;background:${VERDE}"><a href="${esc(url)}" style="display:inline-block;padding:11px 24px;${fuente};font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px">${esc(texto)}</a></td></tr></table>`,
  pasos: lista => `<p style="margin:0 0 6px;${fuente};font-size:14px;font-weight:600;color:${TEXTO}">Qué sigue</p>
    <ol style="margin:0 0 16px;padding-left:20px;${fuente};font-size:13px;line-height:1.65;color:${TEXTO}">${lista.map(p => `<li>${esc(p)}</li>`).join('')}</ol>`,
  // Aviso destacado: tono 'info' (verde) o 'alerta' (ámbar)
  // EN: Highlighted notice: 'info' tone (green) or 'alerta' (amber)
  aviso: (titulo, texto, tono = 'info') => {
    const [fondo, borde, color] = tono === 'alerta' ? ['#fdf0d2', '#f0b955', '#6b4507'] : [VERDE_CLARO, VERDE, VERDE_OSCURO];
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px"><tr>
      <td style="background:${fondo};border-left:4px solid ${borde};border-radius:6px;padding:12px 16px;${fuente};font-size:13px;line-height:1.5;color:${color}">
      <strong>${esc(titulo)}</strong><br>${esc(texto)}</td></tr></table>`;
  },
};

// Página completa del correo | EN: Full email page
// responder: el correo al que se contesta (un pedido); sin él, el pie dice que no se responda.
// EN: responder: the address to reply to (an order); without it, the footer says not to reply.
function pagina({ empresa, conLogo, titulo, resumen, bloques, enlace, responder = null }) {
  const anio = new Date().getFullYear();
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>${esc(titulo)}</title></head>
<body style="margin:0;padding:0;background:#eef3ef">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(resumen)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3ef"><tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #dde7e0">
    <tr><td style="background:${VERDE};padding:16px 26px">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        ${conLogo ? `<td style="padding-right:14px;vertical-align:middle"><img src="cid:${CID_LOGO}" width="40" height="40" alt="" style="display:block;border-radius:8px;background:#ffffff;object-fit:contain"></td>` : ''}
        <td style="vertical-align:middle;${fuente};color:#ffffff"><div style="font-size:17px;font-weight:700">${esc(empresa)}</div>
          <div style="font-size:12px;opacity:.9">Sistema de gestión</div></td></tr></table>
    </td></tr>
    <tr><td style="padding:26px 26px 8px">
      <h1 style="margin:0 0 18px;${fuente};font-size:19px;line-height:1.3;color:${TEXTO}">${esc(titulo)}</h1>
      ${bloques.join('\n')}
    </td></tr>
    ${bloques.some(b => b.includes('<!--boton-->')) ? `<tr><td style="padding:0 26px 22px">
      <p style="margin:0;${fuente};font-size:12px;line-height:1.5;color:${SUAVE}">Si el botón no funciona, copia este enlace en tu navegador:<br>
        <a href="${esc(enlace)}" style="color:${VERDE};word-break:break-all">${esc(enlace)}</a></p>
    </td></tr>` : ''}
    <tr><td style="background:#f6f8f7;border-top:1px solid #e3ebe6;padding:16px 26px;${fuente};font-size:11px;line-height:1.55;color:${SUAVE}">
      ${responder ? `<strong style="color:${TEXTO}">Para responder, contesta este correo</strong> o escribe a ${esc(responder)}.<br><br>
      Recibes este correo porque eres proveedor de ${esc(empresa)}.<br><br>`
    : `<strong style="color:${TEXTO}">Este es un mensaje automático, por favor no lo respondas.</strong> Nadie revisa este buzón.
      Si necesitas ayuda, comunícate con el administrador.<br><br>
      ${esc(empresa)} nunca te pedirá tu contraseña por correo, teléfono ni WhatsApp.<br>
      Recibes este correo porque tienes una cuenta en el sistema de ${esc(empresa)}.<br><br>`}
      © ${anio} ${esc(empresa)}
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

// Pie del texto plano (mismo contenido que el del HTML) | EN: Plain-text footer (same content as the HTML one)
const pieTexto = (empresa, responder = null) => responder
  ? `\n\n— — —\nPara responder, contesta este correo o escribe a ${responder}.\nRecibes este correo porque eres proveedor de ${empresa}.\n© ${new Date().getFullYear()} ${empresa}`
  : '\n\n— — —\nEste es un mensaje automático, por favor no lo respondas: nadie revisa este buzón.\n'
  + 'Si necesitas ayuda, comunícate con el administrador.\n'
  + `${empresa} nunca te pedirá tu contraseña por correo, teléfono ni WhatsApp.\n© ${new Date().getFullYear()} ${empresa}`;

module.exports = { B, pagina, pieTexto, esc };
