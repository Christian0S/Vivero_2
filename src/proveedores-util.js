// Validación y actualización de proveedores, compartida por la edición del gerente y la del propio proveedor.
const V = require('../compartido/validaciones');
const D = require('./duplicados');
const logos = require('./logos');
const { col } = require('../compartido/columnas');
const C = c => col('negocio', 'proveedor', c);

// categorias: lista de ids (Fase 5A: un proveedor puede suministrar varias). La primera queda como principal (proveedor.categoria_id).
const CAMPOS_EDITOR = ['nombre', 'tipo_doc', 'numero_doc', 'pais', 'ciudad', 'direccion', 'telefono', 'whatsapp', 'correo', 'categorias'];
const CAMPOS_PROPIO = ['ciudad', 'direccion', 'telefono', 'whatsapp', 'correo'];   // el proveedor solo toca su contacto

// categorias: [{ id, nombre }] de las que suministra; categoria: la principal (para mostrar en una línea)
const CATEGORIAS = `(SELECT coalesce(json_agg(json_build_object('id', c2."CatId", 'nombre', c2."CatNom") ORDER BY c2."CatId" = p."PrvCatId" DESC, c2."CatNom"), '[]')
  FROM "ProveedorCategoria" pc JOIN "Categoria" c2 ON c2."CatId" = pc."PrvCatCatId" WHERE pc."PrvCatPrvId" = p."PrvId") AS categorias`;
const SELECT = `p."PrvId", p."PrvNom", p."PrvTipDoc", p."PrvNumDoc", p."PrvPai", p."PrvCiu", p."PrvDir", p."PrvTel", p."PrvWha", p."PrvCor", p."PrvCatId", c."CatNom" AS categoria, p."PrvAct",
  '/img/' || p."PrvLogArc" AS logo_url, ${CATEGORIAS}`;
const FROM = 'FROM "Proveedor" p LEFT JOIN "Categoria" c ON c."CatId" = p."PrvCatId"';

// Devuelve { error } o { datos } con SOLO los campos recibidos ('' = dejar vacío)
async function validar(negocio, b, permitidos, actual) {
  const extra = Object.keys(b).filter(k => !permitidos.includes(k));
  if (extra.length) return { error: `No puedes cambiar: ${extra.join(', ')}` };
  const d = {}, falla = error => ({ error });
  if ('nombre' in b) { d.nombre = V.texto(b.nombre, 2, 120); if (!d.nombre) return falla('El nombre debe tener entre 2 y 120 caracteres'); }
  if ('tipo_doc' in b) { const t = V.tipoDoc(b.tipo_doc); if (t?.error) return falla(t.error); d.tipo_doc = t; }
  if ('numero_doc' in b) { const t = V.numeroDoc(b.numero_doc); if (t?.error) return falla(t.error); d.numero_doc = t; }
  if ('pais' in b) { d.pais = V.opcional(b.pais, 60); if (d.pais === null) return falla('El país admite hasta 60 caracteres'); }
  if ('ciudad' in b) { d.ciudad = V.opcional(b.ciudad, 80); if (d.ciudad === null) return falla('La ciudad admite hasta 80 caracteres'); }
  if ('direccion' in b) { d.direccion = V.opcional(b.direccion, 160); if (d.direccion === null) return falla('La dirección admite hasta 160 caracteres'); }
  if ('telefono' in b) { const t = V.telefono(b.telefono); if (t?.error) return falla(t.error); d.telefono = t; }
  if ('whatsapp' in b) { const t = V.whatsapp(b.whatsapp); if (t?.error) return falla(t.error); d.whatsapp = t; }
  if ('correo' in b) { const c = V.correo(b.correo); if (c?.error) return falla(c.error); d.correo = c; }
  if ('categorias' in b) {
    const ids = Array.isArray(b.categorias) ? [...new Set(b.categorias)] : null;
    if (!ids || !ids.length || ids.length > 10 || ids.some(x => !Number.isInteger(x) || x < 1)) return falla('Elige entre 1 y 10 categorías');
    const actuales = actual ? (await negocio.all('SELECT "PrvCatCatId" AS categoria_id FROM "ProveedorCategoria" WHERE "PrvCatPrvId" = $1', [actual.id])).map(x => x.categoria_id) : [];
    const cats = await negocio.all('SELECT "CatId", "CatNom", "CatAct" FROM "Categoria" WHERE "CatId" = ANY($1::int[])', [ids]);
    if (cats.length !== ids.length) return falla('Elige categorías válidas');
    const inactiva = cats.find(c => !c.activo && !actuales.includes(c.id));   // una inactiva solo se conserva si ya la tenía
    if (inactiva) return falla(`La categoría ${inactiva.nombre} está inactiva`);
    // quitar una categoría dejaría productos con un proveedor que ya no la suministra
    const quitadas = actuales.filter(x => !ids.includes(x));
    if (quitadas.length) {
      const enUso = await negocio.get(`SELECT c."CatNom", count(*)::int n FROM "Abastecimiento" a JOIN "Producto" p ON p."ProId" = a."AbaProId" JOIN "Categoria" c ON c."CatId" = p."ProCatId"
        WHERE a."AbaPrvId" = $1 AND a."AbaAct" AND p."ProCatId" = ANY($2::int[]) GROUP BY c."CatNom" ORDER BY n DESC LIMIT 1`, [actual.id, quitadas]);
      if (enUso) return falla(`No se puede quitar ${enUso.nombre}: este proveedor tiene ${enUso.n} producto${enUso.n === 1 ? '' : 's'} de esa categoría`);
      // 5B.14: tampoco si tiene artículos activos de esa categoría en su catálogo
      const enCatalogo = await negocio.get(`SELECT c."CatNom", count(*)::int n FROM "ProveedorArticulo" a JOIN "Categoria" c ON c."CatId" = a."PrvArtCatId"
        WHERE a."PrvArtPrvId" = $1 AND a."PrvArtAct" AND a."PrvArtCatId" = ANY($2::int[]) GROUP BY c."CatNom" ORDER BY n DESC LIMIT 1`, [actual.id, quitadas]);
      if (enCatalogo) return falla(`No se puede quitar ${enCatalogo.nombre}: el catálogo de este proveedor tiene ${enCatalogo.n} artículo${enCatalogo.n === 1 ? '' : 's'} activo${enCatalogo.n === 1 ? '' : 's'} de esa categoría`);
    }
    d.categorias = ids;
  }
  // 5B: un número nuevo que ya es de otro proveedor no se guarda (409). Al propio proveedor no se le dice cuál empresa.
  const repetido = await D.bloqueoProveedor(negocio, d, actual, { detalle: permitidos !== CAMPOS_PROPIO });
  if (repetido) return { error: repetido, status: 409 };
  return { datos: d };
}

