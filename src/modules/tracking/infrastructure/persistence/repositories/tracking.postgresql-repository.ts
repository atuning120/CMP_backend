import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { PosicionDispositivo, PosicionMaquina, PuntoRecorrido } from '../../../domain/entities/posicion-gps';
import type { PeriodoTurno, TrackingRepositoryPort } from '../../../domain/repositories/tracking.repository.port';

interface FilaPosicion {
  id_maquina: number;
  fecha_hora: Date;
  latitud: number;
  longitud: number;
  velocidad: string | null;
  rumbo: string | null;
  bateria: string | null;
  gps_real: boolean;
}

// NUMERIC llega como string desde pg
const numero = (valor: string | null) => (valor === null ? null : Number(valor));

const aPosicion = (f: FilaPosicion): PosicionMaquina => ({
  idMaquina: f.id_maquina,
  fechaHora: f.fecha_hora,
  latitud: f.latitud,
  longitud: f.longitud,
  velocidad: numero(f.velocidad),
  rumbo: numero(f.rumbo),
  bateria: numero(f.bateria),
  gpsReal: f.gps_real,
});

const COLUMNAS_POSICION = `id_maquina, "timestamp" AS fecha_hora, ST_Y(ubicacion) AS latitud, ST_X(ubicacion) AS longitud,
  velocidad, heading AS rumbo, nivel_bateria AS bateria,
  EXISTS (
    SELECT 1 FROM asignacion_gps ar
    JOIN dispositivo_gps gr ON gr.id_gps = ar.id_gps AND gr.modelo IS DISTINCT FROM 'APP_MOVIL'
    WHERE ar.id_gps = tracking_history.id_gps AND ar.id_maquina = tracking_history.id_maquina AND ar.vigente_hasta IS NULL
  ) AS gps_real`;

