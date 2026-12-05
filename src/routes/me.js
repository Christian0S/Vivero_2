// Quién soy y mi perfil. Cada usuario edita SOLO lo suyo y con límites: el documento, el cargo, el correo y el rol los define el administrador.
const express = require('express');
const logos = require('../logos');
const { requireAuth } = require('../../compartido/auth');
const V = require('../../compartido/validaciones');
const { perfil } = require('../nombres');
const { col } = require('../../compartido/columnas');
const P = c => col('negocio', 'perfil', c);
const almacen = require('../almacen');
const repos = require('../repositorios');
const { empresaDeCuenta } = require('../empresas');

const CAMPOS = ['nombre', 'apellidos', 'telefono', 'ciudad', 'direccion'];
const COLUMNAS = ['nombre', 'apellidos', 'telefono', 'foto_id', 'tipo_doc', 'numero_doc', 'cargo', 'ciudad', 'direccion'].map(P).join(', ');

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(requireAuth());
  const auditar = (req, accion, detalle) => negocio.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1,$2,'perfil',$3)`, [req.user.id, accion, detalle]);
  const responder = async (req, res) => {
    const p = await negocio.get(`SELECT ${COLUMNAS} FROM "Perfil" WHERE "PerCueId" = $1`, [req.user.id]);
    const yo = perfil({ ...req.user, ...(p || {}), nombre: p?.nombre || '', apellidos: p?.apellidos || '' });
    // 5B.1: la cuenta de un proveedor es la de su EMPRESA: su imagen es el logo de la empresa y el perfil es el de la persona de contacto
    if (req.user.rol === 'proveedor') {
      const e = await empresaDeCuenta(negocio, req.user.id);   // 5B.4: cuenta de contacto o del titular
      yo.empresa = e ? { id: e.id, nombre: e.nombre, logoUrl: logos.urlProveedor(e.logo_archivo), tipo: e.tipo_cuenta } : null;
      yo.fotoUrl = yo.empresa?.logoUrl || null;
    }
    res.json(yo);
  };

  r.get('/', responder);

  r.patch('/', async (req, res) => {
    const b = req.body || {};
    const extra = Object.keys(b).filter(k => !CAMPOS.includes(k));
    if (extra.length) return res.status(400).json({ error: `No puedes cambiar: ${extra.join(', ')}. Eso lo modifica el administrador.` });
    const c = {};
    if ('nombre' in b) { c.nombre = V.texto(b.nombre, 1, 80); if (!c.nombre) return res.status(400).json({ error: 'El nombre no puede estar vacío (máximo 80 caracteres)' }); }
    if ('apellidos' in b) { c.apellidos = V.texto(b.apellidos, 1, 80); if (!c.apellidos) return res.status(400).json({ error: 'Los apellidos no pueden estar vacíos (máximo 80 caracteres)' }); }
    if ('telefono' in b) { const t = V.telefono(b.telefono); if (t?.error) return res.status(400).json({ error: t.error }); c.telefono = t; }
    if ('ciudad' in b) { c.ciudad = V.opcional(b.ciudad, 80); if (c.ciudad === null) return res.status(400).json({ error: 'La ciudad admite hasta 80 caracteres' }); }
    if ('direccion' in b) { c.direccion = V.opcional(b.direccion, 160); if (c.direccion === null) return res.status(400).json({ error: 'La dirección admite hasta 160 caracteres' }); }
    if (!Object.keys(c).length) return res.status(400).json({ error: 'No hay cambios para guardar' });
    const sets = [], vals = [];
    for (const [col, v] of Object.entries(c)) { vals.push(v === '' ? null : v); sets.push(`${P(col)} = $${vals.length}`); }   // las columnas salen de la lista fija CAMPOS
    vals.push(req.user.id);
    await negocio.run(`UPDATE "Perfil" SET ${sets.join(', ')} WHERE "PerCueId" = $${vals.length}`, vals);
    await auditar(req, 'perfil_actualizado', Object.keys(c).join(', '));
    return responder(req, res);
  });

  // La foto llega como bytes crudos (el navegador ya la reduce a 256 px). El servidor valida tipo real y tamaño.
  // Tamaño y tipos los define el repositorio FOTPER (Parámetros → Repositorios de archivos)
  r.put('/foto', express.raw({ type: ['image/webp', 'image/jpeg', 'image/png'], limit: repos.TECHO }), async (req, res) => {
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return res.status(415).json({ error: 'Envía una imagen WebP, JPEG o PNG' });
    if (req.user.rol === 'proveedor') return res.status(403).json({ error: 'La carga de archivos es solo para el personal interno. El logo de tu empresa se cambia en Mi empresa.' });
    const repo = await repos.obtener(negocio, 'FOTPER');
    const mal = repos.comprobar(repo, buf.length, String(req.get('content-type')).split(';')[0]);
    if (mal) return res.status(mal.status).json({ error: mal.error });
    const tipo = almacen.detectarImagen(buf);
    if (!tipo || tipo.mime !== String(req.get('content-type')).split(';')[0]) return res.status(400).json({ error: 'El archivo no es una imagen válida' });
    let vieja = null;
    const rel = `${await almacen.carpetaUsuario(negocio, req.user.id, repo.carpeta)}/${almacen.nombreArchivo('foto', tipo.ext)}`;
    const raiz = repos.raiz(repo);
    almacen.guardar(rel, buf, raiz);
    try {
      await negocio.tx(async t => {
        const antes = await t.get('SELECT "PerFotId" FROM "Perfil" WHERE "PerCueId" = $1 FOR UPDATE', [req.user.id]);
        const a = await t.get(`INSERT INTO "Archivo"("ArcRepCod", "ArcRepSec", "ArcTip", "ArcRut", "ArcNomOri", "ArcMim", "ArcByt", "ArcSha", "ArcSubPor", "ArcEnt", "ArcEntId")
          VALUES ('FOTPER', ${Number(repo.secuencia)}, 'foto_perfil', $1, 'foto', $2, $3, $4, $5, 'perfil', $6) RETURNING "ArcId"`, [rel, tipo.mime, buf.length, almacen.sha256(buf), req.user.id, req.user.id]);
        await t.run('UPDATE "Perfil" SET "PerFotId" = $1 WHERE "PerCueId" = $2', [a.id, req.user.id]);
        if (antes?.foto_id) { await t.run('UPDATE "Archivo" SET "ArcEliEn" = now(), "ArcEliPor" = $1 WHERE "ArcId" = $2', [req.user.id, antes.foto_id]); vieja = antes.foto_id; }
      });
    } catch (e) { almacen.borrarFisico(rel, raiz); throw e; }   // si la base falla no queda un archivo huérfano
    await repos.purgar(negocio, [vieja]);   // la foto anterior se borra del disco (no quedan copias repetidas)
    await auditar(req, 'foto_actualizada', rel);
    return responder(req, res);
  });

  r.delete('/foto', async (req, res) => {
    let vieja = null;
    await negocio.tx(async t => {
      const antes = await t.get('SELECT "PerFotId" FROM "Perfil" WHERE "PerCueId" = $1 FOR UPDATE', [req.user.id]);
      await t.run('UPDATE "Perfil" SET "PerFotId" = NULL WHERE "PerCueId" = $1', [req.user.id]);
      if (antes?.foto_id) { await t.run('UPDATE "Archivo" SET "ArcEliEn" = now(), "ArcEliPor" = $1 WHERE "ArcId" = $2', [req.user.id, antes.foto_id]); vieja = antes.foto_id; }
    });
    await repos.purgar(negocio, [vieja]);
    await auditar(req, 'foto_eliminada', '');
    return responder(req, res);
  });
  return r;
};
