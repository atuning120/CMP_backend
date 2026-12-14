import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ApiKeyAdaptadorGuard } from '../../../../tracking/infrastructure/guards/api-key-adaptador.guard';
import { ComandosAdaptadorUseCase } from '../../../application/use-cases/comandos-adaptador.use-case';
import { ResultadoComandoGpsRequestDto } from '../dtos/gps.request.dto';

// Lo llama el adaptador (no un usuario), con la misma X-Api-Key que usa para las posiciones
@Controller('adaptador/comandos')
@UseGuards(ApiKeyAdaptadorGuard)
export class AdaptadorComandosController {
  constructor(private readonly comandosUseCase: ComandosAdaptadorUseCase) {}

  /*
   * Long-polling: ?esperar=25 retiene la consulta hasta 25 s mientras no haya comandos. ?reinicio=true en la primera
   * consulta del adaptador (devuelve también los que tenía en su cola y perdió al reiniciarse).
   * -> [{ idComando, imei, texto }]
   */
  @Get('pendientes')
  async pendientes(
    @Query('esperar') esperar: string | undefined,
    @Query('reinicio') reinicio: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    // 'close' llega al terminar la respuesta o si el adaptador cortó la conexión antes
    const corte = new AbortController();
    res.once('close', () => corte.abort());
    return this.comandosUseCase.pendientes(Number(esperar ?? 0), reinicio === 'true' || reinicio === '1', corte.signal);
  }

  // { estado: 'ENVIADO' | 'RESPONDIDO' | 'RECHAZADO', respuesta?, fecha? (ISO) }
  @Post(':idComando/resultado')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resultado(@Param('idComando', ParseIntPipe) idComando: number, @Body() body: ResultadoComandoGpsRequestDto) {
    await this.comandosUseCase.registrar(idComando, body ?? {});
  }
}
