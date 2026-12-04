// Avisos por correo sobre la cuenta: clave temporal (cuenta nueva o restablecida), cambio de contraseña y prueba.
// Cada uno sale en HTML (con el logo) y en texto plano. Si el correo no está configurado o falla, la operación
// igual se completa: el administrador ve la clave en pantalla.
const { enviarCorreo } = require('../../compartido/correo');
const { B, pagina, pieTexto, imagenLogo } = require('./plantilla-correo');

const vivero = () => process.env.VIVERO_NOMBRE || 'Vivero Las Magnolias';
const enlace = () => `${(process.env.APP_ORIGENES || '').split(',')[0].trim() || `http://localhost:${process.env.APP_PORT || 3000}`}/login.html`;
const ahora = () => new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' });

const enviar = (para, asunto, { titulo, resumen, bloques, texto }) => enviarCorreo({
  para, asunto: `${vivero()}: ${asunto}`,
  texto: texto + pieTexto(vivero()),
  html: pagina({ vivero: vivero(), titulo, resumen, bloques, enlace: enlace() }),
  enLinea: imagenLogo(),
});

const claveTemporal = (email, clave, nueva) => enviar(email, nueva ? 'tu cuenta fue creada' : 'tu contraseña fue restablecida', {
  titulo: nueva ? 'Te damos la bienvenida' : 'Tu contraseña fue restablecida',
  resumen: nueva ? 'Ya tienes cuenta en el sistema. Aquí están tus datos para entrar.' : 'El administrador te asignó una clave temporal para entrar.',
  bloques: [
    B.parrafo('Hola,'),
    B.parrafo(nueva ? `Se creó tu cuenta en el sistema de ${vivero()}. Estos son tus datos para entrar por primera vez:`
      : 'El administrador restableció tu contraseña. Usa estos datos para volver a entrar:'),
    B.datos([['Correo', email], ['Clave temporal', clave, { clave: true }]]),
    B.boton('Ingresar al sistema', enlace()),
    B.pasos(['Entra con tu correo y la clave temporal.', 'El sistema te pedirá crear una contraseña nueva, solo tuya.',
      'Desde ese momento la clave temporal deja de servir.']),
    B.aviso('Cuida tu clave', 'No la compartas con nadie. Si no esperabas este mensaje, avísale al administrador.', 'alerta'),
  ],
  texto: `Hola,\n\n${nueva ? `Se creó tu cuenta en el sistema de ${vivero()}.` : 'El administrador restableció tu contraseña.'}\n\n`
    + `Entra en ${enlace()} con:\n  Correo: ${email}\n  Clave temporal: ${clave}\n\n`
    + 'Qué sigue:\n  1. Entra con tu correo y la clave temporal.\n  2. El sistema te pedirá crear una contraseña nueva, solo tuya.\n  3. Desde ese momento la clave temporal deja de servir.\n\n'
    + 'No compartas la clave con nadie. Si no esperabas este mensaje, avísale al administrador.',
});

const claveCambiada = email => {
  const cuando = ahora();
  return enviar(email, 'tu contraseña fue cambiada', {
    titulo: 'Tu contraseña fue cambiada',
    resumen: `La contraseña de tu cuenta se cambió el ${cuando}.`,
    bloques: [
      B.parrafo('Hola,'),
      B.parrafo('Te confirmamos que la contraseña de tu cuenta se cambió correctamente.'),
      B.datos([['Cuenta', email], ['Fecha y hora', cuando]]),
      B.parrafo('Por seguridad, se cerraron tus sesiones abiertas en otros dispositivos. Si fuiste tú, no tienes que hacer nada.'),
      B.aviso('¿No fuiste tú?', 'Avísale de inmediato al administrador para que bloquee el acceso y restablezca tu contraseña.', 'alerta'),
      B.boton('Ingresar al sistema', enlace()),
    ],
    texto: `Hola,\n\nTe confirmamos que la contraseña de tu cuenta (${email}) se cambió el ${cuando}.\n`
      + 'Por seguridad, se cerraron tus sesiones abiertas en otros dispositivos.\n\n'
      + 'Si fuiste tú, no tienes que hacer nada.\n'
      + '¿No fuiste tú? Avísale de inmediato al administrador para que bloquee el acceso y restablezca tu contraseña.',
  });
};

const prueba = email => {
  const cuando = ahora();
  return enviar(email, 'correo de prueba', {
    titulo: 'Correo de prueba',
    resumen: 'Si ves este mensaje, los avisos del sistema llegan bien.',
    bloques: [
      B.parrafo('Hola,'),
      B.parrafo(`Este correo se envió desde Parámetros → Correo del sistema de ${vivero()}.`),
      B.aviso('Todo funciona', 'Si lo recibiste, los avisos de las cuentas (claves temporales y cambios de contraseña) llegarán bien.'),
      B.datos([['Enviado a', email], ['Fecha y hora', cuando]]),
    ],
    texto: `Hola,\n\nEste correo se envió desde Parámetros → Correo del sistema de ${vivero()} el ${cuando}.\n`
      + 'Si lo recibiste, los avisos de las cuentas (claves temporales y cambios de contraseña) llegarán bien.',
  });
};

module.exports = { claveTemporal, claveCambiada, prueba };