@Injectable()
export class TrackingPostgresqlRepository implements TrackingRepositoryPort {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Mientras llegan los LL301, la app móvil hace de GPS con un IMEI virtual por máquina ('9' + id_maquina en 14
   * dígitos). Se registra con la primera posición, así sirve para cualquier máquina sin pasos manuales. Un IMEI que no
   * corresponde a una máquina existente se ignora, y un GPS que ya tuvo asignación se respeta aunque esté cerrada.
   */
  private async registrarGpsVirtuales(imeis: string[]): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO dispositivo_gps (imei, modelo, estado)
         SELECT '9' || LPAD(m.id_maquina::text, 14, '0'), 'APP_MOVIL', 'ACTIVO'
         FROM maquina m
         WHERE '9' || LPAD(m.id_maquina::text, 14, '0') = ANY($1::text[])
         ON CONFLICT (imei) DO NOTHING`,
        [imeis],
      );
      // Fecha fija en el pasado: una posición guardada sin señal puede llegar con una fecha anterior al registro
      await manager.query(
        `INSERT INTO asignacion_gps (id_gps, id_maquina, vigente_desde)
         SELECT d.id_gps, m.id_maquina, TIMESTAMPTZ '2026-01-01 00:00:00+00'
         FROM maquina m
         JOIN dispositivo_gps d ON d.imei = '9' || LPAD(m.id_maquina::text, 14, '0')
         WHERE d.imei = ANY($1::text[])
           AND d.modelo = 'APP_MOVIL'
           AND NOT EXISTS (SELECT 1 FROM asignacion_gps a WHERE a.id_gps = d.id_gps)`,
        [imeis],
      );
    });
  }

  async guardar(posiciones: PosicionDispositivo[]): Promise<PosicionMaquina[]> {
    await this.registrarGpsVirtuales([...new Set(posiciones.map((p) => p.imei))]);
    const filas = posiciones.map((p) => ({
      imei: p.imei,
      fecha_hora: p.fechaHora.toISOString(),
      latitud: p.latitud,
      longitud: p.longitud,
      velocidad: p.velocidad,
      rumbo: p.rumbo,
      bateria: p.bateria,
      satelites: p.satelites,
      en_tiempo_real: p.enTiempoReal,
      trama_hex: p.tramaHex,
    }));
    // Cada posición va a la máquina a la que estaba asignado el dispositivo en su fecha (puede llegar atrasada).
    // Las de la app se descartan si en esa fecha la máquina tenía un GPS real: dos fuentes harían saltar el marcador. Si
    // el GPS real pasa a otra máquina, la app vuelve a servir de GPS sin tocar nada.
    // El índice único (id_gps, timestamp) evita duplicar una posición reenviada
    const guardadas: FilaPosicion[] = await this.dataSource.query(
      `WITH entrantes AS (
         SELECT * FROM jsonb_to_recordset($1::jsonb) AS p(
           imei text, fecha_hora timestamptz, latitud float8, longitud float8, velocidad numeric, rumbo numeric,
           bateria numeric, satelites int, en_tiempo_real boolean, trama_hex text)
       ),
       resueltas AS (
         SELECT DISTINCT ON (d.id_gps, e.fecha_hora) e.*, d.id_gps, a.id_maquina
         FROM entrantes e
         JOIN dispositivo_gps d ON d.imei = e.imei
         JOIN asignacion_gps a ON a.id_gps = d.id_gps
          AND a.vigente_desde <= e.fecha_hora
          AND (a.vigente_hasta IS NULL OR a.vigente_hasta > e.fecha_hora)
         WHERE NOT (
           d.modelo IS NOT DISTINCT FROM 'APP_MOVIL'
           AND EXISTS (
             SELECT 1
             FROM asignacion_gps r
             JOIN dispositivo_gps dr ON dr.id_gps = r.id_gps AND dr.modelo IS DISTINCT FROM 'APP_MOVIL'
             WHERE r.id_maquina = a.id_maquina AND r.vigente_desde <= e.fecha_hora
               AND (r.vigente_hasta IS NULL OR r.vigente_hasta > e.fecha_hora)
           )
         )
         ORDER BY d.id_gps, e.fecha_hora, a.vigente_desde DESC
       )
       INSERT INTO tracking_history ("timestamp", id_gps, id_maquina, ubicacion, velocidad, heading, nivel_bateria, payload_crudo)
       SELECT fecha_hora, id_gps, id_maquina, ST_SetSRID(ST_MakePoint(longitud, latitud), 4326), velocidad, rumbo, bateria,
              jsonb_build_object('satelites', satelites, 'enTiempoReal', en_tiempo_real, 'tramaHex', trama_hex)
       FROM resueltas
       ON CONFLICT (id_gps, "timestamp") DO NOTHING
       RETURNING ${COLUMNAS_POSICION}`,
      [JSON.stringify(filas)],
    );
    return guardadas.map(aPosicion);
  }

  async ultimasPorMaquina(desde: Date, desdeGpsReal: Date): Promise<PosicionMaquina[]> {
    // Las de la app móvil (teléfono del operador) son de la máquina en que se guardaron. La de un GPS real es la última
    // del equipo, sea de la máquina que sea, y se muestra en la máquina en que está hoy: al moverlo a otra máquina su
    // marcador pasa a ella de inmediato, y la anterior deja de aparecer en ese punto (el GPS ya no está ahí). Se busca
    // por dispositivo (índice id_gps, timestamp) y su ventana es más larga
    const filas: FilaPosicion[] = await this.dataSource.query(
      `WITH recientes AS (
         SELECT DISTINCT ON (id_maquina) ${COLUMNAS_POSICION}
         FROM tracking_history
         WHERE "timestamp" >= $1 AND ubicacion IS NOT NULL
           AND EXISTS (SELECT 1 FROM dispositivo_gps d WHERE d.id_gps = tracking_history.id_gps AND d.modelo = 'APP_MOVIL')
         ORDER BY id_maquina, "timestamp" DESC
       ),
       reales AS (
         SELECT a.id_maquina, ultima.fecha_hora, ultima.latitud, ultima.longitud, ultima.velocidad, ultima.rumbo,
                ultima.bateria, TRUE AS gps_real
         FROM asignacion_gps a
         JOIN dispositivo_gps d ON d.id_gps = a.id_gps AND d.modelo IS DISTINCT FROM 'APP_MOVIL'
         CROSS JOIN LATERAL (
           SELECT "timestamp" AS fecha_hora, ST_Y(ubicacion) AS latitud, ST_X(ubicacion) AS longitud,
                  velocidad, heading AS rumbo, nivel_bateria AS bateria
           FROM tracking_history
           WHERE tracking_history.id_gps = a.id_gps AND "timestamp" >= $2 AND ubicacion IS NOT NULL
           ORDER BY "timestamp" DESC
           LIMIT 1
         ) ultima
         WHERE a.vigente_hasta IS NULL
       )
       SELECT DISTINCT ON (id_maquina) *
       FROM (SELECT * FROM recientes UNION ALL SELECT * FROM reales) u
       ORDER BY id_maquina, fecha_hora DESC`,
      [desde, desdeGpsReal],
    );
    return filas.map(aPosicion);
  }

  // Usa el índice (id_maquina, timestamp)
  async recorrido(idMaquina: number, desde: Date, hasta: Date, limite: number): Promise<PuntoRecorrido[]> {
    const filas: { fecha_hora: Date; latitud: number; longitud: number; velocidad: string | null }[] = await this.dataSource.query(
      `SELECT "timestamp" AS fecha_hora, ST_Y(ubicacion) AS latitud, ST_X(ubicacion) AS longitud, velocidad
       FROM tracking_history
       WHERE id_maquina = $1 AND "timestamp" >= $2 AND "timestamp" < $3 AND ubicacion IS NOT NULL
       ORDER BY "timestamp"
       LIMIT $4`,
      [idMaquina, desde, hasta, limite],
    );
    return filas.map((f) => ({ fechaHora: f.fecha_hora, latitud: f.latitud, longitud: f.longitud, velocidad: numero(f.velocidad) }));
  }

  async periodoDeTurno(idTurno: number): Promise<PeriodoTurno | null> {
    const [fila]: { id_maquina: number; hora_inicio: Date; hora_termino: Date | null }[] = await this.dataSource.query(
      'SELECT id_maquina, hora_inicio, hora_termino FROM turno WHERE id_turno = $1',
      [idTurno],
    );
    return fila ? { idMaquina: fila.id_maquina, inicio: fila.hora_inicio, fin: fila.hora_termino } : null;
  }
}
