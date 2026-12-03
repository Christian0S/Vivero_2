# Guía de uso local

## Requisitos

- Node.js, Git y Docker Desktop (abierto antes de empezar).
- PowerShell habilitado para scripts: `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`.

## Puesta en marcha

```
npm install
npm run setup:env     # crea/completa .env (claves aleatorias) y las llaves de firma en keys/
npm run db:up         # levanta PostgreSQL en Docker (la primera vez descarga la imagen)
npm run db:inicio -- tu@correo.com   # SOLO en una instalación nueva: categorías y administrador
npm test              # pruebas en bases APARTE (_test): nunca tocan tu base real
npm start             # abre http://localhost:3000
```

Tu base real (`srm_identidad` y `srm_negocio`) ya tiene los datos del vivero que venían del prototipo (`legacy/jsons`): proveedores, productos, órdenes y usuarios. **Ningún comando del día a día la vacía ni la restaura**; las migraciones (`db:migrate`) solo agregan estructura y conservan los datos.

`db:inicio` es solo para una **instalación nueva** (otro equipo o el servidor): crea las bases, aplica las migraciones y deja las 4 categorías y **una** cuenta de administrador con una clave temporal que se muestra una sola vez y que se debe cambiar al entrar. Si la base ya tiene usuarios no toca nada; `--vaciar` la deja en cero (pide escribir `BORRAR` y está bloqueado en producción).

### Bases de prueba

`npm test` crea `srm_identidad_test` y `srm_negocio_test` (y la carpeta `almacenamiento-test/`) **desde cero en cada corrida**, con una copia de los datos del prototipo (`legacy/jsons`), y ahí corre todas las pruebas. Por eso son repetibles y no ensucian tus datos. Dos seguros lo garantizan: las pruebas y esa carga de datos se niegan a correr si la base no termina en `_test`.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run setup:env` | Genera `.env` y las llaves de firma sin imprimir secretos |
| `npm run db:up` / `db:down` | Enciende / apaga PostgreSQL (`db:down` no borra los datos) |
| `npm run db:inicio -- correo` | Prepara la base real (categorías y administrador). Con `--vaciar`, la deja en cero |
| `npm run db:migrate` | Aplica migraciones pendientes, ajusta permisos y avisa de datos a corregir |
| `node --env-file=.env scripts/importar-fotos.js <carpeta>` | Carga fotos de referencia (con crédito) en productos que aún no tienen fotos |
| `npm start` / `npm run dev` | Los dos servicios / con recarga automática |
| `npm run start:identidad` / `start:negocio` | Un servicio por separado |
| `npm test` | Recrea las bases de prueba, levanta ambos servicios y corre todas las pruebas (tu base real no se toca) |

## Ver la base de datos

```
docker exec -it srm-postgres psql -U postgres -d srm_negocio
```
Dentro: `\dt` (tablas), `\d producto` (estructura de una tabla), `\dv` (vistas), `\c srm_identidad` (cambiar de base), `\q` (salir). También sirve la extensión SQLTools de VS Code, conectada a `127.0.0.1:5432` con el usuario `postgres` y la clave `PG_ADMIN_PASSWORD` de tu `.env`.

## Problemas frecuentes

| Síntoma | Causa y solución |
|---|---|
| `No se pudo conectar a PostgreSQL` | Docker Desktop cerrado o falta `npm run db:up` |
| `password authentication failed` | Cambiaste `PG_ADMIN_PASSWORD` después de crear el contenedor. De cero: `docker compose down -v` (borra los datos), luego `db:up` y `db:inicio` |
| `No se encuentra la llave pública` | Corre `npm run setup:env` |
| "Servicio de identidad no disponible" al iniciar sesión | Arrancaste solo el negocio; usa `npm start` |
| `EADDRINUSE` en 3000 o 3001 | Hay otro servidor corriendo; ciérralo o cambia `PORT` / `IDENTIDAD_PORT` en `.env` |
| Un cambio de rol o permiso no se nota | Rige en el próximo inicio de sesión o renovación (máximo 10 minutos) |
| Un cambio de imagen (logo, fotos) no se ve | Recarga con `Ctrl+F5`; el navegador guarda imágenes |
| Aviso de proveedores con teléfono sin formato al migrar | Corrígelos desde Proveedores → Editar, con el formato `+57 300 123 4567`; los demás ya están corregidos |
| Aviso de productos cuyo proveedor no es de su categoría | Edítalos desde Inventario y elige un proveedor de su categoría |
| "Tu sesión ya no es válida" | La base se vació con la sesión abierta: vuelve a iniciar sesión |
| Un usuario no puede entrar tras cambiarle el correo | Se cerraron sus sesiones: debe iniciar sesión con el correo nuevo |
