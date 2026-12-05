// Datos de EJEMPLO para las pruebas: carga los JSON del prototipo en las bases de prueba. Vacía y vuelve a cargar.
// Los JSON viven FUERA del repositorio (DATOS_PRUEBA_DIR; por defecto ../srm-vivero-apoyo/datos-prueba).
// Solo lo usa npm test. Nunca escribe en la base real: exige que las bases terminen en _test.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { hash: hashClave } = require('../identidad/lib/password');
const { normalizar, puedeWhatsapp } = require('../compartido/telefonos');
const { Client } = require('pg');
const cfg = require('../src/config');
cfg.exigir(['PG_ADMIN_PASSWORD', 'IDENTIDAD_DB', 'NEGOCIO_DB']);
if (process.env.NODE_ENV === 'production') { console.error('Los datos de ejemplo están bloqueados en producción.'); process.exit(1); }
if (!process.env.SRM_PRUEBAS || ![cfg.identidad.database, cfg.negocio.database].every(d => d.endsWith('_test'))) {
  console.error('Los datos de ejemplo solo se cargan en las bases de prueba (las usa npm test). Tu base real se prepara con: npm run db:inicio');
  process.exit(1);
}

const DEMO_PASSWORD = 'Vivero2026!';   // SOLO desarrollo
// Los usuarios del prototipo no tenían apellido: se completan con nombres de demostración
const DEMO = { administrador: ['Admin', 'Sistema'], gerente: ['Miguel Ángel', 'Ray Soto'], empleado: ['Juan', 'Vargas'], proveedor: ['Gustavo', 'Mejía Rojas'] };
const DIR = path.resolve(__dirname, '..', process.argv[2] || process.env.DATOS_PRUEBA_DIR || '../srm-vivero-apoyo/datos-prueba');
if (!fs.existsSync(DIR)) { console.error(`No encuentro los datos de prueba en ${DIR}. Indica la carpeta con DATOS_PRUEBA_DIR en .env`); process.exit(1); }
const J = f => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
const pesos = v => typeof v === 'number' ? Math.round(v) : (parseInt(String(v).replace(/[^\d]/g, ''), 10) || 0); // el prototipo guardaba "$15,000" y decimales
const dia = s => (/^\d{4}-\d{2}-\d{2}/.test(s || '') ? s.slice(0, 10) : null);
const hora = s => { const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})/.exec(s || ''); return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00-05:00` : null; }; // hora de Colombia
const conectar = async c => { const cl = new Client({ ...cfg.pg, user: cfg.admin.user, password: cfg.admin.password, database: c.database }); await cl.connect(); return cl; };
const ins = async (cl, sql, p) => Object.values((await cl.query(sql + ' RETURNING *', p)).rows[0])[0];   // la primera columna es la llave

(async () => {
  const idc = await conectar(cfg.identidad), neg = await conectar(cfg.negocio);
  try {
    // (la carpeta de archivos de las pruebas la vacía npm test antes de empezar y aquí se asigna a los repositorios de prueba)
    if (!process.env.ARCHIVOS_PRUEBAS_DIR) throw new Error('Falta ARCHIVOS_PRUEBAS_DIR (lo define npm test)');
    await idc.query('BEGIN'); await neg.query('BEGIN');
    await neg.query('UPDATE "Repositorio" SET "RepUbi" = $1', [process.env.ARCHIVOS_PRUEBAS_DIR]);
    await idc.query('TRUNCATE "BitacoraSeguridad", "Sesion", "Cuenta" RESTART IDENTITY CASCADE');
    await neg.query('UPDATE "Categoria" SET "CatActPor" = NULL');   // las categorías se conservan; los usuarios no
    // Perfil (que se vacía con DELETE) referencia a Archivo: primero se sueltan las referencias a archivos y luego se vacía lo demás
    await neg.query('UPDATE "Categoria" SET "CatImaArc" = NULL');   // 5B.6: las imágenes subidas de categorías
    await neg.query('TRUNCATE "ProductoFoto", "UsuarioDocumento"');
    await neg.query('UPDATE "Perfil" SET "PerFotId" = NULL');
    await neg.query('DELETE FROM "Archivo"');
    await neg.query('TRUNCATE "Auditoria", "NotificacionQuitada", "CalificacionProveedor", "OrdenCompraDetalle", "OrdenCompra", "ProductoCaracteristica", "ProductoFoto", "UsuarioDocumento", "Abastecimiento", "Producto", "ProveedorArticuloPrecio", "ProveedorArticulo", "ProveedorCategoria", "ProveedorContacto", "Proveedor" RESTART IDENTITY');
    await neg.query('DELETE FROM "Perfil"');   // Archivo (que no se vacía con TRUNCATE) lo referencia
    await neg.query(`UPDATE "Parametro" SET "ParVal" = '' WHERE "ParTip" = 'imagen'`);   // logo, fondo y banner: sus archivos se acaban de vaciar
    // 5B.3: redes de demostración, sin enlace propio (el ícono lleva a la página principal de cada red)
    await neg.query('DELETE FROM "RedSocial"');
    await neg.query(`INSERT INTO "RedSocial" ("RedTip", "RedVis", "RedOrd") VALUES ('instagram', true, 1), ('facebook', true, 2), ('tiktok', true, 3)`);

    // Cuentas (identidad) y perfiles (negocio) con el mismo id
    const uid = {};
    const cuentas = [{ email: 'admin@vivero.com', position: 'administrador' }, ...J('usuarios.json').map(u => ({ email: u.email, position: u.position }))];
    for (const u of cuentas) {
      const id = crypto.randomUUID(); uid[u.position] = id;
      await idc.query('INSERT INTO "Cuenta"("CueId", "CueEma", "CuePas", "CueRolNom") VALUES ($1,$2,$3,$4)', [id, u.email, await hashClave(DEMO_PASSWORD), u.position]);
      await neg.query('INSERT INTO "Perfil"("PerCueId", "PerNom", "PerApe") VALUES ($1,$2,$3)', [id, DEMO[u.position][0], DEMO[u.position][1]]);
    }

    const cat = {}, imgCat = {};   // id e imagen de cada categoría, tal como están en la base
    for (const n of new Set([...J('productos.json'), ...J('proveedores.json')].map(x => x.category)))
      // las categorías (y sus características) las crean las migraciones: se reutilizan, no se duplican
    {
      const fila = (await neg.query('SELECT "CatId" AS id FROM "Categoria" WHERE "CatNom" = $1', [n])).rows[0];
      cat[n] = fila?.id ?? await ins(neg, 'INSERT INTO "Categoria"("CatNom") VALUES ($1)', [n]);
      imgCat[n] = `/api/catalogo/categorias/${cat[n]}/imagen`;   // 5B.2: la de su categoría, por su dirección fija
    }

    const pid = {}, pidNombre = {}, primeroDeCat = {}, provPorCat = {}, legacyCalif = {}, provCat = {};
    for (const p of J('proveedores.json')) {
      const tel = normalizar(p.telefono);   // el prototipo traía "3101234567" sin indicativo: WhatsApp necesita +573101234567
      if (!tel.ok) console.warn(`  ⚠ ${p.nombre}: teléfono "${p.telefono}" no válido (${tel.motivo}); se carga vacío`);
      const id = await ins(neg, `INSERT INTO "Proveedor"("PrvNom", "PrvTipDoc", "PrvNumDoc", "PrvPai", "PrvCiu", "PrvDir", "PrvTel", "PrvWha", "PrvCor", "PrvCatId", "PrvCrePor")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [p.nombre, p.tipoIdentificacion, p.numeroIdentificacion, p.pais, p.ciudad, p.direccion, tel.e164, puedeWhatsapp(tel.e164) ? tel.e164 : null, p.correo, cat[p.category], uid.gerente]);
      await neg.query('INSERT INTO "ProveedorCategoria"("PrvCatPrvId", "PrvCatCatId") VALUES ($1, $2)', [id, cat[p.category]]);
      pid[p.id] = id; pidNombre[p.nombre] = id; provCat[id] = p.category; primeroDeCat[p.category] ??= id; (provPorCat[p.category] ||= []).push(id); legacyCalif[id] = p.calificacion;
    }

    // 77 de 100 productos apuntaban a un proveedor inexistente: se asigna el primero de su categoría
    let reasignados = 0;
    for (const p of J('productos.json')) {
      let prov = pid[p.supplierId];
      if (!prov || provCat[prov] !== p.category) { prov = primeroDeCat[p.category]; reasignados++; }   // sin proveedor o de otra categoría
      await neg.query(`INSERT INTO "Producto"("ProNom", "ProCatId", "ProPrvId", "ProDes", "ProImaUrl", "ProPreBas", "ProPctGan", "ProPctIva", "ProPreVen", "ProSto", "ProStoMin", "ProCrePor")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [p.name, cat[p.category], prov, p.description, imgCat[p.category], pesos(p.basePrice), p.ultPercentage, p.vatPercentage, pesos(p.sellingPrice), p.quantityToAdd, p.quantityToAlert, uid.empleado]);
    }
    // 5B.15: el proveedor de cada producto queda en Abastecimiento (la app ya no lee Producto.ProPrvId)
    await neg.query('INSERT INTO "Abastecimiento"("AbaProId", "AbaPrvId", "AbaCrePor", "AbaActPor") SELECT "ProId", "ProPrvId", $1, $1 FROM "Producto" WHERE "ProPrvId" IS NOT NULL', [uid.empleado]);

    // Órdenes: el "proveedor" del prototipo era un nombre de persona; se reparte por la categoría que sugieren los productos
    const catDe = items => { const t = items.map(i => i.nombre).join(' ').toLowerCase();
      return /maceta|matera|jardinera/.test(t) ? 'Materas' : /abono|tierra|sustrato|fertiliz|humus/.test(t) ? 'Abonos-Tierra' : /artesan|decorativ|adorno/.test(t) ? 'Artesanías' : 'Plantas'; };
    const mapEstado = { Pendiente: 'aceptada', Validar: 'por_validar', Completado: 'completada', Calificado: 'calificada' };
    let k = 0; const cuenta = {};
    for (const c of J('compras.json')) {
      const lista = provPorCat[catDe(c.productos)], prov = lista[k++ % lista.length], estado = mapEstado[c.estado] || 'aceptada';
      const oid = await ins(neg, `INSERT INTO "OrdenCompra"("OrdComNom", "OrdComPrvId", "OrdComCrePor", "OrdComEst", "OrdComDirEnt", "OrdComFecEnt", "OrdComTot", "OrdComCreEn")
        VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8::timestamptz, now()))`,
        [c.nombrePedido, prov, uid.gerente, estado, c.direccionEntrega, dia(c.fechaEntrega), pesos(c.valorTotal), dia(c.fechaCreacion)]);
      for (const it of c.productos)
        await neg.query('INSERT INTO "OrdenCompraDetalle"("OrdComDetOrdComId", "OrdComDetDes", "OrdComDetCan", "OrdComDetValUni") VALUES ($1,$2,$3,$4)', [oid, it.nombre, it.cantidad, pesos(it.valorUnitario)]);
      cuenta[prov] = (cuenta[prov] || 0) + 1;
      if (estado === 'calificada') {
        const base = Math.round(legacyCalif[prov] || 4), v = n => Math.max(1, Math.min(5, base + ((oid + n) % 3) - 1));
        await neg.query('INSERT INTO "CalificacionProveedor"("CalPrvOrdComId", "CalPrvPrvId", "CalPrvPun", "CalPrvPnt", "CalPrvCal", "CalPrvCalPor") VALUES ($1,$2,$3,$4,$5,$6)', [oid, prov, v(0), v(1), v(2), uid.gerente]);
      }
    }
    // La cuenta "proveedor" del demo queda enlazada al proveedor con más órdenes
    const miProv = Object.keys(cuenta).sort((a, b) => cuenta[b] - cuenta[a])[0];
    await neg.query('UPDATE "Proveedor" SET "PrvCueId" = $1 WHERE "PrvId" = $2', [uid.proveedor, Number(miProv)]);
    // 5B.4: su persona de contacto abre el historial de la empresa
    await neg.query(`INSERT INTO "ProveedorContacto"("PrvConPrvId", "PrvConTip", "PrvConCueId", "PrvConNom", "PrvConApe", "PrvConTel")
      SELECT $1, 'contacto', "PerCueId", "PerNom", "PerApe", "PerTel" FROM "Perfil" WHERE "PerCueId" = $2`, [Number(miProv), uid.proveedor]);

    for (const h of J('historialDecambios.json'))
      await neg.query('INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudDet", "AudCreEn") VALUES ($1,$2,$3,COALESCE($4::timestamptz, now()))',
        [uid[String(h.rol).toLowerCase()] || null, h.accion, h.descripcion, hora(h.fechaHora)]);

    await neg.query('COMMIT'); await idc.query('COMMIT');
    for (const t of ['Categoria', 'Proveedor', 'Producto', 'OrdenCompra', 'OrdenCompraDetalle', 'CalificacionProveedor', 'Auditoria'])
      console.log(t.padEnd(22), (await neg.query(`SELECT COUNT(*)::int n FROM "${t}"`)).rows[0].n);
    console.log(`Cuenta                 ${(await idc.query('SELECT COUNT(*)::int n FROM "Cuenta"')).rows[0].n}`);
    console.log(`productos reasignados a un proveedor de su categoría: ${reasignados}`);
    console.log('Listo: datos de ejemplo cargados en las bases de prueba.');
  } catch (e) { await idc.query('ROLLBACK').catch(() => {}); await neg.query('ROLLBACK').catch(() => {}); throw e; }
  finally { await idc.end(); await neg.end(); }
})().catch(e => { console.error('Falló el seed:', e.message); process.exit(1); });
