// Solicitudes de categoría del proveedor. El proveedor solo usa las categorías de su empresa; si necesita otra, la
// pide desde «Mis artículos» y quien edita proveedores la aprueba (se agrega a la empresa) o la rechaza con motivo.
// Las dos cosas quedan en la auditoría y en la campana. Si el vivero le agrega esa categoría por otro camino (ficha
// del proveedor o Inventario), la solicitud pendiente queda aprobada sola.
const DIAS_RESPUESTA = 30;   // Días que el proveedor ve la respuesta. | EN: Days the supplier sees the answer.

const SELECT = `s."SolCatId", s."SolCatPrvId", p."PrvNom" AS empresa, s."SolCatCatId", c."CatNom" AS categoria, s."SolCatNot", s."SolCatEst",
  s."SolCatCreEn", s."SolCatResEn", s."SolCatMot",
  nullif(trim(coalesce(f."PerNom", '') || ' ' || coalesce(f."PerApe", '')), '') AS pedida_por_nombre`;
const FROM = `FROM "SolicitudCategoria" s JOIN "Proveedor" p ON p."PrvId" = s."SolCatPrvId" JOIN "Categoria" c ON c."CatId" = s."SolCatCatId"
  LEFT JOIN "Perfil" f ON f."PerCueId" = s."SolCatCrePor"`;

