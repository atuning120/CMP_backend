# Metabase (dashboards embebidos en la web)

Metabase OSS corre como Container App aparte (`cmp-metabase`, en `cmp-env`) con la imagen oficial: no hay repo ni
Dockerfile propio. Los dashboards los diseña el equipo en la interfaz de Metabase; la web los muestra en un `<iframe>`
con un token firmado por el Backend (static embedding), así que quien los ve no necesita cuenta en Metabase.

- Datos: Metabase lee **solo** el schema `reportes` de `cmp_db` con el usuario `metabase_lector` (ver
  [`database_schema.md`](database_schema.md#reportes-schema-reportes-dashboards-de-metabase)).
- Configuración de Metabase (dashboards, preguntas, usuarios): en la base `metabase` del mismo servidor
  `cmp-postgres`, dueña `metabase_app`. Queda dentro de los backups automáticos del servidor. Nunca usar el H2 por
  defecto: el disco del container se borra en cada reinicio.

## 1. Postgres (pgAdmin, servidor `cmp-postgres`)

1. Conectado a `cmp_db`, ejecutar [`migrations/016_reportes_metabase.sql`](database/migrations/016_reportes_metabase.sql).
   Crea el schema `reportes` y los usuarios `metabase_app` y `metabase_lector` sin contraseña.
2. Asignar contraseñas (generarlas largas y guardarlas en un gestor; no van en ningún archivo del repo):

   ```sql
   ALTER ROLE metabase_app PASSWORD '<contraseña-1>';
   ALTER ROLE metabase_lector PASSWORD '<contraseña-2>';
   ```

3. Crear la base interna. `CREATE DATABASE` no puede ir junto a otras sentencias: ejecutarlo **solo**:

   ```sql
   CREATE DATABASE metabase;
   ```

4. Dársela a `metabase_app`, con el Query Tool abierto sobre la base **`metabase`** (en Azure el schema `public` de una
   base nueva queda a nombre de quien la creó; sin esto Metabase falla con `permission denied for schema public`):

   ```sql
   GRANT metabase_app TO CURRENT_USER;
   ALTER DATABASE metabase OWNER TO metabase_app;
   ALTER SCHEMA public OWNER TO metabase_app;
   GRANT ALL ON SCHEMA public TO metabase_app;
   ```

5. Metabase usa la extensión `citext`, que Azure bloquea por defecto: en el portal, `cmp-postgres` → **Server
   parameters** → `azure.extensions`, marcar `CITEXT` (sin desmarcar `POSTGIS`) y guardar. Luego, sobre la base
   `metabase`:

   ```sql
   CREATE EXTENSION IF NOT EXISTS citext;
   ```

   Sin esto el arranque falla con `extension "citext" is not allow-listed`. Si una migración quedó a medias
   (`Waiting for changelog lock`), liberar el bloqueo sobre la base `metabase`:
   `UPDATE databasechangeloglock SET locked = FALSE, lockgranted = NULL, lockedby = NULL WHERE id = 1;`

El firewall de `cmp-postgres` ya permite servicios de Azure, así que la Container App se conecta sin cambios.

## 2. Imagen

Usar un tag fijo de [`metabase/metabase`](https://hub.docker.com/r/metabase/metabase/tags) (la última versión estable,
sin `-beta`), nunca `latest`. Primero probar la imagen directo desde Docker Hub. Si el entorno Express la rechaza
(media types Docker v2) o Docker Hub limita las descargas, copiarla una vez al ACR en formato OCI:

```bash
echo 'FROM metabase/metabase:<versión>' > /tmp/Dockerfile.metabase
docker buildx build -f /tmp/Dockerfile.metabase \
  --output type=image,name=cmpcapstoneacr.azurecr.io/metabase:<versión>,push=true,oci-mediatypes=true .
```

Actualizar Metabase = cambiar el tag en la Container App (Metabase migra su base interna solo al arrancar).

## 3. Container App `cmp-metabase`

| Campo | Valor |
|---|---|
| Grupo de recursos / región / entorno | `CMP_Capstone` / Chile Central / `cmp-env` |
| Imagen | `metabase/metabase:<versión>` (o la copia en `cmpcapstoneacr`) |
| CPU / memoria | 1 vCPU / 2 GiB (con menos, Java anda mal) |
| Ingress | habilitado, externo (el iframe lo carga el navegador), puerto de destino `3000` |
| Réplicas | mín. 0 (el primer acceso tarda 1–2 min en arrancar) o 1 (siempre rápido, cuesta más); máx. 1 |
| Health probe (si el portal lo permite) | `GET /api/health`, con margen de arranque de ~3 min |

Secrets: `mb-db-pass` (contraseña de `metabase_app`), `mb-encryption-key` (string aleatorio largo; cifra las
credenciales que Metabase guarda; si se pierde hay que volver a ingresar la contraseña de la conexión a `cmp_db`) y
`mb-session-key` (string aleatorio; firma las sesiones; cambiarlo cierra todas las sesiones).

| Variable | Valor |
|---|---|
| `MB_DB_TYPE` | `postgres` |
| `MB_DB_CONNECTION_URI` | `postgres://cmp-postgres.postgres.database.azure.com:5432/metabase?ssl=true&sslmode=require` |
| `MB_DB_USER` | `metabase_app` |
| `MB_DB_PASS` | `secretref:mb-db-pass` |
| `MB_ENCRYPTION_SECRET_KEY` | `secretref:mb-encryption-key` |
| `MB_SESSION_SECRET_KEY` | `secretref:mb-session-key` |
| `MB_SITE_URL` | URL pública de la Container App (`https://cmp-metabase.<...>.azurecontainerapps.io`) |
| `JAVA_OPTS` | `-Xmx1536m` |
| `JAVA_TIMEZONE` | `America/Santiago` |

## 4. Primer arranque

1. Abrir la URL: el asistente pide crear la cuenta de administrador. Saltar "agregar datos" o hacerlo aquí mismo.
2. **Admin → Databases → Add database** → PostgreSQL:
   - Host `cmp-postgres.postgres.database.azure.com`, puerto `5432`, base `cmp_db`
   - Usuario `metabase_lector` y su contraseña; **Use a secure connection (SSL)** activado
   - **Schemas → Only these… → `reportes`**
3. **Admin → Settings → Localization**: idioma Español, *Report timezone* `America/Santiago`.
4. **Admin → People**: crear la cuenta de quien diseña los dashboards (correo y contraseña; el SSO con Entra es de la
   versión de pago).

## 5. Embedding

1. **Admin → Settings → Embedding → Incrustación para invitados** (static embedding): activarla y copiar la clave de
   incrustación. Va en `cmp-backend`, nunca en el Frontend:

   | Variable | Valor |
   |---|---|
   | `METABASE_SITE_URL` | URL pública de `cmp-metabase` |
   | `METABASE_SECRET_KEY` | la clave de incrustación (como secret) |
   | `METABASE_DASHBOARD_OPERACION` | id del dashboard Operación: el número de su URL (`/dashboard/2-operacion` → `2`) |
   | `METABASE_DASHBOARD_ESTADO_PAGO` | id del dashboard Estado de pago |
   | `METABASE_DASHBOARD_COMPARACION` | id del dashboard Comparación |
   | `METABASE_DASHBOARD_PRUEBAS` | temporal: id del dashboard de pruebas ("Dashboard 2", `5`). Opcional: sin ella solo esa pestaña muestra el error |

   Sin ellas, `GET /dashboards/:tipo` responde 503 `METABASE_NO_CONFIGURADO`.
2. En cada dashboard: **Compartir → Incrustar → Incrustación para invitados** → configurar parámetros → **Publicar**.
   - Estado de pago y Comparación: un filtro **Número** llamado exactamente `id_carga`, conectado a la columna `id_carga` de cada
     gráfico, en modo **Bloqueado**. La web lo fija con la carga vigente del mes elegido (`PARAMETRO_CARGA` en
     `obtener-dashboard.use-case.ts`).
   - Filtros de equipo, categoría o fecha que el usuario puede tocar: **Editable**.
   Publicar de nuevo después de cambiar los parámetros. Los gráficos se pueden editar sin volver a publicar.

## 6. Base separada para las cargas del EP (temporal)

Mientras Metabase lee la base de desarrollo (Aiven) para diseñar los dashboards, `cmp-backend` guarda las cargas del
Excel del EP en esa misma base, para que la web de producción y Metabase vean las mismas cargas. Solo el módulo de
dashboards (`ConexionReportes`): el resto del Backend sigue en `cmp_db`.

| Variable | Valor |
|---|---|
| `REPORTES_DB_HOST`, `REPORTES_DB_PORT`, `REPORTES_DB_NAME`, `REPORTES_DB_USER` | los de Aiven |
| `REPORTES_DB_PASSWORD` | contraseña de Aiven (como secret) |
| `REPORTES_DB_SSL` | `true` |
| `REPORTES_DB_SSL_CA` | CA del proyecto de Aiven (`ca.pem`) en una línea con `\n`, como secret |

- Quien sube el EP debe existir en Aiven con el mismo correo (la carga queda a nombre de ese usuario); si no, 409
  `USUARIO_SIN_CUENTA_REPORTES`. El aviso "no está en la flota" se revisa contra `cmp_db`.
- La base de Aiven debe tener las migraciones 021, 022, 024, 027 y 028. La comparación cruza con los turnos y máquinas de
  **esa** base (Aiven), no con los de producción.
- Para volver a la normalidad (antes del piloto): apuntar Metabase a `cmp_db` y quitar las `REPORTES_DB_*`. Las
  cargas hechas en Aiven no pasan solas a `cmp_db`: volver a subir los EP.

## 7. Dashboards previstos

| Dashboard | Fuente | Filtros |
|---|---|---|
| **Operación** (en vivo, no depende del Excel) | `v_horas_app`, `v_estados_app` | Fecha (rango), categoría, equipo |
| **Estado de pago** (solo el Excel del contratista) | `v_horas_excel`, `v_horometros_excel`, `v_tarifas_garantizadas`, `v_tarifas_diferenciadas` | `id_carga` (bloqueado), categoría, equipo, área |
| **Comparación** (el Excel del contratista contra la app en vivo) | `v_comparacion` | `id_carga` (bloqueado), categoría, equipo, estado |

Desde la migración 021 Metabase solo ve las views (`v_cargas`, `v_horas_excel`, `v_horometros_excel`, `v_horas_app`,
`v_estados_app` y, desde la 024, `v_tarifas_garantizadas` y `v_tarifas_diferenciadas` y, desde la 028, `v_comparacion`), no las tablas base. Sumar siempre `horas`, no los horómetros (en `v_horas_app` se repiten si el turno
pasó por varias áreas).

`v_estados_app` (desde la 031) trae `horas` con 4 decimales, `estado_turno` (`EN_CURSO`, `CERRADO`, `CERRADO_AUTO`) y
`hasta_cierre_auto`: el tramo que seguía abierto cuando el sistema cerró el turno a las 13 h, sin respaldo del operador.
Las tarjetas de disponibilidad, utilización, rendimiento, MTTR y MTBF lo excluyen (`WHERE NOT hasta_cierre_auto`); las de
calidad del registro lo miden. En preguntas SQL con filtros de campo, leer la view sin alias dentro de un CTE `base`.
Las 24 consultas del dashboard de Operación están en `docs/metabase-dashboard-operacion.sql`.

`v_horas_excel` tiene la misma estructura que la hoja "Base de datos" del EP desde el #08 (migración 022): `ID`,
`Equipo` (Bulldozer, Cargador Frontal...), `N° Interno` (código de la máquina), `Codigo Report`, `Fecha` (jornada del
EP), `Hora Inicio`, `Horometro Inicial`, `Horometro Final`, `Diferencia` (horas), `Area` (texto del contratista: "Area
55", "Tacho", "Otros"), y al final `Horas Dia` y `Horas Noche` (la `Diferencia`
repartida por reloj desde la hora de inicio, día de 08:00 a 20:00: 18:00 con 7 h = 2 h de día y 5 h de noche; siempre
suman la `Diferencia`; sin hora de inicio quedan vacías) e `id_carga` (el filtro bloqueado). `Diferencia` son horas de
horómetro, no la duración real del turno: el reparto es una aproximación. `v_horometros_excel` usa los mismos nombres y agrega `Horometro Final Anterior` y `Salto`: lista los
registros cuyo horómetro inicial no calza con el final del registro anterior del mismo equipo. En preguntas SQL los
nombres van entre comillas dobles: `SELECT "N° Interno", SUM("Diferencia") FROM reportes.v_horas_excel ...`.

Tarjetas sugeridas del dashboard de estado de pago: horas totales y registros (números), horas por N° Interno y por
Equipo (barras), horas por área (barras), horas por fecha (línea o barras apiladas por categoría), Día vs Noche (suma de `Horas Dia` y `Horas Noche`),
registros con 0 horas por equipo y la tabla de saltos de horómetro.

`v_tarifas_garantizadas` y `v_tarifas_diferenciadas` (migración 024) son las dos tablas de tarifas de la hoja
"EP #NN MLC" (el número cambia con cada EP: "EP #08 MLC 10.2026.xlsx" trae la hoja "EP #08 MLC"), con sus columnas
`Item`, `Descripcion`, `Unidad`, `Cantidad`, `P. Unitario` y `Total`, más `id_carga`. Las cargas anteriores a la 024 no
tienen tarifas: volver a subir el EP. Al agregar las views en Metabase: **Admin → Databases → Sync database schema** si
no aparecen solas.

### Dashboard Comparación

`v_comparacion` (migración 028) trae una fila por EP, equipo y jornada, así que todo se arma sumando:

- `horas_excel`, `horas_app` y `diferencia` (Excel − app: positiva = el contratista cobra más horas de las que registró la
  app).
- `estado`: `Coincide` (hasta 0,5 h de diferencia), `Difiere`, `Solo Excel`, `Solo app` o `Falta horómetro en la app` (un
  turno cerrado por el sistema al que falta ponerle el horómetro final, en Alertas).
- `en_flota` = falso: el "N° Interno" del Excel no calza con ninguna máquina. Se arregla poniendo su código EP en la ficha.
- `horometro_inicial_*` y `horometro_final_*` de los dos lados (el menor y el mayor de la jornada), para ver dónde se
  separan. No sumarlos.

La jornada es la "Fecha" del Excel: parte con el turno de noche de la tarde anterior. En la app, un turno que empieza a
las 12:00 o después cuenta para el día siguiente. No se compara por turno de día/noche: la "Hora Inicio" del Excel no es
confiable (trae 20:00 por defecto). Tampoco por área: el contratista usa sus propios nombres.

Tarjetas sugeridas (filtro `id_carga` bloqueado en todas):

| Tarjeta | Tipo | Datos |
|---|---|---|
| Horas Excel, Horas app, Diferencia | números | `SUM(horas_excel)`, `SUM(horas_app)`, `SUM(diferencia)` |
| % de jornadas que coinciden | número | jornadas con `estado = 'Coincide'` / total |
| Jornadas por estado | barras | conteo por `estado` |
| Excel vs app por equipo | barras agrupadas | `SUM(horas_excel)` y `SUM(horas_app)` por `equipo` |
| Diferencia por equipo | barras horizontales | `SUM(diferencia)` por `equipo` |
| Excel vs app por jornada | líneas | `SUM(horas_excel)` y `SUM(horas_app)` por `jornada` |
| Detalle de diferencias | tabla | filas con `estado <> 'Coincide'`, ordenadas por `ABS(diferencia)` |
| Equipos sin máquina en la app | tabla | `codigo_excel`, `categoria`, `SUM(horas_excel)` con `en_flota = false` |

La diferencia total puede ocultar errores que se compensan (+3 h un día, −3 h otro): por eso van también las jornadas por
estado y el detalle.

La carga del Excel la hace la web (solo ADMIN, que también es el único que ve los dashboards) con `POST /dashboards/cargas/previsualizar` y
`POST /dashboards/cargas`; del archivo solo se leen la hoja "Base de datos" y las tablas de tarifas de la hoja
"EP #NN MLC" (una carga sin esa hoja o sin alguna de las dos tablas se rechaza).
