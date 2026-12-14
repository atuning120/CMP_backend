# Base de datos (PostgreSQL + PostGIS en Aiven)

- DDL completo (fuente de verdad): [`database/schema.sql`](database/schema.sql)
- Datos sintéticos de prueba: [`database/seed.sql`](database/seed.sql) (ejecutar después del schema)
- Migraciones para bases ya creadas: [`database/migrations/`](database/migrations/) (en orden numérico)

Base local desde cero:

```bash
docker exec -i cmp_postgres psql -U cmp_user -d cmp_db -v ON_ERROR_STOP=1 < docs/database/schema.sql
docker exec -i cmp_postgres psql -U cmp_user -d cmp_db -v ON_ERROR_STOP=1 < docs/database/seed.sql
```

## Diagrama de Entidad-Relación

```mermaid
erDiagram
    USUARIO {
        int id_usuario PK
        string email UK
        string nombre
        string password_hash "bcrypt, null si usa GOOGLE"
        string rol "VISOR, ADMIN, OPERADOR o JEFE_TURNO"
        string proveedor_auth "GOOGLE o CREDENCIALES"
        boolean activo
        int id_operador FK "nullable"
        string_array recorridos_vistos "recorridos guiados web hechos u omitidos"
        timestamptz creado_en
    }
    REFRESH_TOKEN {
        int id_refresh_token PK
        int id_usuario FK
        string token_hash UK "SHA-256 del token"
        timestamptz creado_en
        timestamptz expira_en
        timestamptz revocado_en "null si vigente"
    }
    VERSION_APP {
        int id_version_app PK
        string version UK "1.4.0"
        text notas
        string archivo UK "blob en el contenedor apk"
        bigint tamano_bytes
        boolean publicada "false = retirada"
        int subida_por FK
        timestamptz subida_en
    }
    OPERADOR {
        int id_operador PK
        string nombre
        string apellido
        string rut UK
        string telefono
        string estado
    }
    AREA {
        int id_area PK
        string nombre
        string descripcion
        string codigo "distintivo corto en el listado web"
        string icono "clave de ícono si no hay código"
        int orden "posición en el listado (NULL al final)"
        geometry poligono
        string estado
        timestamptz creado_en
        timestamptz modificado_en
        int modificado_por FK
    }
    ZONA_TRABAJO {
        int id_zona PK
        int id_area FK
        string nombre
        string descripcion
        geometry poligono
        string estado
        timestamptz creado_en
        timestamptz modificado_en
        int modificado_por FK
    }
    AUDITORIA_GEOCERCA {
        int id_auditoria PK
        string entidad "AREA o ZONA"
        int id_entidad
        string accion "CREAR, EDITAR, DESACTIVAR"
        geometry poligono_anterior
        int id_usuario FK
        timestamptz fecha
    }
    MAQUINA {
        int id_maquina PK
        string nombre
        string marca
        string modelo
        int anio
        string tipo_maquina
        string estado "ACTIVA, BAJO_OBSERVACION, EN_MANTENIMIENTO, EN_RESERVA, SIN_OPERADOR o BAJA"
        string patente
        string numero_chasis
        decimal horometro_inicial
        boolean es_contratista
        string codigo_ep "N° Interno del equipo de contratista en el EP"
        timestamptz regreso_estimado "si está en mantenimiento o fuera de servicio"
        int id_maquina_respaldo FK "máquina que la cubre tras un reemplazo"
        string estado_previo_respaldo "estado al que vuelve el respaldo al devolver"
        int version "sube con cada acción del jefe de turno (409 MAQUINA_MODIFICADA si cambió)"
        timestamptz actualizado_en
        int actualizado_por FK "usuario de la última acción"
        uuid id_cliente UK "generado por la app al incorporarla"
    }
    BITACORA_JEFE_TURNO {
        int id_bitacora PK
        string accion "INCORPORAR, EDITAR, HABILITAR, DESHABILITAR, CAMBIAR_ESTADO, REEMPLAZAR, DEVOLVER o REGULARIZAR"
        int id_maquina FK
        int id_usuario FK
        string motivo
        text observacion
        jsonb detalle
        timestamptz fecha
    }
    ATENCION_ALERTA {
        int id_atencion PK
        string id_alerta "E-, J- o A- + id_turno, M- + id_turno_estado (calculadas) o B- + id_alerta (ALERTA)"
        int id_turno FK "NULL en las de GPS (B-)"
        int id_usuario FK
        text comentario "opcional al atender; obligatorio en notas"
        timestamptz fecha
        uuid id_cliente UK "reintento idempotente"
    }
    MODELO_MAQUINA {
        int id_modelo PK
        string nombre
        string marca
        string modelo
        string tipo_maquina
        boolean activo
        timestamptz creado_en
    }
    DISPOSITIVO_GPS {
        int id_gps PK
        string imei UK
        string modelo
        string numero_sim
        string estado
    }
    COMANDO_GPS {
        int id_comando PK
        int id_gps FK
        string texto "STATUS#"
        string estado "PENDIENTE, EN_COLA, ENVIADO, RESPONDIDO, RECHAZADO"
        text respuesta
        int id_usuario FK
        timestamptz creado
        timestamptz entregado
        timestamptz enviado
        timestamptz respondido
    }
    ASIGNACION_GPS {
        int id_asignacion PK
        int id_gps FK
        int id_maquina FK
        timestamptz vigente_desde
        timestamptz vigente_hasta "null si vigente"
    }
    ASIGNACION_OPERADOR {
        int id_asignacion PK
        int id_maquina FK
        int id_operador FK
        timestamptz vigente_desde
        timestamptz vigente_hasta "null si vigente"
    }
    TRACKING_HISTORY {
        bigint id_history PK
        timestamptz timestamp PK
        int id_gps FK
        int id_maquina FK "copiado al ingerir"
        geometry ubicacion
        decimal velocidad
        decimal heading
        decimal nivel_bateria
        jsonb payload_crudo
    }
    ALERTA {
        int id_alerta PK
        int id_gps FK
        int id_maquina FK
        string tipo
        timestamptz fecha
        string detalle
        boolean atendida
        int atendida_por FK
        timestamptz atendida_en
        timestamptz fin "BATERIA_BAJA: NULL = sigue baja"
        smallint bateria "BATERIA_BAJA: % al detectarse"
    }
    TURNO {
        int id_turno PK
        int id_operador FK
        int id_maquina FK
        date fecha_turno "fecha de inicio"
        timestamptz hora_inicio
        timestamptz hora_termino
        decimal horometro_inicial
        decimal horometro_final
        string estado "EN_CURSO, CERRADO, CERRADO_AUTO"
        uuid id_cliente UK "generado en la app"
        boolean conflicto
        string conflicto_detalle
        int cerrado_por FK "jefe de turno que lo cerró por el operador"
        string motivo_cierre
        uuid id_cliente_cierre UK "cierre del jefe desde la app"
        int horometro_regularizado_por FK "jefe que informó el horómetro de un cierre automático"
    }
    TURNO_UBICACION {
        int id_turno_ubicacion PK
        int id_turno FK
        int id_area FK
        int id_zona FK "nullable"
        timestamptz inicio
        timestamptz fin "null si vigente"
        uuid id_cliente "cambio desde la app; null en la inicial"
    }
    ESTADO_OPERACIONAL {
        int id_estado PK
        string nombre
        string categoria "PRODUCTIVO, DEMORA, MANTENCION"
        boolean es_productivo
        boolean activo
        string descripcion
    }
    TURNO_ESTADO {
        int id_turno_estado PK
        int id_turno FK
        int id_estado FK
        timestamptz inicio
        timestamptz fin "null si vigente"
        string comentario
        uuid id_cliente UK
    }
    REPORTE_TURNO {
        int id_reporte PK
        int id_turno FK
        string tipo "INICIO, FIN o NOVEDAD"
        string descripcion
        timestamptz fecha_hora
        string estado_sincronizacion
        uuid id_cliente UK
    }
    EVIDENCIA {
        int id_evidencia PK
        int id_reporte FK
        string url_blob "clave del archivo en el almacenamiento"
        timestamptz fecha_hora
        string estado_sincronizacion
        uuid id_cliente UK
    }

    USUARIO |o--o| OPERADOR : "se vincula a"
    USUARIO ||--o{ AUDITORIA_GEOCERCA : "realiza"
    USUARIO ||--o{ REFRESH_TOKEN : "mantiene sesiones"
    USUARIO |o--o{ VERSION_APP : "publica"
    USUARIO |o--o{ COMANDO_GPS : "envía"
    DISPOSITIVO_GPS ||--o{ COMANDO_GPS : "recibe"
    USUARIO |o--o{ AREA : "modifica"
    USUARIO |o--o{ ZONA_TRABAJO : "modifica"
    USUARIO |o--o{ ALERTA : "atiende"
    AREA ||--o{ ZONA_TRABAJO : "contiene"
    OPERADOR ||--o{ TURNO : "realiza"
    MAQUINA ||--o{ TURNO : "usada en"
    TURNO ||--|{ TURNO_UBICACION : "se desarrolla en"
    AREA ||--o{ TURNO_UBICACION : "ubicada en"
    ZONA_TRABAJO |o--o{ TURNO_UBICACION : "ubicada en"
    TURNO ||--|{ TURNO_ESTADO : "registra"
    ESTADO_OPERACIONAL ||--o{ TURNO_ESTADO : "tipifica"
    TURNO ||--o{ REPORTE_TURNO : "genera"
    REPORTE_TURNO ||--|{ EVIDENCIA : "contiene"
    MAQUINA ||--o{ ASIGNACION_GPS : "equipada con"
    DISPOSITIVO_GPS ||--o{ ASIGNACION_GPS : "instalado en"
    MAQUINA ||--o{ ASIGNACION_OPERADOR : "a cargo de"
    OPERADOR ||--o{ ASIGNACION_OPERADOR : "asignado a"
    DISPOSITIVO_GPS ||--o{ TRACKING_HISTORY : "reporta"
    MAQUINA ||--o{ TRACKING_HISTORY : "posiciones de"
    DISPOSITIVO_GPS ||--o{ ALERTA : "genera"
    MAQUINA ||--o{ ALERTA : "afecta a"
    MAQUINA ||--o{ BITACORA_JEFE_TURNO : "acciones sobre"
    USUARIO ||--o{ BITACORA_JEFE_TURNO : "realiza"
    TURNO ||--o{ ATENCION_ALERTA : "alertas atendidas"
    USUARIO ||--o{ ATENCION_ALERTA : "atiende"
    USUARIO |o--o{ MAQUINA : "última acción"
```

