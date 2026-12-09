// Paso 5B.6: las imágenes que cambian poco (logo, fondo del ingreso, banner, categorías y logos de proveedores) dejan los
// repositorios LOGOS e IMAGENES y pasan a la carpeta del proyecto, por tipo: public/img/<identidad|categorias|proveedores>/subidas/.
// La base guarda la ruta relativa a public/img (ej. identidad/subidas/logo-1a2b3c4d.png) en lugar del id del archivo.
// Las que ya estaban subidas se copian; su registro en Archivo queda como quitado (la purga borra la copia del repositorio).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x';

module.exports = async (cl, { raiz }) => {
  const IMG = path.join(raiz, 'public', 'img');
  const ubicacion = new Map((await cl.query('SELECT "RepCod", "RepUbi" FROM "Repositorio"')).rows.map(r => [r.RepCod, r.RepUbi]));
  async function copiar(id, tipo, nombre) {
    if (!UUID.test(id || '')) return null;
    const a = (await cl.query('SELECT "ArcRut", "ArcRepCod" FROM "Archivo" WHERE "ArcId" = $1', [id])).rows[0];
    const origen = a && ubicacion.get(a.ArcRepCod) && path.join(ubicacion.get(a.ArcRepCod), a.ArcRut);
    await cl.query('UPDATE "Archivo" SET "ArcEliEn" = now() WHERE "ArcId" = $1 AND "ArcEliEn" IS NULL', [id]);
    if (!origen || !fs.existsSync(origen)) { console.warn(`  ⚠ no se encontró la imagen ${id}; queda la de instalación`); return null; }
    const rel = `${tipo}/subidas/${nombre}-${crypto.randomBytes(4).toString('hex')}${path.extname(a.ArcRut).toLowerCase()}`;
    fs.mkdirSync(path.join(IMG, tipo, 'subidas'), { recursive: true });
    fs.copyFileSync(origen, path.join(IMG, rel));
    console.log(`  imagen copiada a public/img/${rel}`);
    return rel;
  }

  for (const [clave, nombre] of [['empresa.logo', 'logo'], ['imagen.login', 'login'], ['imagen.banner', 'banner']]) {
    const v = (await cl.query('SELECT "ParVal" FROM "Parametro" WHERE "ParCla" = $1', [clave])).rows[0]?.ParVal;
    if (v) await cl.query('UPDATE "Parametro" SET "ParVal" = $1 WHERE "ParCla" = $2', [(await copiar(v, 'identidad', nombre)) || '', clave]);
  }

  await cl.query('ALTER TABLE "Categoria" ADD COLUMN "CatImaArc" text');
  for (const c of (await cl.query('SELECT "CatId", "CatNom", "CatImaId" FROM "Categoria" WHERE "CatImaId" IS NOT NULL')).rows)
    await cl.query('UPDATE "Categoria" SET "CatImaArc" = $1 WHERE "CatId" = $2', [await copiar(c.CatImaId, 'categorias', `${slug(c.CatNom)}_${c.CatId}`), c.CatId]);
  await cl.query('ALTER TABLE "Categoria" DROP COLUMN "CatImaId"');

  await cl.query('ALTER TABLE "Proveedor" ADD COLUMN "PrvLogArc" text');
  for (const p of (await cl.query('SELECT "PrvId", "PrvNom", "PrvLogId" FROM "Proveedor" WHERE "PrvLogId" IS NOT NULL')).rows)
    await cl.query('UPDATE "Proveedor" SET "PrvLogArc" = $1 WHERE "PrvId" = $2', [await copiar(p.PrvLogId, 'proveedores', `${slug(p.PrvNom)}_${p.PrvId}`), p.PrvId]);
  await cl.query('ALTER TABLE "Proveedor" DROP COLUMN "PrvLogId"');

  // Solo rutas de public/img/<tipo>/subidas con un nombre seguro
  const RUTA = String.raw`'^(categorias|proveedores)/subidas/[a-z0-9_-]+\.(png|webp|jpe?g)$'`;
  await cl.query(`ALTER TABLE "Categoria" ADD CONSTRAINT "Categoria_imagen_check" CHECK ("CatImaArc" IS NULL OR "CatImaArc" ~ ${RUTA})`);
  await cl.query(`ALTER TABLE "Proveedor" ADD CONSTRAINT "Proveedor_logo_check" CHECK ("PrvLogArc" IS NULL OR "PrvLogArc" ~ ${RUTA})`);
};
