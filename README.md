<h1 align="center">GeoPlanta Backend</h1>

<p align="center">
  API central del ecosistema GeoPlanta: turnos, flota, GPS, geocercas, alertas y reportes de la operación
  de movimiento de material de la planta MLC.
</p>

<p align="center">
  <img alt="NestJS" src="https://img.shields.io/badge/NestJS-12-e0234e?logo=nestjs&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white" />
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-PostGIS-4169e1?logo=postgresql&logoColor=white" />
  <img alt="Socket.IO" src="https://img.shields.io/badge/Socket.IO-010101?logo=socketdotio&logoColor=white" />
  <img alt="pnpm" src="https://img.shields.io/badge/pnpm-f69220?logo=pnpm&logoColor=white" />
</p>

---

## Contenido

- [Qué es](#qué-es)
- [Módulos](#módulos)
- [Tiempo real](#tiempo-real)
- [Roles y permisos](#roles-y-permisos)
- [Stack](#stack)
- [Primeros pasos](#primeros-pasos)
- [Variables de entorno](#variables-de-entorno)
- [Scripts](#scripts)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Convenciones](#convenciones)
- [Despliegue](#despliegue)
- [Observabilidad](#observabilidad)
- [Configurar un GPS (Jimi LL301)](#configurar-un-gps-jimi-ll301)

## Qué es

GeoPlanta es un ecosistema de dos clientes, **GeoPlanta Móvil** (app Android de terreno para operadores y jefes de
turno) y **GeoPlanta Web** (panel de control), que comparten este Backend REST + WebSocket. Un cuarto componente, el
**adaptador**, recibe las posiciones de los GPS de las máquinas y las reenvía a este Backend.

```
GeoPlanta Móvil ──HTTPS──┐
                         ├──> Backend (REST + Socket.IO) ──> PostgreSQL + PostGIS
GeoPlanta Web ───HTTPS───┘          ▲                  └──> Azure Blob Storage (fotos y APK)
                                    │ HTTPS (X-Api-Key)
GPS Jimi LL301 ──TCP/GT06──> Adaptador
```

El Backend es el único componente que escribe en la base de datos. Repositorios relacionados: `CMP_frontend`
(GeoPlanta Web), `CMP_mobile` (GeoPlanta Móvil) y `CMP_adaptadorTCP` (adaptador).

## Módulos

Cada módulo vive en `src/modules/<módulo>/`.

| Módulo | Rutas | Descripción |
|---|---|---|
| `auth` | `/auth` | Inicio de sesión, renovación de tokens, sesión web y límite de intentos. |
| `usuarios` | `/usuarios`, `/perfil` | Alta y edición de usuarios, roles, activación, restablecimiento de contraseña y perfil propio. |
| `operadores` | | Datos de los operadores de las máquinas. |
| `maquinas` | `/maquinas`, `/modelos-maquina` | Flota: máquinas, modelos, asignación, liberación, reemplazo y códigos del estado de pago. |
| `turnos` | `/turnos`, `/estados-operacionales` | Inicio y cierre de turnos, horómetro, cambios de estado operacional y cierre automático a las 13 horas. |
| `geocercas` | `/geocercas`, `/zonas`, `/areas` | Polígonos de las zonas y áreas de la planta (PostGIS). |
| `tracking` | `/tracking` | Recepción de posiciones desde el adaptador, últimas posiciones y recorridos por turno o por máquina. |
| `gps` | `/gps`, `/adaptador/comandos` | Registro de GPS reales, vínculo con las máquinas y comandos remotos a los equipos. |
| `alertas` | `/alertas` | Turnos excedidos, cierres automáticos, mantenciones y batería baja de los GPS; atención y comentarios. |
| `historial` | `/historial` | Bitácora de turnos y acciones sobre la flota. |
| `evidencias` | `/reportes`, `/evidencias` | Reportes con fotos de evidencia enviados desde la app (Azure Blob Storage o disco local). |
| `reportes` | `/dashboards` | Carga del Excel del estado de pago (EP) y URLs firmadas de los dashboards de Metabase. |
| `app-movil` | `/app-movil` | Versiones publicadas del APK y su descarga. |

`GET /health` responde mientras el proceso está vivo; lo usan Azure Container Apps y el pipeline de despliegue.

## Tiempo real

El panel web recibe los cambios por Socket.IO, con el JWT en `auth.token`:

| Namespace | Evento | Contenido | Roles |
|---|---|---|---|
| `/tracking` | `posiciones`, `asignaciones` | Posiciones nuevas de las máquinas y cambios de GPS | Todos |
| `/estados` | `estados` | Estado operacional actual de cada turno | Todos |
| `/alertas` | `alertas` | Alertas nuevas y activas | `JEFE_TURNO`, `ADMIN` |

Si un administrador desactiva una cuenta o le cambia el rol, sus sesiones y sockets dejan de ser aceptados en un
máximo de 30 segundos.

## Roles y permisos

| Rol | Uso |
|---|---|
| `OPERADOR` | Registra sus turnos desde GeoPlanta Móvil. En la web entra como `VISOR`. |
| `VISOR` | Solo lectura del mapa en vivo en la web. |
| `JEFE_TURNO` | Gestiona la flota, los GPS, las geocercas y las alertas; revisa el historial. |
| `ADMIN` | Todo lo anterior, más usuarios, dashboards, versiones de la app y comandos GPS. |

Cada ruta con JWT usa `@UseGuards(JwtAuthGuard, RolesGuard)` y `@Roles(...)`; sin el decorador la ruta queda
cerrada. La matriz completa de rutas y roles está en `src/roles-cobertura.spec.ts`, y cada endpoint nuevo debe
agregarse ahí.

## Stack

| Área | Herramientas |
|---|---|
| Framework | NestJS 12, TypeScript |
| Base de datos | PostgreSQL + PostGIS, TypeORM, `pg` |
| Autenticación | JWT (Passport), bcrypt, sesión web con cookie httpOnly, Microsoft Entra ID (deshabilitado en la web) |
| Tiempo real | Socket.IO (`@nestjs/websockets`) |
| Archivos | Azure Blob Storage (`@azure/storage-blob`), `exceljs` para el Excel del EP |
| Seguridad | `helmet`, `@nestjs/throttler` (límite de intentos de inicio de sesión), `class-validator` |
| Observabilidad | Azure Application Insights (OpenTelemetry) |
| Calidad | oxlint, Jest |

## Primeros pasos

### Requisitos

- Node.js 24
- pnpm
- PostgreSQL con PostGIS. Para desarrollo basta con `docker compose up -d postgres` (usa `docker-compose.yml`).

### Base de datos

1. Crear el esquema con `docs/database/schema.sql`.
2. Opcional: cargar datos de prueba con `docs/database/seed.sql`.
3. Aplicar en orden los archivos de `docs/database/migrations/`. Son idempotentes: se pueden ejecutar más de una vez.

El diagrama ER y la descripción de las tablas están en `docs/database_schema.md`.

### Instalación

```bash
pnpm install
# crear un archivo .env a partir de .env.example
pnpm start:dev
```

La API queda disponible en `http://localhost:3000`. Al iniciar, el Backend crea la cuenta definida en
`ADMIN_PRINCIPAL_*` si no existe.

## Variables de entorno

En local van en `.env`; en Azure, como variables y secrets del Container App, nunca dentro de la imagen.

| Variable | Requerida | Descripción |
|---|---|---|
| `PORT`, `NODE_ENV` | No | Puerto HTTP (3000) y entorno. En `production` los logs salen en JSON. |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Sí | Conexión a PostgreSQL. |
| `DB_SSL`, `DB_SSL_CA` | No | Con `DB_SSL=true` siempre se verifica el certificado del servidor. `DB_SSL_CA` acepta la ruta a un archivo PEM o el PEM mismo. |
| `JWT_SECRET` | Sí | Firma de los tokens de acceso. |
| `JWT_EXPIRES_IN`, `REFRESH_TOKEN_TTL_DAYS` | No | Vigencia del token de acceso (1 h) y del token de renovación (30 días). |
| `WEB_ORIGENES` | Sí, con panel web | Orígenes del panel web autorizados a usar la cookie de sesión. |
| `ADMIN_PRINCIPAL_EMAIL`, `ADMIN_PRINCIPAL_NOMBRE`, `ADMIN_PRINCIPAL_PASSWORD` | No | Administrador principal, creado y protegido al iniciar. La contraseña debe tener al menos 8 caracteres. |
| `ADMIN_SETUP_KEY` | No | Clave para crear el primer administrador por `POST /auth/register/admin` (header `x-admin-setup-key`). |
| `ADAPTADOR_API_KEY` | Sí, con GPS | Clave compartida con el adaptador (header `X-Api-Key`). |
| `AZURE_STORAGE_CONNECTION_STRING` | No | Blob Storage para fotos y APK. Sin ella, las fotos se guardan en disco. |
| `AZURE_STORAGE_CONTAINER`, `AZURE_STORAGE_CONTAINER_APK` | No | Contenedores de fotos y de APK (`apk` por defecto). |
| `EVIDENCIAS_DIR` | No | Carpeta de las fotos cuando no hay Blob Storage (`storage/evidencias`). |
| `METABASE_SITE_URL`, `METABASE_SECRET_KEY` | No | Dashboards embebidos de Metabase. Ver `docs/metabase.md`. |
| `METABASE_DASHBOARD_OPERACION`, `METABASE_DASHBOARD_ESTADO_PAGO`, `METABASE_DASHBOARD_COMPARACION` | No | Id de cada dashboard que muestra el panel web. Sin ellos, Dashboards responde "no configurado". |
| `REPORTES_DB_*` | No | Conexión distinta para el esquema `reportes`, con el mismo formato que `DB_*`. |
| `APPLICATIONINSIGHTS_CONNECTION_STRING` | No | Envía trazas y errores a Application Insights. Sin ella no se envía nada. |
| `AZURE_AD_CLIENT_ID`, `AZURE_AD_JWKS_URI`, `AZURE_AD_TENANTS_PERMITIDOS`, `WEB_DOMINIOS_PERMITIDOS` | No | Inicio de sesión con Microsoft, hoy deshabilitado en el panel web. |

## Scripts

| Comando | Descripción |
|---|---|
| `pnpm start:dev` | Servidor de desarrollo con recarga automática. |
| `pnpm build` | Compila a `dist/`. |
| `pnpm start:prod` | Ejecuta el build (`node dist/main`). |
| `pnpm lint` | oxlint con reglas que usan los tipos. |
| `pnpm test` | Tests unitarios con Jest. |
| `pnpm test:e2e` | Tests end-to-end (`test/`). |
| `pnpm test:cov` | Tests con cobertura. |

Antes de abrir un PR: `pnpm lint` y `pnpm test`.

## Estructura del proyecto

```
src/
├── main.ts                 # Arranque: middleware HTTP, logs y Socket.IO
├── instrument.ts           # Application Insights (primer import de main.ts)
├── app.module.ts           # Conexión a la base de datos y módulos
├── roles-cobertura.spec.ts # Matriz de rutas y roles
├── modules/<módulo>/
│   ├── domain/             # Entidades y reglas, sin dependencias externas
│   ├── application/        # Casos de uso y puertos (*.repository.port.ts)
│   ├── infrastructure/     # Repositorios PostgreSQL, Blob, schedulers, gateways de Socket.IO
│   └── interface/http/     # Controllers y DTOs
└── shared/                 # Código común: configuración HTTP, validación, observabilidad, websockets
docs/
├── database/               # schema.sql, seed.sql y migrations/
├── database_schema.md      # Diagrama ER y descripción de las tablas
└── metabase.md             # Instalación y dashboards de Metabase
scripts/deploy-azure.sh     # Despliegue manual de respaldo
```

## Convenciones

- **Arquitectura hexagonal:** el dominio no importa nada fuera de `shared`, y los casos de uso dependen de los puertos
  de repositorio, nunca de las entidades del ORM.
- **Validación:** el pipe global `ValidacionTiposPipe` valida tipos con `class-validator`. Nunca se debe rechazar lo
  que la app móvil envía hoy: un error 4xx descarta la operación de su cola sin conexión. Los cuerpos que envía la app
  están fijados en `src/shared/infrastructure/validacion/contrato-app-movil.spec.ts`.
- **Base de datos:** cada cambio es una migración SQL idempotente y numerada en `docs/database/migrations/`, que se
  aplica a mano antes de desplegar.
- **Logs:** nunca registrar query strings, cuerpos, headers, IPs ni nombres de personas.
- **Idioma:** el dominio y los mensajes están en español; los términos técnicos se mantienen en inglés.

## Despliegue

El Backend corre en Azure Container Apps (región Chile Central). El pipeline `.github/workflows/ci.yml` tiene cuatro
jobs:

| Job | Cuándo | Qué hace |
|---|---|---|
| Lint, typecheck, tests y build | PR y push a `main` | Verifica el código. |
| Imagen Docker | PR | Comprueba que la imagen se construye con el `Dockerfile`. |
| Seguridad de dependencias y secretos | PR y push a `main` | Auditoría de dependencias y búsqueda de secretos con gitleaks. |
| Desplegar en Azure | Push a `main` | Construye y publica la imagen en Azure Container Registry y actualiza el Container App. |

- La autenticación con Azure es por OIDC, sin contraseñas guardadas en GitHub.
- Las migraciones de base de datos no las ejecuta el pipeline: se aplican a mano antes de integrar.
- `scripts/deploy-azure.sh vN` es solo un respaldo manual, para cuando el pipeline no esté disponible.
- El Backend necesita al menos una réplica siempre activa: el cierre automático de turnos y las alertas en vivo
  corren dentro del proceso.

## Observabilidad

- En producción cada log es una línea JSON, que se consulta en Log Analytics (`ContainerAppConsoleLogs_CL`).
- Cada request queda registrada con método, ruta, estado, duración, usuario y rol.
- Con `APPLICATIONINSIGHTS_CONNECTION_STRING`, las requests, las consultas SQL dentro de una request y los errores se
  envían a Azure Application Insights. Los errores de la app móvil llegan por este mismo Backend.

## Configurar un GPS (Jimi LL301)

Cada máquina lleva un GPS Jimi LL301 (4G, a batería) que envía su posición por TCP con el protocolo GT06:

```
LL301 ── TCP 5023 ──▶ adaptador (VM) ── POST /tracking/posiciones ──▶ Backend ──▶ PostgreSQL + mapa web
```

El adaptador es el repo `CMP_adaptadorTCP`; en su README están el protocolo y el despliegue.

### 1. Antes de empezar

- El **IMEI** de la etiqueta del equipo (15 dígitos).
- Un **chip con datos y SMS**. Los comandos se envían por SMS al número de ese chip y terminan siempre en `#`.
- El equipo con batería y en un lugar con señal celular.
- Solo la primera vez en cada base de datos: la migración
  [`025_gps_por_maquina.sql`](docs/database/migrations/025_gps_por_maquina.sql), **antes** de desplegar el Backend.

### 2. Registrar y vincular en el panel web

Hacerlo antes de conectar el equipo: **las posiciones anteriores a la vinculación se descartan**. Lo puede hacer un jefe
de turno o un administrador, solo en el panel web (la app móvil no administra GPS).

1. **Flota → GPS → Registrar GPS**, con el IMEI. Si un dígito está mal copiado, lo rechaza.
2. **Vincular** el GPS a su máquina, con un motivo (queda en el historial).

### 3. Configurar el equipo por SMS

La primera configuración se hace siempre por SMS, porque el equipo todavía no está conectado al adaptador. Enviar los comandos de a uno y esperar la respuesta antes del siguiente. Los datos del APN son los de Entel Chile; con
otra compañía se cambian por los suyos.

| # | Comando | Respuesta esperada |
|---|---|---|
| 1 | `PARAM#` | El IMEI del equipo: debe ser el registrado |
| 2 | `APN,imovil.entelpcs.cl,entelpcs,entelpcs#` | `APN set OK!` (el equipo se reinicia en 10 s: esperar un minuto) |
| 3 | `SERVER,0,<IP_ADAPTADOR>,5023,0#` | `SERVER set OK!` |
| 4 | `MODE,2,60,0,1,0,0,1#` | `MODE SERT OK!` |
| 5 | `RESET#` | `The terminal will restart after 20 seconds!` |
| 6 | `STATUS#`, a los 2 o 3 minutos | Ya no debe decir `GPRS:Link Down` |

- `<IP_ADAPTADOR>` es la IP pública estática de la VM `cmp-adaptador-vm`. Se obtiene con:

  ```bash
  az vm show -d -g CMP_Capstone -n cmp-adaptador-vm --query publicIps -o tsv
  ```

  El `0` del principio indica que el servidor es una IP y el del final, TCP.
- **No enviar el comando `GMT`**: las tramas ya llegan en UTC, que es lo que espera el Backend. `PARAM#` muestra la zona
  horaria del equipo (por ejemplo `W,4,0 (AUTO)`) y no hay que cambiarla.
- Si `SERVER` responde un error, el equipo puede estar bloqueado a la plataforma del fabricante: pedir al proveedor que
  lo libere.

### 4. Comprobar

1. Al aire libre y en movimiento unos minutos, la máquina aparece en `/mapa`, tenga o no un turno.
2. En **Flota → GPS** se ven su última posición y su batería.
3. Si no aparece, mirar el log del adaptador en la VM: debe verse `Login <IMEI>` y después líneas `RX`.

   ```bash
   sudo docker logs -ft adaptador 2>&1 | grep -v 'Login 9'   # sin la app móvil
   ```

   Sin SSH:

   ```bash
   az vm run-command invoke -g CMP_Capstone -n cmp-adaptador-vm --command-id RunShellScript \
     --scripts 'docker logs -t --since 20m adaptador 2>&1 | grep <IMEI> | tail -40' --query "value[0].message" -o tsv
   ```

4. Para ver lo que se guardó:

   ```sql
   SELECT th."timestamp", m.nombre, ST_Y(th.ubicacion) AS lat, ST_X(th.ubicacion) AS lon, th.velocidad, th.nivel_bateria
   FROM tracking_history th
   JOIN dispositivo_gps d USING (id_gps)
   JOIN maquina m ON m.id_maquina = th.id_maquina
   WHERE d.imei = '<IMEI>'
   ORDER BY th."timestamp" DESC
   LIMIT 20;
   ```

### 5. Cambiar un GPS de máquina

Instalar el equipo en la otra máquina y usar **Flota → GPS → Cambiar**. No hay que volver a configurarlo por SMS. Si una
máquina con GPS se reemplaza en Flota, el panel ofrece pasar el GPS a la que entra. El recorrido anterior queda en la
máquina vieja y las posiciones desde el cambio van a la nueva, según la hora de cada posición.

### 6. Comandos sin SMS (panel web)

Una vez que el equipo está conectado, un administrador puede enviarle comandos desde **Administración → Comandos GPS**
del panel web, sin usar el chip: por ejemplo `PARAM#` para revisar su configuración o `MODE` para cambiar cada cuánto
envía su posición. El Backend guarda el comando (tabla `COMANDO_GPS`), el adaptador lo entrega en la próxima trama del
equipo y el panel muestra la respuesta.

- Solo se aceptan los comandos de la lista permitida (`src/modules/gps/application/comandos-permitidos.ts`, copia de
  la del adaptador: si se cambia una, cambiar las dos).
- `SERVER`, `APN` y `FACTORY` no se pueden enviar por esta vía, porque podrían dejar al equipo sin conexión con el
  adaptador. Esos se envían por SMS.
- Un comando enviado que no recibe respuesta en 5 minutos queda como "sin respuesta", y uno que no se alcanzó a enviar
  en 24 horas, como "expirado".

### Cómo funciona

- **El GPS manda sobre el teléfono.** Mientras una máquina tiene un GPS real vinculado, se descartan las posiciones que
  la app móvil envía para ella. Al desvincularlo, la app vuelve a servir de GPS durante los turnos. Si el GPS se queda
  sin batería, el teléfono no lo reemplaza hasta desvincularlo.
- **Detenido, calla.** Quieto deja de enviar posiciones y puede dormirse por horas. Pasados 15 minutos, el mapa conserva
  su última posición atenuada, con el texto "Sin datos desde…" (hasta 7 días). No distingue una máquina detenida de un
  equipo sin batería o sin señal.
- **Sin conexión, guarda.** Las posiciones que no pudo enviar llegan al reconectarse, con su hora real y a veces
  desordenadas. Comprobado en un corte de pocos minutos; falta probar cortes largos y cuántas posiciones le caben. El
  Backend descarta las de más de 7 días y no duplica las repetidas.
- **Línea punteada en el trayecto:** más de 5 minutos sin posiciones. No es un recorrido real.
- **Por revisar** (Flota → GPS): más de 24 h sin reportar o batería de 20 % o menos.

### Problemas frecuentes

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| `GPRS:Link Down` | APN mal escrito, chip sin datos o sin señal | Repetir los comandos 2 a 4 y revisar el saldo del chip |
| No hay `Login <IMEI>` en el log | El equipo apunta a otro servidor, o el puerto no responde | Repetir `SERVER` y `RESET`; probar `nc -vz <IP_ADAPTADOR> 5023` |
| Hay `Login` y posiciones, pero no aparece en el mapa | El IMEI no está registrado o vinculado | Flota → GPS. El log del Backend dice `posiciones no se guardaron` con el IMEI |
| Hay `Login` pero ninguna posición | Está detenido o sin cielo abierto | Moverlo al aire libre unos minutos |
| El log dice `la hora GPS difiere…` | Cambió la hora del equipo | Revisar si se envió `GMT` |
| La máquina se ve atenuada | No reporta hace más de 15 minutos | Normal si está detenida; si se mueve, revisar batería y señal |

