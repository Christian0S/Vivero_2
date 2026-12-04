// Bloqueo por intentos fallidos: 5 fallos con el mismo correo en 15 minutos bloquean ese correo.
// Cuentan solo los fallos posteriores al último ingreso correcto o al último desbloqueo del administrador
// (el desbloqueo es un evento más en la bitácora: no se borra el historial).
const INTENTOS = 5, MINUTOS = 15;

// Hasta cuándo está bloqueado el correo de la expresión SQL `correo` (en minúsculas), o NULL si no lo está.
// El bloqueo dura hasta que el 5.º fallo más reciente cumple 15 minutos.
const hastaSql = correo => `(SELECT e."BitSegCreEn" + interval '${MINUTOS} minutes' FROM "BitacoraSeguridad" e
  WHERE e."BitSegTip" = 'login_fallido' AND lower(e."BitSegEmaInt") = ${correo} AND e."BitSegCreEn" > now() - interval '${MINUTOS} minutes'
    AND e."BitSegCreEn" > COALESCE((SELECT max(x."BitSegCreEn") FROM "BitacoraSeguridad" x
      WHERE x."BitSegTip" IN ('login_ok', 'desbloqueo') AND lower(x."BitSegEmaInt") = ${correo}), '-infinity'::timestamptz)
  ORDER BY e."BitSegCreEn" DESC OFFSET ${INTENTOS - 1} LIMIT 1)`;

const bloqueadoHasta = async (db, email) => (await db.get(`SELECT ${hastaSql('$1')} AS hasta`, [String(email).toLowerCase()])).hasta;

module.exports = { INTENTOS, MINUTOS, hastaSql, bloqueadoHasta };
