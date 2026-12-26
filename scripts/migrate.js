// Aplica las migraciones pendientes de cada base, en orden, y ajusta permisos. Uso: npm run db:migrate
// EN: Applies each database's pending migrations in order and sets grants. Usage: npm run db:migrate
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { Client } = require('pg');
const cfg = require('../src/config');
cfg.exigir(['PG_ADMIN_PASSWORD', 'IDENTIDAD_DB', 'IDENTIDAD_USER', 'NEGOCIO_DB', 'NEGOCIO_USER']);

const BASES = [
  { nombre: 'identidad', c: cfg.identidad, dir: 'migrations/identity', soloInsercion: ['BitacoraSeguridad', 'Permiso'],
    // Roles: se crean, se editan y se desactivan; un permiso quitado queda inactivo. Nada se borra.
    // EN: Roles: created, edited and deactivated; a removed grant stays inactive. Nothing is deleted.
    soloColumnas: { Rol: ['RolEti', 'RolDes', 'RolPadNom', 'RolExt', 'RolAct', 'RolActEn', 'RolActPor', 'RolExiDosPas'], RolPermiso: ['RolPrmAct', 'RolPrmActEn', 'RolPrmActPor'],
      // Solicitudes de permisos: solo se responden o se retiran. | EN: Permission requests: only answered or withdrawn.
      SolicitudPermiso: ['SolPrmEst', 'SolPrmResPor', 'SolPrmResEn', 'SolPrmMot'],
      // Servidor de correo: se edita, nunca se borra. | EN: Mail server: edited, never deleted.
      ServidorCorreo: ['SerCorHos', 'SerCorPue', 'SerCorUsu', 'SerCorCla', 'SerCorRem', 'SerCorActEn', 'SerCorActPor'],
      // Preguntas de seguridad: el banco se corrige y se desactiva; una respuesta solo se deja sin efecto (su huella no
      // cambia).
      // EN: Security questions: the bank is fixed and deactivated; an answer is only retired (its hash never
      // changes).
      PreguntaSeguridad: ['PreSegTex', 'PreSegAct', 'PreSegActEn', 'PreSegActPor'], CuentaPregunta: ['CuePreAct', 'CuePreDesEn', 'CuePreDesPor'],
      RecuperacionClave: ['RecClaUsaEn', 'RecClaAnuEn'],
      // Solicitudes de cuenta: solo se confirman, se responden o se anulan.
      // EN: Sign-up requests: only confirmed, answered or voided.
      SolicitudCuenta: ['SolCueConEn', 'SolCueEst', 'SolCueResPor', 'SolCueResEn', 'SolCueRolNom', 'SolCueCueId', 'SolCueMot'],
      // Verificación en dos pasos: la clave secreta y las huellas nunca cambian; solo se activan, se usan o se
      // retiran. | EN: Two-step verification: secrets and hashes never change; only activated, used or retired.
      VerificacionDosPasos: ['VerDosActEn', 'VerDosUltPas', 'VerDosRetEn', 'VerDosRetPor', 'VerDosRetMot'], CodigoRespaldo: ['CodResUsaEn', 'CodResRetEn'],
      DesafioIngreso: ['DesIngInt', 'DesIngUsaEn', 'DesIngAnuEn'], EquipoConfianza: ['EquConRetEn'] } },
  // Archivo: la app puede insertar y leer, y solo marcar como eliminado (nunca borrar ni cambiar la huella)
  // ProductoFoto: igual, y además puede cambiar cuál es la foto principal
  { nombre: 'negocio', c: cfg.negocio, dir: 'migrations/business', soloInsercion: ['Auditoria', 'NotificacionQuitada', 'ProveedorArticuloPrecio', 'Recepcion', 'RecepcionDetalle'],
    // Archivo.ArcRut solo cambia al mover un repositorio (queda en la auditoría).
    // EN: Archivo.ArcRut only changes when a repository moves (audited).
    soloColumnas: { Archivo: ['ArcEliEn', 'ArcEliPor', 'ArcBorEn', 'ArcRut'], ProductoFoto: ['ProFotPri', 'ProFotEliEn', 'ProFotEliPor'], UsuarioDocumento: ['UsuDocEliEn', 'UsuDocEliPor'],
      // Historial de personas de contacto: no se borra; al salir una persona se cierra su fila con la copia final de
      // sus datos.
      // Catálogo del proveedor: se edita y se desactiva, nunca se borra.
      // Proveedores de cada producto: se activan y desactivan, nunca se borran.
      Abastecimiento: ['AbaPrvArtId', 'AbaAct', 'AbaActEn', 'AbaActPor'],
      // Plantillas de WhatsApp: se editan y se desactivan, nunca se borran.
      // Historial de contacto: no se borra ni se cambia; solo se anula (con motivo).
      ContactoProveedor: ['ConPrvAnuEn', 'ConPrvAnuPor', 'ConPrvAnuMot'],
      PlantillaMensaje: ['PlaMenNom', 'PlaMenUso', 'PlaMenTex', 'PlaMenAct', 'PlaMenActEn', 'PlaMenActPor'],
      // Unidades de medida: se crean y se editan; no se desactivan ni se borran.
      // EN: Units of measure: created and edited; never deactivated or deleted.
      UnidadMedida: ['UniMedNom', 'UniMedAbr', 'UniMedActEn', 'UniMedActPor'],
      // Pedidos: no se borran y el proveedor no cambia. El número se pone una vez, al enviarlo (la base lo protege).
      // EN: Orders are never deleted; the supplier never changes. The number is set once, when sent (the DB locks it).
      Pedido: ['PedEst', 'PedNot', 'PedActEn', 'PedActPor', 'PedAnuEn', 'PedAnuPor', 'PedAnuMot', 'PedNum', 'PedPre', 'PedCod', 'PedTip', 'PedLugEnt',
        'PedEnvEn', 'PedEnvPor', 'PedEnvMed', 'PedPedEn', 'PedPedPor', 'PedResEn', 'PedResPor', 'PedResFecEnt', 'PedResNot', 'PedConEn', 'PedConPor',
        'PedConFecEnt', 'PedConNot', 'PedRon', 'PedResMed', 'PedRecEn', 'PedRecPor', 'PedRecMot', 'PedCerEn', 'PedCerPor', 'PedCerMot',
        'PedCosEn', 'PedCosPor', 'PedCosDes', 'PedCosFle', 'PedCosNot'],
      // Negociación de la cotización: cada paso queda; solo se le pega después el archivo que mandó el proveedor.
      // EN: Quotation negotiation: every step stays; only the supplier's file is attached afterwards.
      PedidoNegociacion: ['PedNegArcId'],
      ProveedorArticulo: ['PrvArtCatId', 'PrvArtNom', 'PrvArtDes', 'PrvArtUniMedId', 'PrvArtPreUni', 'PrvArtImaArc', 'PrvArtAct', 'PrvArtActEn', 'PrvArtActPor'],
      ProveedorContacto: ['PrvConHas', 'PrvConFinPor', 'PrvConNom', 'PrvConApe', 'PrvConTel', 'PrvConEma', 'PrvConTipDoc', 'PrvConNumDoc', 'PrvConCar', 'PrvConCiu', 'PrvConDir'] },
    avisos: [{ titulo: 'Productos con un proveedor que no es de su categoría (edítalos desde Inventario)',
      sql: 'SELECT p."ProNom", v."PrvNom" FROM "Abastecimiento" a JOIN "Producto" p ON p."ProId" = a."AbaProId" JOIN "Proveedor" v ON v."PrvId" = a."AbaPrvId" WHERE a."AbaAct" AND NOT EXISTS (SELECT 1 FROM "ProveedorCategoria" x WHERE x."PrvCatPrvId" = v."PrvId" AND x."PrvCatCatId" = p."ProCatId") ORDER BY p."ProNom"' },
      { titulo: 'Proveedores con teléfono sin formato internacional (corrígelos desde Proveedores)',
      sql: `SELECT "PrvNom", "PrvTel" FROM "Proveedor" WHERE "PrvTel" IS NOT NULL AND "PrvTel" !~ '^\\+[1-9][0-9]{7,14}$' ORDER BY "PrvNom"` }] },
];
// Que Windows (CRLF) no cambie la huella. | EN: Keep Windows (CRLF) from changing the hash.
const normalizar = s => s.replace(/\r\n/g, '\n');
const huella = s => crypto.createHash('sha256').update(normalizar(s)).digest('hex');

