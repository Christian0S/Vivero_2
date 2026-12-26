// Avisos por correo sobre la cuenta: clave temporal (cuenta nueva o restablecida), cambio de contraseña y prueba. Cada
// uno sale en HTML (con el logo) y en texto plano. Si el correo no está configurado o falla, la operación igual se
// completa: el administrador ve la clave en pantalla.
// El nombre y el logo de la empresa salen de Parámetros (ver brand.js): nada de la empresa está escrito aquí.
const { enviarCorreo, configurado } = require('../../shared/mail');
// El servidor de correo sale de la base (pantalla Correo). | EN: The mail server comes from the DB (Mail screen).
const ajustes = require('./mail-settings');
const { B, pagina, pieTexto, esc } = require('./mail-template');
const { marca, adjuntoLogo } = require('./brand');

const enlace = () => `${(process.env.APP_ORIGENES || '').split(',')[0].trim() || `http://localhost:${process.env.APP_PORT || 3000}`}/login.html`;
const ahora = () => new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' });

// armar(empresa) devuelve { titulo, resumen, bloques, texto } con el nombre de la empresa puesto.
// EN: armar(empresa) returns { titulo, resumen, bloques, texto } with the company name filled in.
const enviar = async (para, asunto, armar) => {
  // Sin correo configurado no se consulta nada. | EN: Without mail settings nothing is queried.
  const cfg = await ajustes.leer();
  if (!configurado(cfg)) return { estado: 'no_configurado' };
  const { nombre: empresa, logo } = await marca();
  const { titulo, resumen, bloques, texto } = armar(empresa);
  return enviarCorreo(cfg, {
    para, asunto: `${empresa}: ${asunto}`,
    texto: texto + pieTexto(empresa),
    html: pagina({ empresa, conLogo: !!logo, titulo, resumen, bloques, enlace: enlace() }),
    enLinea: adjuntoLogo(logo),
  });
};

// porTitular: la restableció el titular de la empresa proveedora. | EN: Reset by the supplier's Titular.
const claveTemporal = (email, clave, nueva, porTitular = false) => enviar(email, nueva ? 'tu cuenta fue creada' : 'tu contraseña fue restablecida', empresa => ({
  titulo: nueva ? 'Te damos la bienvenida' : 'Tu contraseña fue restablecida',
  resumen: nueva ? 'Ya tienes cuenta en el sistema. Aquí están tus datos para entrar.' : `${porTitular ? 'El titular de tu empresa' : 'El administrador'} te asignó una clave temporal para entrar.`,
  bloques: [
    B.parrafo('Hola,'),
    B.parrafo(nueva ? `Se creó tu cuenta en el sistema de ${empresa}. Estos son tus datos para entrar por primera vez:`
      : `${porTitular ? 'El titular de tu empresa' : 'El administrador'} restableció tu contraseña. Usa estos datos para volver a entrar:`),
    B.datos([['Correo', email], ['Clave temporal', clave, { clave: true }]]),
    B.boton('Ingresar al sistema', enlace()),
    B.pasos(['Entra con tu correo y la clave temporal.', 'El sistema te pedirá crear una contraseña nueva, solo tuya.',
      'Desde ese momento la clave temporal deja de servir.']),
    B.aviso('Cuida tu clave', 'No la compartas con nadie. Si no esperabas este mensaje, avísale al administrador.', 'alerta'),
  ],
  texto: `Hola,\n\n${nueva ? `Se creó tu cuenta en el sistema de ${empresa}.` : `${porTitular ? 'El titular de tu empresa' : 'El administrador'} restableció tu contraseña.`}\n\n`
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
      B.parrafo(`Este correo se envió desde la pantalla Correo del sistema de ${empresa}.`),
      B.aviso('Todo funciona', 'Si lo recibiste, los avisos de las cuentas (claves temporales y cambios de contraseña) llegarán bien.'),
      B.datos([['Enviado a', email], ['Fecha y hora', cuando]]),
    ],
    texto: `Hola,\n\nEste correo se envió desde la pantalla Correo del sistema de ${empresa} el ${cuando}.\n`
      + 'Si lo recibiste, los avisos de las cuentas (claves temporales y cambios de contraseña) llegarán bien.',
  }));
};

