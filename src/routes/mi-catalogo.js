// Paso 5B.14: «Mis artículos»: el proveedor (titular y personal) maneja el catálogo de SU empresa.
// Solo ve y toca los artículos de su empresa. Las categorías son las del vivero: elige una y, si su empresa no la tenía, se le agrega.
const express = require('express');
const { requireAuth, requirePermiso } = require('../../compartido/auth');
const E = require('../empresas');
const A = require('../articulos');

module.exports = ({ negocio }) => {
  const r = express.Router();
  r.use(requireAuth(), requirePermiso('proveedor.catalogo'));
  const idValido = s => (/^[1-9][0-9]{0,9}$/.test(s) && Number(s) <= 2147483647 ? Number(s) : null);
  // La empresa de la cuenta (debe estar vinculada); se guarda en req para las rutas
  r.use(async (req, res, next) => {
    const e = await E.empresaDeCuenta(negocio, req.user.id);
    if (!e) return res.status(404).json({ error: 'Tu cuenta aún no está vinculada a un proveedor. Pídele al administrador que la asocie.' });
    req.empresa = e; next();
  });
  const responder = (res, out, ok = 200) => (out.error ? res.status(out.status).json({ error: out.error }) : res.status(ok).json(out.fila));

  r.get('/', async (req, res) => {
    const [articulos, unidades, categorias, mias] = await Promise.all([
      A.listar(negocio, req.empresa.id), A.unidades(negocio),
      negocio.all('SELECT "CatId", "CatNom" FROM "Categoria" WHERE "CatAct" ORDER BY "CatNom"'),
      negocio.all('SELECT "PrvCatCatId" AS categoria_id FROM "ProveedorCategoria" WHERE "PrvCatPrvId" = $1', [req.empresa.id]),
    ]);
    res.json({ empresa: { id: req.empresa.id, nombre: req.empresa.nombre }, articulos, unidades, categorias, mis_categorias: mias.map(x => x.categoria_id) });
  });

  r.post('/', async (req, res) => {
    const { error, status, datos } = await A.validar(negocio, req.body || {}, null);
    if (error) return res.status(status).json({ error });
    responder(res, await A.crear(negocio, req, req.empresa, datos, 'proveedor'), 201);
  });

  r.put('/:id', async (req, res) => {
    const id = idValido(req.params.id), actual = id && await A.uno(negocio, req.empresa.id, id);
    if (!actual) return res.status(404).json({ error: 'El artículo no existe' });
    const { error, status, datos } = await A.validar(negocio, req.body || {}, actual);
    if (error) return res.status(status).json({ error });
    responder(res, await A.actualizar(negocio, req, req.empresa, id, datos, 'proveedor'));
  });

  r.get('/:id/precios', async (req, res) => {
    const id = idValido(req.params.id);
    if (!id || !(await A.uno(negocio, req.empresa.id, id))) return res.status(404).json({ error: 'El artículo no existe' });
    res.json(await A.precios(negocio, req.empresa.id, id));
  });

  const foto = quitar => async (req, res) => {
    const id = idValido(req.params.id);
    responder(res, id ? await A.cambiarFoto(negocio, req, req.empresa, id, quitar) : { status: 404, error: 'El artículo no existe' });
  };
  r.put('/:id/foto', require('../logos').cuerpo, foto(false));
  r.delete('/:id/foto', foto(true));
  return r;
};
