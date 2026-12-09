// Teléfonos y WhatsApp repetidos. Los números se guardan normalizados (+57…), así que se comparan tal cual.
// Reglas:
//   - entre proveedores (empresas): un número que ya tiene otro proveedor NO se puede guardar;
//   - con usuarios (personas de contacto o personal): solo se avisa. Que el contacto de un proveedor tenga
//     el mismo número de su empresa es normal (la cuenta del proveedor es de la empresa).
// Solo se revisa el número que se escribe o cambia: los repetidos que ya existían no impiden editar otros datos.
const CAMPO = { tel: 'teléfono', wha: 'WhatsApp' };

// Coincidencias de un número normalizado, sin el proveedor ni la cuenta que se editan.
// EN: Matches for a normalized number, excluding the supplier and account being edited.
async function buscar(negocio, numero, { proveedorId = null, cuentaId = null } = {}) {
  if (!numero) return { proveedores: [], usuarios: [] };
  const proveedores = await negocio.all(`SELECT p."PrvId", p."PrvNom", p."PrvAct",
      CASE WHEN p."PrvTel" = $1 AND p."PrvWha" = $1 THEN 'ambos' WHEN p."PrvTel" = $1 THEN 'tel' ELSE 'wha' END AS campo
    FROM "Proveedor" p WHERE ($1 IN (p."PrvTel", p."PrvWha")) AND ($2::int IS NULL OR p."PrvId" <> $2) ORDER BY p."PrvAct" DESC, p."PrvNom"`, [numero, proveedorId]);
  const usuarios = await negocio.all(`SELECT u."PerCueId", trim(u."PerNom" || ' ' || u."PerApe") AS nombre, p."PrvId" AS empresa_id, p."PrvNom" AS empresa
    FROM "Perfil" u LEFT JOIN "Proveedor" p ON u."PerCueId" IN (p."PrvCueId", p."PrvTitCueId")
    WHERE u."PerTel" = $1 AND ($2::uuid IS NULL OR u."PerCueId" <> $2) ORDER BY 2`, [numero, cuentaId]);
  return {
    proveedores: proveedores.map(p => ({ id: p.id, nombre: p.nombre, activo: p.activo, campo: p.campo === 'ambos' ? 'teléfono y WhatsApp' : CAMPO[p.campo] })),
    usuarios: usuarios.map(u => ({ id: u.cuenta_id, nombre: u.nombre, empresa: u.empresa_id ? { id: u.empresa_id, nombre: u.empresa } : null })),
  };
}

// Para guardar un proveedor: devuelve el mensaje de error si alguno de los números NUEVOS ya es de otro proveedor.
// detalle=false (el propio proveedor desde «Mi empresa»): no revela el nombre de otra empresa.
async function bloqueoProveedor(negocio, datos, actual, { detalle = true } = {}) {
  for (const [k, etiqueta] of [['telefono', 'El teléfono'], ['whatsapp', 'El WhatsApp']]) {
    const num = datos[k];
    // Vacío o ya era suyo: no se revisa. | EN: Empty or already theirs: not checked.
    if (!num || (actual && (num === actual.telefono || num === actual.whatsapp))) continue;
    const { proveedores } = await buscar(negocio, num, { proveedorId: actual?.id ?? null });
    if (proveedores.length) {
      const otro = proveedores[0];
      return detalle
        ? `${etiqueta} ya lo tiene el proveedor ${otro.nombre}${otro.activo ? '' : ' (inactivo)'} como ${otro.campo}. Cada empresa debe tener sus propios números.`
        : `${etiqueta} ya está registrado para otro proveedor. Si es un error, comunícate con el administrador.`;
    }
  }
  return null;
}

module.exports = { buscar, bloqueoProveedor };
