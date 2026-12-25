// Datos de EJEMPLO para las pruebas: carga los JSON del prototipo en las bases de prueba. Vacía y vuelve a cargar.
// Los JSON viven FUERA del repositorio (DATOS_PRUEBA_DIR; por defecto ../srm-vivero-apoyo/datos-prueba).
// Solo lo usa npm test. Nunca escribe en la base real: exige que las bases terminen en _test.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { hash: hashClave } = require('../identity/lib/password');
const { normalizar, puedeWhatsapp } = require('../shared/phones');
const { Client } = require('pg');
const cfg = require('../src/config');
cfg.exigir(['PG_ADMIN_PASSWORD', 'IDENTIDAD_DB', 'NEGOCIO_DB']);
if (process.env.NODE_ENV === 'production') { console.error('Los datos de ejemplo están bloqueados en producción.'); process.exit(1); }
if (!process.env.SRM_PRUEBAS || ![cfg.identidad.database, cfg.negocio.database].every(d => d.endsWith('_test'))) {
  console.error('Los datos de ejemplo solo se cargan en las bases de prueba (las usa npm test). Tu base real se prepara con: npm run db:inicio');
  process.exit(1);
}

const CLAVE_DEMO = 'Vivero2026!';   // SOLO desarrollo. | EN: Development ONLY.
// Los usuarios del prototipo no tenían apellido: se completan con nombres de demostración.
// EN: Prototype users had no last name: demo names are filled in.
const DEMO = { administrador: ['Admin', 'Sistema'], gerente: ['Miguel Ángel', 'Ray Soto'], empleado: ['Juan', 'Vargas'], proveedor: ['Gustavo', 'Mejía Rojas'] };
const DIR = path.resolve(__dirname, '..', process.argv[2] || process.env.DATOS_PRUEBA_DIR || '../srm-vivero-apoyo/datos-prueba');
if (!fs.existsSync(DIR)) { console.error(`No encuentro los datos de prueba en ${DIR}. Indica la carpeta con DATOS_PRUEBA_DIR en .env`); process.exit(1); }
const J = f => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
// El prototipo guardaba «$15,000» y decimales. | EN: The prototype stored «$15,000» and decimals.
const pesos = v => typeof v === 'number' ? Math.round(v) : (parseInt(String(v).replace(/[^\d]/g, ''), 10) || 0);
const dia = s => (/^\d{4}-\d{2}-\d{2}/.test(s || '') ? s.slice(0, 10) : null);
// Hora de Colombia. | EN: Colombia time.
const hora = s => { const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})/.exec(s || ''); return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00-05:00` : null; };
const conectar = async c => { const cl = new Client({ ...cfg.pg, user: cfg.admin.user, password: cfg.admin.password, database: c.database }); await cl.connect(); return cl; };
// La primera columna es la llave. | EN: The first column is the key.
const ins = async (cl, sql, p) => Object.values((await cl.query(sql + ' RETURNING *', p)).rows[0])[0];

(async () => {
  const idc = await conectar(cfg.identidad), neg = await conectar(cfg.negocio);
  try {
    // npm test vacía antes la carpeta de archivos de las pruebas; aquí se asigna a los repositorios de prueba.
    // EN: npm test empties the test files folder first; here it is assigned to the test repositories.
    if (!process.env.ARCHIVOS_PRUEBAS_DIR) throw new Error('Falta ARCHIVOS_PRUEBAS_DIR (lo define npm test)');
    await idc.query('BEGIN'); await neg.query('BEGIN');
    await neg.query('UPDATE "Repositorio" SET "RepUbi" = $1', [process.env.ARCHIVOS_PRUEBAS_DIR]);
    await idc.query('TRUNCATE "BitacoraSeguridad", "Sesion", "Cuenta" RESTART IDENTITY CASCADE');
    // En las pruebas ningún rol exige la verificación en dos pasos (las cuentas de demostración entran solo con la
    // contraseña); las pruebas de esa verificación la exigen cuando la necesitan.
    // EN: Tests start with no role requiring 2FA.
    await idc.query('UPDATE "Rol" SET "RolExiDosPas" = false');
    // Las categorías se conservan; los usuarios no. | EN: Categories are kept; users are not.
    await neg.query('UPDATE "Categoria" SET "CatActPor" = NULL');
    // Perfil (se vacía con DELETE) referencia a Archivo: primero se sueltan las referencias a archivos y luego se vacía
    // lo demás.
    // Imágenes subidas de las categorías. | EN: Uploaded category images.
    await neg.query('UPDATE "Categoria" SET "CatImaArc" = NULL');
    await neg.query('TRUNCATE "ProductoFoto", "UsuarioDocumento"');
    await neg.query('UPDATE "Perfil" SET "PerFotId" = NULL');
    await neg.query('DELETE FROM "Archivo"');
    await neg.query('TRUNCATE "RecepcionDetalle", "Recepcion", "PedidoNegociacion", "PedidoDetalle", "Pedido", "ContactoProveedor", "SolicitudCategoria", "Auditoria", "NotificacionQuitada", "CalificacionProveedor", "OrdenCompraDetalle", "OrdenCompra", "ProductoCaracteristica", "ProductoFoto", "UsuarioDocumento", "Abastecimiento", "Producto", "ProveedorArticuloPrecio", "ProveedorArticulo", "ProveedorCategoria", "ProveedorContacto", "Proveedor" RESTART IDENTITY');
    // Archivo (no se vacía con TRUNCATE) lo referencia. | EN: Archivo (not emptied with TRUNCATE) references it.
    await neg.query('DELETE FROM "Perfil"');
    // Logo, fondo y banner: sus archivos se acaban de vaciar.
    // EN: Logo, background and banner: their files were just emptied.
    await neg.query(`UPDATE "Parametro" SET "ParVal" = '' WHERE "ParTip" = 'imagen'`);
    // Redes de demostración, sin enlace propio (el ícono lleva a la página principal de cada red).
    // EN: Demo social links, no own URL (the icon goes to each network's home page).
    await neg.query('DELETE FROM "RedSocial"');
    await neg.query(`INSERT INTO "RedSocial" ("RedTip", "RedVis", "RedOrd") VALUES ('instagram', true, 1), ('facebook', true, 2), ('tiktok', true, 3)`);

    // Cuentas (identidad) y perfiles (negocio) con el mismo id.
    // EN: Accounts (identity) and profiles (business) share the same id.
    const uid = {};
    const cuentas = [{ email: 'admin@vivero.com', position: 'administrador' }, ...J('usuarios.json').map(u => ({ email: u.email, position: u.position }))];
    // Cada cuenta de demostración ya respondió las 5 primeras preguntas de seguridad (uno, dos, tres, cuatro, cinco),
    // para que al entrar no salga el diálogo obligatorio. Las huellas se calculan una vez.
    // EN: Each demo account already answered the first 5 security questions, so the mandatory dialog does not show.
    const RESPUESTAS = ['uno', 'dos', 'tres', 'cuatro', 'cinco'];
    const bancoDemo = (await idc.query('SELECT "PreSegId" AS id FROM "PreguntaSeguridad" WHERE "PreSegAct" ORDER BY "PreSegId" LIMIT 5')).rows;
    const huellas = await Promise.all(RESPUESTAS.map(r => hashClave(r)));
    for (const u of cuentas) {
      const id = crypto.randomUUID(); uid[u.position] = id;
      await idc.query('INSERT INTO "Cuenta"("CueId", "CueEma", "CuePas", "CueRolNom") VALUES ($1,$2,$3,$4)', [id, u.email, await hashClave(CLAVE_DEMO), u.position]);
      await neg.query('INSERT INTO "Perfil"("PerCueId", "PerNom", "PerApe") VALUES ($1,$2,$3)', [id, DEMO[u.position][0], DEMO[u.position][1]]);
      for (const [i, p] of bancoDemo.entries())
        await idc.query('INSERT INTO "CuentaPregunta"("CuePreCueId", "CuePrePreId", "CuePreHue") VALUES ($1,$2,$3)', [id, p.id, huellas[i]]);
    }

    // Id e imagen de cada categoría, tal como están en la base. | EN: Id and image of each category, as stored.
    const cat = {}, imgCat = {};
    for (const n of new Set([...J('productos.json'), ...J('proveedores.json')].map(x => x.category)))
      // Las categorías (y sus características) las crean las migraciones: se reutilizan.
      // EN: Categories (and features) come from migrations: they are reused.
    {
      const fila = (await neg.query('SELECT "CatId" AS id FROM "Categoria" WHERE "CatNom" = $1', [n])).rows[0];
      cat[n] = fila?.id ?? await ins(neg, 'INSERT INTO "Categoria"("CatNom") VALUES ($1)', [n]);
      // La de su categoría, por su dirección fija. | EN: Its category's image, by its fixed URL.
      imgCat[n] = `/api/catalogo/categorias/${cat[n]}/imagen`;
    }

    const pid = {}, pidNombre = {}, primeroDeCat = {}, provPorCat = {}, legacyCalif = {}, provCat = {};
    for (const p of J('proveedores.json')) {
      // El prototipo traía «3101234567» sin indicativo; WhatsApp necesita +573101234567.
      // EN: The prototype had «3101234567» without country code; WhatsApp needs +573101234567.
      const tel = normalizar(p.telefono);
      if (!tel.ok) console.warn(`  ⚠ ${p.nombre}: teléfono "${p.telefono}" no válido (${tel.motivo}); se carga vacío`);
      const id = await ins(neg, `INSERT INTO "Proveedor"("PrvNom", "PrvTipDoc", "PrvNumDoc", "PrvPai", "PrvCiu", "PrvDir", "PrvTel", "PrvWha", "PrvCor", "PrvCatId", "PrvCrePor")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [p.nombre, p.tipoIdentificacion, p.numeroIdentificacion, p.pais, p.ciudad, p.direccion, tel.e164, puedeWhatsapp(tel.e164) ? tel.e164 : null, p.correo, cat[p.category], uid.gerente]);
      await neg.query('INSERT INTO "ProveedorCategoria"("PrvCatPrvId", "PrvCatCatId") VALUES ($1, $2)', [id, cat[p.category]]);
      pid[p.id] = id; pidNombre[p.nombre] = id; provCat[id] = p.category; primeroDeCat[p.category] ??= id; (provPorCat[p.category] ||= []).push(id); legacyCalif[id] = p.calificacion;
    }

    // 77 de 100 productos apuntaban a un proveedor inexistente: se asigna el primero de su categoría.
    // EN: 77 of 100 products pointed to a missing supplier: use the first one in its category.
    let reasignados = 0;
    for (const p of J('productos.json')) {
      let prov = pid[p.supplierId];
      // Sin proveedor o de otra categoría. | EN: No supplier, or from another category.
      if (!prov || provCat[prov] !== p.category) { prov = primeroDeCat[p.category]; reasignados++; }
      const proId = await ins(neg, `INSERT INTO "Producto"("ProNom", "ProCatId", "ProDes", "ProImaUrl", "ProPreBas", "ProPctGan", "ProPctIva", "ProPreVen", "ProSto", "ProStoMin", "ProCrePor")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [p.name, cat[p.category], p.description, imgCat[p.category], pesos(p.basePrice), p.ultPercentage, p.vatPercentage, pesos(p.sellingPrice), p.quantityToAdd, p.quantityToAlert, uid.empleado]);
      // El proveedor de cada producto va en Abastecimiento (Producto.ProPrvId queda solo como historial).
      // EN: Each product's supplier lives in Supply (Producto.ProPrvId is history only).
      if (prov) await neg.query('INSERT INTO "Abastecimiento"("AbaProId", "AbaPrvId", "AbaCrePor", "AbaActPor") VALUES ($1, $2, $3, $3)', [proId, prov, uid.empleado]);
    }

    // Órdenes: el «proveedor» del prototipo era una persona; se reparte por la categoría de los productos.
    // EN: Orders: the prototype «supplier» was a person; assigned by the products' category.
    const catDe = items => { const t = items.map(i => i.nombre).join(' ').toLowerCase();
      return /maceta|matera|jardinera/.test(t) ? 'Materas' : /abono|tierra|sustrato|fertiliz|humus/.test(t) ? 'Abonos-Tierra' : /artesan|decorativ|adorno/.test(t) ? 'Artesanías' : 'Plantas'; };
    const mapaEstado = { Pendiente: 'aceptada', Validar: 'por_validar', Completado: 'completada', Calificado: 'calificada' };
    let k = 0; const cuenta = {};
    for (const c of J('compras.json')) {
      const lista = provPorCat[catDe(c.productos)], prov = lista[k++ % lista.length], estado = mapaEstado[c.estado] || 'aceptada';
      const oid = await ins(neg, `INSERT INTO "OrdenCompra"("OrdComNom", "OrdComPrvId", "OrdComCrePor", "OrdComEst", "OrdComDirEnt", "OrdComFecEnt", "OrdComTot", "OrdComCreEn")
        VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8::timestamptz, now()))`,
        [c.nombrePedido, prov, uid.gerente, estado, c.direccionEntrega, dia(c.fechaEntrega), pesos(c.valorTotal), dia(c.fechaCreacion)]);
      for (const renglon of c.productos)
        await neg.query('INSERT INTO "OrdenCompraDetalle"("OrdComDetOrdComId", "OrdComDetDes", "OrdComDetCan", "OrdComDetValUni") VALUES ($1,$2,$3,$4)', [oid, renglon.nombre, renglon.cantidad, pesos(renglon.valorUnitario)]);
      cuenta[prov] = (cuenta[prov] || 0) + 1;
      if (estado === 'calificada') {
        const base = Math.round(legacyCalif[prov] || 4), v = n => Math.max(1, Math.min(5, base + ((oid + n) % 3) - 1));
        await neg.query('INSERT INTO "CalificacionProveedor"("CalPrvOrdComId", "CalPrvPrvId", "CalPrvPun", "CalPrvPnt", "CalPrvCal", "CalPrvCalPor") VALUES ($1,$2,$3,$4,$5,$6)', [oid, prov, v(0), v(1), v(2), uid.gerente]);
      }
    }
    // La cuenta «proveedor» de demostración queda enlazada al proveedor con más órdenes.
    // EN: The demo «proveedor» account is linked to the supplier with most orders.
    const miProv = Object.keys(cuenta).sort((a, b) => cuenta[b] - cuenta[a])[0];
    await neg.query('UPDATE "Proveedor" SET "PrvCueId" = $1 WHERE "PrvId" = $2', [uid.proveedor, Number(miProv)]);
    // Su persona de contacto abre el historial de la empresa. | EN: Its contact person starts the company's history.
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
