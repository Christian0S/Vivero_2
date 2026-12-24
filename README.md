# SRM Vivero Las Magnolias

Sistema web para que un vivero —una microempresa— controle su inventario, compre a sus proveedores sin errores y sepa, con datos, quién le cumple. Incluye un catálogo público para que los clientes vean lo disponible sin crear cuenta.

## El problema

- Los pedidos a proveedores se hacen por WhatsApp, a mano: listados desordenados, cantidades que se olvidan, errores humanos.
- Cuando algo llega incompleto o dañado no hay evidencia clara para reclamar.
- Nadie se entera a tiempo de qué producto se está agotando, ni de qué proveedor lleva meses sin usarse.
- La opinión sobre cada proveedor depende de la memoria de quien lo atendió.
- Los clientes preguntan por WhatsApp qué hay disponible, una y otra vez.
- Un software comercial de gestión cuesta más de lo que una microempresa puede pagar.

## Qué se quiere lograr

1. **Una sola fuente de verdad** de productos, proveedores y pedidos, en lugar de hojas sueltas y chats.
2. **Pedidos claros y sin errores humanos.** El empleado elige proveedor, productos y cantidades en la aplicación; el sistema arma el listado ordenado, lo envía por WhatsApp y guarda un PDF con número consecutivo.
3. **Recepción verificada.** Al llegar la mercancía se compara lo recibido contra lo pedido, con fotos y soporte.
4. **Reclamos con evidencia.** Si algo falla, el reclamo sale redactado, con el PDF del pedido y las fotos, y con una huella digital que prueba que nada fue alterado.
5. **Evaluación objetiva de proveedores** (puntualidad, calidad, cumplimiento), calculada de entregas reales. Es información interna: el proveedor nunca ve su propia calificación.
6. **Alertas a tiempo**: stock bajo, entregas sin confirmar, pedidos sin calificar, proveedores inactivos.
7. **Un catálogo público** que responde la pregunta "¿qué tienen disponible?" sin atención manual.
8. **Costo cero en licencias** y operación sencilla: software libre, un servidor pequeño.
9. **Seguridad por diseño**, porque se manejan datos de personas, proveedores y evidencia.

## Cómo funciona

### El ciclo de compra, con WhatsApp como canal

El proveedor casi nunca va a abrir una aplicación: la conversación sigue siendo por WhatsApp. En lugar de pelear con eso, el sistema lo aprovecha y pone el orden de su lado.

1. **Alerta**: un producto baja de su stock mínimo y la campana lo avisa.
2. **Pedido**: se eligen los productos del proveedor y las cantidades; el sistema genera el listado y un PDF con consecutivo.
3. **Envío**: se abre WhatsApp con el mensaje ya redactado (pedido, consulta, seguimiento) para enviarlo con un toque.
4. **Recepción**: al llegar la entrega se registra lo recibido contra lo pedido, con fotos.
5. **Reclamo o calificación**: si hay diferencias, se genera el reclamo con evidencia; si todo salió bien, se califica al proveedor.

Todo queda registrado: quién hizo qué y cuándo, y cada archivo con su huella digital.

### El catálogo público

Los clientes entran a la página principal, buscan por nombre o categoría, ven precio, disponibilidad y el detalle de cada producto, y contactan al vivero por WhatsApp, teléfono o correo, o llegan con el mapa. No ven proveedores, costos ni cantidades exactas de stock.

## Quién la usa

| Rol | Qué hace |
|---|---|
| **Cliente** (sin cuenta) | Consulta el catálogo y escribe al vivero. |
| **Administrador** | Configura el sistema: usuarios, roles, permisos, menú y parámetros. |
| **Gerente** | Representante legal. Gestiona el negocio: inventario, proveedores, pedidos, calificaciones. Hace también las funciones del empleado. |
| **Empleado** | Opera el día a día: consulta inventario, recibe pedidos. |
| **Proveedor** | Usuario externo y opcional, con acceso limitado a lo suyo. Si no quiere usar la aplicación, todo sigue funcionando por WhatsApp. |

Lo que puede hacer cada rol no está escrito en el código: son **permisos que el administrador ajusta** desde la propia aplicación.

## Estado actual

