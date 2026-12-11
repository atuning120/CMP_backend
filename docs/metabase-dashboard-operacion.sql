-- =============================================================================
-- GeoPlanta · Dashboard de Operación (rediseño, v2 11-12-2026)
-- Consultas SQL nativas para Metabase, una por tarjeta, en el orden del dashboard.
--
-- REQUISITO: migración 031_estados_app_cierre_auto.sql aplicada (columnas
-- estado_turno y hasta_cierre_auto en reportes.v_estados_app) y esquema sincronizado
-- en Metabase.
--
-- PERMISOS: todas las consultas leen solo reportes.v_estados_app y reportes.v_horas_app,
-- que metabase_lector puede leer. Ninguna toca public ni las tablas base de reportes.
--
-- FILTROS DEL DASHBOARD (variables de tipo "Filtro de campo" en cada pregunta):
--   {{fecha}}  -> Fecha (rango de fechas). Se mapea a una columna distinta según la view:
--                 · tarjetas de v_estados_app: columna fecha (día en que empezó el turno)
--                 · tarjetas de v_horas_app (1.1, 5.1, 5.2, 5.3, 6.4): columna jornada
--                   (día del EP: un turno que empieza a las 12:00 o después cuenta para el
--                   día siguiente), igual que el dashboard de Comparación
--   {{equipo}} -> columna equipo    (Texto o categoría)
--   {{tipo}}   -> columna categoria (Texto o categoría: Bulldozer, Excavadora...)
-- Por eso, en los bordes del rango, las horas de horómetro (1.1) pueden incluir o dejar
-- fuera un turno de noche que las tarjetas de estados cuentan en otro día.
-- Luego conecta los 3 filtros del dashboard a todas las tarjetas.
--
-- IMPORTANTE: un filtro de campo de Metabase escribe el nombre completo de la columna
-- ("reportes"."v_estados_app"."fecha"). Por eso cada consulta filtra en un CTE `base`
-- que lee la view SIN alias. No le pongas alias a la view dentro de `base`.
-- Para probar una consulta en pgAdmin, borra los trozos [[AND {{...}}]].
--
-- MODELO DE TIEMPO (mismas definiciones en todas las tarjetas):
--   Total registrado = PRODUCTIVO + DEMORA + MANTENCION (sin los tramos hasta el
--                      cierre automático: no tienen respaldo del operador)
--   Disponible       = Total − MANTENCION
--   Disponibilidad física = Disponible / Total
--   Utilización           = PRODUCTIVO / Disponible
--   Rendimiento efectivo  = PRODUCTIVO / Total
--   Falla = cada vez que la máquina ENTRA a "Reparación correctiva" (varias seguidas,
--           aunque crucen turnos, cuentan como una)
--   MTTR  = horas en Reparación correctiva / n° de fallas
--   MTBF  = horas disponibles / n° de fallas
--   Correctiva = Reparación correctiva + Revisión y diagnóstico
--   Preventiva = Mantenimiento programado + Mantenimiento rutinario
--   Demora programada = Relevo y cambio de turno, Colación, Charla de seguridad,
--                       Inspección pre-uso (checklist), Abastecimiento de combustible
--   (Las dos últimas clasificaciones conviene validarlas con mantención de CMP.)
--
-- Porcentajes: las consultas devuelven fracciones (0,87). En la tarjeta usa
-- Formato > Estilo: Porcentaje.
-- =============================================================================


-- #############################################################################
-- SECCIÓN 1 · RESUMEN  (fila de 6 tarjetas "Número", 4 columnas de ancho c/u)
-- #############################################################################

