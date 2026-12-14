-- Comandos a los GPS desde el panel web (pestaña Administración → Comandos GPS, solo ADMIN). El administrador escribe el
-- mismo texto que iría por SMS (p. ej. 'STATUS#'); el Backend lo guarda aquí y el adaptador, que lo pide con long-polling
-- (GET /adaptador/comandos/pendientes), lo manda por la conexión TCP del equipo y devuelve la respuesta.
-- Estados: PENDIENTE (en el Backend) → EN_COLA (el adaptador lo tiene, espera al equipo) → ENVIADO → RESPONDIDO, o
-- RECHAZADO (el adaptador no lo aceptó). "Sin respuesta" (enviado hace más de 5 min) y "expirado" (más de 24 h sin
-- enviarse) no se guardan: los calcula el Backend al leer.
-- Aplicar en Aiven y en Azure ANTES de desplegar el Backend que la usa. schema.sql ya la incluye. Es idempotente.

BEGIN;

CREATE TABLE IF NOT EXISTS comando_gps (
    id_comando      SERIAL PRIMARY KEY,
    id_gps          INT NOT NULL,
    texto           VARCHAR(200) NOT NULL, -- 'MODE,2,60,0,1,0,0,1#', ya validado contra la lista de permitidos
    estado          VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE'
                    CHECK (estado IN ('PENDIENTE', 'EN_COLA', 'ENVIADO', 'RESPONDIDO', 'RECHAZADO')),
    respuesta       TEXT NULL, -- lo que contestó el equipo (0x21), o el motivo del rechazo del adaptador
    id_usuario      INT NULL, -- quién lo mandó
    creado          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    entregado       TIMESTAMPTZ NULL, -- lo tomó el adaptador
    enviado         TIMESTAMPTZ NULL, -- salió hacia el equipo
    respondido      TIMESTAMPTZ NULL,
    CONSTRAINT fk_comando_gps_gps FOREIGN KEY (id_gps) REFERENCES dispositivo_gps(id_gps),
    CONSTRAINT fk_comando_gps_usuario FOREIGN KEY (id_usuario) REFERENCES usuario(id_usuario) ON DELETE SET NULL
);

-- Lo que el adaptador todavía no tiene o no ha enviado (lo consulta cada ~25 s)
CREATE INDEX IF NOT EXISTS idx_comando_gps_abiertos ON comando_gps (creado) WHERE estado IN ('PENDIENTE', 'EN_COLA');
-- Historial por equipo
CREATE INDEX IF NOT EXISTS idx_comando_gps_gps ON comando_gps (id_gps, creado DESC);

COMMIT;

-- Comprobación: debe salir la tabla con sus 10 columnas
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name = 'comando_gps'
ORDER BY ordinal_position;
