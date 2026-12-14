import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type {
  ComandoGpsGuardado,
  ComandoParaAdaptador,
  ComandosGpsRepositoryPort,
  EstadoGuardadoComando,
  ResultadoAdaptador,
} from '../../../domain/repositories/comandos-gps.repository.port';

interface FilaComando {
  id_comando: number;
  id_gps: number;
  imei: string;
  maquina: string | null;
  texto: string;
  estado: EstadoGuardadoComando;
  respuesta: string | null;
  usuario: string | null;
  creado: Date;
  enviado: Date | null;
  respondido: Date | null;
}

@Injectable()
export class ComandosGpsPostgresqlRepository implements ComandosGpsRepositoryPort {
  constructor(private readonly dataSource: DataSource) {}

  async crear(idGps: number, texto: string, idUsuario: number): Promise<number> {
    const [fila]: { id_comando: number }[] = await this.dataSource.query(
      `INSERT INTO comando_gps (id_gps, texto, id_usuario) VALUES ($1, $2, $3) RETURNING id_comando`,
      [idGps, texto, idUsuario],
    );
    return fila.id_comando;
  }

  async buscar(idComando: number): Promise<ComandoGpsGuardado | null> {
    const [comando] = await this.consultar({ idComando, limite: 1 });
    return comando ?? null;
  }

  async historial(filtro: { idGps?: number; limite: number }): Promise<ComandoGpsGuardado[]> {
    return this.consultar(filtro);
  }

  // La máquina es la que tiene el GPS hoy (no necesariamente la de cuando se mandó el comando)
  private async consultar(filtro: { idComando?: number; idGps?: number; limite: number }): Promise<ComandoGpsGuardado[]> {
    const filas: FilaComando[] = await this.dataSource.query(
      `SELECT c.id_comando, c.id_gps, d.imei, m.nombre AS maquina, c.texto, c.estado, c.respuesta,
              u.nombre AS usuario, c.creado, c.enviado, c.respondido
       FROM comando_gps c
       JOIN dispositivo_gps d ON d.id_gps = c.id_gps
       LEFT JOIN asignacion_gps a ON a.id_gps = c.id_gps AND a.vigente_hasta IS NULL
       LEFT JOIN maquina m ON m.id_maquina = a.id_maquina
       LEFT JOIN usuario u ON u.id_usuario = c.id_usuario
       WHERE ($1::int IS NULL OR c.id_comando = $1)
         AND ($2::int IS NULL OR c.id_gps = $2)
       ORDER BY c.creado DESC, c.id_comando DESC
       LIMIT $3`,
      [filtro.idComando ?? null, filtro.idGps ?? null, filtro.limite],
    );
    return filas.map((f) => ({
      idComando: f.id_comando,
      gps: { idGps: f.id_gps, imei: f.imei, maquina: f.maquina },
      texto: f.texto,
      estado: f.estado,
      respuesta: f.respuesta,
      usuario: f.usuario,
      creado: f.creado,
      enviado: f.enviado,
      respondido: f.respondido,
    }));
  }

  // UPDATE … RETURNING dentro de un WITH para recibir filas (TypeORM entrega un UPDATE suelto como [filas, cantidad]).
  // Con dos llamadas a la vez, la segunda espera el bloqueo de la fila y al volver a evaluar ya no la ve PENDIENTE
  async tomarPendientes(desde: Date, incluirEnCola: boolean): Promise<ComandoParaAdaptador[]> {
    const filas: { id_comando: number; imei: string; texto: string }[] = await this.dataSource.query(
      `WITH tomados AS (
         UPDATE comando_gps c SET estado = 'EN_COLA', entregado = CURRENT_TIMESTAMP
         FROM dispositivo_gps d
         WHERE d.id_gps = c.id_gps AND c.creado >= $1
           AND (c.estado = 'PENDIENTE' OR ($2::boolean AND c.estado = 'EN_COLA'))
         RETURNING c.id_comando, d.imei, c.texto, c.creado
       )
       SELECT id_comando, imei, texto FROM tomados ORDER BY creado, id_comando`,
      [desde, incluirEnCola],
    );
    return filas.map((f) => ({ idComando: f.id_comando, imei: f.imei, texto: f.texto }));
  }

  /*
   * Solo avanza: ENVIADO desde PENDIENTE/EN_COLA; RESPONDIDO desde cualquiera no final (si el aviso de "enviado" se
   * perdió, la respuesta igual vale); RECHAZADO solo si no había salido. Un aviso repetido (reintento) no hace nada.
   * El UPDATE del WITH corre aunque el SELECT no lo lea.
   * Cada caso manda exactamente los parámetros que usa: PostgreSQL rechaza uno de más ("bind message supplies 3
   * parameters, but prepared statement requires 2").
   */
  async registrarResultado(idComando: number, resultado: ResultadoAdaptador): Promise<boolean> {
    const [cambio, parametros] = this.cambioDeResultado(idComando, resultado);
    const [fila]: { existe: boolean }[] = await this.dataSource.query(
      `WITH cambio AS (UPDATE comando_gps ${cambio} RETURNING 1)
       SELECT EXISTS (SELECT 1 FROM comando_gps WHERE id_comando = $1) AS existe`,
      parametros,
    );
    return fila?.existe === true;
  }

  private cambioDeResultado(idComando: number, resultado: ResultadoAdaptador): [string, unknown[]] {
    switch (resultado.estado) {
      case 'ENVIADO':
        return [
          `SET estado = 'ENVIADO', enviado = $2 WHERE id_comando = $1 AND estado IN ('PENDIENTE', 'EN_COLA')`,
          [idComando, resultado.fecha],
        ];
      case 'RESPONDIDO':
        return [
          `SET estado = 'RESPONDIDO', respondido = $2, enviado = COALESCE(enviado, $2), respuesta = $3
           WHERE id_comando = $1 AND estado NOT IN ('RESPONDIDO', 'RECHAZADO')`,
          [idComando, resultado.fecha, resultado.respuesta],
        ];
      case 'RECHAZADO':
        return [
          `SET estado = 'RECHAZADO', respuesta = $2 WHERE id_comando = $1 AND estado IN ('PENDIENTE', 'EN_COLA')`,
          [idComando, resultado.respuesta],
        ];
    }
  }
}