// La persona nueva del Personal de un proveedor recibe sus datos para entrar a la cuenta de la empresa.
// EN: The supplier's new Personal gets the details to log in to the company account.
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

// Aviso a quienes administran proveedores y al Titular: cambió el Personal de una empresa.
// EN: Notice to supplier admins and the Titular: a company's Personal changed.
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

// La empresa no tenía Personal y el Titular o el administrador lo agregó (cuenta nueva).
// EN: The company had no Personal and the Titular or the admin added one (new account).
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

// Alguien pidió un permiso para su propio rol (o «Aprobar permisos»): le llega a quien puede aprobarlo.
// EN: Someone requested a permission for their own role (or «Aprobar permisos»): sent to whoever may approve it.
const solicitudPermiso = (email, { quien, rol, permisos }) => {
  const cuando = ahora();
  return enviar(email, `solicitud de permisos para el rol ${rol}`, () => ({
    titulo: 'Solicitud de permisos',
    resumen: `${quien} pide permisos nuevos para el rol ${rol}.`,
    bloques: [
      B.parrafo('Hola,'),
      B.parrafo(`${quien} pidió estos permisos para el rol «${rol}». No se aplican hasta que alguien con «Aprobar permisos» los apruebe.`),
      B.datos([['Rol', rol], ['Permisos', permisos.join('; ')], ['Pedido por', quien], ['Fecha y hora', cuando]]),
      B.parrafo('Revísala en Roles y permisos → Solicitudes, donde puedes aprobarla o rechazarla.'),
      B.boton('Ingresar al sistema', enlace()),
    ],
    texto: `Hola,\n\n${quien} pidió permisos para el rol «${rol}» el ${cuando}:\n  ${permisos.join('\n  ')}\n\n`
      + 'No se aplican hasta que alguien con «Aprobar permisos» los apruebe. Revísala en Roles y permisos → Solicitudes.',
  }));
};

// La respuesta a una solicitud le llega a quien la pidió. | EN: The answer is sent to the requester.
const solicitudRespondida = (email, { aprobada, rol, permiso, quien, motivo }) => {
  const cuando = ahora();
  return enviar(email, `${aprobada ? 'aprobaron' : 'rechazaron'} tu solicitud de permisos`, () => ({
    titulo: aprobada ? 'Solicitud aprobada' : 'Solicitud rechazada',
    resumen: `${permiso} para el rol ${rol}.`,
    bloques: [
      B.parrafo('Hola,'),
      B.parrafo(aprobada ? `${quien} aprobó tu solicitud: el rol «${rol}» ya tiene el permiso. Rige desde el próximo ingreso (máximo 10 minutos).`
        : `${quien} rechazó tu solicitud: el rol «${rol}» sigue sin el permiso.`),
      B.datos([['Rol', rol], ['Permiso', permiso], ['Respondió', quien], ['Fecha y hora', cuando], ...(motivo ? [['Motivo', motivo]] : [])]),
    ],
    texto: `Hola,\n\n${quien} ${aprobada ? 'aprobó' : 'rechazó'} tu solicitud el ${cuando}.\n  Rol: ${rol}\n  Permiso: ${permiso}\n${motivo ? `  Motivo: ${motivo}\n` : ''}`,
  }));
};

// ── Recuperación de la contraseña ── | EN: ── Password recovery ──
// Dirección de la página de recuperación (el enlace va después de #: no llega a los registros del servidor).
// EN: Recovery page address (the token goes after #: it never reaches server logs).
const paginaRecuperar = token => enlace().replace(/\/login\.html$/, `/recover.html#t=${token}`);

