import type { DispositivoGps, GpsRepositoryPort } from '../../domain/repositories/gps.repository.port';
import type { ComandoGpsGuardado, ComandosGpsRepositoryPort } from '../../domain/repositories/comandos-gps.repository.port';
import type { AvisoComandosPort } from '../ports/aviso-comandos.port';
import { AvisoComandosEnMemoria } from '../../infrastructure/aviso-comandos.memoria';
import { validarComando } from '../comandos-permitidos';
import { estadoVisible } from '../comandos-gps.datos';
import { ComandosGpsUseCase } from './comandos-gps.use-case';
import { ComandosAdaptadorUseCase } from './comandos-adaptador.use-case';

const ADMIN = { rol: 'ADMIN', idUsuario: 1 };
const GPS: DispositivoGps = {
  idGps: 1,
  imei: '864032050668829',
  modelo: 'Jimi LL301',
  numeroSim: null,
  activo: true,
  maquina: { idMaquina: 3, nombre: 'BULL-2107' },
  asignadoDesde: null,
  ultimaPosicion: null,
};
const guardado = (extra: Partial<ComandoGpsGuardado> = {}): ComandoGpsGuardado => ({
  idComando: 7,
  gps: { idGps: 1, imei: GPS.imei, maquina: 'BULL-2107' },
  texto: 'STATUS#',
  estado: 'PENDIENTE',
  respuesta: null,
  usuario: 'Administrador 1',
  creado: new Date(),
  enviado: null,
  respondido: null,
  ...extra,
});

const crear = () => {
  const gpsRepo = { buscar: jest.fn(async (id: number) => (id === 1 ? GPS : null)) };
  const comandosRepo = {
    crear: jest.fn(async () => 7),
    buscar: jest.fn(async () => guardado()),
    historial: jest.fn(async () => [guardado()]),
    tomarPendientes: jest.fn(async () => [] as { idComando: number; imei: string; texto: string }[]),
    registrarResultado: jest.fn(async () => true),
  };
  const aviso = { avisar: jest.fn(), esperar: jest.fn(async () => {}) };
  return {
    gpsRepo,
    comandosRepo,
    aviso,
    panel: new ComandosGpsUseCase(
      gpsRepo as unknown as GpsRepositoryPort,
      comandosRepo as unknown as ComandosGpsRepositoryPort,
      aviso as AvisoComandosPort,
    ),
    adaptador: new ComandosAdaptadorUseCase(comandosRepo as unknown as ComandosGpsRepositoryPort, aviso as AvisoComandosPort),
  };
};

const codigo = async (promesa: Promise<unknown>) => {
  try {
    await promesa;
  } catch (error) {
    return ((error as { getResponse(): unknown }).getResponse() as { code: string }).code;
  }
  return null;
};

describe('validarComando', () => {
  it.each([
    ['status#', 'STATUS#'],
    [' MODE, 2,60,0,1,0,0,1# ', 'MODE,2,60,0,1,0,0,1#'],
    ['MODE#', 'MODE#'],
    ['GPSDUP,ON#', 'GPSDUP,ON#'],
  ])('acepta %p como %p', (entrada, texto) => {
    expect(validarComando(entrada)).toEqual({ ok: true, texto });
  });

  it.each(['SERVER,1,1.2.3.4,5023,0#', 'APN,internet#', 'FACTORY#', 'GMT,W,0#', 'STATUS', 'STATUS,1#', '', 42])(
    'rechaza %p',
    (entrada) => {
      expect(validarComando(entrada).ok).toBe(false);
    },
  );
});

describe('ComandosGpsUseCase', () => {
  it('guarda el comando normalizado, despierta al adaptador y lo devuelve', async () => {
    const { panel, comandosRepo, aviso } = crear();
    const comando = await panel.enviar(ADMIN, 1, { comando: 'status#' });
    expect(comandosRepo.crear).toHaveBeenCalledWith(1, 'STATUS#', 1);
    expect(aviso.avisar).toHaveBeenCalled();
    expect(comando.estado).toBe('PENDIENTE');
  });

  it('solo el administrador manda comandos y ve el historial', async () => {
    const { panel, comandosRepo } = crear();
    expect(await codigo(panel.enviar({ rol: 'JEFE_TURNO', idUsuario: 2 }, 1, { comando: 'STATUS#' }))).toBe('COMANDO_SIN_PERMISO');
    expect(await codigo(panel.historial({ rol: 'VISOR', idUsuario: 3 }))).toBe('COMANDO_SIN_PERMISO');
    expect(comandosRepo.crear).not.toHaveBeenCalled();
  });

  it('rechaza un comando fuera de la lista o un GPS que no existe', async () => {
    const { panel, comandosRepo } = crear();
    expect(await codigo(panel.enviar(ADMIN, 1, { comando: 'SERVER,1,1.2.3.4,5023,0#' }))).toBe('COMANDO_INVALIDO');
    expect(await codigo(panel.enviar(ADMIN, 99, { comando: 'STATUS#' }))).toBe('GPS_NO_ENCONTRADO');
    expect(comandosRepo.crear).not.toHaveBeenCalled();
  });

  it('el historial pide los últimos 100 del GPS', async () => {
    const { panel, comandosRepo } = crear();
    await panel.historial(ADMIN, 1);
    expect(comandosRepo.historial).toHaveBeenCalledWith({ idGps: 1, limite: 100 });
  });
});