-- 1.1 Horas horómetro  ·  fuente: v_horas_app  ·  visualización: Número
--     Las horas que mide la máquina en turnos cerrados (las que se comparan con el EP).
--     {{fecha}} se mapea a la columna jornada
--     Descripción de la tarjeta: "Horas de horómetro de los turnos cerrados, por jornada
--     del EP. Un turno que empieza a las 12:00 o después cuenta para el día siguiente."
WITH base AS (
    SELECT * FROM reportes.v_horas_app
    WHERE 1 = 1 [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT ROUND(COALESCE(SUM(horas), 0), 1) AS horas_horometro
FROM base;

-- 1.2 Horas efectivas  ·  v_estados_app  ·  Número
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE NOT hasta_cierre_auto [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT ROUND(COALESCE(SUM(horas) FILTER (WHERE categoria_estado = 'PRODUCTIVO'), 0), 1) AS horas_efectivas
FROM base;

-- 1.3 Disponibilidad física  ·  v_estados_app  ·  Número (porcentaje)
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE NOT hasta_cierre_auto [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT (SUM(horas) - COALESCE(SUM(horas) FILTER (WHERE categoria_estado = 'MANTENCION'), 0))
       / NULLIF(SUM(horas), 0) AS disponibilidad_fisica
FROM base;

-- 1.4 Utilización  ·  v_estados_app  ·  Número (porcentaje)
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE NOT hasta_cierre_auto [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT COALESCE(SUM(horas) FILTER (WHERE categoria_estado = 'PRODUCTIVO'), 0)
       / NULLIF(SUM(horas) FILTER (WHERE categoria_estado <> 'MANTENCION'), 0) AS utilizacion
FROM base;

-- 1.5 Rendimiento efectivo  ·  v_estados_app  ·  Número (porcentaje)
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE NOT hasta_cierre_auto [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT COALESCE(SUM(horas) FILTER (WHERE categoria_estado = 'PRODUCTIVO'), 0)
       / NULLIF(SUM(horas), 0) AS rendimiento_efectivo
FROM base;

-- 1.6 Turnos registrados  ·  v_estados_app  ·  Número
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE 1 = 1 [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT COUNT(DISTINCT id_turno) AS turnos
FROM base;


-- #############################################################################
-- SECCIÓN 2 · USO DEL TIEMPO
-- #############################################################################

-- 2.1 KPIs por equipo  ·  v_estados_app  ·  Tabla (16 col.)
--     Formato condicional sugerido: disponibilidad < 0,85 y utilización < 0,75 en rojo
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE NOT hasta_cierre_auto [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
), por_equipo AS (
    SELECT equipo,
           MAX(categoria) AS tipo,
           COUNT(DISTINCT id_turno) AS turnos,
           SUM(horas) AS total,
           COALESCE(SUM(horas) FILTER (WHERE categoria_estado = 'PRODUCTIVO'), 0) AS productivo,
           COALESCE(SUM(horas) FILTER (WHERE categoria_estado = 'DEMORA'), 0)     AS demora,
           COALESCE(SUM(horas) FILTER (WHERE categoria_estado = 'MANTENCION'), 0) AS mantencion
    FROM base
    GROUP BY equipo
)
SELECT equipo AS "Equipo",
       tipo AS "Tipo",
       turnos AS "Turnos",
       ROUND(total, 2)      AS "Horas registradas",
       ROUND(productivo, 2) AS "Efectivas",
       ROUND(demora, 2)     AS "Demora",
       ROUND(mantencion, 2) AS "Mantención",
       (total - mantencion) / NULLIF(total, 0)       AS "Disponibilidad",
       productivo / NULLIF(total - mantencion, 0)    AS "Utilización",
       productivo / NULLIF(total, 0)                 AS "Rendimiento"
FROM por_equipo
ORDER BY "Rendimiento" ASC NULLS LAST; -- los peores primero

-- 2.2 Distribución del tiempo  ·  v_estados_app  ·  Dona (8 col.)
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE NOT hasta_cierre_auto [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT CASE categoria_estado
           WHEN 'PRODUCTIVO' THEN 'Efectivo'
           WHEN 'DEMORA'     THEN 'Demora'
           WHEN 'MANTENCION' THEN 'Mantención'
       END AS categoria,
       ROUND(SUM(horas), 2) AS horas
FROM base
GROUP BY 1
ORDER BY horas DESC;

-- 2.3 Horas por equipo y categoría  ·  v_estados_app  ·  Barras apiladas (12 col.)
--     Configuración: X = equipo, serie = categoria; "Apilar: 100 %" para comparar
--     equipos con distinto uso. Colores fijos: Efectivo verde, Demora amarillo,
--     Mantención rojo (los mismos en todo el dashboard)
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE NOT hasta_cierre_auto [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT equipo,
       CASE categoria_estado
           WHEN 'PRODUCTIVO' THEN 'Efectivo'
           WHEN 'DEMORA'     THEN 'Demora'
           WHEN 'MANTENCION' THEN 'Mantención'
       END AS categoria,
       ROUND(SUM(horas), 2) AS horas
FROM base
GROUP BY 1, 2
ORDER BY 1, 2;

-- 2.4 Evolución diaria  ·  v_estados_app  ·  Barras apiladas (12 col.)
--     X = fecha (agrupar por día; por semana cuando haya más de un mes), serie = categoria.
--     Reemplaza el antiguo gráfico de línea con un solo punto
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE NOT hasta_cierre_auto [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT fecha,
       CASE categoria_estado
           WHEN 'PRODUCTIVO' THEN 'Efectivo'
           WHEN 'DEMORA'     THEN 'Demora'
           WHEN 'MANTENCION' THEN 'Mantención'
       END AS categoria,
       ROUND(SUM(horas), 2) AS horas
FROM base
GROUP BY 1, 2
ORDER BY 1, 2;


-- #############################################################################
-- SECCIÓN 3 · DEMORAS
-- #############################################################################

-- 3.1 Pareto de demoras  ·  v_estados_app  ·  Combo (16 col.)
--     Barras = horas (eje izq.), línea = porcentaje_acumulado (eje der., 0 a 1, formato %)
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE NOT hasta_cierre_auto AND categoria_estado = 'DEMORA'
          [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
), por_motivo AS (
    SELECT estado AS motivo, SUM(horas) AS horas
    FROM base
    GROUP BY estado
)
SELECT motivo,
       ROUND(horas, 2) AS horas,
       SUM(horas) OVER (ORDER BY horas DESC, motivo ROWS UNBOUNDED PRECEDING)
           / NULLIF(SUM(horas) OVER (), 0) AS porcentaje_acumulado
FROM por_motivo
ORDER BY horas DESC, motivo;

-- 3.2 Demoras programadas vs no programadas  ·  v_estados_app  ·  Dona (8 col.)
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE NOT hasta_cierre_auto AND categoria_estado = 'DEMORA'
          [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT CASE WHEN estado IN ('Relevo y cambio de turno', 'Colación', 'Charla de seguridad',
                            'Inspección pre-uso (checklist)', 'Abastecimiento de combustible')
            THEN 'Programada' ELSE 'No programada' END AS tipo_demora,
       ROUND(SUM(horas), 2) AS horas
FROM base
GROUP BY 1;

-- 3.3 Demoras por equipo  ·  v_estados_app  ·  Barras horizontales apiladas (24 col.)
--     Y = equipo, serie = motivo. Muestra qué equipo pierde tiempo y en qué
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE NOT hasta_cierre_auto AND categoria_estado = 'DEMORA'
          [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT equipo, estado AS motivo, ROUND(SUM(horas), 2) AS horas
FROM base
GROUP BY 1, 2
ORDER BY 1, 3 DESC;


-- #############################################################################
-- SECCIÓN 4 · MANTENCIÓN Y CONFIABILIDAD
-- #############################################################################

-- 4.1 Indicadores de confiabilidad  ·  v_estados_app
--     Una sola consulta: crea 4 tarjetas "Número" a partir de ella (duplica la pregunta y
--     elige la columna en Configuración > "Campo a mostrar"), o úsala como tabla de 1 fila.
--     Con 0 fallas, MTTR y MTBF quedan vacíos: es correcto. En la tarjeta, Formato >
--     "Mostrar cuando no hay valor" o un texto "Sin fallas en el período".
--
--     Cómo se cuentan las fallas:
--     · La secuencia de estados se arma por máquina sobre toda su historia (CTE historia,
--       sin filtros). Una "Reparación correctiva" seguida de otra, aunque estén en turnos
--       distintos, es una sola falla.
--     · Una falla cuenta en el período en que empezó: si empezó antes del rango del
--       filtro, sus horas dentro del rango suman al MTTR pero no se cuenta otra vez.
--     · El inicio de una reparación sí cuenta como falla aunque su tramo llegue hasta un
--       cierre automático (el operador la registró); sus horas no suman al MTTR, porque no
--       tienen respaldo.
--
--     Descripción de la tarjeta (Metabase > tarjeta > "Editar descripción"):
--     "Solo considera las reparaciones que el operador registró durante un turno. Si la
--     máquina pasa a En mantenimiento en su ficha y la reparan sin turno abierto, ese
--     tiempo no está en estos datos y el MTTR lo subestima. Falla = cada vez que la
--     máquina entra a Reparación correctiva; varias seguidas, aunque crucen turnos,
--     cuentan como una."
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE 1 = 1 [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
), historia AS (
    SELECT id_turno_estado,
           LAG(estado) OVER (PARTITION BY id_maquina ORDER BY inicio, id_turno_estado) AS estado_anterior
    FROM reportes.v_estados_app
), secuencia AS (
    SELECT base.*, historia.estado_anterior
    FROM base
    JOIN historia ON historia.id_turno_estado = base.id_turno_estado
), totales AS (
    SELECT COUNT(*) FILTER (WHERE estado = 'Reparación correctiva'
                              AND estado_anterior IS DISTINCT FROM 'Reparación correctiva') AS fallas,
           SUM(horas) FILTER (WHERE NOT hasta_cierre_auto AND estado = 'Reparación correctiva') AS horas_reparacion,
           SUM(horas) FILTER (WHERE NOT hasta_cierre_auto AND categoria_estado <> 'MANTENCION') AS horas_disponibles,
           SUM(horas) FILTER (WHERE NOT hasta_cierre_auto AND categoria_estado = 'MANTENCION') AS horas_mantencion,
           SUM(horas) FILTER (WHERE NOT hasta_cierre_auto
                                AND estado IN ('Reparación correctiva', 'Revisión y diagnóstico')) AS horas_correctiva
    FROM secuencia
)
SELECT fallas                                              AS n_fallas,
       ROUND(horas_reparacion / NULLIF(fallas, 0), 2)      AS mttr_horas,
       ROUND(horas_disponibles / NULLIF(fallas, 0), 2)     AS mtbf_horas,
       COALESCE(horas_correctiva, 0) / NULLIF(horas_mantencion, 0) AS pct_correctiva
FROM totales;

-- 4.2 Confiabilidad por equipo  ·  v_estados_app  ·  Tabla (12 col.)
--     Reemplaza "MTTR por equipo" y "MTBF por equipo". Mismas reglas que 4.1 (fallas por
--     máquina sobre toda su historia).
--     Descripción de la tarjeta: la misma nota de 4.1.
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE 1 = 1 [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
), historia AS (
    SELECT id_turno_estado,
           LAG(estado) OVER (PARTITION BY id_maquina ORDER BY inicio, id_turno_estado) AS estado_anterior
    FROM reportes.v_estados_app
), secuencia AS (
    SELECT base.*, historia.estado_anterior
    FROM base
    JOIN historia ON historia.id_turno_estado = base.id_turno_estado
), por_equipo AS (
    SELECT equipo,
           COUNT(*) FILTER (WHERE estado = 'Reparación correctiva'
                              AND estado_anterior IS DISTINCT FROM 'Reparación correctiva') AS fallas,
           COALESCE(SUM(horas) FILTER (WHERE NOT hasta_cierre_auto AND categoria_estado = 'MANTENCION'), 0) AS horas_mantencion,
           SUM(horas) FILTER (WHERE NOT hasta_cierre_auto AND estado = 'Reparación correctiva') AS horas_reparacion,
           SUM(horas) FILTER (WHERE NOT hasta_cierre_auto AND categoria_estado <> 'MANTENCION') AS horas_disponibles
    FROM secuencia
    GROUP BY equipo
)
SELECT equipo                                          AS "Equipo",
       fallas                                          AS "Fallas",
       ROUND(horas_mantencion, 2)                      AS "Horas mantención",
       ROUND(horas_reparacion / NULLIF(fallas, 0), 2)  AS "MTTR (h)",
       ROUND(horas_disponibles / NULLIF(fallas, 0), 2) AS "MTBF (h)"
FROM por_equipo
ORDER BY "Fallas" DESC, "Horas mantención" DESC;

-- 4.3 Preventiva vs correctiva por equipo  ·  v_estados_app  ·  Barras apiladas (12 col.)
--     Reemplaza "Mantención correctiva vs preventiva" (línea) y "Horas por tipo de mantención":
--     serie = tipo_mantencion; al pasar el mouse se ve el detalle
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE NOT hasta_cierre_auto AND categoria_estado = 'MANTENCION'
          [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT equipo,
       CASE WHEN estado IN ('Reparación correctiva', 'Revisión y diagnóstico')
            THEN 'Correctiva' ELSE 'Preventiva' END AS tipo_mantencion,
       estado AS detalle,
       ROUND(SUM(horas), 2) AS horas
FROM base
GROUP BY 1, 2, 3
ORDER BY 1, 2, 3;


-- #############################################################################
-- SECCIÓN 5 · HORÓMETRO Y ÁREAS  (fuente: v_horas_app, turnos cerrados con horómetro;
--   en todas, {{fecha}} se mapea a la columna jornada)
-- #############################################################################

-- 5.1 Horas horómetro por jornada y equipo  ·  v_horas_app  ·  Barras apiladas (12 col.)
--     Se agrupa por jornada (día del EP) para que calce con el dashboard de Comparación.
--     {{fecha}} se mapea a la columna jornada: así el rango del filtro y el eje X son la
--     misma fecha
WITH base AS (
    SELECT * FROM reportes.v_horas_app
    WHERE 1 = 1 [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT jornada, equipo, ROUND(SUM(horas), 2) AS horas
FROM base
GROUP BY 1, 2
ORDER BY 1, 2;

-- 5.2 Horas horómetro por área  ·  v_horas_app  ·  Barras horizontales (12 col.)
--     {{fecha}} se mapea a la columna jornada
WITH base AS (
    SELECT * FROM reportes.v_horas_app
    WHERE 1 = 1 [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT COALESCE(area, 'Sin área') AS area, ROUND(SUM(horas), 2) AS horas
FROM base
GROUP BY 1
ORDER BY horas DESC;

-- 5.3 Detalle de turnos  ·  v_horas_app  ·  Tabla (24 col.)
--     Una fila por turno: v_horas_app trae una fila por turno y área, con los horómetros
--     repetidos. Aquí se suman las horas, los horómetros se toman una vez (son los mismos
--     en todas las filas del turno) y las áreas se listan juntas.
--     {{fecha}} se mapea a la columna jornada. Jornadas de la más reciente a la más
--     antigua; dentro de cada una, el turno de noche (fecha anterior) va antes que el de
--     día, igual que en el EP
WITH base AS (
    SELECT * FROM reportes.v_horas_app
    WHERE 1 = 1 [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT MAX(jornada)                AS "Jornada EP",
       id_turno                    AS "Turno",
       MAX(fecha)                  AS "Fecha inicio",
       MAX(hora_inicio)            AS "Hora inicio",
       MAX(equipo)                 AS "Equipo",
       MAX(categoria)              AS "Tipo",
       STRING_AGG(COALESCE(area, 'Sin área'), ', ' ORDER BY horas DESC) AS "Áreas",
       MAX(horometro_inicial)      AS "Horómetro inicial",
       MAX(horometro_final)        AS "Horómetro final",
       SUM(horas)                  AS "Horas",
       CASE WHEN BOOL_OR(conflicto) THEN 'Sí' ELSE '' END AS "Conflicto"
FROM base
GROUP BY id_turno
ORDER BY "Jornada EP" DESC, "Fecha inicio" ASC, "Hora inicio" ASC, "Equipo";


-- #############################################################################
-- SECCIÓN 6 · CALIDAD DEL REGISTRO  (piloto: qué tan confiables son los datos)
--   Aquí NO se excluye hasta_cierre_auto: justamente se mide.
-- #############################################################################

-- 6.1 Horas hasta el cierre automático  ·  v_estados_app  ·  Número (porcentaje)  (6 col.)
--     Parte del tiempo registrado que corresponde al último tramo de un turno con cierre
--     automático (13 h): el estado que seguía abierto se extendió hasta el límite.
--     Incluye los turnos que el operador cerró después de las 13 h (también quedan
--     CERRADO_AUTO): ahí el tramo puede ser real, pero no hay cómo comprobarlo.
--     Título: "Horas hasta el cierre automático"
--     Descripción de la tarjeta: "Porcentaje de las horas que corresponde al último estado
--     de turnos cerrados a las 13 h, sea por el sistema o porque el operador cerró tarde.
--     Esas horas no se usan en los KPIs."
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE 1 = 1 [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT COALESCE(SUM(horas) FILTER (WHERE hasta_cierre_auto), 0) / NULLIF(SUM(horas), 0) AS pct_horas_hasta_cierre_auto
FROM base;

-- 6.2 Turnos con cierre automático (13 h)  ·  v_estados_app  ·  Número (6 col.)
--     Cuenta los turnos CERRADO_AUTO: los que cerró el sistema por olvido y los que el
--     operador cerró después de las 13 h. Los datos de Metabase no permiten separarlos.
--     Título: "Turnos con cierre automático (13 h)"
--     Descripción de la tarjeta: "Turnos que llegaron al límite de 13 h: el operador no
--     los cerró o los cerró tarde."
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE 1 = 1 [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT COUNT(DISTINCT id_turno) FILTER (WHERE estado_turno = 'CERRADO_AUTO') AS turnos_cierre_automatico
FROM base;

-- 6.3 Registros de menos de 1 minuto  ·  v_estados_app  ·  Número (porcentaje) (6 col.)
--     Muchos cambios de estado de segundos = pruebas o toques por error en la app
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE 1 = 1 [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT COUNT(*) FILTER (WHERE fin IS NOT NULL AND fin - inicio < INTERVAL '1 minute')::numeric
       / NULLIF(COUNT(*), 0) AS pct_registros_menos_1_min
FROM base;

-- 6.4 Turnos con conflicto  ·  v_horas_app  ·  Número (6 col.)
--     {{fecha}} se mapea a la columna jornada
WITH base AS (
    SELECT * FROM reportes.v_horas_app
    WHERE 1 = 1 [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
)
SELECT COUNT(DISTINCT id_turno) FILTER (WHERE conflicto) AS turnos_en_conflicto
FROM base;

-- 6.5 Revisión por turno  ·  v_estados_app + v_horas_app  ·  Tabla (24 col.)
--     Compara lo que el operador registró con lo que midió el horómetro.
--     "Cobertura" cerca de 100 % = el registro de estados explica las horas de la máquina.
--     Filtros: mapear las variables a v_estados_app ({{fecha}} -> fecha). El horómetro se
--     une por turno, sin filtro propio.
--     "Cierre automático (13 h)": el sistema lo cerró o el operador lo cerró después de
--     las 13 h. En ambos casos "Horas sin respaldo" es el último tramo
WITH base AS (
    SELECT * FROM reportes.v_estados_app
    WHERE 1 = 1 [[AND {{fecha}}]] [[AND {{equipo}}]] [[AND {{tipo}}]]
), estados AS (
    SELECT id_turno,
           MAX(equipo) AS equipo,
           MAX(fecha) AS fecha,
           MAX(estado_turno) AS estado_turno,
           COUNT(*) AS cambios_estado,
           COUNT(*) FILTER (WHERE fin IS NOT NULL AND fin - inicio < INTERVAL '1 minute') AS cambios_menos_1_min,
           SUM(horas) AS horas_registradas,
           COALESCE(SUM(horas) FILTER (WHERE hasta_cierre_auto), 0) AS horas_sin_respaldo
    FROM base
    GROUP BY id_turno
), horometro AS (
    SELECT id_turno, SUM(horas) AS horas_horometro, BOOL_OR(conflicto) AS conflicto
    FROM reportes.v_horas_app
    GROUP BY id_turno
)
SELECT e.id_turno AS "Turno",
       e.fecha AS "Fecha",
       e.equipo AS "Equipo",
       CASE e.estado_turno WHEN 'CERRADO_AUTO' THEN 'Cierre automático (13 h)'
                           WHEN 'CERRADO' THEN 'Cerrado'
                           ELSE 'En curso' END AS "Cierre",
       e.cambios_estado AS "Cambios de estado",
       e.cambios_menos_1_min AS "Cambios < 1 min",
       ROUND(e.horas_registradas, 2) AS "Horas registradas",
       ROUND(e.horas_sin_respaldo, 2) AS "Horas sin respaldo",
       ROUND(h.horas_horometro, 2) AS "Horas horómetro",
       (e.horas_registradas - e.horas_sin_respaldo) / NULLIF(h.horas_horometro, 0) AS "Cobertura",
       CASE WHEN h.id_turno IS NULL AND e.estado_turno <> 'EN_CURSO' THEN 'Falta horómetro final'
            WHEN h.conflicto THEN 'Conflicto' ELSE '' END AS "Observación"
FROM estados e
LEFT JOIN horometro h ON h.id_turno = e.id_turno
ORDER BY e.fecha DESC, e.id_turno DESC;