// El enlace de un solo uso (30 minutos). | EN: The single-use link (30 minutes).
const enlaceRecuperacion = (email, token, minutos) => enviar(email, 'recupera tu contraseña', () => ({
  titulo: 'Recupera tu contraseña',
  resumen: `Pediste recuperar el acceso a tu cuenta. El enlace sirve una sola vez y vence en ${minutos} minutos.`,
  bloques: [
    B.parrafo('Hola,'),
    B.parrafo('Recibimos una solicitud para recuperar la contraseña de tu cuenta. Para continuar, abre el enlace, responde 3 de tus preguntas de seguridad y crea una contraseña nueva.'),
    B.boton('Recuperar mi contraseña', paginaRecuperar(token)),
    B.datos([['Cuenta', email], ['Vence', `en ${minutos} minutos`]]),
    B.aviso('¿No lo pediste?', 'Ignora este correo: tu contraseña no cambia. Si se repite, avísale al administrador.', 'alerta'),
  ],
  texto: `Hola,\n\nRecibimos una solicitud para recuperar la contraseña de tu cuenta (${email}).\n`
    + `Abre este enlace (sirve una sola vez y vence en ${minutos} minutos), responde 3 de tus preguntas de seguridad y crea una contraseña nueva:\n\n`
    + `${paginaRecuperar(token)}\n\n¿No lo pediste? Ignora este correo: tu contraseña no cambia. Si se repite, avísale al administrador.`,
}));

// Cuando la cuenta no puede recuperarse sola (sin preguntas o con la recuperación detenida): sin dar la razón.
// EN: When the account cannot self-recover (no questions or recovery stopped): no reason given.
const recuperacionConAyuda = email => enviar(email, 'recupera tu contraseña', () => ({
  titulo: 'Pide ayuda para recuperar tu acceso',
  resumen: 'Tu cuenta no se puede recuperar por este medio en este momento.',
  bloques: [
    B.parrafo('Hola,'),
    B.parrafo('Recibimos una solicitud para recuperar la contraseña de tu cuenta, pero en este momento no es posible hacerlo por este medio.'),
    B.parrafo('Pídele al administrador del sistema que restablezca tu contraseña. Si eres personal de un proveedor, también puede hacerlo el titular de tu empresa.'),
    B.datos([['Cuenta', email]]),
    B.aviso('¿No lo pediste?', 'Ignora este correo: tu contraseña no cambia. Si se repite, avísale al administrador.', 'alerta'),
  ],
  texto: `Hola,\n\nRecibimos una solicitud para recuperar la contraseña de tu cuenta (${email}), pero en este momento no es posible hacerlo por este medio.\n`
    + 'Pídele al administrador del sistema que restablezca tu contraseña. Si eres personal de un proveedor, también puede hacerlo el titular de tu empresa.\n\n'
    + '¿No lo pediste? Ignora este correo: tu contraseña no cambia.',
}));

// A quienes pueden desbloquear: la recuperación de un administrador se detuvo tras 5 intentos fallidos.
// EN: To those who can unlock: an administrator's recovery stopped after 5 failed attempts.
const recuperacionAdminBloqueada = (para, cuenta) => {
  const cuando = ahora();
  return enviar(para, 'se detuvo la recuperación de un administrador', () => ({
    titulo: 'Se detuvo la recuperación de un administrador',
    resumen: `Hubo 5 intentos fallidos de recuperar la contraseña de ${cuenta}.`,
    bloques: [
      B.parrafo('Hola,'),
      B.parrafo('Alguien intentó 5 veces recuperar la contraseña de una cuenta de administrador sin acertar las preguntas de seguridad. Por seguridad, su recuperación quedó detenida.'),
      B.datos([['Cuenta', cuenta], ['Fecha y hora', cuando]]),
      B.pasos(['Confirma con la persona si fue ella.', 'Si fue ella, entra a Usuarios y pulsa «Desbloquear» en su cuenta.', 'Si no fue ella, deja la recuperación detenida y avísale.']),
      B.boton('Ingresar al sistema', enlace()),
    ],
    texto: `Hola,\n\nHubo 5 intentos fallidos de recuperar la contraseña de la cuenta de administrador ${cuenta} (${cuando}). Su recuperación quedó detenida.\n\n`
      + 'Qué sigue:\n  1. Confirma con la persona si fue ella.\n  2. Si fue ella, entra a Usuarios y pulsa «Desbloquear» en su cuenta.\n  3. Si no fue ella, deja la recuperación detenida y avísale.',
  }));
};


