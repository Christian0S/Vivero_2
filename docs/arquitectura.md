# Arquitectura

## Visión general

```
Navegador ──► Negocio (:3000) ──proxy /api/auth──► Identidad (:3001)
                 │  verifica tokens (llave PÚBLICA)      │  firma tokens (llave PRIVADA)
                 ▼                                       ▼
              BD srm_negocio                         BD srm_identidad
              almacenamiento/ (archivos)
```

| Servicio | Hace | Conoce |
|---|---|---|
| **Identidad** (`identidad/`) | Login, sesiones, roles y permisos, administración de cuentas | Solo `srm_identidad` y la llave privada |
| **Negocio** (`src/`) | Catálogo, inventario, proveedores, perfiles, parámetros, archivos, auditoría | Solo `srm_negocio` y la llave pública |

`npm start` arranca los dos como procesos separados y entrega a cada uno solo sus credenciales (`scripts/lib-env.js`). Identidad escucha únicamente en `127.0.0.1`. Si identidad se cae, quien ya tiene sesión sigue trabajando (el negocio solo verifica la firma); iniciar sesión da un 502 claro.

## Sesión

- **Token de acceso**: JWT firmado con EdDSA (Ed25519), dura 10 minutos, viaja en cookie `httpOnly`. Lleva rol y permisos. El negocio solo puede **verificar**: aunque lo comprometan no puede fabricar sesiones. Se rechazan `alg: none`, firmas de otra llave, confusión HS256, tokens vencidos o emitidos para otra aplicación.
- **Token de renovación**: 256 bits aleatorios en cookie `httpOnly` + `SameSite=Strict` que solo viaja a `/api/auth`. En la base solo se guarda su huella SHA-256. **Rota en cada uso**; si alguien reutiliza uno ya usado se cierran todas las sesiones de esa cadena y queda un evento de seguridad. Dura 7 días, con tope absoluto de 30.
- El front renueva solo cuando el token vence (`public/js/api.js`).
- **Contraseñas**: argon2id (`hash-wasm`, no compila nada). Mínimo 10 caracteres. Las cuentas nuevas o restablecidas usan una clave temporal y la aplicación obliga a cambiarla.
- **Límite de intentos** guardado en la base (5 fallos por correo / 50 por IP cada 15 minutos).
- **Anti-CSRF**: `SameSite` y verificación de `Origin` en toda petición que modifica datos.

## Roles y permisos

Los permisos son datos que edita el administrador en la pantalla *Permisos*; el administrador siempre tiene todos. Los cambios rigen en el siguiente inicio de sesión o renovación (máximo 10 minutos). Para proteger una ruta: `requirePermiso('inventario.ver')` (`compartido/auth.js`).

| Permiso | Admin | Gerente | Empleado | Proveedor |
|---|:-:|:-:|:-:|:-:|
| dashboard.ver | ✓ | ✓ | ✓ | ✓ |
| inventario.ver | ✓ | ✓ | ✓ | |
| inventario.editar | ✓ | ✓ | | |
| proveedores.ver | ✓ | ✓ | ✓ | |
| proveedores.editar | ✓ | ✓ | | |
| proveedor.editar_propio | ✓* | | | ✓ |
| usuarios.admin | ✓ | | | |
| permisos.admin | ✓ | | | |
| parametros.admin | ✓ | | | |

\* El administrador tiene todos los permisos, pero *Mi empresa* solo aparece en cuentas de proveedor vinculadas a una empresa.

### Qué puede actualizar cada rol

| Dato | Admin | Gerente | Empleado | Proveedor |
|---|:-:|:-:|:-:|:-:|
| Su propio perfil: nombre, apellidos, teléfono, ciudad, dirección, foto y contraseña | ✓ | ✓ | ✓ | ✓ |
| Su propio documento y cargo | – | – | – | – |
| Documento, cargo y datos personales de cualquier usuario | ✓ | – | – | – |
| Correo, rol y estado de **otro** usuario | ✓ | – | – | – |
| Su propio correo, rol y estado | – | – | – | – |
| Productos (crear, editar, activar/desactivar) | ✓ | ✓ | – | – |
| Cualquier proveedor (todos sus datos) | ✓ | ✓ | – | – |
| El contacto de **su propia** empresa (teléfono, WhatsApp, correo, dirección) | – | – | – | ✓ |
| Nombre, documento y categoría de su empresa | – | – | – | – |
| Parámetros del sistema y matriz de permisos | ✓ | – | – | – |

Cada cambio queda en la auditoría con el valor de antes y el de después y quién lo hizo.

El administrador no puede cambiar su propio rol ni su propio correo ni desactivarse, y siempre debe quedar al menos un administrador activo. El proveedor nunca recibe calificaciones. Quien solo consulta inventario no ve costos ni márgenes.

## Bases de datos

| Base | Contiene | Usuario de la aplicación |
|---|---|---|
| `srm_identidad` | Cuentas, roles, permisos, sesiones, eventos de seguridad | `srm_identidad_app` |
| `srm_negocio` | Perfiles, productos, proveedores, órdenes, parámetros, archivos, auditoría | `srm_negocio_app` |