// Aplica los cambios y deja en la auditoría cada campo como [antes, después]. Devuelve la fila actualizada o null si no existe.
async function actualizar(negocio, req, id, datos) {
  return negocio.tx(async t => {
    const antes = await t.get('SELECT * FROM "Proveedor" WHERE "PrvId" = $1 FOR UPDATE', [id]);
    if (!antes) return null;
    const cambios = {};
    const { categorias, ...simples } = datos;
    if (categorias) {   // la lista se sincroniza en su tabla; la primera queda como principal
      const previas = (await t.all('SELECT "PrvCatCatId" AS categoria_id FROM "ProveedorCategoria" WHERE "PrvCatPrvId" = $1 ORDER BY 1', [id])).map(x => x.categoria_id);
      const nuevas = [...categorias].sort((a, b) => a - b);
      if (previas.join() !== nuevas.join()) {
        await t.run('DELETE FROM "ProveedorCategoria" WHERE "PrvCatPrvId" = $1 AND NOT ("PrvCatCatId" = ANY($2::int[]))', [id, categorias]);
        await t.run('INSERT INTO "ProveedorCategoria"("PrvCatPrvId", "PrvCatCatId") SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING', [id, categorias]);
        cambios.categorias = [previas, nuevas];
      }
      if (antes.categoria_id !== categorias[0]) simples.categoria_id = categorias[0];
    }
    for (const [k, v] of Object.entries(simples)) if (String(antes[k] ?? '') !== String(v ?? '')) cambios[k] = [antes[k] ?? null, v === '' ? null : v];
    if (Object.keys(cambios).length) {
      if (antes.telefono && !/^\+[1-9][0-9]{7,14}$/.test(antes.telefono) && !('telefono' in cambios))
        throw Object.assign(new Error('El teléfono guardado no tiene formato internacional (+57 …). Corrígelo para poder guardar.'), { servicio: true, status: 400 });
      const pares = Object.entries(cambios).filter(([c]) => c !== 'categorias').map(([c, [, v]]) => [c, v]);
      const vals = [...pares.map(x => x[1]), req.user.id, id];
      await t.run(`UPDATE "Proveedor" SET ${pares.map(([c], i) => `${C(c)} = $${i + 1}, `).join('')}"PrvActEn" = now(), "PrvActPor" = $${pares.length + 1} WHERE "PrvId" = $${pares.length + 2}`, vals);   // columnas de la lista fija
      await t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, 'proveedor_modificado', 'proveedor', $2, $3)`, [req.user.id, id, JSON.stringify(cambios)]);
    }
    return t.get(`SELECT ${SELECT} ${FROM} WHERE p."PrvId" = $1`, [id]);
  });
}
// 5B.1: sube (quitar = false) o quita el logo de la empresa proveedora. Devuelve { fila } o { status, error }.
async function cambiarLogo(negocio, req, id, quitar) {
  const p = await negocio.get('SELECT "PrvId", "PrvNom" FROM "Proveedor" WHERE "PrvId" = $1', [id]);
  if (!p) return { status: 404, error: 'El proveedor no existe' };
  const destino = logos.proveedor(p.id, p.nombre);
  let detalle = '(sin logo)';
  if (quitar) await logos.quitar(negocio, req, destino);
  else { const out = await logos.guardar(negocio, req, destino); if (out.error) return out; detalle = out.id; }
  await negocio.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1, 'proveedor_logo', 'proveedor', $2, $3)`, [req.user.id, id, detalle]);
  return { fila: await negocio.get(`SELECT ${SELECT} ${FROM} WHERE p."PrvId" = $1`, [id]) };
}
module.exports = { CAMPOS_EDITOR, CAMPOS_PROPIO, CATEGORIAS, SELECT, FROM, C, validar, actualizar, cambiarLogo };