// ── Registro de empleados ── | EN: ── Employee sign-up ──
const paginaRegistro = token => enlace().replace(/\/login\.html$/, `/register.html#t=${token}`);
const fechaLarga = d => new Date(d).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long' });
const NO_PEDISTE = ['¿No lo pediste?', 'Ignora este correo: no se crea ninguna cuenta.', 'alerta'];

// El enlace para confirmar el correo (24 horas). | EN: The email-confirmation link (24 hours).
const registroConfirmar = (email, token, horas, nombre) => enviar(email, 'confirma tu correo', () => ({
  titulo: 'Confirma tu correo',
  resumen: `Pediste una cuenta en el sistema. Confirma tu correo para que tu solicitud llegue al administrador. El enlace vence en ${horas} horas.`,
  bloques: [
    B.parrafo(`Hola, ${nombre}:`),
    B.parrafo('Recibimos tu solicitud de cuenta. Para enviarla a revisión, confirma que este correo es tuyo.'),
    B.boton('Confirmar mi correo', paginaRegistro(token)),
    B.datos([['Correo', email], ['Vence', `en ${horas} horas`]]),
    B.aviso(...NO_PEDISTE),
  ],
  texto: `Hola, ${nombre}:\n\nRecibimos tu solicitud de cuenta. Para enviarla a revisión, confirma que este correo (${email}) es tuyo abriendo este enlace (vence en ${horas} horas):\n\n`
    + `${paginaRegistro(token)}\n\n¿No lo pediste? Ignora este correo: no se crea ninguna cuenta.`,
}));

// El correo ya tiene cuenta: no se dice en pantalla, solo aquí. | EN: The email already has an account.
const registroCuentaExistente = email => enviar(email, 'ya tienes cuenta', () => ({
  titulo: 'Ya tienes una cuenta',
  resumen: 'Pediste una cuenta nueva, pero este correo ya tiene una.',
  bloques: [
    B.parrafo('Hola,'),
    B.parrafo('Recibimos una solicitud de cuenta con este correo, pero ya tienes una. Entra con tu contraseña; si no la recuerdas, usa «¿Olvidaste tu contraseña?» en la pantalla de ingreso.'),
    B.datos([['Cuenta', email]]),
    B.boton('Ingresar al sistema', enlace()),
    B.aviso('¿No lo pediste?', 'Ignora este correo: tu cuenta no cambia.', 'alerta'),
  ],
  texto: `Hola,\n\nRecibimos una solicitud de cuenta con este correo (${email}), pero ya tienes una. Entra en ${enlace()} con tu contraseña; `
    + 'si no la recuerdas, usa «¿Olvidaste tu contraseña?».\n\n¿No lo pediste? Ignora este correo: tu cuenta no cambia.',
}));

// Ya tiene una en revisión, o una rechazada hace menos de 7 días.
// EN: One under review, or rejected less than 7 days ago.
const registroNoPosible = (email, hasta) => enviar(email, 'tu solicitud de cuenta', () => {
  const motivo = hasta ? `Tu solicitud anterior fue rechazada. Podrás pedir una cuenta de nuevo desde el ${fechaLarga(hasta)}.`
    : 'Ya tienes una solicitud de cuenta en revisión. Te avisaremos por correo cuando la respondan.';
  return {
    titulo: hasta ? 'Aún no puedes pedir otra cuenta' : 'Tu solicitud ya está en revisión',
    resumen: motivo,
    bloques: [B.parrafo('Hola,'), B.parrafo(motivo), B.datos([['Correo', email]]), B.aviso(...NO_PEDISTE)],
    texto: `Hola,\n\n${motivo}\n\n¿No lo pediste? Ignora este correo: no se crea ninguna cuenta.`,
  };
});