## Tablas

Todas las PK son `SERIAL` salvo `TRACKING_HISTORY` (PK compuesta). Los polígonos y puntos son `GEOMETRY` con SRID 4326.

### Maestras

| Tabla | Propósito | Restricciones |
|---|---|---|
| `OPERADOR` | Persona que opera maquinaria | `rut` UNIQUE |
| `USUARIO` | Cuenta de acceso (app móvil y web) | `email` UNIQUE; `id_operador` UNIQUE (1 usuario por operador); `rol` ∈ `VISOR`, `ADMIN`, `OPERADOR`, `JEFE_TURNO`; `proveedor_auth` ∈ `GOOGLE`, `CREDENCIALES`; `activo` default `TRUE` |
| `AREA` | Geocerca principal de la faena | `estado` en uso: `ACTIVA`, `INACTIVA` |
| `ZONA_TRABAJO` | Subdivisión de un área | `estado` en uso: `ACTIVA`, `INACTIVA` |
| `AUDITORIA_GEOCERCA` | Historial de cambios de áreas y zonas | `entidad` ∈ `AREA`, `ZONA`; `accion` ∈ `CREAR`, `EDITAR`, `DESACTIVAR`; `id_entidad` es polimórfico (sin FK) |
| `MAQUINA` | Equipo de la flota | `estado` ∈ `ACTIVA`, `BAJO_OBSERVACION`, `EN_MANTENIMIENTO`, `EN_RESERVA`, `SIN_OPERADOR`, `BAJA` ("Sin asignar" se deduce de la asignación); `nombre` y `patente` únicos (sin distinguir mayúsculas); `id_cliente` UNIQUE (incorporación idempotente) |
| `MODELO_MAQUINA` | Modelo genérico por tipo de máquina ("Datos Previos" al incorporar una máquina); sin relaciones | (`marca`, `modelo`) únicos sin distinguir mayúsculas; `activo` default `TRUE` |
| `DISPOSITIVO_GPS` | Equipo de telemetría | `imei` UNIQUE |
| `COMANDO_GPS` | Comandos que el ADMIN manda a un GPS desde el panel web (migración `032`), el mismo texto que por SMS; el adaptador los toma con long-polling, los envía por TCP (`0x80`) y devuelve la respuesta (`0x21`) | `estado` ∈ `PENDIENTE`, `EN_COLA` (lo tiene el adaptador), `ENVIADO`, `RESPONDIDO`, `RECHAZADO`; "sin respuesta" (enviado hace > 5 min) y "expirado" (> 24 h sin enviarse) se calculan al leer |
| `BITACORA_JEFE_TURNO` | Acciones del jefe de turno sobre la flota con motivo y observación; junto con `TURNO` forma el historial | `accion` ∈ `INCORPORAR`, `EDITAR`, `HABILITAR`, `DESHABILITAR`, `CAMBIAR_ESTADO`, `REEMPLAZAR`, `DEVOLVER`, `REGULARIZAR` (horómetro de un cierre automático, escrita desde `alertas`; migración `026`); `motivo` obligatorio; `detalle` JSONB |
| `REFRESH_TOKEN` | Sesiones de la app móvil (un registro por emisión; se rotan en cada `/auth/refresh`) | `token_hash` UNIQUE (nunca se guarda el token en claro); `revocado_en` NULL = vigente |
| `VERSION_APP` | Historial de versiones de la app móvil para la página pública de descarga (migración `023`); el archivo vive en el contenedor privado `apk` de Azure Blob | `version` UNIQUE con formato `N.N.N`; `archivo` UNIQUE; `publicada` = FALSE: retirada (no se muestra ni se descarga) |
| `ESTADO_OPERACIONAL` | Catálogo de estados del turno (con `descripcion` para la app) | `categoria` ∈ `PRODUCTIVO`, `DEMORA`, `MANTENCION`; `activo` default `TRUE` |

