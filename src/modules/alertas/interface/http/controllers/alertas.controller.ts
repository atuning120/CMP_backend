import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../../auth/infrastructure/guards/jwt-auth.guard';
import { RolesGuard } from '../../../../auth/infrastructure/guards/roles.guard';
import { Roles } from '../../../../auth/interface/http/decorators/roles.decorator';
import { CurrentUser } from '../../../../auth/interface/http/decorators/current-user.decorator';
import { ListarAlertasUseCase } from '../../../application/use-cases/listar-alertas.use-case';
import { AtenderAlertaUseCase } from '../../../application/use-cases/atender-alerta.use-case';
import { RegularizarHorometroUseCase } from '../../../application/use-cases/regularizar-horometro.use-case';

// Pestaña Alertas del jefe de turno: turnos de más de 10 h y cierres automáticos, del más reciente al más antiguo
@Controller('alertas')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('JEFE_TURNO', 'ADMIN')
export class AlertasController {
  constructor(
    private readonly listarAlertasUseCase: ListarAlertasUseCase,
    private readonly atenderAlertaUseCase: AtenderAlertaUseCase,
    private readonly regularizarHorometroUseCase: RegularizarHorometroUseCase,
  ) {}

  // ?tipo=TODO|EXTENDIDOS|CIERRES_AUTOMATICOS|MANTENCIONES|BATERIAS&estado=TODAS|PENDIENTES|ATENDIDAS&desde=<ISO>
  // &hasta=<ISO>&antes=<fecha ISO de la última>&antesId=<su id>&limite=30&incluirGps=true. Cada alerta trae sus
  // atenciones (vacío = pendiente). Las de GPS (batería baja) solo con incluirGps=true: la app móvil no lo manda
  @Get()
  async listar(
    @CurrentUser() user: { rol: string },
    @Query('tipo') tipo?: string,
    @Query('estado') estado?: string,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('antes') antes?: string,
    @Query('antesId') antesId?: string,
    @Query('limite') limite?: string,
    @Query('incluirGps') incluirGps?: string,
  ) {
    return this.listarAlertasUseCase.execute({ rol: user?.rol, tipo, estado, desde, hasta, antes, antesId, limite, incluirGps });
  }

  // Atiende la alerta (la primera vez; comentario opcional) o le agrega una nota (comentario obligatorio).
  // Responde { idAlerta, atenciones } con todas sus atenciones. idCliente (UUID) hace idempotente el reintento;
  // atencionesVistas: cuántas tenía al atenderla (si otro la atendió entremedio, se acepta sin comentario);
  // fechaAccion: cuándo la atendió, si se hizo sin señal y se envía después
  @Post(':idAlerta/atenciones')
  @HttpCode(HttpStatus.CREATED)
  async atender(
    @Param('idAlerta') idAlerta: string,
    @Body() body: { comentario?: string; idCliente?: string; atencionesVistas?: number; fechaAccion?: string },
    @CurrentUser() user: { idUsuario: number; rol: string },
  ) {
    return this.atenderAlertaUseCase.execute({
      idAlerta,
      comentario: body?.comentario,
      autor: user,
      idCliente: body?.idCliente,
      atencionesVistas: body?.atencionesVistas,
      fechaAccion: body?.fechaAccion,
    });
  }

  // Informa el horómetro final de un turno que el sistema cerró sin él (solo alertas de cierre automático, A-<id_turno>).
  // Responde { idAlerta, atenciones, horometroFinal }. idCliente (UUID) hace idempotente el reintento; fechaAccion:
  // cuándo lo hizo, si fue sin señal y se envía después
  @Post(':idAlerta/horometro-final')
  @HttpCode(HttpStatus.CREATED)
  async regularizarHorometro(
    @Param('idAlerta') idAlerta: string,
    @Body() body: { horometroFinal?: number; comentario?: string; idCliente?: string; fechaAccion?: string },
    @CurrentUser() user: { idUsuario: number; rol: string },
  ) {
    return this.regularizarHorometroUseCase.execute({
      idAlerta,
      horometroFinal: body?.horometroFinal,
      comentario: body?.comentario,
      autor: user,
      idCliente: body?.idCliente,
      fechaAccion: body?.fechaAccion,
    });
  }
}
