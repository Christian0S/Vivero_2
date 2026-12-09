// Bitácora de seguridad (solo inserción: nadie puede alterarla desde la aplicación).
// EN: Security log (insert-only: nobody can alter it from the app).
const evento = (db, req, { cuentaId = null, email = null, tipo, actorId = null, detalle = null }) =>
  db.run('INSERT INTO "BitacoraSeguridad"("BitSegCueId", "BitSegEmaInt", "BitSegTip", "BitSegIp", "BitSegAge", "BitSegActCueId", "BitSegDet") VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [cuentaId, email, tipo, req.ip, String(req.get('user-agent') || '').slice(0, 200), actorId, detalle])
    .catch(e => console.error('BitacoraSeguridad:', e.message));
module.exports = { evento };