### Maquinaria, telemetría y alertas

| Tabla | Propósito | Restricciones |
|---|---|---|
| `ASIGNACION_GPS` | Qué GPS está instalado en qué máquina y desde cuándo | `vigente_hasta` NULL = asignación vigente; índice único parcial: una vigente por GPS. Una máquina tiene a lo más un GPS real vigente (lo cuida el módulo `gps`) además del virtual de la app, cuyas posiciones se ignoran mientras tanto |
| `ASIGNACION_OPERADOR` | Operador a cargo de cada máquina (preseleccionada al iniciar turno), con historial | `vigente_hasta` NULL = vigente; índices únicos parciales: un vigente por máquina y por operador |
| `TRACKING_HISTORY` | Posiciones GPS recibidas | PK (`id_history`, `timestamp`); `id_maquina` se copia al ingerir; `payload_crudo` JSONB |
| `ALERTA` | Alertas de los GPS reales. Hoy solo `BATERIA_BAJA` (migración `030`): un episodio por cada vez que un GPS instalado reporta 20 % o menos; termina (`fin`) cuando reporta 30 % o más o deja la máquina. Se atiende en `ATENCION_ALERTA` como `B-<id_alerta>` | Un episodio abierto por GPS (índice único parcial `uq_alerta_bateria_abierta`); `bateria` NULL = fila antigua del seed (no se muestra); `atendida*` sin uso |
| `ATENCION_ALERTA` | Quién atendió cada alerta, cuándo y con qué comentario (las de turno se calculan desde `TURNO` y, las de mantención o falla, desde `TURNO_ESTADO`; las de GPS están en `ALERTA`). La primera fila de una alerta es su atención; las siguientes, notas | `id_alerta` ~ `^[EJAMB]-[0-9]+$`; `id_turno` NULL en las de GPS; filas inmutables (sin UPDATE ni DELETE desde la app) |

