// Notificaciones calculadas al momento según los permisos de quien pregunta.
// Reglas actuales: stock bajo, datos de contacto del catálogo sin llenar y repositorios sin ubicación disponible; la Fase 8 agrega entregas por confirmar y calificaciones pendientes.
const express = require('express');
const { requireAuth, tiene } = require('../../compartido/auth');
const repos = require('../repositorios');

const NOMBRE_CONTACTO = { 'empresa.whatsapp': 'WhatsApp', 'empresa.telefono': 'teléfono', 'empresa.direccion': 'dirección', 'empresa.ciudad': 'ciudad', 'empresa.horario': 'horario', 'empresa.correo': 'correo' };
const CONTACTO_CATALOGO = Object.keys(NOMBRE_CONTACTO);

// Pregunta a identidad por la seguridad de la propia cuenta (con el token de quien pregunta). Corto: no debe demorar la campana.
const seguridad = async req => {
  try {
    const r = await fetch(`${process.env.IDENTIDAD_URL || 'http://127.0.0.1:3001'}/interno/mi-seguridad`,
      { headers: { Authorization: `Bearer ${req.cookies.access}` }, signal: AbortSignal.timeout(2000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
};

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
      const malos = (await negocio.all('SELECT "RepCod", "RepNom", "RepUbi" FROM "Repositorio" WHERE "RepEliEn" IS NULL ORDER BY "RepSec"')).filter(x => repos.estadoUbicacion(x) !== 'ok');
      if (malos.length) items.push({ id: 'repositorios', tipo: 'repositorios', titulo: 'Hay repositorios donde no se pueden guardar archivos',
        detalle: `Revisa la ubicación de: ${malos.map(x => x.nombre).join(', ')}`, enlace: '#/repositorios' });
    }
    // 5B.4: cambió la persona de contacto de una empresa proveedora (últimos 30 días). Lo ven quienes administran
    // proveedores (administrador y gerente), salvo quien hizo el cambio. Cada uno se quita por separado.
    if (tiene(req.user, 'proveedores.editar')) {
      const cambios = await negocio.all(`SELECT "AudId", "AudDet", "AudCreEn" FROM "Auditoria" WHERE "AudAcc" = 'contacto_cambiado' AND "AudEnt" = 'proveedor'
        AND "AudCreEn" > now() - interval '30 days' AND "AudCueId" IS DISTINCT FROM $1 ORDER BY "AudId" DESC LIMIT 10`, [req.user.id]);
      for (const c of cambios) {
        let d; try { d = JSON.parse(c.detalle); } catch { continue; }
        const cuando = new Date(c.creado_en).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
        const quien = d.por === 'titular' ? 'el titular de la empresa' : 'el administrador';
        items.push({ id: `contacto_cambiado:${c.id}`, tipo: 'contacto_cambiado',
          titulo: d.antes ? `Cambió el personal de ${d.empresa}` : `Nuevo personal en ${d.empresa}`,
          detalle: (d.antes ? `Antes: ${d.antes}. Ahora: ${d.despues}. Lo cambió ${quien} el ${cuando}.` : `${d.despues}. La registró ${quien} el ${cuando}.`).replace(/\.\.$/, '.'),
          enlace: '#/proveedores', descartable: true });
      }
      // 5B.14: un proveedor agregó un artículo a su catálogo o cambió un precio (últimos 30 días; solo lo que hizo el proveedor)
      const catalogo = await negocio.all(`SELECT "AudId", "AudAcc", "AudDet", "AudEntId" FROM "Auditoria" WHERE "AudAcc" IN ('articulo_creado', 'articulo_modificado') AND "AudEnt" = 'proveedor'
        AND "AudCreEn" > now() - interval '30 days' AND "AudDet" LIKE '%"por":"proveedor"%' ORDER BY "AudId" DESC LIMIT 20`);
      const pesos = v => `$${Number(v).toLocaleString('es-CO', { maximumFractionDigits: 2 })}`;
      for (const c of catalogo) {
        let d; try { d = JSON.parse(c.detalle); } catch { continue; }
        const base = { id: `catalogo:${c.id}`, tipo: 'catalogo', enlace: `#/proveedores?detalle=${c.entidad_id}`, descartable: true };
        if (c.accion === 'articulo_creado') items.push({ ...base, titulo: `Nuevo artículo de ${d.empresa}`,
          detalle: `${d.nombre}: ${pesos(d.precio)} por ${String(d.unidad).toLowerCase()} · ${d.categoria}${d.categoriaNueva ? ' (categoría nueva para este proveedor)' : ''}` });
        else if (d.cambios?.precio) items.push({ ...base, titulo: `${d.empresa} cambió un precio`,
          detalle: `${d.nombre}: antes ${pesos(d.cambios.precio[0])}, ahora ${pesos(d.cambios.precio[1])}` });
      }
    }
    // 5B.12: alguien desactivó o activó un proveedor (últimos 30 días): lo ven quienes editan proveedores, salvo quien lo hizo
    if (tiene(req.user, 'proveedores.editar')) {
      const estados = await negocio.all(`SELECT a."AudId", a."AudAcc", a."AudDet", a."AudEntId", a."AudCreEn",
          nullif(trim(coalesce(f."PerNom", '') || ' ' || coalesce(f."PerApe", '')), '') AS quien
        FROM "Auditoria" a LEFT JOIN "Perfil" f ON f."PerCueId" = a."AudCueId"
        WHERE a."AudAcc" IN ('proveedor_desactivado', 'proveedor_activado') AND a."AudEnt" = 'proveedor'
          AND a."AudCreEn" > now() - interval '30 days' AND a."AudCueId" IS DISTINCT FROM $1 ORDER BY a."AudId" DESC LIMIT 10`, [req.user.id]);
      for (const c of estados) {
        let d; try { d = JSON.parse(c.detalle); } catch { continue; }
        const cuando = new Date(c.creado_en).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
        const off = c.accion === 'proveedor_desactivado';
        items.push({ id: `proveedor_estado:${c.id}`, tipo: 'proveedor_estado', titulo: `${off ? 'Se desactivó' : 'Se activó de nuevo'} ${d.empresa}`,
          detalle: `${off ? `Motivo: ${String(d.motivo).replace(/\.$/, '')}. ` : ''}Lo hizo ${c.quien || 'otra persona'} el ${cuando}.`.replace(/\.\.$/, '.'), enlace: `#/proveedores?detalle=${c.entidad_id}`, descartable: true });
      }
    }
    // 5B.5: aviso de seguridad para TODOS (también proveedores): su contraseña se cambió en los últimos 7 días.
    // Lo da identidad; si no responde, la campana sigue sin este aviso. Se puede quitar (5B.8: queda en la base).
    const seg = await seguridad(req);
    if (seg?.claveCambiada) {
      const { fecha, equipo } = seg.claveCambiada;
      const cuando = new Date(fecha).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
      items.unshift({ id: `clave_cambiada:${new Date(fecha).toISOString()}`, tipo: 'clave_cambiada', titulo: 'Tu contraseña se cambió',
        detalle: `El ${cuando} desde ${equipo}. Si no fuiste tú, avísale de inmediato al administrador.`, enlace: '#/perfil', descartable: true });
    }
    // 5B.8: los avisos que la persona ya quitó no vuelven a salir (en ningún equipo)
    const quitados = new Set((await negocio.all('SELECT "NotQuiAvi" FROM "NotificacionQuitada" WHERE "NotQuiCueId" = $1', [req.user.id])).map(x => x.aviso));
    const vigentes = items.filter(i => !(i.descartable && quitados.has(i.id)));
    res.json({ total: vigentes.length, items: vigentes });
  });
  // Quitar un aviso (solo los que se pueden quitar). Repetirlo no hace daño.
  r.post('/quitar', requireAuth(), async (req, res) => {
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    if (!/^(clave_cambiada:[0-9A-Za-z:.-]{1,60}|(contacto_cambiado|catalogo|proveedor_estado):[1-9][0-9]{0,18})$/.test(id)) return res.status(400).json({ error: 'Ese aviso no se puede quitar' });
    await negocio.run('INSERT INTO "NotificacionQuitada" ("NotQuiCueId", "NotQuiAvi") VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.user.id, id]);
    res.json({ quitado: id });
  });
  return r;
};
