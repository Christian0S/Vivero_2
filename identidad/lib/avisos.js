// Avisos por correo sobre la cuenta: clave temporal (cuenta nueva o restablecida), cambio de contraseña y prueba.
// Cada uno sale en HTML (con el logo) y en texto plano. Si el correo no está configurado o falla, la operación
// igual se completa: el administrador ve la clave en pantalla.
// El nombre y el logo de la empresa salen de Parámetros (ver marca.js): nada de la empresa está escrito aquí.
const { enviarCorreo, configurado } = require('../../compartido/correo');
const { B, pagina, pieTexto } = require('./plantilla-correo');
const { marca, adjuntoLogo } = require('./marca');

const enlace = () => `${(process.env.APP_ORIGENES || '').split(',')[0].trim() || `http://localhost:${process.env.APP_PORT || 3000}`}/login.html`;
const ahora = () => new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' });

// armar(empresa) devuelve { titulo, resumen, bloques, texto } con el nombre de la empresa ya puesto
const enviar = async (para, asunto, armar) => {
  if (!configurado()) return { estado: 'no_configurado' };   // sin correo configurado no se consulta nada
  const { nombre: empresa, logo } = await marca();
  const { titulo, resumen, bloques, texto } = armar(empresa);
  return enviarCorreo({
    para, asunto: `${empresa}: ${asunto}`,
    texto: texto + pieTexto(empresa),
    html: pagina({ empresa, conLogo: !!logo, titulo, resumen, bloques, enlace: enlace() }),
    enLinea: adjuntoLogo(logo),
  });
};

const claveTemporal = (email, clave, nueva) => enviar(email, nueva ? 'tu cuenta fue creada' : 'tu contraseña fue restablecida', empresa => ({
  titulo: nueva ? 'Te damos la bienvenida' : 'Tu contraseña fue restablecida',
  resumen: nueva ? 'Ya tienes cuenta en el sistema. Aquí están tus datos para entrar.' : 'El administrador te asignó una clave temporal para entrar.',
  bloques: [
    B.parrafo('Hola,'),
    B.parrafo(nueva ? `Se creó tu cuenta en el sistema de ${empresa}. Estos son tus datos para entrar por primera vez:`
      : 'El administrador restableció tu contraseña. Usa estos datos para volver a entrar:'),
    B.datos([['Correo', email], ['Clave temporal', clave, { clave: true }]]),
    B.boton('Ingresar al sistema', enlace()),
    B.pasos(['Entra con tu correo y la clave temporal.', 'El sistema te pedirá crear una contraseña nueva, solo tuya.',
      'Desde ese momento la clave temporal deja de servir.']),
    B.aviso('Cuida tu clave', 'No la compartas con nadie. Si no esperabas este mensaje, avísale al administrador.', 'alerta'),
  ],
  texto: `Hola,\n\n${nueva ? `Se creó tu cuenta en el sistema de ${empresa}.` : 'El administrador restableció tu contraseña.'}\n\n`
    + `Entra en ${enlace()} con:\n  Correo: ${email}\n  Clave temporal: ${clave}\n\n`
    + 'Qué sigue:\n  1. Entra con tu correo y la clave temporal.\n  2. El sistema te pedirá crear una contraseña nueva, solo tuya.\n  3. Desde ese momento la clave temporal deja de servir.\n\n'
    + 'No compartas la clave con nadie. Si no esperabas este mensaje, avísale al administrador.',
}));

const claveCambiada = email => {
  const cuando = ahora();
  return enviar(email, 'tu contraseña fue cambiada', () => ({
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
  }));
};

const prueba = email => {
  const cuando = ahora();
  return enviar(email, 'correo de prueba', empresa => ({
    titulo: 'Correo de prueba',
    resumen: 'Si ves este mensaje, los avisos del sistema llegan bien.',
    bloques: [
      B.parrafo('Hola,'),
      B.parrafo(`Este correo se envió desde Parámetros → Correo del sistema de ${empresa}.`),
      B.aviso('Todo funciona', 'Si lo recibiste, los avisos de las cuentas (claves temporales y cambios de contraseña) llegarán bien.'),
      B.datos([['Enviado a', email], ['Fecha y hora', cuando]]),
    ],
    texto: `Hola,\n\nEste correo se envió desde Parámetros → Correo del sistema de ${empresa} el ${cuando}.\n`
      + 'Si lo recibiste, los avisos de las cuentas (claves temporales y cambios de contraseña) llegarán bien.',
  }));
};