### Gestión de turnos

| Tabla | Propósito | Restricciones |
|---|---|---|
| `TURNO` | Jornada de un operador en una máquina | `estado` ∈ `EN_CURSO`, `CERRADO`, `CERRADO_AUTO`; `hora_termino` y `horometro_final` NULL mientras está en curso; `id_cliente` UNIQUE; `conflicto` default `FALSE` |
| `TURNO_UBICACION` | Área/zona donde se desarrolla el turno (historial; el operador puede cambiarla durante el turno) | `id_zona` opcional; `fin` NULL = ubicación vigente; `id_cliente` UUID del cambio hecho en la app |
| `TURNO_ESTADO` | Historial de estados operacionales del turno. Cada estado de categoría `MANTENCION` es una alerta `M-<id_turno_estado>` | `fin` NULL = estado vigente; `id_cliente` UNIQUE; índice por `inicio` |
| `REPORTE_TURNO` | Reporte del turno: instrucciones al iniciar, novedades al cerrar o novedad durante el turno | `tipo` ∈ `INICIO`, `FIN`, `NOVEDAD`; `estado_sincronizacion` (`SINCRONIZADO`, `PENDIENTE`, `ERROR_SINCRONIZACION`); `id_cliente` UNIQUE |
| `EVIDENCIA` | Foto adjunta a un reporte | `url_blob` NOT NULL (clave en el almacenamiento, p. ej. `turno-25/<uuid>.jpg`); `id_cliente` UNIQUE |