### Ya funciona
- **Catálogo público** con búsqueda, categorías, detalle con galería y características, y pie de página con el contacto del vivero (WhatsApp, teléfono, correo, cómo llegar, horario y redes sociales).
- **Inventario**: consulta con filtros (categoría, estado, pocas unidades) y alertas de stock bajo; creación y edición de productos, cada uno con **los proveedores que lo suministran** y el artículo del catálogo de cada uno; precio de venta sugerido y redondeado para dar cambio (editable; la ganancia se recalcula sola), hasta 6 fotos por producto con una principal, activar y desactivar, e historial de cada cambio.
- **Proveedores**: ficha por pestañas (datos, artículos, personas y **historial de contacto**: los WhatsApp entran solos y las llamadas o visitas se anotan; nada se borra, se anula con motivo), contacto directo (WhatsApp, copiar el teléfono o correo), varias categorías, calificación interna, filtros por categoría y estado, y **desactivar con motivo** (nada se borra). Cada empresa proveedora tiene su **Titular** y su **Personal**, actualiza su contacto desde **Mi empresa** y mantiene su **catálogo de artículos** con precios e historial de precios.
- **Mensajes de WhatsApp**: plantillas editables (saludo, disponibilidad, cotización, seguimiento) que se llenan solas con los datos del proveedor, del producto y de quien escribe; se revisan, se ajustan y se abren en WhatsApp con un toque desde Proveedores o desde un producto.
- **Usuarios, roles y permisos**: cuentas por rol con sus datos completos (documento, cargo, teléfono, ciudad, dirección), clave temporal con cambio obligatorio al primer ingreso y desbloqueo de cuentas. Los **roles se crean y se ajustan** desde la aplicación, con permisos por acción; lo que alguien se da a sí mismo lo aprueba otra persona. Los **empleados nuevos piden su cuenta** desde el ingreso y quien maneja usuarios la aprueba o la rechaza.
- **Menú configurable**: grupos y orden de las pantallas, con vista previa por rol.
- **Auditoría**: pantalla con todo lo que pasó (cambios y bitácora de seguridad), con filtros, exportación y verificación de archivos exportados.
- **Categorías** administrables, cada una con su imagen y sus características (altura, material, luz…).
- **Mi perfil**: datos personales, foto, documentos, cambio de contraseña, preguntas de seguridad y verificación en dos pasos.
- **Acceso seguro**: preguntas de seguridad, «Olvidé mi contraseña» con enlace al correo, **verificación en dos pasos** con una aplicación del celular (obligatoria por rol, con códigos de respaldo y equipos de confianza) y **cierre de sesión por inactividad** con aviso un minuto antes.
- **Configuración**: Empresa (nombre, logo, imágenes, contacto del vivero y redes sociales), Correo, Unidades de medida y Parámetros (valores por defecto, plazos de alerta y seguridad).
- **Repositorios de archivos**: dónde se guarda cada tipo de archivo, su tamaño máximo y los tipos permitidos.
- **Notificaciones**: campana en el encabezado (stock bajo, datos de contacto sin llenar, números repetidos, cambios de contraseña, proveedores desactivados, solicitudes de permisos y de cuentas, recuperaciones detenidas), con avisos que se pueden quitar.
- **Cimientos de evidencia**: auditoría inalterable y archivos con huella digital; lo que se quita sale del disco, pero su registro queda como historial.

### En construcción
- Pedidos: selección de productos y proveedor, PDF con consecutivo y envío por WhatsApp.
- Recepción con soporte y costo real, facturas, reclamos con evidencia y calificación del proveedor.
- Cotizaciones comparativas, reposición sugerida, desempeño de proveedores y alertas automáticas (entregas por confirmar, proveedores inactivos).

## Principios de diseño

- **El canal es el del proveedor, no el nuestro.** La aplicación se adapta a WhatsApp, no al revés.
- **La evidencia no se altera.** Cada archivo lleva su huella SHA-256; al quitarlo se borra del disco pero su registro queda como historial, y la auditoría es de solo inserción.
- **Cada pieza ve solo lo que necesita.** Identidad y negocio son servicios separados con bases de datos y credenciales distintas, y cada usuario de base de datos tiene los mínimos permisos.
- **Seguridad desde el diseño**: sesiones con renovación rotativa que se cierran por inactividad y se comprueban en cada acción, tokens firmados que el negocio solo puede verificar, contraseñas con argon2id, verificación en dos pasos, límites de intentos y archivos que solo se descargan con sesión.
- **Simple de operar.** Software libre (Node.js, PostgreSQL, Docker), dos servicios y un solo servidor pequeño.
- **Todo cambio de estructura queda versionado**, y cada capacidad nueva llega con pruebas automáticas.

## Documentación y puesta en marcha

Para correrlo en tu equipo (Windows, con Node.js, Git y Docker Desktop):

```
npm install
npm run setup:env   # crea .env (la carpeta de los archivos NO va aquí: se configura en Administración → Repositorios)
npm run db:up
npm run db:inicio -- tu@correo.com   # solo en una instalación nueva (tu base actual ya tiene sus datos)
npm test           # pruebas en bases aparte, no tocan tus datos
npm start          # abre http://localhost:3000
```

La documentación técnica y los datos de prueba se mantienen fuera de este repositorio.