// 5B.4: la persona nueva del PERSONAL de una empresa proveedora (5B.10: así se llama la cuenta del día a día) recibe
// sus datos para entrar a la cuenta de la empresa
const contactoNuevo = (email, clave, { proveedor, nombre }) => enviar(email, `tu acceso como personal de ${proveedor}`, empresa => ({
  titulo: 'Ya tienes acceso como personal',
  resumen: `Desde hoy usas el sistema de ${empresa} por parte de ${proveedor}.`,
  bloques: [
    B.parrafo(`Hola, ${nombre}:`),
    B.parrafo(`Quedaste registrado como el personal de ${proveedor} en el sistema de ${empresa}: eres la persona encargada de revisarlo por parte de tu empresa. La cuenta es de la empresa; estos son los datos para entrar:`),
    B.datos([['Correo', email], ['Clave temporal', clave, { clave: true }]]),
    B.boton('Ingresar al sistema', enlace()),
    B.pasos(['Entra con el correo y la clave temporal.', 'El sistema te pedirá crear una contraseña nueva, solo tuya.',
      'Revisa tus datos en «Personal».']),
    B.aviso('Cuida tu clave', 'No la compartas con nadie. Si no esperabas este mensaje, avísale al titular de tu empresa.', 'alerta'),
  ],
  texto: `Hola, ${nombre}:

Quedaste registrado como el personal de ${proveedor} en el sistema de ${empresa}.

`
    + `Entra en ${enlace()} con:
  Correo: ${email}
  Clave temporal: ${clave}

`
    + 'Qué sigue:\n  1. Entra con el correo y la clave temporal.\n  2. El sistema te pedirá crear una contraseña nueva, solo tuya.\n  3. Revisa tus datos en «Personal».\n\n'
    + 'No compartas la clave con nadie. Si no esperabas este mensaje, avísale al titular de tu empresa.',
}));

const quienHizo = por => (por === 'titular' ? 'El titular de la empresa' : 'El administrador');

// 5B.4: aviso a quienes administran proveedores y al titular: cambió el personal de una empresa
const contactoCambiado = (email, { proveedor, antes, despues, cuenta, por }) => {
  const cuando = ahora();
  if (!antes) return contactoAgregado(email, { proveedor, despues, cuenta, por, cuando });
  return enviar(email, `cambió el personal de ${proveedor}`, () => ({
    titulo: 'Cambió el personal',
    resumen: `${proveedor} tiene una persona nueva como personal.`,
    bloques: [
      B.parrafo('Hola,'),
      B.parrafo(`${quienHizo(por)} cambió al personal de ${proveedor}. La persona anterior ya no puede entrar: se cerraron sus sesiones y su clave dejó de servir.`),
      B.datos([['Empresa', proveedor], ['Antes', antes], ['Ahora', despues], ['Cuenta', cuenta], ['Fecha y hora', cuando]]),
      B.parrafo('La persona anterior queda en el historial de personas de la empresa; no se borra nada.'),
      B.aviso('¿No reconoces este cambio?', 'Avísale de inmediato al administrador.', 'alerta'),
    ],
    texto: `Hola,

${quienHizo(por)} cambió al personal de ${proveedor} el ${cuando}.
`
      + `  Antes: ${antes}
  Ahora: ${despues}
  Cuenta: ${cuenta}

`
      + 'La persona anterior ya no puede entrar. La persona anterior queda en el historial de personas de la empresa.\n'
      + '¿No reconoces este cambio? Avísale de inmediato al administrador.',
  }));
};

// La empresa no tenía personal y el titular o el administrador lo agregó (cuenta nueva)
const contactoAgregado = (email, { proveedor, despues, cuenta, por, cuando }) => enviar(email, `nuevo personal de ${proveedor}`, () => ({
  titulo: 'Nuevo personal',
  resumen: `${proveedor} ya tiene personal.`,
  bloques: [
    B.parrafo('Hola,'),
    B.parrafo(`${quienHizo(por)} registró al personal de ${proveedor}, que no tenía. Se creó su cuenta y la clave temporal le llegó por correo.`),
    B.datos([['Empresa', proveedor], ['Personal', despues], ['Cuenta', cuenta], ['Fecha y hora', cuando]]),
    B.aviso('¿No reconoces este cambio?', 'Avísale de inmediato al administrador.', 'alerta'),
  ],
  texto: `Hola,

${quienHizo(por)} registró al personal de ${proveedor} el ${cuando}.
  Persona: ${despues}
  Cuenta: ${cuenta}

`
    + '¿No reconoces este cambio? Avísale de inmediato al administrador.',
}));

module.exports = { claveTemporal, claveCambiada, prueba, contactoNuevo, contactoCambiado };