### Reportes (schema `reportes`, dashboards de Metabase)

Metabase lee solo las views de este schema con el usuario `metabase_lector` (migraciones `016`, `021` y `028`); las views leen las tablas de la app con los permisos de su dueño, así que Metabase nunca ve `OPERADOR`, `USUARIO`, etc. Guía de Metabase: [`metabase.md`](metabase.md).

| Tabla / view | Propósito | Restricciones |
|---|---|---|
| `carga` | Excel del estado de pago (EP) subido para un mes | `periodo` = primer día del mes; `fecha_desde`/`fecha_hasta` = rango real del EP (p. ej. 25-05 al 25-06); un solo `vigente` por `periodo`; el archivo original no se guarda (trae datos personales), solo nombre y `hash_sha256` |
| `carga_registro` | Filas de la hoja "Base de datos" del Excel (horas por equipo) | formato del EP desde el #08: `equipo` = "N° Interno" (código interno, `MAQUINA.nombre`), `categoria` = "Equipo" (tipo), `area` = "Area" (texto libre del contratista, no se cruza con `AREA`); `id_excel` = "ID"; `fila` = fila del Excel |
| `carga_tarifa` | Tablas "Tarifas garantizadas" y "Tarifas diferenciadas" de la hoja "EP #NN MLC" del Excel (migración `024`) | `tipo` ∈ `GARANTIZADA`, `DIFERENCIADA`; `item` ("1.1"), `descripcion`, `unidad`, `cantidad`, `precio_unitario`, `total`; único por (`id_carga`, `fila`); Metabase no la ve, solo sus views |
| `v_horas_app` / `v_estados_app` | Horas por turno y área / tiempo por estado operacional, en vivo | las horas de un turno con varias áreas se reparten según el tiempo en cada una; `jornada` = día del EP (migración `017`): en el Excel la jornada D empieza con el turno de noche de la tarde del día D-1, así que un turno que empieza a las 12:00 o después cuenta para el día siguiente |
| `v_horas_excel` | Filas del Excel de las cargas vigentes, con los mismos nombres y orden de columnas que la hoja "Base de datos" (migración `022`) | columnas entre comillas (`"N° Interno"`); al final `"Horas Dia"` y `"Horas Noche"` (la Diferencia repartida por reloj desde la hora de inicio; suman la Diferencia) e `id_carga` |
| `v_tarifas_garantizadas` / `v_tarifas_diferenciadas` | Tarifas de las cargas vigentes, con los nombres de columna del Excel (`"Item"`, `"Descripcion"`, `"Unidad"`, `"Cantidad"`, `"P. Unitario"`, `"Total"`) e `id_carga` | mismo orden que la hoja |
| `v_comparacion` | Excel del EP contra las horas de la app, una fila por EP, equipo y jornada (migración `028`): `horas_excel`, `horas_app`, `diferencia` (Excel − app), horómetros de los dos lados y `estado` | `estado` ∈ `Coincide` (hasta 0,5 h), `Difiere`, `Solo Excel`, `Solo app`, `Falta horómetro en la app`; el equipo calza por `codigo_ep`, `nombre` o el número de `nombre` (3228 = CF-3228), si no `en_flota` = FALSE; usa la app en vivo, así que cambia si llega un turno atrasado o se regulariza un horómetro |
| `v_horometros_excel` / `v_cargas` | Horómetros del Excel que no cuadran / cargas vigentes con etiqueta para el filtro | horómetros encadenados por horómetro inicial (no por fecha: el turno de noche de la jornada D va antes que el de día) |

