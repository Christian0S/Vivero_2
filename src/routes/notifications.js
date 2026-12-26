// Notificaciones calculadas al momento según los permisos de quien pregunta (stock bajo, datos del catálogo,
// repositorios, pedidos, costo final pendiente, permisos, cuentas y seguridad). Salen ordenadas por prioridad (1 lo
// urgente, 2 lo que hay que atender, 3 lo informativo) y, dentro de cada una, lo más antiguo primero.
// EN: Notices computed per request by permission; sorted by priority, then oldest first.
const express = require('express');
const { exigirSesion, tiene } = require('../../shared/auth');
const { ROL_BASE } = require('../../shared/roles');
const { POR_RUTA, puedeVer } = require('../../shared/screens');
const menu = require('../menu');
const repos = require('../repositories');
const empresas = require('../companies');
const solicitudesCat = require('../category-requests');

const NOMBRE_CONTACTO = { 'empresa.whatsapp': 'WhatsApp', 'empresa.telefono': 'teléfono', 'empresa.direccion': 'dirección', 'empresa.ciudad': 'ciudad', 'empresa.horario': 'horario', 'empresa.correo': 'correo' };
const CONTACTO_CATALOGO = Object.keys(NOMBRE_CONTACTO);

// Pregunta a identidad por la seguridad de la propia cuenta (con su token); corto, no demora la campana.
// EN: Asks identity about the user's own account security (with their token); short, so the bell is not delayed.
const deIdentidad = async (req, ruta, ms = 2000) => {
  try {
    const r = await fetch(`${process.env.IDENTIDAD_URL || 'http://127.0.0.1:3001'}/interno/${ruta}`,
      { headers: { Authorization: `Bearer ${req.cookies.access}` }, signal: AbortSignal.timeout(ms) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
};
const seguridad = req => deIdentidad(req, 'mi-seguridad');
// Prioridad de cada tipo de aviso; lo que no está aquí es informativo (3). | EN: Priority per notice type.
const PRIORIDAD = { clave_cambiada: 1, recuperacion_bloqueada: 1, repositorios: 1, pedido_pendiente: 1, costo_final: 1,
  stock_bajo: 2, pedido_respuesta: 2, solicitud_permiso: 2, solicitud_cuenta: 2, categoria_pedida: 2, contacto_catalogo: 2 };
const momento = f => (f ? new Date(f).getTime() : 0);
const fechaCorta = f => new Date(f).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.get('/', exigirSesion(), async (req, res) => {
    const avisos = [];
    if (req.usuario.permisos.includes('inventario.ver')) {
      const { n } = await negocio.get('SELECT COUNT(*) n FROM "Producto" WHERE "ProAct" AND "ProSto" <= "ProStoMin"');
      // El detalle nombra el caso más urgente: el que está más lejos de su mínimo (en proporción), con sus unidades.
      // EN: The detail names the most urgent case: furthest below its minimum (proportionally), with its units.
      const u = n > 0 && await negocio.get('SELECT "ProNom", "ProSto", "ProStoMin" FROM "Producto" WHERE "ProAct" AND "ProSto" <= "ProStoMin" ORDER BY CASE WHEN "ProStoMin" > 0 THEN "ProSto"::numeric / "ProStoMin" ELSE 0 END, "ProStoMin" - "ProSto" DESC, "ProNom" LIMIT 1');
      const und = x => `${Number(x).toLocaleString('es-CO')} und.`;
      if (n > 0) avisos.push({ id: 'stock_bajo', tipo: 'stock_bajo', titulo: `${n} producto${n === 1 ? '' : 's'} con pocas unidades`,
        detalle: `Más urgente: ${u.nombre} (${und(u.stock)} de ${und(u.stock_minimo)} mínimas)`, enlace: '#/inventario?bajo=1' });
    }
    // Datos de contacto del catálogo público: si falta alguno, quien edita la Empresa sabe qué llenar.
    // EN: Public catalog contact data: if any is missing, whoever edits the Company knows what to fill.
    if (req.usuario.permisos.includes('empresa.editar')) {
      const vacios = new Set((await negocio.all(`SELECT "ParCla" FROM "Parametro" WHERE "ParCla" = ANY($1) AND "ParPub" AND btrim("ParVal") = ''`, [CONTACTO_CATALOGO])).map(f => f.clave));
      const faltan = CONTACTO_CATALOGO.filter(c => vacios.has(c)).map(c => NOMBRE_CONTACTO[c]);
      if (faltan.length) avisos.push({ id: 'contacto_catalogo', tipo: 'contacto_catalogo', titulo: 'Faltan datos de contacto en el catálogo',
        detalle: `Completa en Empresa: ${faltan.join(', ')}`, enlace: '#/empresa' });
    }
    if (req.usuario.permisos.includes('repositorios.ver')) {
      const malos = (await negocio.all('SELECT "RepCod", "RepNom", "RepUbi" FROM "Repositorio" WHERE "RepEliEn" IS NULL ORDER BY "RepSec"')).filter(x => repos.estadoUbicacion(x) !== 'ok');
      if (malos.length) avisos.push({ id: 'repositorios', tipo: 'repositorios', titulo: 'Hay repositorios donde no se pueden guardar archivos',
        detalle: `Revisa la ubicación de: ${malos.map(x => x.nombre).join(', ')}`, enlace: '#/repositorios' });
    }
    // Cambió la persona de contacto de una empresa proveedora (últimos 30 días). Lo ven quienes administran
    // proveedores (administrador y gerente), salvo quien hizo el cambio. Cada uno se quita por separado.
    if (tiene(req.usuario, 'proveedores.editar')) {
      const cambios = await negocio.all(`SELECT "AudId", "AudDet", "AudCreEn" FROM "Auditoria" WHERE "AudAcc" = 'contacto_cambiado' AND "AudEnt" = 'proveedor'
        AND "AudCreEn" > now() - interval '30 days' AND "AudCueId" IS DISTINCT FROM $1 ORDER BY "AudId" DESC LIMIT 10`, [req.usuario.id]);
      for (const c of cambios) {
        let d; try { d = JSON.parse(c.detalle); } catch { continue; }
        const cuando = new Date(c.creado_en).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
        const quien = d.por === 'titular' ? 'el titular de la empresa' : 'el administrador';
        avisos.push({ id: `contacto_cambiado:${c.id}`, tipo: 'contacto_cambiado', fecha: c.creado_en,
          titulo: d.antes ? `Cambió el personal de ${d.empresa}` : `Nuevo personal en ${d.empresa}`,
          detalle: (d.antes ? `Antes: ${d.antes}. Ahora: ${d.despues}. Lo cambió ${quien} el ${cuando}.` : `${d.despues}. La registró ${quien} el ${cuando}.`).replace(/\.\.$/, '.'),
          enlace: '#/proveedores', descartable: true });
      }
      // Un proveedor agregó un artículo o cambió un precio (30 días; solo lo que hizo el proveedor).
      // EN: A supplier added an item or changed a price (30 days; only the supplier's own actions).
      const catalogo = await negocio.all(`SELECT "AudId", "AudAcc", "AudDet", "AudEntId", "AudCreEn" FROM "Auditoria" WHERE "AudAcc" IN ('articulo_creado', 'articulo_modificado') AND "AudEnt" = 'proveedor'
        AND "AudCreEn" > now() - interval '30 days' AND "AudDet" LIKE '%"por":"proveedor"%' ORDER BY "AudId" DESC LIMIT 20`);
      const pesos = v => `$${Number(v).toLocaleString('es-CO', { maximumFractionDigits: 2 })}`;
      for (const c of catalogo) {
        let d; try { d = JSON.parse(c.detalle); } catch { continue; }
        const base = { id: `catalogo:${c.id}`, tipo: 'catalogo', fecha: c.creado_en, enlace: `#/proveedores?detalle=${c.entidad_id}`, descartable: true };
        if (c.accion === 'articulo_creado') avisos.push({ ...base, titulo: `Nuevo artículo de ${d.empresa}`,
          detalle: `${d.nombre}: ${pesos(d.precio)} por ${String(d.unidad).toLowerCase()} · ${d.categoria}${d.categoriaNueva ? ' (categoría nueva para este proveedor)' : ''}` });
        else if (d.cambios?.precio) avisos.push({ ...base, titulo: `${d.empresa} cambió un precio`,
          detalle: `${d.nombre}: antes ${pesos(d.cambios.precio[0])}, ahora ${pesos(d.cambios.precio[1])}` });
      }
    }
    // Categorías que piden los proveedores: salen hasta responderlas (no se quitan).
    // EN: Categories requested by suppliers: shown until answered (not dismissible).
    if (tiene(req.usuario, 'proveedores.editar')) {
      for (const s of await solicitudesCat.pendientes(negocio)) avisos.push({ id: `categoria_pedida:${s.id}`, tipo: 'categoria_pedida', fecha: s.creada_en,
        titulo: `${s.empresa} pide la categoría «${s.categoria}»`,
        detalle: `${s.nota ? `Nota: ${s.nota.replace(/\.$/, '')}. ` : ''}Apruébala o recházala en Proveedores.`, enlace: '#/proveedores?categorias=1' });
    }
    // El proveedor ve la respuesta a lo que pidió (30 días; se puede quitar).
    // EN: The supplier sees the answer to its request (30 days; dismissible).
    if (tiene(req.usuario, 'proveedor.catalogo')) {
      const empresa = await empresas.empresaDeCuenta(negocio, req.usuario.id);
      for (const s of empresa ? (await solicitudesCat.delProveedor(negocio, empresa.id)).filter(s => s.estado !== 'pendiente') : [])
        avisos.push({ id: `categoria_respondida:${s.id}`, tipo: 'categoria_respondida', descartable: true, fecha: s.respondida_en, enlace: '#/mis-articulos',
          titulo: s.estado === 'aprobada' ? `Ya puedes usar la categoría «${s.categoria}»` : `No aprobaron la categoría «${s.categoria}»`,
          detalle: s.estado === 'aprobada' ? `La aprobaron el ${fechaCorta(s.respondida_en)}.` : `Motivo: ${String(s.motivo).replace(/\.$/, '')}.` });
    }
    // Alguien desactivó o activó un proveedor (30 días): lo ven quienes editan proveedores, salvo el autor.
    // EN: Someone deactivated or activated a supplier (30 days): shown to supplier editors, except the author.
    if (tiene(req.usuario, 'proveedores.editar')) {
      const estados = await negocio.all(`SELECT a."AudId", a."AudAcc", a."AudDet", a."AudEntId", a."AudCreEn",
          nullif(trim(coalesce(f."PerNom", '') || ' ' || coalesce(f."PerApe", '')), '') AS quien
        FROM "Auditoria" a LEFT JOIN "Perfil" f ON f."PerCueId" = a."AudCueId"
        WHERE a."AudAcc" IN ('proveedor_desactivado', 'proveedor_activado') AND a."AudEnt" = 'proveedor'
          AND a."AudCreEn" > now() - interval '30 days' AND a."AudCueId" IS DISTINCT FROM $1 ORDER BY a."AudId" DESC LIMIT 10`, [req.usuario.id]);
      for (const c of estados) {
        let d; try { d = JSON.parse(c.detalle); } catch { continue; }
        const cuando = new Date(c.creado_en).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
        const desactivado = c.accion === 'proveedor_desactivado';
        avisos.push({ id: `proveedor_estado:${c.id}`, tipo: 'proveedor_estado', fecha: c.creado_en, titulo: `${desactivado ? 'Se desactivó' : 'Se activó de nuevo'} ${d.empresa}`,
          detalle: `${desactivado ? `Motivo: ${String(d.motivo).replace(/\.$/, '')}. ` : ''}Lo hizo ${c.quien || 'otra persona'} el ${cuando}.`.replace(/\.\.$/, '.'), enlace: `#/proveedores?detalle=${c.entidad_id}`, descartable: true });
      }
    }
    // Pedidos enviados al proveedor (7 días): a cotizar, urgentes o cotizaciones que pasaron a pedido. Lo ven todos los
    // usuarios internos, salvo quien lo hizo. Quien ve las órdenes sabe el código y el proveedor; los demás, el tipo y
    // cuántos productos. Se puede quitar.
    // EN: Orders sent to suppliers (7 days), for every internal user except the author; details only with ordenes.ver.
    if (!req.usuario.externo) {
      const envios = await negocio.all(`SELECT a."AudId", a."AudAcc", a."AudDet", a."AudCreEn",
          nullif(trim(coalesce(f."PerNom", '') || ' ' || coalesce(f."PerApe", '')), '') AS quien
        FROM "Auditoria" a LEFT JOIN "Perfil" f ON f."PerCueId" = a."AudCueId"
        WHERE a."AudAcc" IN ('orden_cotizacion', 'orden_urgente', 'orden_pedida') AND a."AudEnt" = 'orden'
          AND a."AudCreEn" > now() - interval '7 days' AND a."AudCueId" IS DISTINCT FROM $1 ORDER BY a."AudId" DESC LIMIT 20`, [req.usuario.id]);
      const ve = tiene(req.usuario, 'ordenes.ver');
      const TITULO = { orden_cotizacion: 'Se pidió una cotización', orden_urgente: 'Se hizo un pedido urgente', orden_pedida: 'Una cotización pasó a pedido' };
      for (const c of envios) {
        let d; try { d = JSON.parse(c.detalle); } catch { continue; }
        const n = Number(d.productos) || 0, cuantos = `${n} producto${n === 1 ? '' : 's'}`;
        avisos.push({ id: `pedido_enviado:${c.id}`, tipo: 'pedido_enviado', fecha: c.creado_en, titulo: TITULO[c.accion], descartable: true, enlace: ve ? '#/ordenes' : null,
          detalle: `${ve ? `${d.numero} · ${d.proveedor} · ${cuantos}` : cuantos}. Lo hizo ${c.quien || 'otra persona'} el ${fechaCorta(c.creado_en)}.` });
      }
    }
    // El proveedor respondió una cotización, dijo que no puede cotizar o confirmó un pedido (7 días): para quien se lo
    // envió y los gerentes, con permiso de ver las órdenes. Se puede quitar.
    // EN: The supplier answered a quotation or confirmed an order (7 days): for its sender and managers.
    if (!req.usuario.externo && tiene(req.usuario, 'ordenes.ver')) {
      const gerente = req.usuario.rol === ROL_BASE.GERENTE;
      const respuestas = await negocio.all(`SELECT a."AudId", a."AudAcc", a."AudDet", a."AudCreEn", a."AudEntId"
        FROM "Auditoria" a JOIN "Pedido" o ON o."PedId" = a."AudEntId"
        WHERE a."AudAcc" IN ('orden_respondida', 'orden_rechazada', 'orden_confirmada') AND a."AudEnt" = 'orden' AND a."AudCreEn" > now() - interval '7 days'
          AND ($2 OR o."PedEnvPor" = $1) ORDER BY a."AudId" DESC LIMIT 20`, [req.usuario.id, gerente]);
      for (const c of respuestas) {
        let d; try { d = JSON.parse(c.detalle); } catch { continue; }
        if (c.accion === 'orden_rechazada') {
          avisos.push({ id: `pedido_respuesta:${c.id}`, tipo: 'pedido_respuesta', fecha: c.creado_en, descartable: true, enlace: `#/ordenes?id=${c.entidad_id}`,
            titulo: `${d.proveedor} no puede cotizar`, detalle: `${d.numero}. Motivo: ${d.motivo}. ${fechaCorta(c.creado_en)}.` });
          continue;
        }
        const respondio = c.accion === 'orden_respondida';
        const extra = respondio ? (d.no_disponibles?.length ? ` · ${d.no_disponibles.length} no disponible${d.no_disponibles.length === 1 ? '' : 's'}` : '')
          : (d.faltantes?.length ? ` · ${d.faltantes.length} con faltantes` : ' · completo');
        avisos.push({ id: `pedido_respuesta:${c.id}`, tipo: 'pedido_respuesta', fecha: c.creado_en, descartable: true, enlace: `#/ordenes?id=${c.entidad_id}`,
          titulo: `${d.proveedor} ${respondio ? (d.corrige ? 'corrigió su cotización' : 'respondió la cotización') : (d.corrige ? 'cambió la confirmación' : 'confirmó el pedido')}`,
          detalle: `${d.numero}. Entrega: ${d.entrega}${extra}. ${fechaCorta(c.creado_en)}.` });
      }
    }
    // Pedidos recibidos sin costo final: para quien puede confirmarlo. Salen hasta confirmarlo (no se quitan).
    // EN: Received orders without their final cost, for who can confirm it; shown until done.
    if (tiene(req.usuario, 'ordenes.costo')) {
      const sinCosto = await negocio.all(`SELECT o."PedId", o."PedCod", v."PrvNom", o."PedCerEn",
          (SELECT max(r."RecEn") FROM "Recepcion" r WHERE r."RecPedId" = o."PedId") AS recibido_en
        FROM "Pedido" o JOIN "Proveedor" v ON v."PrvId" = o."PedPrvId" WHERE o."PedEst" = 'recibida' AND o."PedCosEn" IS NULL ORDER BY o."PedId" LIMIT 20`);
      for (const o of sinCosto) avisos.push({ id: `costo_final:${o.id}`, tipo: 'costo_final', fecha: o.recibido_en, enlace: tiene(req.usuario, 'recepcion.ver') ? `#/recepcion?id=${o.id}` : `#/ordenes?id=${o.id}`,
        titulo: `Falta el costo final de un pedido de ${o.nombre}`,
        detalle: `${o.codigo}. ${o.cerrado_en ? 'Cerrado con faltantes' : 'Recibido'} el ${fechaCorta(o.recibido_en || o.cerrado_en)}: confirma lo que cobró el proveedor.` });
    }
    // Proveedor: lo que le falta responder o confirmar. Sale hasta que lo hace (no se quita).
    // EN: Supplier: quotations to answer and orders to confirm; shown until done.
    if (req.usuario.externo && tiene(req.usuario, 'pedidos.ver')) {
      const e = await empresas.empresaDeCuenta(negocio, req.usuario.id);
      const pendientes = e ? await negocio.all(`SELECT "PedId", "PedCod", "PedEst", "PedTip", "PedEnvEn", "PedPedEn", "PedRon" FROM "Pedido"
        WHERE "PedPrvId" = $1 AND (("PedEst" = 'cotizacion' AND "PedResEn" IS NULL AND "PedRecEn" IS NULL) OR ("PedEst" = 'pedido' AND "PedConEn" IS NULL))
        ORDER BY "PedNum" LIMIT 20`, [e.id]) : [];
      for (const o of pendientes) {
        const cotizar = o.estado === 'cotizacion';
        avisos.push({ id: `pedido_pendiente:${o.id}`, tipo: 'pedido_pendiente', fecha: cotizar ? o.enviado_en : o.pedido_en, enlace: `#/pedidos?id=${o.id}`,
          titulo: cotizar ? (o.ronda > 1 ? 'Te pidieron cambios en una cotización' : 'Una cotización espera tu respuesta') : o.tipo === 'urgente' ? 'Un pedido urgente espera tu confirmación' : 'Un pedido espera tu confirmación',
          detalle: `${o.codigo}. ${cotizar && o.ronda > 1 ? 'Responde de nuevo.' : `Llegó el ${fechaCorta(cotizar ? o.enviado_en : o.pedido_en)}.`}` });
      }
    }
    // Permisos: solicitudes que puedo responder (no se quitan: salen hasta responderlas), respuestas a las mías y
    // accesos nuevos que otros dieron a un rol (para quien aprueba permisos).
    // EN: Permissions: requests I may answer (not dismissible), answers to mine, and new access given to a role.
    const perm = await deIdentidad(req, 'mis-avisos-permisos', 4000);
    if (perm) {
      const ids = [...perm.porResponder.map(x => x.pedida_por), ...perm.respondidas.map(x => x.respondida_por), ...perm.accesos.map(x => x.actorId)].filter(Boolean);
      const perfiles = ids.length ? await negocio.all('SELECT "PerCueId", "PerNom", "PerApe" FROM "Perfil" WHERE "PerCueId" = ANY($1)', [[...new Set(ids)]]) : [];
      const nombre = new Map(perfiles.map(p => [p.cuenta_id, `${p.nombre || ''} ${p.apellidos || ''}`.trim()]));
      for (const x of perm.porResponder) avisos.push({ id: `solicitud_permiso:${x.id}`, tipo: 'solicitud_permiso', fecha: x.pedida_en,
        titulo: `Solicitud de permiso para «${x.rolNombre}»`,
        detalle: `${nombre.get(x.pedida_por) || x.pedidaPorEmail} pide: ${x.permisoNombre}. Respóndela en Roles y permisos.`, enlace: '#/roles?solicitudes=1' });
      for (const x of perm.respondidas) avisos.push({ id: `solicitud_respondida:${x.id}`, tipo: 'solicitud_respondida', descartable: true, fecha: x.respondida_en,
        titulo: x.estado === 'aprobada' ? 'Aprobaron tu solicitud de permiso' : 'Rechazaron tu solicitud de permiso',
        detalle: `${x.permisoNombre} para «${x.rolNombre}». Respondió ${nombre.get(x.respondida_por) || x.respondidaPorEmail} el ${fechaCorta(x.respondida_en)}.${x.motivo ? ` Motivo: ${x.motivo.replace(/\.$/, '')}.` : ''}`.replace(/\.\.(?= |$)/g, '.'),
        enlace: '#/roles?solicitudes=1' });
      for (const x of perm.accesos) avisos.push({ id: `acceso_nuevo:${x.id}`, tipo: 'acceso_nuevo', descartable: true, fecha: x.fecha,
        titulo: `Acceso nuevo para el rol «${x.rolNombre}»`,
        detalle: `Los usuarios con rol ${x.rolNombre} tienen acceso nuevo a: ${x.permisos.join('; ')}. ${x.porSolicitud ? 'Lo aprobó' : 'Lo dio'} ${nombre.get(x.actorId) || 'otra persona'} el ${fechaCorta(x.fecha)}.`.replace(/\.\.$/, '.'),
        enlace: `#/roles?rol=${encodeURIComponent(x.rol)}` });
    }
    // Recuperaciones de contraseña detenidas (5 intentos fallidos): las ve quien puede desbloquearlas, hasta que se
    // desbloquean. Las de un administrador van primero.
    // EN: Stopped password recoveries, shown to whoever can unlock them until unlocked; administrators first.
    if (tiene(req.usuario, 'usuarios.desbloquear') || tiene(req.usuario, 'usuarios.seguridad')) {
      const bloq = (await deIdentidad(req, 'recuperaciones-bloqueadas')) || [];
      for (const c of [...bloq].sort((a, b) => (b.rol === ROL_BASE.ADMIN) - (a.rol === ROL_BASE.ADMIN)).filter(c => c.id !== req.usuario.id))
        avisos.push({ id: `recuperacion_bloqueada:${c.id}`, tipo: 'recuperacion_bloqueada', titulo: `Recuperación detenida: ${c.email}`,
          detalle: `${c.rolNombre || c.rol}. 5 intentos fallidos de recuperar la contraseña${c.desde ? ` (${fechaCorta(c.desde)})` : ''}. Si fue la persona, desbloquéala en Usuarios.`,
          enlace: '#/usuarios' });
    }
    // Solicitudes de cuenta en revisión, para quien crea usuarios (desaparecen al responderlas).
    // EN: Sign-up requests under review, for user creators (gone once answered).
    if (tiene(req.usuario, 'usuarios.crear')) {
      const sol = (await deIdentidad(req, 'solicitudes-cuenta'))?.solicitudes || [];
      for (const s of sol.filter(s => s.estado === 'pendiente'))
        avisos.push({ id: `solicitud_cuenta:${s.id}`, tipo: 'solicitud_cuenta', fecha: s.confirmada_en, titulo: `Solicitud de cuenta: ${s.nombre} ${s.apellidos}`,
          detalle: `${s.email}. Confirmó su correo${s.confirmada_en ? ` el ${fechaCorta(s.confirmada_en)}` : ''}. Apruébala o recházala en Usuarios › Solicitudes.`,
          enlace: '#/usuarios?solicitudes' });
    }
    // Aviso de seguridad para TODOS (también proveedores): su contraseña se cambió en los últimos 7 días.
    // Lo da identidad; si no responde, la campana sigue sin este aviso. Se puede quitar (queda en la base).
    const seg = await seguridad(req);
    if (seg?.claveCambiada) {
      const { fecha, equipo } = seg.claveCambiada;
      const cuando = new Date(fecha).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
      avisos.unshift({ id: `clave_cambiada:${new Date(fecha).toISOString()}`, tipo: 'clave_cambiada', fecha, titulo: 'Tu contraseña se cambió',
        detalle: `El ${cuando} desde ${equipo}. Si no fuiste tú, avísale de inmediato al administrador.`, enlace: '#/perfil', descartable: true });
    }
    // Los avisos que la persona ya quitó no vuelven a salir (en ningún equipo).
    // EN: Notices the person dismissed never come back (on any device).
    const quitados = new Set((await negocio.all('SELECT "NotQuiAvi" FROM "NotificacionQuitada" WHERE "NotQuiCueId" = $1', [req.usuario.id])).map(x => x.aviso));
    const vigentes = avisos.filter(i => !(i.descartable && quitados.has(i.id)))
      .map(i => ({ ...i, prioridad: PRIORIDAD[i.tipo] ?? 3, fecha: i.fecha ? new Date(i.fecha).toISOString() : null }))
      .sort((a, b) => a.prioridad - b.prioridad || momento(a.fecha) - momento(b.fecha));
    // Un aviso nunca lleva a una pantalla que la persona no puede abrir: ahí queda sin enlace (solo informa).
    // EN: A notice never links to a screen the person cannot open: there it has no link (it only informs).
    const { arriba, grupos } = menu.componer(await menu.leer(negocio));
    const abre = new Set([...arriba, ...grupos.filter(g => g.activo).flatMap(g => g.pantallas), 'perfil']
      .filter(r => r === 'perfil' || puedeVer(POR_RUTA.get(r), req.usuario.permisos || [], req.usuario.externo)));
    for (const i of vigentes) if (i.enlace && !abre.has(/^#\/([a-z-]+)/.exec(i.enlace)?.[1])) i.enlace = null;
    res.json({ total: vigentes.length, items: vigentes });
  });
  // Quitar un aviso (solo los que se pueden quitar); repetirlo no hace daño.
  // EN: Dismiss a notice (only dismissible ones); repeating it is harmless.
  r.post('/quitar', exigirSesion(), async (req, res) => {
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    if (!/^(clave_cambiada:[0-9A-Za-z:.-]{1,60}|(contacto_cambiado|catalogo|proveedor_estado|solicitud_respondida|acceso_nuevo|categoria_respondida|pedido_enviado|pedido_respuesta):[1-9][0-9]{0,18})$/.test(id)) return res.status(400).json({ error: 'Ese aviso no se puede quitar' });
    await negocio.run('INSERT INTO "NotificacionQuitada" ("NotQuiCueId", "NotQuiAvi") VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.usuario.id, id]);
    res.json({ quitado: id });
  });
  return r;
};
