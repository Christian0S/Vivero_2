// Cliente del servicio de identidad para la API del negocio. Reenvía el token de quien hace la petición:
// allá se verifica de nuevo la firma y el permiso (defensa en profundidad).
// campo: el dato que falló (p. ej. en la pantalla Correo), para marcarlo en el formulario.
// EN: campo: the field that failed (e.g. on the Mail screen), so the form can mark it.
class ErrorServicio extends Error { constructor(msg, status, campo) { super(msg); this.status = status; this.servicio = true; this.campo = campo; } }

async function identidad(req, method, ruta, body, ms = 10000) {
  let r;
  try {
    r = await fetch((process.env.IDENTIDAD_URL || 'http://127.0.0.1:3001') + '/interno' + ruta, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${req.cookies.access}`, ...(await require('./session-guard').cabecera()) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(ms) });
  } catch { throw new ErrorServicio('El servicio de identidad no está disponible', 502); }
  const datos = await r.json().catch(() => null);
  if (!r.ok) throw new ErrorServicio(datos?.error || 'Error en el servicio de identidad', r.status, datos?.campo);
  return datos;
}

module.exports = { identidad, ErrorServicio };