## Relaciones (foreign keys)

| FK | Desde | Hacia | ON DELETE |
|---|---|---|---|
| `fk_usuario_operador` | `USUARIO.id_operador` | `OPERADOR.id_operador` | SET NULL |
| `fk_refresh_usuario` | `REFRESH_TOKEN.id_usuario` | `USUARIO.id_usuario` | CASCADE |
| `fk_version_app_usuario` | `VERSION_APP.subida_por` | `USUARIO.id_usuario` | SET NULL |
| `fk_comando_gps_gps` | `COMANDO_GPS.id_gps` | `DISPOSITIVO_GPS.id_gps` | NO ACTION |
| `fk_comando_gps_usuario` | `COMANDO_GPS.id_usuario` | `USUARIO.id_usuario` | SET NULL |
| `fk_area_usuario` | `AREA.modificado_por` | `USUARIO.id_usuario` | SET NULL |
| `fk_zona_area` | `ZONA_TRABAJO.id_area` | `AREA.id_area` | CASCADE |
| `fk_zona_usuario` | `ZONA_TRABAJO.modificado_por` | `USUARIO.id_usuario` | SET NULL |
| `fk_auditoria_usuario` | `AUDITORIA_GEOCERCA.id_usuario` | `USUARIO.id_usuario` | NO ACTION |
| `fk_asig_gps` | `ASIGNACION_GPS.id_gps` | `DISPOSITIVO_GPS.id_gps` | NO ACTION |
| `fk_asig_maquina` | `ASIGNACION_GPS.id_maquina` | `MAQUINA.id_maquina` | NO ACTION |
| `fk_asig_op_maquina` | `ASIGNACION_OPERADOR.id_maquina` | `MAQUINA.id_maquina` | NO ACTION |
| `fk_asig_op_operador` | `ASIGNACION_OPERADOR.id_operador` | `OPERADOR.id_operador` | NO ACTION |
| `fk_tracking_gps` | `TRACKING_HISTORY.id_gps` | `DISPOSITIVO_GPS.id_gps` | NO ACTION |
| `fk_tracking_maquina` | `TRACKING_HISTORY.id_maquina` | `MAQUINA.id_maquina` | NO ACTION |
| `fk_alerta_gps` | `ALERTA.id_gps` | `DISPOSITIVO_GPS.id_gps` | NO ACTION |
| `fk_alerta_maquina` | `ALERTA.id_maquina` | `MAQUINA.id_maquina` | NO ACTION |
| `fk_alerta_usuario` | `ALERTA.atendida_por` | `USUARIO.id_usuario` | SET NULL |
| `fk_turno_operador` | `TURNO.id_operador` | `OPERADOR.id_operador` | NO ACTION |
| `fk_turno_maquina` | `TURNO.id_maquina` | `MAQUINA.id_maquina` | NO ACTION |
| `fk_maquina_actualizado_por` | `MAQUINA.actualizado_por` | `USUARIO.id_usuario` | SET NULL |
| `fk_bitacora_maquina` | `BITACORA_JEFE_TURNO.id_maquina` | `MAQUINA.id_maquina` | NO ACTION |
| `fk_bitacora_usuario` | `BITACORA_JEFE_TURNO.id_usuario` | `USUARIO.id_usuario` | NO ACTION |
| `fk_atencion_turno` | `ATENCION_ALERTA.id_turno` | `TURNO.id_turno` | CASCADE |
| `fk_atencion_usuario` | `ATENCION_ALERTA.id_usuario` | `USUARIO.id_usuario` | NO ACTION |
| `fk_tubicacion_turno` | `TURNO_UBICACION.id_turno` | `TURNO.id_turno` | CASCADE |
| `fk_tubicacion_area` | `TURNO_UBICACION.id_area` | `AREA.id_area` | NO ACTION |
| `fk_tubicacion_zona` | `TURNO_UBICACION.id_zona` | `ZONA_TRABAJO.id_zona` | SET NULL |
| `fk_testado_turno` | `TURNO_ESTADO.id_turno` | `TURNO.id_turno` | CASCADE |
| `fk_testado_estado` | `TURNO_ESTADO.id_estado` | `ESTADO_OPERACIONAL.id_estado` | NO ACTION |
| `fk_reporte_turno` | `REPORTE_TURNO.id_turno` | `TURNO.id_turno` | CASCADE |
| `fk_evidencia_reporte` | `EVIDENCIA.id_reporte` | `REPORTE_TURNO.id_reporte` | CASCADE |

