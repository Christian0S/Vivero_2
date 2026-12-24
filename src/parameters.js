// Valores de la tabla Parametro, compartidos por dos pantallas:
//   - Empresa: los datos (empresa.*) y las imágenes (imagen.* y el logo);
//   - Parámetros: lo demás (inventario, pedidos, alertas y seguridad).
// Cada valor se valida según su tipo y cada cambio queda en la auditoría.
// EN: Parametro values shared by two screens: Company (empresa.*, imagen.*) and Settings (the rest).
const TEL = /^\+?[0-9 ()-]{7,20}$/, WA = /^\+[1-9][0-9]{7,14}$/, EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// ¿El parámetro es de la pantalla Empresa? | EN: Does the setting belong to the Company screen?
const esDeEmpresa = clave => /^(empresa|imagen)\./.test(clave);

function validar(p, v) {
  switch (p.tipo) {
    case 'texto': return v.length > 120 ? 'Máximo 120 caracteres' : null;
    case 'parrafo': return v.length > 300 ? 'Máximo 300 caracteres' : /[<>]/.test(v) ? 'No uses los signos < ni >' : null;
    case 'telefono': return v === '' || TEL.test(v) ? null : 'Teléfono no válido';
    case 'whatsapp': return v === '' || WA.test(v) ? null : 'Escríbelo con indicativo, por ejemplo +57 300 123 4567';
    case 'correo': return v === '' || EMAIL.test(v) ? null : 'Correo no válido';
    case 'si_no': return v === 'si' || v === 'no' ? null : 'Elige «Sí» o «No»';
    case 'entero': case 'decimal': {
      if (!(p.tipo === 'entero' ? /^\d{1,5}$/ : /^\d{1,3}(\.\d{1,2})?$/).test(v)) return 'Número no válido';
      const n = Number(v);
      if (p.minimo !== null && n < p.minimo) return `Debe ser al menos ${p.minimo}`;
      if (p.maximo !== null && n > p.maximo) return `Debe ser como máximo ${p.maximo}`;
      return null;
    }
    default: return 'Tipo desconocido';
  }
}

const COLUMNAS = '"ParCla", "ParVal", "ParTip", "ParGru", "ParDes", "ParAyu", "ParMin", "ParMax", "ParPub", "ParOrd", "ParActEn"';
// Los de una pantalla, en el orden de la base. | EN: One screen's settings, in database order.
const listar = async (negocio, deEmpresa) => (await negocio.all(`SELECT ${COLUMNAS} FROM "Parametro" ORDER BY "ParOrd", "ParCla"`))
  .filter(p => esDeEmpresa(p.clave) === deEmpresa);

// En la auditoría sale con su nombre en palabras y «antes → después» (sin antes: solo el valor nuevo).
// EN: Audited with its readable name and «before → after» (without before: just the new value).
const auditar = async (negocio, req, clave, valor, antes) => {
  const nombre = (await negocio.get('SELECT "ParDes" FROM "Parametro" WHERE "ParCla" = $1', [clave]))?.descripcion || clave;
  await negocio.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'parametro_modificado', 'parametro', $2)`,
    [req.usuario.id, JSON.stringify({ parametro_clave: clave, [nombre]: antes === undefined ? valor : [antes, valor] })]);
};

// Una imagen de la empresa: la auditoría dice cuál y qué pasó, no la ruta del archivo.
// EN: A company image: the audit says which one and what happened, not the file path.
const auditarImagen = async (negocio, req, clave, quitada) => {
  const nombre = (await negocio.get('SELECT "ParDes" FROM "Parametro" WHERE "ParCla" = $1', [clave]))?.descripcion || clave;
  await negocio.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1, 'imagen_cambiada', 'parametro', $2)`,
    [req.usuario.id, JSON.stringify({ parametro_clave: clave, imagen: nombre, cambio: quitada ? 'Volvió a la de instalación' : 'Se subió una nueva' })]);
};

// Guarda un valor de la pantalla que corresponde. Devuelve { status, error } o { clave, valor }.
// EN: Saves a value from its own screen. Returns { status, error } or { clave, valor }.
async function guardar(negocio, req, clave, cuerpo, deEmpresa) {
  const p = await negocio.get('SELECT "ParCla", "ParVal", "ParTip", "ParMin", "ParMax" FROM "Parametro" WHERE "ParCla" = $1', [clave]);
  if (!p) return { status: 404, error: 'El parámetro no existe' };
  if (esDeEmpresa(p.clave) !== deEmpresa) return { status: 404, error: deEmpresa ? 'Ese valor no es de la empresa: está en Parámetros' : 'Ese valor se cambia en la pantalla Empresa' };
  if (p.tipo === 'imagen') return { status: 400, error: 'Las imágenes se cambian con su botón «Cambiar»' };
  if (typeof cuerpo?.valor !== 'string') return { status: 400, error: 'Falta el valor' };
  let valor = cuerpo.valor.trim();
  // Se guarda compacto: +573001234567. | EN: Stored compact: +573001234567.
  if (p.tipo === 'whatsapp') valor = valor.replace(/[\s()-]/g, '');
  // Los decimales se escriben con coma, como en el resto de la aplicación. | EN: Decimals use a comma, as elsewhere.
  if (p.tipo === 'decimal') valor = valor.replace(',', '.');
  const problema = validar(p, valor);
  if (problema) return { status: 400, error: problema };
  await negocio.run('UPDATE "Parametro" SET "ParVal" = $1, "ParActPor" = $2, "ParActEn" = now() WHERE "ParCla" = $3', [valor, req.usuario.id, p.clave]);
  if (valor !== p.valor) await auditar(negocio, req, p.clave, valor, p.valor);
  // Los minutos sin actividad aplican ya. | EN: Idle minutes apply at once.
  if (p.clave === 'seguridad.minutos_inactividad') require('./session-guard').olvidarMinutos();
  return { clave: p.clave, valor };
}

module.exports = { validar, listar, guardar, auditar, auditarImagen };