// Correo confirmado: la solicitud quedó en revisión. | EN: Email confirmed: the request is under review.
const registroRecibido = (email, nombre) => enviar(email, 'recibimos tu solicitud de cuenta', () => ({
  titulo: 'Recibimos tu solicitud',
  resumen: 'Tu correo quedó confirmado y tu solicitud ya está en revisión.',
  bloques: [
    B.parrafo(`Hola, ${nombre}:`),
    B.parrafo('Tu correo quedó confirmado y tu solicitud de cuenta ya está en revisión. Te avisaremos por correo cuando la respondan.'),
    B.datos([['Correo', email]]),
  ],
  texto: `Hola, ${nombre}:\n\nTu correo (${email}) quedó confirmado y tu solicitud de cuenta ya está en revisión. Te avisaremos por correo cuando la respondan.`,
}));

// A quienes crean usuarios: llegó una solicitud. | EN: To user creators: a request arrived.
const registroNuevo = (para, nombre, email) => enviar(para, 'nueva solicitud de cuenta', () => ({
  titulo: 'Nueva solicitud de cuenta',
  resumen: `${nombre} pidió una cuenta en el sistema.`,
  bloques: [
    B.parrafo('Hola,'),
    B.parrafo(`${nombre} pidió una cuenta desde la pantalla de ingreso y ya confirmó su correo.`),
    B.datos([['Persona', nombre], ['Correo', email]]),
    B.pasos(['Entra a Usuarios y abre «Solicitudes».', 'Revisa sus datos.', 'Apruébala eligiendo el rol, o recházala escribiendo el motivo.']),
    B.boton('Ingresar al sistema', enlace()),
  ],
  texto: `Hola,\n\n${nombre} (${email}) pidió una cuenta desde la pantalla de ingreso y ya confirmó su correo.\n\n`
    + 'Qué sigue:\n  1. Entra a Usuarios y abre «Solicitudes».\n  2. Revisa sus datos.\n  3. Apruébala eligiendo el rol, o recházala escribiendo el motivo.',
}));

const registroAprobado = (email, nombre, rol) => enviar(email, 'tu cuenta fue aprobada', () => ({
  titulo: 'Tu cuenta fue aprobada',
  resumen: 'Ya puedes entrar al sistema con tu correo y la contraseña que elegiste.',
  bloques: [
    B.parrafo(`Hola, ${nombre}:`),
    B.parrafo('Tu solicitud de cuenta fue aprobada. Entra con tu correo y la contraseña que elegiste al pedirla.'),
    B.datos([['Correo', email], ['Rol', rol]]),
    B.boton('Ingresar al sistema', enlace()),
    B.pasos(['Entra con tu correo y tu contraseña.', 'El sistema te pedirá elegir y responder tus preguntas de seguridad.']),
  ],
  texto: `Hola, ${nombre}:\n\nTu solicitud de cuenta fue aprobada (rol: ${rol}). Entra en ${enlace()} con tu correo (${email}) y la contraseña que elegiste.\n`
    + 'Al entrar, el sistema te pedirá elegir y responder tus preguntas de seguridad.',
}));

const registroRechazado = (email, nombre, motivo, hasta) => enviar(email, 'tu solicitud de cuenta', () => ({
  titulo: 'Tu solicitud de cuenta no fue aprobada',
  resumen: 'Revisaron tu solicitud y no fue aprobada.',
  bloques: [
    B.parrafo(`Hola, ${nombre}:`),
    B.parrafo('Revisaron tu solicitud de cuenta y no fue aprobada.'),
    B.datos([['Motivo', motivo], ['Puedes pedirla de nuevo desde', fechaLarga(hasta)]]),
  ],
  texto: `Hola, ${nombre}:\n\nRevisaron tu solicitud de cuenta y no fue aprobada.\nMotivo: ${motivo}\nPuedes pedirla de nuevo desde el ${fechaLarga(hasta)}.`,
}));