## Mapeo a módulos del Backend

| Tablas | Módulo (`src/modules/`) |
|---|---|
| `USUARIO` | `usuarios` |
| `REFRESH_TOKEN` | `auth` |
| `OPERADOR` | `operadores` |
| `AREA`, `ZONA_TRABAJO`, `AUDITORIA_GEOCERCA` | `geocercas` |
| `MAQUINA`, `MODELO_MAQUINA`, `ASIGNACION_OPERADOR` | `maquinas` |
| `DISPOSITIVO_GPS`, `ASIGNACION_GPS`, `COMANDO_GPS` | `gps` (los virtuales de la app, `tracking`) |
| `BITACORA_JEFE_TURNO` (escritura desde `maquinas` y `gps`) | `historial` |
| `TRACKING_HISTORY` | `tracking` |
| `ALERTA`, `ATENCION_ALERTA` | `alertas` |
| `TURNO`, `TURNO_UBICACION`, `TURNO_ESTADO`, `ESTADO_OPERACIONAL` | `turnos` |
| `REPORTE_TURNO`, `EVIDENCIA` | `evidencias` |
| schema `reportes` | `reportes` (carga del Excel y token de los dashboards) |

## Reglas de negocio sobre los datos

- **Sincronización offline-first** (migración `002`): la app registra todo primero en su SQLite y lo envía después. `id_cliente` es el UUID que genera el teléfono; los endpoints son idempotentes por ese campo (reenviar no duplica). Las fechas (`hora_inicio`, `hora_termino`, `inicio`, `fecha_hora`) son las del momento real del evento, no las de la sincronización.
- Si un inicio sincronizado tarde choca con el estado del servidor (máquina u operador con otro turno abierto, máquina/área/zona dadas de baja), el turno se acepta con `conflicto = TRUE` y el motivo en `conflicto_detalle`, para revisión del jefe de turno.
- Un cierre real que llega después de que el servidor cerró el turno por 13 h lo corrige a `CERRADO` si ocurrió dentro de las 13 h; si ocurrió después, queda `CERRADO_AUTO` conservando `horometro_final`.
- Al cerrar un turno se cierra también su `TURNO_ESTADO` vigente.

