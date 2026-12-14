import { Inject, Injectable } from '@nestjs/common';
import { COMANDOS_GPS_REPOSITORY } from '../../domain/repositories/comandos-gps.repository.port';
import type {
  ComandoParaAdaptador,
  ComandosGpsRepositoryPort,
  ResultadoAdaptador,
} from '../../domain/repositories/comandos-gps.repository.port';
import { AVISO_COMANDOS } from '../ports/aviso-comandos.port';
import type { AvisoComandosPort } from '../ports/aviso-comandos.port';
import { EXPIRA_MS } from '../comandos-gps.datos';
import { gpsError } from '../gps.errors';

// Lo más que se retiene la consulta del adaptador (el ingress de Azure corta a los 240 s)
export const ESPERA_MAXIMA_S = 50;
const LARGO_MAXIMO_RESPUESTA = 1000;
// Una fecha del adaptador más adelante que esto (reloj de la VM corrido) se reemplaza por la del Backend
const TOLERANCIA_FUTURO_MS = 60 * 1000;

export interface ResultadoAdaptadorDto {
  estado?: unknown;
  respuesta?: unknown;
  fecha?: unknown;
}

/**
 * Lado del adaptador de los comandos a los GPS (X-Api-Key): toma los pendientes con long-polling (la consulta espera
 * hasta que haya uno o se cumpla el plazo, así un comando sale al tiro sin consultar cada pocos segundos) y recibe lo
 * que pasó con cada uno.
 */
@Injectable()
export class ComandosAdaptadorUseCase {
  constructor(
    @Inject(COMANDOS_GPS_REPOSITORY)
    private readonly comandosRepo: ComandosGpsRepositoryPort,
    @Inject(AVISO_COMANDOS)
    private readonly aviso: AvisoComandosPort,
  ) {}

  /*
   * reinicio: el adaptador acaba de partir y perdió su cola en memoria, así que también se le devuelven los EN_COLA (los
   * que tenía y no alcanzó a enviar). signal: el adaptador cortó la consulta; no se toma nada que no vaya a recibir.
   */
  async pendientes(esperarSegundos: number, reinicio: boolean, signal?: AbortSignal): Promise<ComandoParaAdaptador[]> {
    const desde = () => new Date(Date.now() - EXPIRA_MS);
    const tomados = await this.comandosRepo.tomarPendientes(desde(), reinicio);
    const espera = Math.min(Math.max(Number.isFinite(esperarSegundos) ? esperarSegundos : 0, 0), ESPERA_MAXIMA_S) * 1000;
    if (tomados.length > 0 || espera === 0) return tomados;
    await this.aviso.esperar(espera, signal);
    if (signal?.aborted) return [];
    return this.comandosRepo.tomarPendientes(desde(), false);
  }

  async registrar(idComando: number, dto: ResultadoAdaptadorDto): Promise<void> {
    const resultado = this.leerResultado(dto);
    if (!(await this.comandosRepo.registrarResultado(idComando, resultado))) throw gpsError('COMANDO_NO_ENCONTRADO');
  }

  private leerResultado(dto: ResultadoAdaptadorDto): ResultadoAdaptador {
    const ahora = Date.now();
    const leida = typeof dto.fecha === 'string' ? Date.parse(dto.fecha) : NaN;
    // Se usa la del adaptador (un reintento puede llegar tarde) salvo que no sirva
    const fecha = new Date(Number.isNaN(leida) || leida > ahora + TOLERANCIA_FUTURO_MS ? ahora : leida);
    const respuesta = typeof dto.respuesta === 'string' ? dto.respuesta.slice(0, LARGO_MAXIMO_RESPUESTA) : '';
    switch (dto.estado) {
      case 'ENVIADO':
        return { estado: 'ENVIADO', fecha };
      case 'RESPONDIDO':
        return { estado: 'RESPONDIDO', fecha, respuesta };
      case 'RECHAZADO':
        return { estado: 'RECHAZADO', fecha, respuesta };
      default:
        throw gpsError('DATOS_INVALIDOS', 'estado debe ser ENVIADO, RESPONDIDO o RECHAZADO');
    }
  }
}