// ── Verificación en dos pasos ── | EN: ── Two-step verification ──
const NO_FUISTE = ['¿No fuiste tú?', 'Avísale de inmediato al administrador: alguien podría estar usando tu contraseña.', 'alerta'];
// cambio: activada, desactivada o reiniciada (por otra persona).
// EN: Activated, deactivated or reset (by someone else).
const dosPasos = (email, cambio) => {
  const cuando = ahora();
  const t = {
    activada: ['activaste la verificación en dos pasos', 'Verificación en dos pasos activada', 'Desde ahora, al entrar te pediremos también el código de tu aplicación del celular.'],
    desactivada: ['desactivaste la verificación en dos pasos', 'Verificación en dos pasos desactivada', 'Desde ahora, para entrar solo se pide tu contraseña.'],
    reiniciada: ['tu verificación en dos pasos fue reiniciada', 'Tu verificación en dos pasos fue reiniciada', 'El administrador la reinició: tus códigos anteriores ya no sirven y se cerraron tus sesiones. Si tu rol la exige, la configurarás de nuevo al entrar.'],
  }[cambio];
  return enviar(email, t[0], () => ({
    titulo: t[1], resumen: t[2],
    bloques: [B.parrafo('Hola,'), B.parrafo(t[2]), B.datos([['Cuenta', email], ['Fecha y hora', cuando]]),
      ...(cambio === 'reiniciada' ? [] : [B.aviso(...NO_FUISTE)]), B.boton('Ingresar al sistema', enlace())],
    texto: `Hola,\n\n${t[2]}\nCuenta: ${email}\nFecha y hora: ${cuando}\n\n${cambio === 'reiniciada' ? '' : `${NO_FUISTE[0]} ${NO_FUISTE[1]}`}`,
  }));
};
// Se usó un código de respaldo: quedan «restantes». | EN: A backup code was used.
const respaldoUsado = (email, restantes) => {
  const cuando = ahora();
  const quedan = restantes === 0 ? 'Ya no te quedan códigos de respaldo: genera otros en Mi perfil.' : `Te quedan ${restantes} ${restantes === 1 ? 'código' : 'códigos'} de respaldo.`;
  return enviar(email, 'usaste un código de respaldo', () => ({
    titulo: 'Usaste un código de respaldo',
    resumen: `Entraste con un código de respaldo el ${cuando}.`,
    bloques: [B.parrafo('Hola,'), B.parrafo(`Entraste a tu cuenta con uno de tus códigos de respaldo. Ese código ya no sirve. ${quedan}`),
      B.datos([['Cuenta', email], ['Fecha y hora', cuando]]),
      B.parrafo('Si perdiste el celular, entra a Mi perfil y configura de nuevo la verificación en dos pasos.'), B.aviso(...NO_FUISTE)],
    texto: `Hola,\n\nEntraste a tu cuenta (${email}) con uno de tus códigos de respaldo el ${cuando}. Ese código ya no sirve. ${quedan}\n`
      + `Si perdiste el celular, entra a Mi perfil y configura de nuevo la verificación en dos pasos.\n\n${NO_FUISTE[0]} ${NO_FUISTE[1]}`,
  }));
};

