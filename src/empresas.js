// Paso 5B.4: cuentas de las empresas proveedoras.
// Cada empresa tiene hasta dos cuentas, ambas con rol Proveedor:
//   - CONTACTO (Proveedor.PrvCueId; en pantalla «Personal», 5B.10): la del día a día; sus datos personales son los de la persona de contacto actual.
//   - TITULAR (Proveedor.PrvTitCueId): dueño o representante; además puede cambiar a la persona de contacto.
// Nada se borra: cada persona que fue contacto o titular queda en ProveedorContacto con sus datos y su fecha de salida.
const { identidad, ErrorServicio } = require('./identidad');

const COLUMNA = { contacto: '"PrvCueId"', titular: '"PrvTitCueId"' };
const TIPOS = Object.keys(COLUMNA);

// Empresa de una cuenta (sea contacto o titular), con el tipo de cuenta. null si no es de ninguna.
const empresaDeCuenta = (negocio, cuentaId) => negocio.get(`SELECT "PrvId", "PrvNom", "PrvAct", "PrvLogArc", "PrvCueId", "PrvTitCueId",
    CASE WHEN "PrvCueId" = $1 THEN 'contacto' ELSE 'titular' END AS tipo_cuenta
  FROM "Proveedor" WHERE $1 IN ("PrvCueId", "PrvTitCueId")`, [cuentaId]);

const PERFIL = 'SELECT "PerNom", "PerApe", "PerTel", "PerTipDoc", "PerNumDoc", "PerCar", "PerCiu", "PerDir" FROM "Perfil" WHERE "PerCueId" = $1';

// Abre la fila de la persona que empieza a usar la cuenta (con la copia de sus datos de hoy)
async function abrir(t, { proveedorId, tipo, cuentaId, porId, email = null }) {
  const f = await t.get(PERFIL, [cuentaId]) || {};
  await t.run(`INSERT INTO "ProveedorContacto" ("PrvConPrvId", "PrvConTip", "PrvConCueId", "PrvConNom", "PrvConApe", "PrvConTel", "PrvConEma",
      "PrvConTipDoc", "PrvConNumDoc", "PrvConCar", "PrvConCiu", "PrvConDir", "PrvConRegPor") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
  [proveedorId, tipo, cuentaId, f.nombre || '', f.apellidos || '', f.telefono ?? null, email, f.tipo_doc ?? null, f.numero_doc ?? null, f.cargo ?? null, f.ciudad ?? null, f.direccion ?? null, porId]);
}

// Cierra la fila vigente (queda inactiva, con fecha de salida y la copia FINAL de sus datos: pudo editarlos en Mi perfil)
async function cerrar(t, { proveedorId, tipo, porId, email = null }) {
  const v = await t.get('SELECT "PrvConId", "PrvConCueId" FROM "ProveedorContacto" WHERE "PrvConPrvId" = $1 AND "PrvConTip" = $2 AND "PrvConHas" IS NULL', [proveedorId, tipo]);
  if (!v) return;
  const f = await t.get(PERFIL, [v.cuenta_id]);
  await t.run(`UPDATE "ProveedorContacto" SET "PrvConHas" = now(), "PrvConFinPor" = $2, "PrvConEma" = COALESCE($3, "PrvConEma")
      ${f ? ', "PrvConNom" = $4, "PrvConApe" = $5, "PrvConTel" = $6, "PrvConTipDoc" = $7, "PrvConNumDoc" = $8, "PrvConCar" = $9, "PrvConCiu" = $10, "PrvConDir" = $11' : ''}
    WHERE "PrvConId" = $1`,
  [v.id, porId, email, ...(f ? [f.nombre || '', f.apellidos || '', f.telefono, f.tipo_doc, f.numero_doc, f.cargo, f.ciudad, f.direccion] : [])]);
}

// Deja la cuenta vinculada solo a empresaId como «tipo» (o a ninguna, con empresaId null) y lleva el historial.
async function vincular(negocio, { cuentaId, empresaId, tipo = 'contacto', porId }) {
  if (!TIPOS.includes(tipo)) throw new Error(`Tipo de cuenta inválido: ${tipo}`);
  await negocio.tx(async t => {
    // Vínculos actuales de la cuenta que ya no corresponden: se quitan y su persona queda inactiva en el historial
    for (const tp of TIPOS) {
      const viejos = await t.all(`SELECT "PrvId" FROM "Proveedor" WHERE ${COLUMNA[tp]} = $1 AND NOT ("PrvId" IS NOT DISTINCT FROM $2 AND $3 = '${tp}')`, [cuentaId, empresaId, tipo]);
      for (const e of viejos) {
        await cerrar(t, { proveedorId: e.id, tipo: tp, porId });
        await t.run(`UPDATE "Proveedor" SET ${COLUMNA[tp]} = NULL WHERE "PrvId" = $1`, [e.id]);
      }
    }
    if (!empresaId) return;
    const ya = await t.get(`SELECT 1 FROM "Proveedor" WHERE "PrvId" = $1 AND ${COLUMNA[tipo]} = $2`, [empresaId, cuentaId]);
    if (ya) return;
    await cerrar(t, { proveedorId: empresaId, tipo, porId });   // si la empresa tenía otra cuenta de ese tipo (no debería: se valida antes)
    await t.run(`UPDATE "Proveedor" SET ${COLUMNA[tipo]} = $1 WHERE "PrvId" = $2`, [cuentaId, empresaId]);
    await abrir(t, { proveedorId: empresaId, tipo, cuentaId, porId });
  });
}

// Cambio de la persona de contacto (lo hace el titular desde Mi empresa o el administrador desde Usuarios).
// La cuenta (de la empresa) sigue; identidad le da una clave temporal, cierra las sesiones de quien atendía antes,
// le envía la clave a la persona nueva y avisa a quienes administran proveedores y al titular.
// Aquí: la persona anterior queda INACTIVA en el historial (con todos sus datos) y la nueva queda vigente.
async function cambiarContacto(negocio, req, { empresa, datos, email }) {
  const cuentaId = empresa.cuenta_id;
  const antes = await negocio.get(PERFIL, [cuentaId]);
  const nombreAntes = `${antes?.nombre ?? ''} ${antes?.apellidos ?? ''}`.trim();
  const despues = `${datos.nombre} ${datos.apellidos}`;
  // Primero identidad: si rechaza (correo repetido, permiso), no se toca nada aquí
  const out = await identidad(req, 'POST', `/cuentas/${cuentaId}/nuevo-contacto`, {
    ...(email !== undefined ? { email } : {}), empresa: empresa.nombre, antes: nombreAntes, despues, titularId: empresa.titular_id || null }, 40000);
  await negocio.tx(async t => {
    await cerrar(t, { proveedorId: empresa.id, tipo: 'contacto', porId: req.user.id, email: out.emailAnterior });
    // La cuenta queda con los datos de la persona nueva; los del anterior quedaron guardados en el historial
    await t.run(`UPDATE "Perfil" SET "PerNom" = $1, "PerApe" = $2, "PerTel" = $3, "PerTipDoc" = NULL, "PerNumDoc" = NULL, "PerCar" = NULL,
      "PerCiu" = NULL, "PerDir" = NULL, "PerFotId" = NULL WHERE "PerCueId" = $4`, [datos.nombre, datos.apellidos, datos.telefono || null, cuentaId]);
    await abrir(t, { proveedorId: empresa.id, tipo: 'contacto', cuentaId, porId: req.user.id, email: out.email });
    await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, 'contacto_cambiado', 'proveedor', $2, $3)`,
      [req.user.id, empresa.id, JSON.stringify({ empresa: empresa.nombre, cuenta: out.email, antes: nombreAntes, despues, por: out.por })]);
  });
  return out;
}