describe('estadoVisible', () => {
  const ahora = new Date('2026-12-14T12:00:00Z');
  const hace = (min: number) => new Date(ahora.getTime() - min * 60_000);

  it('enviado hace más de 5 min sin respuesta', () => {
    expect(estadoVisible(guardado({ estado: 'ENVIADO', enviado: hace(6) }), ahora)).toBe('SIN_RESPUESTA');
    expect(estadoVisible(guardado({ estado: 'ENVIADO', enviado: hace(4) }), ahora)).toBe('ENVIADO');
  });

  it('en cola más de 24 h: expirado', () => {
    expect(estadoVisible(guardado({ estado: 'EN_COLA', creado: hace(24 * 60 + 1) }), ahora)).toBe('EXPIRADO');
    expect(estadoVisible(guardado({ estado: 'RESPONDIDO', creado: hace(48 * 60) }), ahora)).toBe('RESPONDIDO');
  });
});

describe('ComandosAdaptadorUseCase', () => {
  it('devuelve al tiro lo que haya, sin esperar', async () => {
    const { adaptador, comandosRepo, aviso } = crear();
    comandosRepo.tomarPendientes.mockResolvedValueOnce([{ idComando: 7, imei: GPS.imei, texto: 'STATUS#' }]);
    expect(await adaptador.pendientes(25, true)).toHaveLength(1);
    expect(comandosRepo.tomarPendientes).toHaveBeenCalledWith(expect.any(Date), true);
    expect(aviso.esperar).not.toHaveBeenCalled();
  });

  it('sin comandos espera un aviso (máximo 50 s) y vuelve a mirar', async () => {
    const { adaptador, comandosRepo, aviso } = crear();
    comandosRepo.tomarPendientes.mockResolvedValueOnce([]).mockResolvedValueOnce([{ idComando: 8, imei: GPS.imei, texto: 'PARAM#' }]);
    expect(await adaptador.pendientes(600, false)).toEqual([{ idComando: 8, imei: GPS.imei, texto: 'PARAM#' }]);
    expect(aviso.esperar).toHaveBeenCalledWith(50_000, undefined);
    expect(comandosRepo.tomarPendientes).toHaveBeenCalledTimes(2);
  });

  it('si el adaptador cortó mientras esperaba, no toma nada', async () => {
    const { adaptador, comandosRepo } = crear();
    const corte = new AbortController();
    corte.abort();
    expect(await adaptador.pendientes(25, false, corte.signal)).toEqual([]);
    expect(comandosRepo.tomarPendientes).toHaveBeenCalledTimes(1);
  });

  it('registra la respuesta con la fecha del adaptador', async () => {
    const { adaptador, comandosRepo } = crear();
    await adaptador.registrar(7, { estado: 'RESPONDIDO', respuesta: 'OK', fecha: '2026-12-14T12:00:00.000Z' });
    expect(comandosRepo.registrarResultado).toHaveBeenCalledWith(7, {
      estado: 'RESPONDIDO',
      respuesta: 'OK',
      fecha: new Date('2026-12-14T12:00:00.000Z'),
    });
  });

  it('una fecha en el futuro o inválida se reemplaza por la actual', async () => {
    const { adaptador, comandosRepo } = crear();
    const antes = Date.now();
    await adaptador.registrar(7, { estado: 'ENVIADO', fecha: '2999-01-01T00:00:00Z' });
    const [, { fecha }] = comandosRepo.registrarResultado.mock.calls[0] as unknown as [number, { fecha: Date }];
    expect(fecha.getTime()).toBeGreaterThanOrEqual(antes);
    expect(fecha.getTime()).toBeLessThan(antes + 5_000);
  });

  it('estado inválido o comando que no existe', async () => {
    const { adaptador, comandosRepo } = crear();
    expect(await codigo(adaptador.registrar(7, { estado: 'LISTO' }))).toBe('DATOS_INVALIDOS');
    comandosRepo.registrarResultado.mockResolvedValueOnce(false);
    expect(await codigo(adaptador.registrar(99, { estado: 'ENVIADO' }))).toBe('COMANDO_NO_ENCONTRADO');
  });
});

describe('AvisoComandosEnMemoria', () => {
  afterEach(() => jest.useRealTimers());

  it('un aviso despierta a quien espera; si no, el plazo', async () => {
    jest.useFakeTimers();
    const aviso = new AvisoComandosEnMemoria();
    let despierto = false;
    void aviso.esperar(25_000).then(() => (despierto = true));
    aviso.avisar();
    await Promise.resolve();
    expect(despierto).toBe(true);

    let porPlazo = false;
    void aviso.esperar(1_000).then(() => (porPlazo = true));
    await jest.advanceTimersByTimeAsync(1_000);
    expect(porPlazo).toBe(true);
  });

  it('abortar la espera la termina', async () => {
    const aviso = new AvisoComandosEnMemoria();
    const corte = new AbortController();
    const espera = aviso.esperar(60_000, corte.signal);
    corte.abort();
    await expect(espera).resolves.toBeUndefined();
  });
});
