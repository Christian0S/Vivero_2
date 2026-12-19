// Reenvía /api/auth/* al servicio de identidad (para que el navegador vea un solo origen y las cookies funcionen).
// En producción esto lo hace el proxy inverso (Caddy); aquí es la versión mínima para desarrollo.
module.exports = () => async (req, res) => {
  const base = process.env.IDENTIDAD_URL || 'http://127.0.0.1:3001';
  const cabeceras = { cookie: req.get('cookie') || '', 'user-agent': req.get('user-agent') || '', 'x-forwarded-for': req.ip };
  if (req.get('origin')) cabeceras.origin = req.get('origin');
  // 6J: los minutos sin actividad (Parámetros); la cabecera del navegador nunca pasa. | EN: 6J: idle minutes; the browser's header never passes.
  Object.assign(cabeceras, await require('../session-guard').cabecera());
  let cuerpo;
  if (!['GET', 'HEAD'].includes(req.method)) { cabeceras['content-type'] = 'application/json'; cuerpo = JSON.stringify(req.body ?? {}); }
  let r;
  try { r = await fetch(base + req.originalUrl, { method: req.method, headers: cabeceras, body: cuerpo, redirect: 'manual', signal: AbortSignal.timeout(10000) }); }
  catch { return res.status(502).json({ error: 'El servicio de identidad no está disponible' }); }
  const cookies = r.headers.getSetCookie();
  if (cookies.length) res.append('Set-Cookie', cookies);
  res.status(r.status).type('application/json').send(Buffer.from(await r.arrayBuffer()));
};