const auditar = (t, cuentaId, accion, proveedorId, detalle) => t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet")
  VALUES ($1, $2, 'proveedor', $3, $4)`, [cuentaId, accion, proveedorId, JSON.stringify(detalle)]);

// Las pendientes cuya categoría ya es del proveedor quedan aprobadas (se llama tras agregar categorías).
// EN: Pending requests whose category the supplier already has become approved (called after adding categories).
const cerrarResueltas = (t, cuentaId) => t.run(`UPDATE "SolicitudCategoria" s SET "SolCatEst" = 'aprobada', "SolCatResPor" = $1, "SolCatResEn" = now()
  WHERE s."SolCatEst" = 'pendiente' AND EXISTS (SELECT 1 FROM "ProveedorCategoria" pc WHERE pc."PrvCatPrvId" = s."SolCatPrvId" AND pc."PrvCatCatId" = s."SolCatCatId")`,
[cuentaId]);

const esDeLaEmpresa = async (q, proveedorId, categoriaId) =>
  !!(await q.get('SELECT 1 FROM "ProveedorCategoria" WHERE "PrvCatPrvId" = $1 AND "PrvCatCatId" = $2', [proveedorId, categoriaId]));

// Del proveedor: las pendientes y las respondidas en los últimos 30 días.
// EN: The supplier's own: pending ones and those answered in the last 30 days.
const delProveedor = (q, proveedorId) => q.all(`SELECT ${SELECT} ${FROM} WHERE s."SolCatPrvId" = $1
  AND (s."SolCatEst" = 'pendiente' OR s."SolCatResEn" > now() - interval '${DIAS_RESPUESTA} days') ORDER BY s."SolCatId" DESC`, [proveedorId]);

// Para quien edita proveedores: todas las pendientes, la más vieja primero.
// EN: For supplier editors: every pending request, oldest first.
const pendientes = q => q.all(`SELECT ${SELECT} ${FROM} WHERE s."SolCatEst" = 'pendiente' ORDER BY s."SolCatId"`);

// El proveedor pide una categoría (con nota opcional). Devuelve { fila } o { status, error }.
// EN: The supplier asks for a category (optional note). Returns { fila } or { status, error }.
async function pedir(negocio, req, empresa, b) {
  const extra = Object.keys(b).filter(k => k !== 'categoria_id' && k !== 'nota');
  if (extra.length) return { status: 400, error: `No puedes enviar: ${extra.join(', ')}` };
  const id = b.categoria_id;
  const c = Number.isInteger(id) && id > 0 && await negocio.get('SELECT "CatId", "CatNom", "CatAct" FROM "Categoria" WHERE "CatId" = $1', [id]);
  if (!c || !c.activo) return { status: 400, error: 'Elige una categoría de la lista' };
  const nota = b.nota == null ? '' : typeof b.nota === 'string' ? b.nota.trim().replace(/\s+/g, ' ') : null;
  if (nota === null || nota.length > 300) return { status: 400, error: 'La nota admite hasta 300 caracteres' };
  if (await esDeLaEmpresa(negocio, empresa.id, c.id)) return { status: 409, error: `«${c.nombre}» ya es de tu empresa` };
  try {
    return await negocio.tx(async t => {
      const n = await t.get(`INSERT INTO "SolicitudCategoria"("SolCatPrvId", "SolCatCatId", "SolCatNot", "SolCatCrePor") VALUES ($1, $2, $3, $4) RETURNING "SolCatId"`,
        [empresa.id, c.id, nota || null, req.usuario.id]);
      await auditar(t, req.usuario.id, 'categoria_solicitada', empresa.id, { solicitud: n.id, empresa: empresa.nombre, categoria: c.nombre, nota: nota || undefined });
      return { fila: await t.get(`SELECT ${SELECT} ${FROM} WHERE s."SolCatId" = $1`, [n.id]) };
    });
  } catch (e) {
    if (e.code === '23505') return { status: 409, error: `Ya pediste «${c.nombre}»; está en revisión` };
    throw e;
  }
}

// Aprobar o rechazar (con motivo). Devuelve { fila } o { status, error }.
// EN: Approve or reject (with a reason). Returns { fila } or { status, error }.
async function responder(negocio, req, id, b) {
  if (Object.keys(b).some(k => k !== 'aprobar' && k !== 'motivo')) return { status: 400, error: 'Solo se indica si se aprueba y el motivo' };
  if (typeof b.aprobar !== 'boolean') return { status: 400, error: 'Indica si apruebas o rechazas la solicitud' };
  const motivo = typeof b.motivo === 'string' ? b.motivo.trim().replace(/\s+/g, ' ') : '';
  if (!b.aprobar && (motivo.length < 3 || motivo.length > 300)) return { status: 400, error: 'Escribe el motivo del rechazo (entre 3 y 300 caracteres)' };
  if (b.aprobar && 'motivo' in b) return { status: 400, error: 'Al aprobar no se indica motivo' };
  return negocio.tx(async t => {
    const s = await t.get(`SELECT ${SELECT}, c."CatAct" AS categoria_activa ${FROM} WHERE s."SolCatId" = $1 FOR UPDATE OF s`, [id]);
    if (!s) return { status: 404, error: 'La solicitud no existe' };
    if (s.estado !== 'pendiente') return { status: 409, error: `Esa solicitud ya está ${s.estado}` };
    if (b.aprobar && !s.categoria_activa) return { status: 409, error: `La categoría ${s.categoria} está inactiva: actívala o rechaza la solicitud` };
    if (b.aprobar) await t.run('INSERT INTO "ProveedorCategoria"("PrvCatPrvId", "PrvCatCatId") VALUES ($1, $2) ON CONFLICT DO NOTHING', [s.proveedor_id, s.categoria_id]);
    await t.run(`UPDATE "SolicitudCategoria" SET "SolCatEst" = $1, "SolCatResPor" = $2, "SolCatResEn" = now(), "SolCatMot" = $3 WHERE "SolCatId" = $4`,
      [b.aprobar ? 'aprobada' : 'rechazada', req.usuario.id, b.aprobar ? null : motivo, id]);
    await auditar(t, req.usuario.id, b.aprobar ? 'categoria_aprobada' : 'categoria_rechazada', s.proveedor_id,
      { solicitud: s.id, empresa: s.empresa, categoria: s.categoria, motivo: b.aprobar ? undefined : motivo });
    return { fila: await t.get(`SELECT ${SELECT} ${FROM} WHERE s."SolCatId" = $1`, [id]) };
  });
}

module.exports = { DIAS_RESPUESTA, cerrarResueltas, esDeLaEmpresa, delProveedor, pendientes, pedir, responder };
