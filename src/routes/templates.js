// Plantillas de mensajes de WhatsApp para escribir a los proveedores. Usarlas: quien puede escribir a los proveedores
// (proveedores.contactar; solo las activas). Un permiso por acción: plantillas.ver (pantalla, también las
// desactivadas), .crear, .editar y .desactivar.
// Nada se borra: una plantilla se desactiva. Cada mensaje que se abre en WhatsApp queda en la auditoría y en el
// historial de contacto.
const express = require('express');
const { exigirSesion, exigirPermiso, exigirEditarODesactivar, tiene } = require('../../shared/auth');
const V = require('../../shared/validation');
const { col } = require('../../shared/columns');
const { registrarWhatsapp } = require('./supplier-contacts');

// Datos que se llenan solos; «producto: true» = solo existen al escribir desde un producto del Inventario;
// «pedido: true» = solo existen al enviar un pedido (Órdenes de compra).
// EN: Auto-filled data; «producto»: only from an Inventory product; «pedido»: only when sending an order.
const VARIABLES = [
  { clave: 'proveedor', descripcion: 'Nombre de la empresa proveedora' },
  { clave: 'contacto', descripcion: 'Quien atiende en el proveedor (su Personal o, si no hay, el Titular); si no hay nadie, el nombre de la empresa' },
  { clave: 'empresa', descripcion: 'Nombre de nuestra empresa (Parámetros)' },
  { clave: 'mi_nombre', descripcion: 'Tu nombre' },
  { clave: 'fecha', descripcion: 'La fecha de hoy' },
  { clave: 'producto', descripcion: 'El producto del Inventario', producto: true },
  { clave: 'articulo', descripcion: 'Cómo se llama ese producto en el catálogo del proveedor (o el nombre del producto si no está enlazado)', producto: true },
  { clave: 'productos', descripcion: 'La lista del pedido: cantidad, unidad y producto, uno por línea (sin precios)', pedido: true },
  { clave: 'lugar', descripcion: 'Dónde se entrega un pedido urgente (por defecto, la dirección de la empresa)', pedido: true },
  { clave: 'nota', descripcion: 'La nota del pedido para el proveedor (si no tiene, la línea donde va se quita)', pedido: true },
  { clave: 'recibido', descripcion: 'Al recibir un pedido: lo que llegó en la entrega, uno por línea', pedido: true },
  { clave: 'faltan', descripcion: 'Al recibir un pedido: lo que aún falta (si no falta nada, la línea donde va se quita)', pedido: true },
];
const USOS = [
  { clave: 'saludo', nombre: 'Saludo' }, { clave: 'disponibilidad', nombre: 'Disponibilidad' }, { clave: 'cotizacion', nombre: 'Cotización' },
  { clave: 'urgente', nombre: 'Pedido urgente' }, { clave: 'pedido', nombre: 'Confirmación de pedido' }, { clave: 'recibido', nombre: 'Pedido recibido' },
  { clave: 'seguimiento', nombre: 'Seguimiento' },
  { clave: 'otro', nombre: 'Otro' },
];
// El mensaje final (lleno y ajustado) va en el enlace de WhatsApp.
// EN: The final message (filled and edited) goes in the WhatsApp link.
const MAX_TEXTO = 1500, MAX_ENVIO = 2000;
const idValido = s => (Number.isInteger(s) || /^[1-9][0-9]{0,9}$/.test(s)) && Number(s) >= 1 && Number(s) <= 2147483647 ? Number(s) : null;
const desconocidas = t => [...new Set([...t.matchAll(/\{([^{}]*)\}/g)].map(m => m[1]))].filter(v => !VARIABLES.some(x => x.clave === v));
const limpio = t => t.replace(/\r\n?/g, '\n');

