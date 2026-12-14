import type { DataSource } from 'typeorm';
import type { ResultadoAdaptador } from '../../../domain/repositories/comandos-gps.repository.port';
import { ComandosGpsPostgresqlRepository } from './comandos-gps.postgresql-repository';

// PostgreSQL rechaza una consulta que recibe más (o menos) parámetros de los que usa: cada $n tiene que tener el suyo
const usados = (sql: string) => [...new Set([...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);

describe('ComandosGpsPostgresqlRepository: parámetros de cada consulta', () => {
  const fecha = new Date('2026-12-14T20:10:19.023Z');

  it.each<ResultadoAdaptador>([
    { estado: 'ENVIADO', fecha },
    { estado: 'RESPONDIDO', fecha, respuesta: 'IMEI:864032050684453;' },
    { estado: 'RECHAZADO', fecha, respuesta: 'SERVER no está permitido' },
  ])('registrarResultado $estado manda exactamente los parámetros que usa', async (resultado) => {
    const query = jest.fn(async (_sql: string, _parametros: unknown[]) => [{ existe: true }]);
    const repo = new ComandosGpsPostgresqlRepository({ query } as unknown as DataSource);

    expect(await repo.registrarResultado(1, resultado)).toBe(true);

    const [sql, parametros] = query.mock.calls[0];
    expect(usados(sql)).toEqual(parametros.map((_, i) => i + 1));
  });

  it('tomarPendientes y crear también', async () => {
    const query = jest.fn(async (_sql: string, _parametros: unknown[]) => [{ id_comando: 1 }]);
    const repo = new ComandosGpsPostgresqlRepository({ query } as unknown as DataSource);
    await repo.crear(1, 'STATUS#', 1);
    await repo.tomarPendientes(fecha, true);
    await repo.historial({ idGps: 1, limite: 100 });
    for (const [sql, parametros] of query.mock.calls) {
      expect(usados(sql)).toEqual(parametros.map((_, i) => i + 1));
    }
  });
});
