// Notificaciones calculadas al momento según los permisos de quien pregunta.
// Reglas actuales: stock bajo, datos de contacto del catálogo sin llenar y repositorios sin ubicación disponible; la Fase 8 agrega entregas por confirmar, calificaciones pendientes y proveedores inactivos.
const express = require('express');
const { requireAuth } = require('../../compartido/auth');
const repos = require('../repositorios');

const NOMBRE_CONTACTO = { 'empresa.whatsapp': 'WhatsApp', 'empresa.telefono': 'teléfono', 'empresa.direccion': 'dirección', 'empresa.ciudad': 'ciudad', 'empresa.horario': 'horario', 'empresa.correo': 'correo' };
const CONTACTO_CATALOGO = Object.keys(NOMBRE_CONTACTO);

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.get('/', requireAuth(), async (req, res) => {
    const items = [];
    if (req.user.permisos.includes('inventario.ver')) {
      const { n } = await negocio.get('SELECT COUNT(*) n FROM "Producto" WHERE "ProAct" AND "ProSto" <= "ProStoMin"');
      // el detalle nombra el caso más urgente con sus unidades (disponibles de mínimo)
      const u = n > 0 && await negocio.get('SELECT "ProNom", "ProSto", "ProStoMin" FROM "Producto" WHERE "ProAct" AND "ProSto" <= "ProStoMin" ORDER BY ("ProSto" - "ProStoMin"), "ProNom" LIMIT 1');
      const und = x => `${Number(x).toLocaleString('es-CO')} und.`;
      if (n > 0) items.push({ id: 'stock_bajo', tipo: 'stock_bajo', titulo: `${n} producto${n === 1 ? '' : 's'} con pocas unidades`,
        detalle: `Más urgente: ${u.nombre} (${und(u.stock)} de ${und(u.stock_minimo)} mínimas)`, enlace: '#/inventario?bajo=1' });
    }
    // Datos de contacto que el catálogo público muestra: si falta alguno, quien administra parámetros sabe qué llenar
    if (req.user.permisos.includes('parametros.admin')) {
      const vacios = new Set((await negocio.all(`SELECT "ParCla" FROM "Parametro" WHERE "ParCla" = ANY($1) AND "ParPub" AND btrim("ParVal") = ''`, [CONTACTO_CATALOGO])).map(f => f.clave));
      const faltan = CONTACTO_CATALOGO.filter(c => vacios.has(c)).map(c => NOMBRE_CONTACTO[c]);
      if (faltan.length) items.push({ id: 'contacto_catalogo', tipo: 'contacto_catalogo', titulo: 'Faltan datos de contacto en el catálogo',
        detalle: `Completa en Parámetros: ${faltan.join(', ')}`, enlace: '#/parametros' });
    }
    if (req.user.permisos.includes('repositorios.admin')) {
      const malos = (await negocio.all('SELECT "RepCod", "RepNom", "RepUbi" FROM "Repositorio" ORDER BY "RepSec"')).filter(x => repos.estadoUbicacion(x) !== 'ok');
      if (malos.length) items.push({ id: 'repositorios', tipo: 'repositorios', titulo: 'Hay repositorios donde no se pueden guardar archivos',
        detalle: `Revisa la ubicación de: ${malos.map(x => x.nombre).join(', ')}`, enlace: '#/repositorios' });
    }
    res.json({ total: items.length, items });
  });
  return r;
};