- Cada usuario entra **solo a su base** y solo con permisos de datos (nada de DDL).
- `auditoria` y `evento_seguridad` son de **solo inserción**; `archivo` solo permite marcar como eliminado y `producto_foto`, además, cambiar la principal.
- Cuenta y perfil comparten el mismo UUID, sin llave foránea entre bases a propósito.
- El superusuario (`PG_ADMIN_*`) solo lo usan los scripts de `scripts/`; el servidor nunca.

## Archivos

La base guarda los **datos** del archivo (tabla `archivo`) y el archivo vive en disco, en `almacenamiento/` (configurable con `ALMACEN_DIR`).

- **Ruta y nombre**: `usuarios/{nombre}_{8 primeros del id}/foto_20261113-051530_a1b2c3d4.webp` — qué es, fecha y hora (UTC), sufijo aleatorio.
- **Se confía en los bytes, no en el nombre**: solo PNG, JPEG y WebP (el SVG se rechaza porque puede llevar código); la foto de perfil admite hasta 600 KB y el navegador la reduce a 256 px antes de subirla.
- **Huella SHA-256** de cada archivo: prueba de que no fue alterado.
- **Nunca se borran desde la aplicación**: se marcan como eliminados. La base impide borrar el registro o cambiar la huella.
- **Se descargan solo con sesión** y permiso sobre ese archivo (`/api/archivos/:id`), con `nosniff` y CSP `sandbox`. No hay carpetas públicas.

### Fotos de producto

- Hasta **6 por producto**, siempre **una principal** (la base lo asegura con un índice único). Tabla `producto_foto`: cada foto apunta a dos archivos, la grande y la miniatura.
- El **navegador las reduce** a WebP: grande de hasta 1200 px por lado (máx. 400 KB) y miniatura de hasta 400 px (máx. 80 KB). Ambas viajan en un solo envío (`POST /api/productos/:id/fotos`, cabecera `X-Mini-Bytes` con el tamaño de la miniatura).
- **Solo WebP**, revisado trozo por trozo: se rechazan animaciones, archivos mal formados y medidas fuera de límite. Se **quitan EXIF y XMP** (pueden traer la ubicación GPS, el teléfono o la fecha) antes de guardar; la auditoría registra qué se quitó.
- **Ruta**: `imagenes/{categoría}/{id del producto}/producto_FECHA-HORA_aleatorio_grande.webp` y `..._mini.webp`. La carpeta usa el id porque el nombre del producto puede cambiar; si cambia de categoría, las fotos se quedan donde están (la base sabe dónde está cada una).
- **Públicas** solo por `/api/catalogo/imagenes/:id`: únicamente fotos vigentes de productos activos (nunca otro tipo de archivo). Dentro de la app se ven por `/api/archivos/:id` con `inventario.ver`, incluidas las de productos inactivos.
- **Fotos de referencia** (bancos de licencia libre, p. ej. Wikimedia Commons): se cargan con `node --env-file=.env scripts/importar-fotos.js <carpeta>` a partir de un `manifiesto.json`. Solo se asignan a productos SIN fotos (nunca reemplazan las propias), pasan por las mismas validaciones del servidor y guardan `credito` y `credito_url` (https). El detalle del catálogo muestra «Foto de referencia: autor · licencia · fuente», como exigen las licencias CC BY y CC BY-SA. Cuando el vivero tome sus propias fotos, basta con reemplazar la principal.
- Subir, elegir la principal y quitar exige `inventario.editar`. Al quitar la principal, pasa a serlo la más antigua de las que quedan. Quitar no borra: marca como eliminado.
- **Cambiar la foto principal** desde el formulario usa `POST /api/productos/:id/fotos?reemplazar=1`: en una sola transacción la nueva queda como principal y la anterior se marca como quitada. Las demás fotos (galería) se gestionarán en el detalle del producto (Fase 4C).
- Si la sesión es de una cuenta que ya no existe en la base (p. ej. tras vaciar la base con la sesión abierta), el servidor responde 401 `CUENTA_INEXISTENTE` en lugar de un error interno, y el navegador vuelve al inicio de sesión.

## Teléfonos y WhatsApp

Los teléfonos se guardan en formato internacional (`+573101234567`), que es lo que necesitan WhatsApp (`https://wa.me/573101234567`) y `tel:`. En proveedores hay dos campos: `telefono` (llamadas) y `whatsapp` (mensajes), porque un fijo no recibe WhatsApp.

- `compartido/telefonos.js` normaliza lo que se escriba: celular sin indicativo, con espacios o guiones, el `+` sin el 57, el 57 repetido, etc. Lo que no puede interpretar se rechaza en lugar de adivinar.
- La base misma rechaza registros nuevos con un formato incorrecto, tanto en proveedores como en las personas.
- En el computador un enlace `tel:` no hace nada, así que no hay botón de llamar: el número se muestra y, al pulsarlo (o con *Copiar teléfono*), se copia con el aviso «Teléfono copiado exitosamente».
- Al migrar se avisa si queda algún proveedor con un teléfono que no pudo corregirse.