// La empresa no tiene cuenta del PERSONAL (en la base, «contacto») y la crea su TITULAR (Mi empresa) o el administrador
// (5B.10: Usuarios o Proveedores). Identidad crea la cuenta (rol Proveedor); con el titular, antes confirma con el negocio que
// es titular de una empresa sin personal. Aquí se guardan los datos de la persona, se vincula y se abre su fila en el historial.
async function agregarContacto(negocio, req, { empresa, datos, email }) {
  const despues = `${datos.nombre} ${datos.apellidos}`;
  const out = await identidad(req, 'POST', '/cuentas/contacto-empresa', { email, despues, empresa: empresa.nombre, titularId: empresa.titular_id || null }, 40000);
  await negocio.tx(async t => {
    await t.run('INSERT INTO "Perfil" ("PerCueId", "PerNom", "PerApe", "PerTel") VALUES ($1,$2,$3,$4)', [out.id, datos.nombre, datos.apellidos, datos.telefono || null]);
    const n = await t.run('UPDATE "Proveedor" SET "PrvCueId" = $1 WHERE "PrvId" = $2 AND "PrvCueId" IS NULL', [out.id, empresa.id]);
    if (!n.rowCount) throw new ErrorServicio(`${empresa.nombre} ya tiene personal`, 409);   // otra la vinculó en el mismo instante
    await abrir(t, { proveedorId: empresa.id, tipo: 'contacto', cuentaId: out.id, porId: req.user.id, email: out.email });
    await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, 'contacto_cambiado', 'proveedor', $2, $3)`,
      [req.user.id, empresa.id, JSON.stringify({ empresa: empresa.nombre, cuenta: out.email, antes: '', despues, por: out.por })]);
  });
  return out;
}

// Historial de una empresa: titular y contactos, vigentes primero y luego del más reciente al más antiguo
const historial = (negocio, proveedorId) => negocio.all(`SELECT "PrvConId", "PrvConTip", "PrvConNom", "PrvConApe", "PrvConTel", "PrvConEma", "PrvConCar",
    "PrvConDes", "PrvConHas", ("PrvConHas" IS NULL) AS vigente
  FROM "ProveedorContacto" WHERE "PrvConPrvId" = $1 ORDER BY ("PrvConHas" IS NULL) DESC, "PrvConTip", COALESCE("PrvConHas", "PrvConDes") DESC, "PrvConId" DESC`, [proveedorId]);

module.exports = { empresaDeCuenta, vincular, cambiarContacto, agregarContacto, historial, TIPOS };