(async () => {
  for (const b of BASES) {
    const cl = new Client({ ...cfg.pg, user: cfg.admin.user, password: cfg.admin.password, database: b.c.database });
    try { await cl.connect(); }
    catch (e) { console.error(`No se pudo conectar a ${b.c.database}: ${e.message}\n¿Corriste npm run db:setup?`); process.exit(1); }

    await cl.query(`CREATE TABLE IF NOT EXISTS "Migracion" (
      "MigNom" text PRIMARY KEY, "MigHue" text NOT NULL, "MigAplEn" timestamptz NOT NULL DEFAULT now())`);
    const hechas = new Map((await cl.query('SELECT "MigNom", "MigHue" FROM "Migracion"')).rows.map(r => [r.MigNom, r.MigHue]));
    const dir = path.join(__dirname, '..', b.dir);
    let nuevas = 0;
    // .sql se ejecuta tal cual; .js además toca archivos (exporta async (cliente, { raiz }), misma transacción).
    // EN: .sql runs as is; .js also touches files (exports async (cliente, { raiz }), same transaction).
    for (const f of fs.readdirSync(dir).filter(x => /\.(sql|js)$/.test(x)).sort()) {
      const sql = fs.readFileSync(path.join(dir, f), 'utf8'), h = huella(sql);
      if (hechas.has(f)) {
        if (hechas.get(f) !== h) throw new Error(`La migración ${f} ya estaba aplicada y fue modificada. Crea una migración nueva en lugar de editarla.`);
        continue;
      }
      await cl.query('BEGIN');
      try {
        if (f.endsWith('.js')) await require(path.join(dir, f))(cl, { raiz: path.join(__dirname, '..') });
        else await cl.query(normalizar(sql));
        await cl.query('INSERT INTO "Migracion"("MigNom", "MigHue") VALUES ($1, $2)', [f, h]); await cl.query('COMMIT');
      }
      catch (e) { await cl.query('ROLLBACK'); throw new Error(`Falló ${b.nombre}/${f}: ${e.message}`); }
      nuevas++; console.log(`  aplicada ${b.nombre}/${f}`);
    }

    // Permisos del usuario de la aplicación: leer y escribir datos, sin tocar la estructura.
    // EN: App user grants: read and write data, never the schema.
    const rol = cl.escapeIdentifier(b.c.user);
    await cl.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC`);
    await cl.query(`GRANT USAGE ON SCHEMA public TO ${rol}`);
    await cl.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${rol}`);
    await cl.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${rol}`);
    await cl.query(`REVOKE ALL ON TABLE "Migracion" FROM ${rol}`);
    // Registros inalterables. | EN: Tamper-proof records.
    for (const t of b.soloInsercion) await cl.query(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE ${cl.escapeIdentifier(t)} FROM ${rol}`);
    for (const [t, cols] of Object.entries(b.soloColumnas || {})) {
      await cl.query(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE ${cl.escapeIdentifier(t)} FROM ${rol}`);
      await cl.query(`GRANT UPDATE (${cols.map(c => cl.escapeIdentifier(c)).join(', ')}) ON TABLE ${cl.escapeIdentifier(t)} TO ${rol}`);
    }
    // Avisos de calidad de datos: informan, no detienen nada.
    // EN: Data quality warnings: they report, never stop anything.
    for (const a of b.avisos || []) {
      const filas = (await cl.query(a.sql)).rows;
      if (filas.length) { console.warn(`  ⚠ ${a.titulo}:`); filas.forEach(f => console.warn('    - ' + Object.values(f).map(v => v ?? '(vacío)').join(' · '))); }
    }
    await cl.end();
    console.log(`Base ${b.nombre}: ${nuevas ? nuevas + ' migración(es) nueva(s)' : 'al día'}; permisos ajustados`);
  }
})().catch(e => { console.error(e.message); process.exit(1); });
