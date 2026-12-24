// Quién soy y mi perfil: cada usuario edita SOLO lo suyo; documento, cargo, correo y rol los define el admin.
// EN: Who am I and my profile: users edit ONLY their own; ID, title, email and role are set by the admin.
const express = require('express');
const logos = require('../logos');
const { exigirSesion } = require('../../shared/auth');
const V = require('../../shared/validation');
const { perfil } = require('../names');
const { col } = require('../../shared/columns');
const P = c => col('negocio', 'perfil', c);
const almacen = require('../storage');
const repos = require('../repositories');
const { empresaDeCuenta } = require('../companies');

const CAMPOS = ['nombre', 'apellidos', 'telefono', 'ciudad', 'direccion'];
const COLUMNAS = ['nombre', 'apellidos', 'telefono', 'foto_id', 'tipo_doc', 'numero_doc', 'cargo', 'ciudad', 'direccion'].map(P).join(', ');

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion());
  const auditar = (req, accion, detalle) => negocio.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudDet") VALUES ($1,$2,'perfil',$3)`, [req.usuario.id, accion, detalle]);
  const responder = async (req, res) => {
    const p = await negocio.get(`SELECT ${COLUMNAS} FROM "Perfil" WHERE "PerCueId" = $1`, [req.usuario.id]);
    const yo = perfil({ ...req.usuario, ...(p || {}), nombre: p?.nombre || '', apellidos: p?.apellidos || '' });
    // La cuenta de un proveedor es la de su EMPRESA: imagen = logo de la empresa; perfil = persona de contacto.
    // EN: A supplier account belongs to its COMPANY: image = company logo; profile = contact person.
    if (req.usuario.externo) {
      // Cuenta de contacto o del Titular. | EN: Contact or Titular account.
      const e = await empresaDeCuenta(negocio, req.usuario.id);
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
    if ('nombre' in b) { c.nombre = V.nombrePersona(b.nombre, 1, 80); if (!c.nombre) return res.status(400).json({ error: 'El nombre no puede estar vacío (máximo 80 caracteres)', campo: 'nombre' }); }
    if ('apellidos' in b) { c.apellidos = V.nombrePersona(b.apellidos, 1, 80); if (!c.apellidos) return res.status(400).json({ error: 'Los apellidos no pueden estar vacíos (máximo 80 caracteres)', campo: 'apellidos' }); }
    if ('telefono' in b) { const t = V.telefono(b.telefono); if (t?.error) return res.status(400).json({ error: t.error, campo: 'telefono' }); c.telefono = t; }
    if ('ciudad' in b) { c.ciudad = V.opcional(b.ciudad, 80); if (c.ciudad === null) return res.status(400).json({ error: 'La ciudad admite hasta 80 caracteres', campo: 'ciudad' }); }
    if ('direccion' in b) { c.direccion = V.opcional(b.direccion, 160); if (c.direccion === null) return res.status(400).json({ error: 'La dirección admite hasta 160 caracteres', campo: 'direccion' }); }
    if (!Object.keys(c).length) return res.status(400).json({ error: 'No hay cambios para guardar' });
    const asignaciones = [], vals = [];
    // Las columnas salen de la lista fija CAMPOS. | EN: Columns come from the fixed CAMPOS list.
    for (const [col, v] of Object.entries(c)) { vals.push(v === '' ? null : v); asignaciones.push(`${P(col)} = $${vals.length}`); }
    vals.push(req.usuario.id);
    await negocio.run(`UPDATE "Perfil" SET ${asignaciones.join(', ')} WHERE "PerCueId" = $${vals.length}`, vals);
    await auditar(req, 'perfil_actualizado', Object.keys(c).join(', '));
    return responder(req, res);
  });

  // La foto llega como bytes crudos (el navegador ya la reduce a 256 px). El servidor valida tipo real y tamaño.
  // Tamaño y tipos los define el repositorio FOTPER (Parámetros → Repositorios de archivos)
  r.put('/foto', express.raw({ type: ['image/webp', 'image/jpeg', 'image/png'], limit: repos.TECHO }), async (req, res) => {
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return res.status(415).json({ error: 'Envía una imagen WebP, JPEG o PNG' });
    if (req.usuario.externo) return res.status(403).json({ error: 'La carga de archivos es solo para el personal interno. El logo de tu empresa se cambia en Mi empresa.' });
    const repo = await repos.obtener(negocio, 'FOTPER');
    const mal = repos.comprobar(repo, buf.length, String(req.get('content-type')).split(';')[0]);
    if (mal) return res.status(mal.status).json({ error: mal.error });
    const tipo = almacen.detectarImagen(buf);
    if (!tipo || tipo.mime !== String(req.get('content-type')).split(';')[0]) return res.status(400).json({ error: 'El archivo no es una imagen válida' });
    let vieja = null;
    const rel = `${await almacen.carpetaUsuario(negocio, req.usuario.id, repo.carpeta)}/${almacen.nombreArchivo('foto', tipo.ext)}`;
    const raiz = repos.raiz(repo);
    almacen.guardar(rel, buf, raiz);
    try {
      await negocio.tx(async t => {
        const antes = await t.get('SELECT "PerFotId" FROM "Perfil" WHERE "PerCueId" = $1 FOR UPDATE', [req.usuario.id]);
        const a = await t.get(`INSERT INTO "Archivo"("ArcRepCod", "ArcRepSec", "ArcTip", "ArcRut", "ArcNomOri", "ArcMim", "ArcByt", "ArcSha", "ArcSubPor", "ArcEnt", "ArcEntId")
          VALUES ('FOTPER', ${Number(repo.secuencia)}, 'foto_perfil', $1, 'foto', $2, $3, $4, $5, 'perfil', $6) RETURNING "ArcId"`, [rel, tipo.mime, buf.length, almacen.sha256(buf), req.usuario.id, req.usuario.id]);
        await t.run('UPDATE "Perfil" SET "PerFotId" = $1 WHERE "PerCueId" = $2', [a.id, req.usuario.id]);
        if (antes?.foto_id) { await t.run('UPDATE "Archivo" SET "ArcEliEn" = now(), "ArcEliPor" = $1 WHERE "ArcId" = $2', [req.usuario.id, antes.foto_id]); vieja = antes.foto_id; }
      });
    // Si la base falla no queda un archivo huérfano. | EN: If the database fails no orphan file is left.
    } catch (e) { almacen.borrarFisico(rel, raiz); throw e; }
    // La foto anterior se borra del disco (no quedan copias repetidas).
    // EN: The previous photo is deleted from disk (no duplicate copies).
    await repos.purgar(negocio, [vieja]);
    await auditar(req, 'foto_actualizada', rel);
    return responder(req, res);
  });

  r.delete('/foto', async (req, res) => {
    let vieja = null;
    await negocio.tx(async t => {
      const antes = await t.get('SELECT "PerFotId" FROM "Perfil" WHERE "PerCueId" = $1 FOR UPDATE', [req.usuario.id]);
      await t.run('UPDATE "Perfil" SET "PerFotId" = NULL WHERE "PerCueId" = $1', [req.usuario.id]);
      if (antes?.foto_id) { await t.run('UPDATE "Archivo" SET "ArcEliEn" = now(), "ArcEliPor" = $1 WHERE "ArcId" = $2', [req.usuario.id, antes.foto_id]); vieja = antes.foto_id; }
    });
    await repos.purgar(negocio, [vieja]);
    await auditar(req, 'foto_eliminada', '');
    return responder(req, res);
  });
  return r;
};