// Pedido a un proveedor (Órdenes de compra): el texto lo arma el negocio con su plantilla y el PDF va adjunto.
// No es un aviso automático: las respuestas van a «responder» (el correo de la empresa o el de quien lo envía).
// El asunto no lleva el número: el consecutivo es interno (está en el PDF). Las copias van ocultas.
// EN: An order to a supplier: the PDF is attached, replies go to «responder» and copies are blind.
const conFormato = t => esc(t).replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>');
const TIPOS_PEDIDO = {
  cotizacion: { asunto: 'solicitud de cotización', titulo: 'Solicitud de cotización', resumen: e => `${e} te pide una cotización.` },
  urgente: { asunto: 'pedido urgente', titulo: 'Pedido urgente', resumen: e => `${e} te hace un pedido urgente.` },
  pedido: { asunto: 'confirmación de pedido', titulo: 'Confirmación de pedido', resumen: e => `${e} te confirma un pedido.` },
  recibido: { asunto: 'recibimos tu entrega', titulo: 'Recibimos tu entrega', resumen: e => `${e} te cuenta lo que recibió.` },
};
async function pedido({ para, responder, tipo, texto, pdf, nombrePdf, copias = [] }) {
  const cfg = await ajustes.leer();
  if (!configurado(cfg)) return { estado: 'no_configurado' };
  const t = TIPOS_PEDIDO[tipo] || TIPOS_PEDIDO.cotizacion;
  const { nombre: empresa, logo } = await marca();
  const html = pagina({ empresa, conLogo: !!logo, titulo: t.titulo, resumen: t.resumen(empresa), responder,
    bloques: [`<p style="margin:0 0 14px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.6;color:#1f2a24;white-space:pre-line">${conFormato(texto)}</p>`,
      ...(pdf ? [B.aviso('Los productos van adjuntos', `En el PDF «${nombrePdf}» están los productos y las cantidades.`)] : [])] });
  return enviarCorreo(cfg, { para, asunto: `${empresa}: ${t.asunto}`, texto: texto.replace(/\*([^*\n]+)\*/g, '$1') + pieTexto(empresa, responder), html,
    enLinea: adjuntoLogo(logo), adjuntos: pdf ? [{ nombre: nombrePdf, tipo: 'application/pdf', contenido: pdf }] : [], responderA: responder, copiasOcultas: copias });
}

