import { Inject, Injectable } from '@nestjs/common';
import { GPS_REPOSITORY } from '../../domain/repositories/gps.repository.port';
import type { GpsRepositoryPort } from '../../domain/repositories/gps.repository.port';
import { COMANDOS_GPS_REPOSITORY } from '../../domain/repositories/comandos-gps.repository.port';
import type { ComandosGpsRepositoryPort } from '../../domain/repositories/comandos-gps.repository.port';
import { AVISO_COMANDOS } from '../ports/aviso-comandos.port';
import type { AvisoComandosPort } from '../ports/aviso-comandos.port';
import { validarComando } from '../comandos-permitidos';
import { paraPanel } from '../comandos-gps.datos';
import type { ComandoGps } from '../comandos-gps.datos';
import type { AutorGps } from '../gps.datos';
import { gpsError } from '../gps.errors';

const LIMITE_HISTORIAL = 100;

const exigirAdmin = (autor: AutorGps): number => {
  if (autor.rol !== 'ADMIN' || !autor.idUsuario) throw gpsError('COMANDO_SIN_PERMISO');
  return autor.idUsuario;
};

/**
 * Comandos a los GPS desde el panel web (solo ADMIN): el mismo texto que por SMS ('STATUS#', 'MODE,2,60,0,1,0,0,1#').
 * Se guardan PENDIENTE; el adaptador los toma, los manda por la conexión TCP del equipo y avisa la respuesta. Si el
 * equipo está dormido (detenido, sin conexión), el comando espera hasta que vuelva a conectarse, máximo 24 h.
 */
@Injectable()
export class ComandosGpsUseCase {
  constructor(
    @Inject(GPS_REPOSITORY)
    private readonly gpsRepo: GpsRepositoryPort,
    @Inject(COMANDOS_GPS_REPOSITORY)
    private readonly comandosRepo: ComandosGpsRepositoryPort,
    @Inject(AVISO_COMANDOS)
    private readonly aviso: AvisoComandosPort,
  ) {}

  async enviar(autor: AutorGps, idGps: number, dto: { comando?: unknown }): Promise<ComandoGps> {
    const idUsuario = exigirAdmin(autor);
    const validado = validarComando(dto.comando);
    if (!validado.ok) throw gpsError('COMANDO_INVALIDO', validado.error);
    // buscar() no ve los GPS virtuales de la app (no son equipos a los que se les pueda hablar)
    const gps = await this.gpsRepo.buscar(idGps);
    if (!gps) throw gpsError('GPS_NO_ENCONTRADO');

    const idComando = await this.comandosRepo.crear(idGps, validado.texto, idUsuario);
    this.aviso.avisar();
    const comando = await this.comandosRepo.buscar(idComando);
    if (!comando) throw gpsError('COMANDO_NO_ENCONTRADO');
    return paraPanel(comando, new Date());
  }

  // Los últimos 100, el más reciente primero (de un GPS o de todos)
  async historial(autor: AutorGps, idGps?: number): Promise<ComandoGps[]> {
    exigirAdmin(autor);
    const ahora = new Date();
    const comandos = await this.comandosRepo.historial({ idGps, limite: LIMITE_HISTORIAL });
    return comandos.map((c) => paraPanel(c, ahora));
  }
}
