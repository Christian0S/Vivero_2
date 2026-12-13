// Cliente único de la API: si el token de acceso vence, renueva la sesión (una vez) y reintenta.
// EN: Single API client: if the access token expires, refreshes the session (once) and retries.
// datos: la respuesta completa del servidor (p. ej. «campo», el dato que falló). | EN: datos: the full server reply.
export class ErrorApi extends Error {
  constructor(status, message, datos = null) { super(message); this.status = status; this.datos = datos; }
}
const dormir = ms => new Promise(r => setTimeout(r, ms));

// Una sola renovación a la vez aunque varias peticiones fallen juntas.
// EN: Only one refresh at a time even if several requests fail together.
let refrescando = null;
const refrescar = () => (refrescando ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
  .then(r => r.status).catch(() => 0).finally(() => { refrescando = null; }));

async function enviar(ruta, method, body, blob, headers = {}) {
  let respuesta;
  try {
    respuesta = await fetch('/api' + ruta, { method, credentials: 'same-origin',
      headers: { ...(blob ? { 'Content-Type': blob.type } : body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: blob ?? (body ? JSON.stringify(body) : undefined) });
  } catch { throw new ErrorApi(0, 'No hay conexión con el servidor'); }
  return { res: respuesta, data: await respuesta.json().catch(() => null) };
}

// Guardados en curso (todo lo que no es GET). La interfaz lo usa para ignorar dobles clics y dobles envíos (ver ui.js):
// mientras se guarda y un momento después (el doble clic puede caer en el formulario ya repintado).
let guardando = 0, terminoEn = 0;
export const guardadoEnCurso = () => guardando > 0 || Date.now() - terminoEn < 600;

export async function api(ruta, opciones = {}) {
  if ((opciones.method || 'GET') === 'GET') return pedir(ruta, opciones);
  guardando++;
  try { return await pedir(ruta, opciones); } finally { guardando--; terminoEn = Date.now(); }
}

async function pedir(ruta, { method = 'GET', body, blob, headers } = {}) {
  let { res: respuesta, data: datos } = await enviar(ruta, method, body, blob, headers);
  if (respuesta.status === 401 && !ruta.startsWith('/auth/')) {
    const estado = await refrescar();
    // Otra pestaña acaba de renovar: sus cookies ya sirven. | EN: Another tab just refreshed: its cookies work now.
    if (estado === 409) await dormir(400);
    if (estado === 200 || estado === 409) ({ res: respuesta, data: datos } = await enviar(ruta, method, body, blob, headers));
  }
  if (!respuesta.ok) {
    if (respuesta.status === 401 && !ruta.startsWith('/auth/') && location.pathname.endsWith('app.html')) location.replace('/login.html');
    throw new ErrorApi(respuesta.status, datos?.error || 'Ocurrió un error inesperado', datos);
  }
  return datos;
}

// Descarga un archivo que genera el servidor (POST con JSON), p. ej. la exportación de la auditoría.
// Devuelve { blob, nombre, huella } (nombre y huella vienen en las cabeceras X-Archivo y X-Huella).
// EN: Downloads a server-generated file (POST with JSON). Returns { blob, nombre, huella }.
export async function apiArchivo(ruta, body) {
  guardando++;
  try {
    const ir = () => fetch('/api' + ruta, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .catch(() => { throw new ErrorApi(0, 'No hay conexión con el servidor'); });
    let r = await ir();
    if (r.status === 401) {
      const estado = await refrescar();
      if (estado === 409) await dormir(400);
      if (estado === 200 || estado === 409) r = await ir();
    }
    if (!r.ok) { const d = await r.json().catch(() => null); throw new ErrorApi(r.status, d?.error || 'Ocurrió un error inesperado', d); }
    return { blob: await r.blob(), nombre: r.headers.get('X-Archivo') || 'archivo', huella: r.headers.get('X-Huella') };
  } finally { guardando--; terminoEn = Date.now(); }
}
