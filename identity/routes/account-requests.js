// Solicitudes de cuenta (6H), rutas internas: las ve, aprueba y rechaza quien tiene usuarios.crear (aprobar es crear
// una cuenta). Al aprobar, la cuenta nace con la contraseña que la persona eligió (sin clave temporal) y con el rol
// interno elegido; el negocio crea luego su perfil con los datos de la solicitud.
// EN: Sign-up requests (6H), internal routes for usuarios.crear: list, approve (creates the account) and reject.
const express = require('express');
const db = require('../db');
const { evento } = require('../lib/events');
const avisos = require('../lib/notices');
const G = require('../lib/registration');
const { exigirPermiso } = require('../../shared/auth');
const Roles = require('./roles');

const r = express.Router();
const CAMPOS = `s."SolCueId", s."SolCueEma", s."SolCueNom", s."SolCueApe", s."SolCueTipDoc", s."SolCueNumDoc", s."SolCueTel", s."SolCueCreEn", s."SolCueConEn",
  s."SolCueVenEn", s."SolCueResPor", s."SolCueResEn", s."SolCueRolNom", s."SolCueCueId", s."SolCueMot", ${G.estadoSql} AS estado,
  r."RolEti" AS "rolNombre", q."CueEma" AS "respondidaPorEmail"`;
const DESDE = `FROM "SolicitudCuenta" s LEFT JOIN "Rol" r ON r."RolNom" = s."SolCueRolNom" LEFT JOIN "Cuenta" q ON q."CueId" = s."SolCueResPor"`;

// Todas menos las anuladas (reemplazadas por otra del mismo correo), y los roles internos que se pueden asignar.
// EN: All but voided ones, plus the internal roles that can be assigned.
r.get('/solicitudes-cuenta', exigirPermiso('usuarios.crear'), async (req, res) => {
  const solicitudes = await db.all(`SELECT ${CAMPOS} ${DESDE} WHERE s."SolCueEst" <> 'anulada' ORDER BY s."SolCueEst" = 'pendiente' DESC, s."SolCueCreEn" DESC`);
  const roles = (await Roles.listar()).filter(x => !x.externo && Roles.asignable(x)).map(x => ({ nombre: x.nombre, etiqueta: x.etiqueta }));
  res.json({ solicitudes, roles });
});

const ID = /^\d{1,9}$/;
// La solicitud en revisión, bloqueada para responderla una sola vez. | EN: The pending request, locked to answer once.
const pendiente = (t, id) => t.get(`SELECT * FROM "SolicitudCuenta" WHERE "SolCueId" = $1 AND "SolCueEst" = 'pendiente' FOR UPDATE`, [id]);

r.post('/solicitudes-cuenta/:id/aprobar', exigirPermiso('usuarios.crear'), async (req, res) => {
  if (!ID.test(req.params.id)) return res.status(400).json({ error: 'Identificador inválido' });
  const rol = await Roles.uno(String(req.body?.rol || ''));
  if (!rol || rol.externo || !Roles.asignable(rol)) return res.status(400).json({ error: 'Elige un rol interno activo', campo: 'rol' });
  let s, cuenta;
  try {
    await db.tx(async t => {
      s = await pendiente(t, req.params.id);
      if (!s) return;
      cuenta = await t.get('INSERT INTO "Cuenta"("CueEma", "CuePas", "CueRolNom", "CueDebCamCla") VALUES ($1, $2, $3, false) RETURNING "CueId"', [s.email, s.password_hash, rol.nombre]);
      await t.run(`UPDATE "SolicitudCuenta" SET "SolCueEst" = 'aprobada', "SolCueResPor" = $2, "SolCueResEn" = now(), "SolCueRolNom" = $3, "SolCueCueId" = $4 WHERE "SolCueId" = $1`,
        [s.id, req.usuario.id, rol.nombre, cuenta.id]);
    });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Ya existe una cuenta con ese correo' });
    throw e;
  }
  if (!s) return res.status(409).json({ error: 'La solicitud ya fue respondida o no existe' });
  await evento(db, req, { cuentaId: cuenta.id, email: s.email, tipo: 'cuenta_creada', actorId: req.usuario.id, detalle: `rol ${rol.nombre} (solicitud ${s.id})` });
  await evento(db, req, { cuentaId: cuenta.id, email: s.email, tipo: 'registro_aprobado', actorId: req.usuario.id, detalle: `solicitud ${s.id}` });
  const correo = await avisos.registroAprobado(s.email, s.nombre, rol.etiqueta);
  res.status(201).json({ id: cuenta.id, email: s.email, rol: rol.nombre, rolNombre: rol.etiqueta, correo: correo.estado,
    perfil: { nombre: s.nombre, apellidos: s.apellidos, tipo_doc: s.tipo_doc, numero_doc: s.numero_doc, telefono: s.telefono } });
});

r.post('/solicitudes-cuenta/:id/rechazar', exigirPermiso('usuarios.crear'), async (req, res) => {
  if (!ID.test(req.params.id)) return res.status(400).json({ error: 'Identificador inválido' });
  const motivo = typeof req.body?.motivo === 'string' ? req.body.motivo.trim() : '';
  if (motivo.length < 3 || motivo.length > 300) return res.status(400).json({ error: 'Escribe el motivo (de 3 a 300 caracteres)', campo: 'motivo' });
  let s, hasta;
  await db.tx(async t => {
    s = await pendiente(t, req.params.id);
    if (!s) return;
    hasta = (await t.get(`UPDATE "SolicitudCuenta" SET "SolCueEst" = 'rechazada', "SolCueResPor" = $2, "SolCueResEn" = now(), "SolCueMot" = $3 WHERE "SolCueId" = $1
      RETURNING "SolCueResEn" + interval '${G.ESPERA_DIAS} days' AS hasta`, [s.id, req.usuario.id, motivo])).hasta;
  });
  if (!s) return res.status(409).json({ error: 'La solicitud ya fue respondida o no existe' });
  await evento(db, req, { email: s.email, tipo: 'registro_rechazado', actorId: req.usuario.id, detalle: `solicitud ${s.id}: ${motivo}`.slice(0, 300) });
  const correo = await avisos.registroRechazado(s.email, s.nombre, motivo, hasta);
  res.json({ id: s.id, email: s.email, nombre: `${s.nombre} ${s.apellidos}`, correo: correo.estado });
});

module.exports = r;
