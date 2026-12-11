-- Dashboard de Operación: marcar el tiempo que agrega el cierre automático en reportes.v_estados_app.
-- Cuando un turno queda CERRADO_AUTO (13 h), el estado que seguía abierto se cierra en hora_termino y se queda con todo
-- el tiempo restante: si era PRODUCTIVO, infla disponibilidad, utilización y rendimiento.
-- 1. horas: 4 decimales en vez de 2 (un estado de segundos ya no queda en 0,00). Se redondea al mostrar, en Metabase.
-- 2. estado_turno (nueva): EN_CURSO, CERRADO o CERRADO_AUTO.
-- 3. hasta_cierre_auto (nueva): TRUE en el tramo que seguía abierto cuando el sistema cerró el turno (también si el
--    operador cerró después de las 13 h: el turno queda CERRADO_AUTO en el límite). No tiene respaldo del operador.
-- Las 12 columnas actuales quedan en el mismo orden y con el mismo nombre; las nuevas, al final. v_horas_app y
-- v_comparacion no cambian.
-- Aplicar en Aiven y en Azure. Después: Metabase > Admin > Databases > Sync database schema now.
-- schema.sql ya la incluye. Es idempotente.

BEGIN;

-- 1. Protección: si otra migración ya cambió la view, se detiene sin tocar nada
DO $$
DECLARE
    actuales TEXT;
BEGIN
    SELECT string_agg(column_name, ',' ORDER BY ordinal_position) INTO actuales
    FROM information_schema.columns
    WHERE table_schema = 'reportes' AND table_name = 'v_estados_app';

    IF actuales IS DISTINCT FROM 'id_turno_estado,id_turno,id_maquina,equipo,categoria,fecha,estado,categoria_estado,es_productivo,inicio,fin,horas'
       AND actuales IS DISTINCT FROM 'id_turno_estado,id_turno,id_maquina,equipo,categoria,fecha,estado,categoria_estado,es_productivo,inicio,fin,horas,estado_turno,hasta_cierre_auto'
    THEN
        RAISE EXCEPTION 'reportes.v_estados_app no tiene las columnas esperadas (%). Revisar antes de aplicar la 031.', actuales;
    END IF;
END $$;

-- 2. View
CREATE OR REPLACE VIEW reportes.v_estados_app AS
SELECT te.id_turno_estado,
       t.id_turno,
       t.id_maquina,
       m.nombre AS equipo,
       m.tipo_maquina AS categoria,
       t.fecha_turno AS fecha,
       regexp_replace(eo.nombre, '^[^/]+/\s*', '')::VARCHAR(100) AS estado, -- sin "Demora / " (020)
       eo.categoria AS categoria_estado,
       eo.es_productivo,
       te.inicio,
       COALESCE(te.fin, t.hora_termino) AS fin,
       ROUND((EXTRACT(EPOCH FROM COALESCE(te.fin, t.hora_termino, CURRENT_TIMESTAMP) - te.inicio) / 3600)::numeric, 4) AS horas,
       t.estado::VARCHAR(20) AS estado_turno,
       COALESCE(t.estado = 'CERRADO_AUTO' AND COALESCE(te.fin, t.hora_termino) >= t.hora_termino, FALSE) AS hasta_cierre_auto
FROM public.turno_estado te
JOIN public.turno t ON t.id_turno = te.id_turno
JOIN public.maquina m ON m.id_maquina = t.id_maquina
JOIN public.estado_operacional eo ON eo.id_estado = te.id_estado;

-- 3. Permiso de lectura para Metabase
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metabase_lector') THEN
        GRANT SELECT ON reportes.v_estados_app TO metabase_lector;
    END IF;
END $$;

COMMIT;

-- Verificación 1: 14 columnas; las 2 últimas, estado_turno y hasta_cierre_auto
SELECT ordinal_position, column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'reportes' AND table_name = 'v_estados_app'
ORDER BY ordinal_position;

-- Verificación 2: metabase_lector con SELECT (vacío si el rol no existe en esta base)
SELECT grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'reportes' AND table_name = 'v_estados_app' AND grantee = 'metabase_lector';

-- Verificación 3: hasta_cierre_auto = true solo en turnos CERRADO_AUTO
SELECT estado_turno, hasta_cierre_auto, COUNT(*) AS registros, ROUND(SUM(horas), 2) AS horas
FROM reportes.v_estados_app
GROUP BY 1, 2
ORDER BY 1, 2;