## Productos y proveedores

Un producto solo puede tener un proveedor de **su categoría**: el formulario filtra la lista según la categoría elegida y el servidor lo exige. La categoría de un proveedor no se puede cambiar mientras tenga productos asociados.

## Precios

Valor exacto: `costo × (1 + ganancia %) × (1 + IVA %)`, al peso. **Precio sugerido**: ese valor redondeado para dar cambio fácil (a la centena si es menor de $10.000, al mil más cercano desde $10.000). El precio de venta se puede escribir a mano: entonces el servidor recalcula la ganancia real a partir de él y rechaza un precio que no cubra el costo con IVA. Si no se envía precio, el servidor pone el sugerido. Las fórmulas viven en `compartido/precios.js` y, iguales, en `public/js/precios.js`; una prueba automática garantiza que nunca se separen.

## Migraciones

Los cambios de estructura son archivos nuevos `migrations/<base>/00N_nombre.sql`. Una migración ya aplicada no se edita (el sistema lo detecta y se detiene): se crea otra. `npm run db:migrate` las aplica en orden, cada una dentro de una transacción, y al terminar ajusta los permisos y muestra avisos de calidad de datos.

## Estructura de carpetas

```
public/          front (login, catálogo público, aplicación interna)
src/             servicio de negocio
identidad/       servicio de identidad
compartido/      verificación de tokens, permisos, teléfonos y precios (usado por ambos)
migrations/      SQL versionado, una carpeta por base
scripts/         setup:env, db-setup, migrate, seed, arrancar
keys/            llaves de firma (no se suben a Git)
almacenamiento/  archivos subidos (no se suben a Git)
legacy/jsons     datos del prototipo (solo los lee el seed)
test/            pruebas automáticas
docs/            esta documentación
```

## Cómo extender

- **Pantalla nueva**: crea `public/js/pages/nombre.js` (exporta `title` y `render`), regístrala en `PAGES` y `NAV` de `public/js/app.js` y, si necesita datos, su ruta en `src/routes/` con `requirePermiso(...)`.
- **Permiso nuevo**: una migración en `migrations/identidad/` (inserta en `permiso` y en `rol_permiso`); aparece solo en la matriz.
- **Cambio de estructura**: una migración nueva en la carpeta de la base que corresponda.
- **Tipo de archivo nuevo**: amplía el `CHECK` de `archivo.tipo` con una migración y su regla de acceso en `src/routes/archivos.js`.
- **Parámetro nuevo**: una migración que inserte en `parametro` (con tipo y rango); aparece solo en la pantalla.

## Límites conocidos

- Las cookies llevan `Secure` solo con `NODE_ENV=production`; en producción hace falta HTTPS y un proxy inverso delante.
- El límite de intentos usa la IP que informe el proxy local; detrás de otro proxy hay que configurar `trust proxy`.
- Falta la verificación en dos pasos para administrador y gerente.

## Categorías y características (Fase 4C)

- Pantalla **Categorías** (permiso `categorias.admin`: gerente y administrador). Una categoría se crea, se renombra y se **desactiva** (nunca se borra); no se puede desactivar si tiene productos o proveedores activos. Su imagen genérica vive en `categoria.imagen_url`.
- Cada categoría define sus **características** (`caracteristica`): texto, número (con unidad: cm, kg…), lista de opciones o sí/no; pueden ser **públicas** (salen en el catálogo) o internas, y se desactivan en vez de borrarse. No se cambia el tipo de una característica con valores, ni se quita una opción que algún producto usa.
- Los valores por producto van en `producto_caracteristica` y se envían con el producto (`caracteristicas: { id: valor }`); el servidor los valida según el tipo, borra los de otra categoría al cambiarla y los registra en la auditoría como [antes, después].
- Formularios de crear o editar: el diálogo **no se cierra** con un clic afuera ni con Escape, solo con «Cancelar» o la X, para no perder lo escrito.
## Documentos de los usuarios (Fase 4D)

- Cada usuario sube sus documentos en **Mi perfil** (hoja de vida, documento de identidad, certificados, contrato, otro); el administrador los ve, sube y quita desde **Usuarios → Documentos**. Nadie más los ve.
- PDF o imagen (PNG, JPEG, WebP), hasta 5 MB y 15 por usuario. Se valida por los bytes; un PDF con JavaScript, acciones automáticas o archivos incrustados se rechaza.
- Se guardan en `usuarios/{nombre}_{8 primeros del id}/documentos/` (p. ej. `usuarios/miguel-angel-ray-soto_b2177e8d/`), con huella SHA-256. La carpeta se decide la primera vez y se reutiliza aunque la persona cambie de nombre; la foto de perfil va en la misma carpeta. Las instalaciones con carpetas del formato antiguo (`usuarios/{id}/`) se pasan con `node --env-file=.env scripts/renombrar-carpetas-usuario.js`. Los PDF se **descargan** (nunca se abren dentro de la aplicación). Quitar no borra: marca como eliminado. Todo queda en la auditoría.