- Sesión móvil: `/auth/login` entrega access token (JWT, `JWT_EXPIRES_IN`, por defecto 1 h) y refresh token (`REFRESH_TOKEN_TTL_DAYS`, por defecto 30 días). `/auth/refresh` revoca el token usado y emite uno nuevo; reutilizar un token rotado hace más de 60 s revoca todas las sesiones del usuario. `/auth/logout` revoca el token del dispositivo.
- Sesión web: `/auth/login/web` (Microsoft) y `/auth/login/web/credenciales` entregan el mismo par de tokens; se renueva con `/auth/refresh/web` (misma rotación y reglas, pero solo para roles web: ADMIN, JEFE_TURNO, VISOR, y con el rol vigente del usuario). `/auth/logout` sirve para ambos.

- Un operador y una máquina tienen como máximo un `TURNO` con `hora_termino` NULL (validado en `IniciarTurnoUseCase`).
- Un turno abierto más de 13 h pasa a `CERRADO_AUTO` con `hora_termino` = `hora_inicio` + 13 h y `horometro_final` NULL (`CerrarTurnosExcedidosUseCase` + scheduler cada 5 min).
- Al cerrar un turno (manual o automático) se cierra su `TURNO_UBICACION` vigente.
- `TURNO_UBICACION.id_zona`, si viene, debe pertenecer al `id_area` del mismo registro (validado en la aplicación, no en la BD).
- Una máquina `EN_MANTENIMIENTO`, `EN_RESERVA` o `BAJA` no trabaja: no aparece para iniciar turno (si llega un inicio offline, se acepta como conflicto) y no se puede pasar a esos estados con un turno en curso. `BAJO_OBSERVACION` sí opera. `SIN_OPERADOR` también puede iniciar turno: al iniciarlo, la máquina pasa sola a `ACTIVA` (bitácora `CAMBIAR_ESTADO`, motivo "Inicio de turno"); no se puede pasar a `SIN_OPERADOR` con un turno en curso.
- Para sacar de operación una máquina con turno en curso, el jefe de turno primero cierra ese turno (`POST /turnos/maquina/:id/cierre`, con `horometro_final` y motivo); queda en `cerrado_por` / `motivo_cierre` y la app del operador lo informa. Desde la app se puede hacer sin señal: envía el `id_turno` que vio, la hora en que tomó el horómetro e `id_cliente_cierre`; gana el primer cierre que llega al servidor y, si perdió, responde `TURNO_YA_CERRADO` con quién y a qué hora.
- Reemplazo: la saliente queda `EN_MANTENIMIENTO` o `BAJA` (con `regreso_estimado` opcional), apunta a su respaldo en `id_maquina_respaldo` y guarda en `estado_previo_respaldo` el estado que tenía el respaldo. La devolución (`POST /maquinas/:id/devolucion`) la deja `ACTIVA` con el operador del respaldo, devuelve el respaldo a ese estado y borra el enlace. `regreso_estimado` se borra al volver a un estado operativo.
- Fatiga por jornada: los turnos de un operador separados por menos de 8 h de descanso forman una jornada; al sumar 10 h trabajadas en una jornada de varios turnos se genera la alerta `JORNADA_EXTENDIDA` (calculada desde `TURNO`, no se guarda).