function validar(b, nueva) {
  const extra = Object.keys(b).filter(k => !['nombre', 'uso', 'texto', 'activo'].includes(k));
  if (extra.length) return { error: `Campo no permitido: ${extra.join(', ')}` };
  const d = {};
  if ('nombre' in b || nueva) { d.nombre = V.texto(b.nombre, 3, 60); if (!d.nombre) return { error: 'El nombre debe tener entre 3 y 60 caracteres' }; d.nombre = d.nombre.replace(/\s+/g, ' '); }
  if ('uso' in b || nueva) { if (!USOS.some(u => u.clave === b.uso)) return { error: 'Elige para qué sirve la plantilla' }; d.uso = b.uso; }
  if ('texto' in b || nueva) {
    d.texto = V.texto(typeof b.texto === 'string' ? limpio(b.texto) : b.texto, 5, MAX_TEXTO);
    if (!d.texto) return { error: `El mensaje debe tener entre 5 y ${MAX_TEXTO} caracteres` };
    const malas = desconocidas(d.texto);
    if (malas.length) return { error: `Estos datos no existen: ${malas.map(v => `{${v}}`).join(', ')}. Usa los botones para insertar los datos.` };
  }
  if ('activo' in b) { if (typeof b.activo !== 'boolean') return { error: 'Indica si la plantilla queda activa' }; d.activo = b.activo; }
  return { datos: d };
}

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(exigirSesion());
  const crear = exigirPermiso('plantillas.crear');
  const auditar = (t, req, accion, ent, id, detalle) => t.run(`INSERT INTO "Auditoria"("AudCueId", "AudAcc", "AudEnt", "AudEntId", "AudDet") VALUES ($1,$2,$3,$4,$5)`,
    [req.usuario.id, accion, ent, id, JSON.stringify(detalle)]);
  const SELECT = 'SELECT "PlaMenId", "PlaMenNom", "PlaMenUso", "PlaMenTex", "PlaMenAct", "PlaMenActEn" FROM "PlantillaMensaje"';
  const una = id => negocio.get(`${SELECT} WHERE "PlaMenId" = $1`, [id]);
  const nombreLibre = async (nombre, salvo) => !(await negocio.get('SELECT 1 FROM "PlantillaMensaje" WHERE lower(btrim("PlaMenNom")) = lower($1) AND "PlaMenId" IS DISTINCT FROM $2', [nombre, salvo]));

  // Quien las edita ve también las inactivas (?todas=1); los demás, solo las activas.
  // EN: Editors also see inactive ones (?todas=1); everyone else, only active ones.
  r.get('/', exigirPermiso('proveedores.contactar', 'plantillas.ver'), async (req, res) => {
    const todas = req.query.todas === '1' && tiene(req.usuario, 'plantillas.ver');
    const plantillas = await negocio.all(`${SELECT} ${todas ? '' : 'WHERE "PlaMenAct"'} ORDER BY array_position($1::text[], "PlaMenUso"), lower("PlaMenNom")`, [USOS.map(u => u.clave)]);
    res.json({ variables: VARIABLES, usos: USOS, max_texto: MAX_TEXTO, max_envio: MAX_ENVIO, plantillas });
  });

  r.post('/', crear, async (req, res) => {
    const { error, datos } = validar(req.body || {}, true);
    if (error) return res.status(400).json({ error });
    if (!(await nombreLibre(datos.nombre, null))) return res.status(409).json({ error: 'Ya existe una plantilla con ese nombre' });
    const id = await negocio.tx(async t => {
      const p = await t.get('INSERT INTO "PlantillaMensaje"("PlaMenNom", "PlaMenUso", "PlaMenTex", "PlaMenAct", "PlaMenCrePor", "PlaMenActPor") VALUES ($1,$2,$3,$4,$5,$5) RETURNING "PlaMenId"',
        [datos.nombre, datos.uso, datos.texto, datos.activo ?? true, req.usuario.id]);
      await auditar(t, req, 'plantilla_creada', 'plantilla', p.id, datos);
      return p.id;
    });
    res.status(201).json(await una(id));
  });

  r.put('/:id', exigirEditarODesactivar('plantillas.editar', 'plantillas.desactivar'), async (req, res) => {
    const id = idValido(req.params.id);
    const antes = id && await una(id);
    if (!antes) return res.status(404).json({ error: 'La plantilla no existe' });
    const { error, datos } = validar(req.body || {}, false);
    if (error) return res.status(400).json({ error });
    if (datos.nombre && !(await nombreLibre(datos.nombre, id))) return res.status(409).json({ error: 'Ya existe una plantilla con ese nombre' });
    const cambios = {};
    for (const [k, v] of Object.entries(datos)) if (String(antes[k]) !== String(v)) cambios[k] = [antes[k], v];
    // Columnas de la lista fija de validar. | EN: Columns from validar's fixed list.
    const pares = Object.keys(cambios);
    if (pares.length) {
      await negocio.tx(async t => {
        await t.run(`UPDATE "PlantillaMensaje" SET ${pares.map((c, i) => `${col('negocio', 'plantilla_mensaje', c)} = $${i + 1}`).join(', ')}, "PlaMenActEn" = now(), "PlaMenActPor" = $${pares.length + 1} WHERE "PlaMenId" = $${pares.length + 2}`,
          [...pares.map(c => datos[c]), req.usuario.id, id]);
        await auditar(t, req, 'plantilla_modificada', 'plantilla', id, cambios);
      });
    }
    res.json(await una(id));
  });

  // Registro de cada mensaje abierto en WhatsApp: quién, a qué proveedor, con qué plantilla y el texto final.
  // (No se sabe si la persona lo envió: WhatsApp no lo informa. Queda como «abierto».)
  r.post('/envio', exigirPermiso('proveedores.contactar'), async (req, res) => {
    const b = req.body || {};
    const extra = Object.keys(b).filter(k => !['proveedor_id', 'plantilla_id', 'producto_id', 'texto'].includes(k));
    if (extra.length) return res.status(400).json({ error: `Campo no permitido: ${extra.join(', ')}` });
    const texto = V.texto(typeof b.texto === 'string' ? limpio(b.texto) : null, 1, MAX_ENVIO);
    if (!texto) return res.status(400).json({ error: `El mensaje debe tener entre 1 y ${MAX_ENVIO} caracteres` });
    const prv = idValido(b.proveedor_id) && await negocio.get('SELECT "PrvId", "PrvNom", "PrvWha" FROM "Proveedor" WHERE "PrvId" = $1', [idValido(b.proveedor_id)]);
    if (!prv) return res.status(404).json({ error: 'El proveedor no existe' });
    if (!prv.whatsapp) return res.status(409).json({ error: `${prv.nombre} no tiene WhatsApp registrado` });
    let plantilla = null;
    if (b.plantilla_id != null) {
      plantilla = idValido(b.plantilla_id) && await una(idValido(b.plantilla_id));
      if (!plantilla) return res.status(404).json({ error: 'La plantilla no existe' });
    }
    let producto = null;
    if (b.producto_id != null) {
      producto = idValido(b.producto_id) && await negocio.get('SELECT "ProId", "ProNom" FROM "Producto" WHERE "ProId" = $1', [idValido(b.producto_id)]);
      if (!producto) return res.status(404).json({ error: 'El producto no existe' });
    }
    await negocio.tx(async t => {
      await auditar(t, req, 'whatsapp_abierto', 'proveedor', prv.id, {
        plantilla_id: plantilla?.id ?? null, plantilla: plantilla?.nombre ?? null, producto_id: producto?.id ?? null, producto: producto?.nombre ?? null, texto });
      // Historial de contacto. | EN: Contact history.
      await registrarWhatsapp(t, req, { proveedorId: prv.id, plantilla, producto, texto });
    });
    res.status(201).json({ ok: true });
  });
  return r;
};
