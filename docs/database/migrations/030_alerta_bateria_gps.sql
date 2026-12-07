-- Alerta de batería baja de los GPS reales (pestaña Alertas del panel web). Cada vez que un GPS instalado en una máquina
-- reporta 20 % o menos se abre un episodio en ALERTA (tipo BATERIA_BAJA); se cierra (fin) cuando reporta 30 % o más
-- (lo cargaron) o cuando deja esa máquina. Se atiende como las alertas de turno, en ATENCION_ALERTA con id 'B-<id_alerta>'
-- (sin turno: id_turno queda NULL).
-- Aplicar en Aiven y en Azure ANTES de desplegar el Backend que la usa. schema.sql ya la incluye. Es idempotente.

BEGIN;

-- Hasta dónde llegó el episodio (NULL = sigue con batería baja) y la batería que tenía al detectarse
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'alerta' AND column_name = 'fin') THEN
        ALTER TABLE alerta ADD COLUMN fin TIMESTAMPTZ NULL;
        -- Las filas de antes son datos sintéticos del seed (nadie las generó): quedan cerradas para no confundirse con
        -- un episodio abierto. Solo la primera vez, para no cerrar alertas reales si se vuelve a correr
        UPDATE alerta SET fin = fecha WHERE fin IS NULL;
    END IF;
END $$;
ALTER TABLE alerta ADD COLUMN IF NOT EXISTS bateria SMALLINT NULL;

-- Un solo episodio abierto por GPS (también si dos réplicas del Backend lo detectan a la vez)
CREATE UNIQUE INDEX IF NOT EXISTS uq_alerta_bateria_abierta ON alerta (id_gps) WHERE fin IS NULL AND tipo = 'BATERIA_BAJA';
CREATE INDEX IF NOT EXISTS idx_alerta_tipo_fecha ON alerta (tipo, fecha DESC);

-- La atención de una alerta de GPS no tiene turno
ALTER TABLE atencion_alerta ALTER COLUMN id_turno DROP NOT NULL;
ALTER TABLE atencion_alerta DROP CONSTRAINT IF EXISTS ck_atencion_alerta_id;
ALTER TABLE atencion_alerta ADD CONSTRAINT ck_atencion_alerta_id CHECK (id_alerta ~ '^[EJAMB]-[0-9]+$');

COMMIT;

-- Comprobación: deben salir fin y bateria en ALERTA, id_turno nullable (YES) y el CHECK con B
SELECT table_name, column_name, is_nullable
FROM information_schema.columns
WHERE (table_name = 'alerta' AND column_name IN ('fin', 'bateria')) OR (table_name = 'atencion_alerta' AND column_name = 'id_turno');
SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'ck_atencion_alerta_id';