// Avisos del sistema sobre los pedidos, como los de un banco: cortos, con los datos del movimiento y un botón para
// verlo. No son mensajes entre personas: salen del buzón del sistema y no se responden. El texto lo arma este archivo
// según el evento; el negocio solo manda los datos. Al proveedor: cotización pedida, pedido urgente, cambios
// pedidos, pasó a pedido (con el PDF) y anulado. A la empresa: el proveedor respondió, no pudo cotizar o confirmó.
// EN: System notices about orders, bank-style: short, with the data and a button; not person-to-person messages.
const enlaceApp = ruta => `${(process.env.APP_ORIGENES || '').split(',')[0].trim() || `http://localhost:${process.env.APP_PORT || 3000}`}/app.html#/${ruta}`;
const AVISOS_PEDIDO = {
  cotizacion: { asunto: 'te pidieron una cotización', titulo: 'Te pidieron una cotización', a: 'proveedor',
    resumen: e => `${e} te pide precios y disponibilidad.`, boton: 'Responder la cotización',
    texto: e => `${e} te pidió una cotización. Respóndela en el sistema con tus precios, cuántas puedes entregar y la fecha.` },
  urgente: { asunto: 'te hicieron un pedido urgente', titulo: 'Te hicieron un pedido urgente', a: 'proveedor',
    resumen: e => `${e} te hace un pedido urgente.`, boton: 'Confirmar el pedido',
    texto: e => `${e} te hizo un pedido urgente. Confírmalo en el sistema con la fecha de entrega.` },
  cambios: { asunto: 'te pidieron cambios en la cotización', titulo: 'Te pidieron cambios en tu cotización', a: 'proveedor',
    resumen: e => `${e} te pide cambios en tu cotización.`, boton: 'Responder de nuevo',
    texto: e => `${e} revisó tu cotización y te pide cambios. Mira la nota y responde de nuevo en el sistema.` },
  pedido: { asunto: 'tu cotización pasó a pedido', titulo: 'Tu cotización pasó a pedido', a: 'proveedor',
    resumen: e => `${e} aceptó tu cotización.`, boton: 'Confirmar el pedido',
    texto: e => `${e} aceptó tu cotización y la pasó a pedido. Confírmalo en el sistema con la fecha de entrega. El pedido va adjunto en PDF.` },
  anulado: { asunto: 'un pedido fue anulado', titulo: 'Un pedido fue anulado', a: 'proveedor',
    resumen: e => `${e} anuló un pedido.`, boton: 'Ver el pedido',
    texto: e => `${e} anuló este pedido: ya no hay que entregarlo.` },
  recibido: { asunto: 'recibimos tu pedido', titulo: 'Recibimos tu pedido', a: 'proveedor',
    resumen: e => `${e} registró lo que llegó de tu pedido.`, boton: 'Ver el pedido',
    texto: e => `${e} registró lo que llegó de este pedido. Aquí está lo recibido y lo que falta.` },
  respondida: { asunto: 'el proveedor respondió la cotización', titulo: 'El proveedor respondió la cotización', a: 'empresa',
    resumen: (e, d) => `${d.proveedor} respondió la cotización.`, boton: 'Ver la cotización',
    texto: (e, d) => `${d.proveedor} respondió la cotización. Revísala y pásala a pedido o pide cambios.` },
  rechazada: { asunto: 'el proveedor no puede cotizar', titulo: 'El proveedor no puede cotizar', a: 'empresa',
    resumen: (e, d) => `${d.proveedor} no puede cotizar.`, boton: 'Ver el pedido',
    texto: (e, d) => `${d.proveedor} dijo que no puede cotizar este pedido. Puedes pedirle cambios o anularlo.` },
  confirmada: { asunto: 'el proveedor confirmó el pedido', titulo: 'El proveedor confirmó el pedido', a: 'empresa',
    resumen: (e, d) => `${d.proveedor} confirmó el pedido.`, boton: 'Ver el pedido',
    texto: (e, d) => `${d.proveedor} confirmó el pedido.` },
};
// d = { pedido_id, codigo, proveedor, filas: [[etiqueta, valor]], nota } (ya revisados por la ruta).
// EN: d = { pedido_id, codigo, proveedor, filas, nota } (already checked by the route).
async function avisoPedido({ para, evento, d, pdf = null }) {
  const cfg = await ajustes.leer();
  if (!configurado(cfg)) return { estado: 'no_configurado' };
  const a = AVISOS_PEDIDO[evento];
  const { nombre: empresa, logo } = await marca();
  const url = enlaceApp(`${a.a === 'proveedor' ? 'pedidos' : 'ordenes'}?id=${d.pedido_id}`);
  const filas = [['Pedido', d.codigo], ...(a.a === 'empresa' ? [['Proveedor', d.proveedor]] : []), ...d.filas, ['Fecha y hora', ahora()]];
  const nota = d.nota ? [B.aviso(a.a === 'proveedor' ? `Nota de ${empresa}` : `Nota de ${d.proveedor}`, d.nota)] : [];
  const html = pagina({ empresa, conLogo: !!logo, titulo: a.titulo, resumen: a.resumen(empresa, d), enlace: url,
    bloques: [B.parrafo(a.texto(empresa, d)), B.datos(filas), ...nota, B.boton(a.boton, url),
      ...(pdf ? [B.parrafo('El pedido va adjunto en PDF.')] : [])] });
  const texto = `${a.texto(empresa, d)}\n\n${filas.map(([k, v]) => `  ${k}: ${v}`).join('\n')}${d.nota ? `\n\nNota: ${d.nota}` : ''}\n\n${a.boton}: ${url}`;
  return enviarCorreo(cfg, { para: para[0], copiasOcultas: para.slice(1), asunto: `${empresa}: ${a.asunto} (${d.codigo})`, texto: texto + pieTexto(empresa), html,
    enLinea: adjuntoLogo(logo), ...(pdf ? { adjuntos: [{ nombre: `${d.codigo}.pdf`, tipo: 'application/pdf', contenido: pdf }] } : {}) });
}

module.exports = { AVISOS_PEDIDO, avisoPedido, claveTemporal, claveCambiada, prueba, contactoNuevo, contactoCambiado, solicitudPermiso, solicitudRespondida, enlaceRecuperacion, recuperacionConAyuda, recuperacionAdminBloqueada,
  registroConfirmar, registroCuentaExistente, registroNoPosible, registroRecibido, registroNuevo, registroAprobado, registroRechazado, dosPasos, respaldoUsado, pedido };
