import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../../auth/infrastructure/guards/jwt-auth.guard';
import { RolesGuard } from '../../../../auth/infrastructure/guards/roles.guard';
import { Roles } from '../../../../auth/interface/http/decorators/roles.decorator';
import { CurrentUser } from '../../../../auth/interface/http/decorators/current-user.decorator';
import { ComandosGpsUseCase } from '../../../application/use-cases/comandos-gps.use-case';
import { gpsError } from '../../../application/gps.errors';
import { EnviarComandoGpsRequestDto } from '../dtos/gps.request.dto';

type Usuario = { rol: string; idUsuario: number };

// Comandos a los GPS desde el panel web (Administración → Comandos GPS): solo el administrador
@Controller('gps')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class GpsComandosController {
  constructor(private readonly comandosUseCase: ComandosGpsUseCase) {}

  // ?idGps=… para los de un equipo; sin él, los últimos de todos
  @Get('comandos')
  async historial(@Query('idGps') idGps: string | undefined, @CurrentUser() user: Usuario) {
    if (idGps === undefined || idGps === '') return this.comandosUseCase.historial(user ?? {});
    const id = Number(idGps);
    if (!Number.isInteger(id) || id <= 0) throw gpsError('DATOS_INVALIDOS', 'idGps no es válido');
    return this.comandosUseCase.historial(user ?? {}, id);
  }

  @Post(':idGps/comandos')
  @HttpCode(HttpStatus.CREATED)
  async enviar(@Param('idGps', ParseIntPipe) idGps: number, @Body() body: EnviarComandoGpsRequestDto, @CurrentUser() user: Usuario) {
    return this.comandosUseCase.enviar(user ?? {}, idGps, body ?? {});
  }
}
