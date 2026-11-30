import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../../auth/infrastructure/guards/jwt-auth.guard';
import { RolesGuard } from '../../../../auth/infrastructure/guards/roles.guard';
import { Roles, TODOS_LOS_ROLES } from '../../../../auth/interface/http/decorators/roles.decorator';
import { CurrentUser } from '../../../../auth/interface/http/decorators/current-user.decorator';
import { ObtenerMapaGeocercasUseCase } from '../../../application/use-cases/obtener-mapa-geocercas.use-case';
import { GestionarGeocercasUseCase } from '../../../application/use-cases/gestionar-geocercas.use-case';
import type { Autor, GeocercaDto } from '../../../application/use-cases/gestionar-geocercas.use-case';

// Mapa de geocercas del panel web. Leer: cualquier usuario con sesión; escribir: jefes de turno y administradores
@Controller('geocercas')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('JEFE_TURNO', 'ADMIN')
export class GeocercaController {
  constructor(
    private readonly obtenerMapaUseCase: ObtenerMapaGeocercasUseCase,
    private readonly gestionarUseCase: GestionarGeocercasUseCase,
  ) {}

  @Get('mapa')
  @Roles(...TODOS_LOS_ROLES)
  async mapa() {
    return this.obtenerMapaUseCase.execute();
  }

  @Post('areas')
  async crearArea(@Body() body: GeocercaDto, @CurrentUser() user: Autor) {
    return this.gestionarUseCase.crearArea(body, user);
  }

  // Cuerpo: { idsAreas: number[] } con todas las áreas activas en el orden del listado
  @Put('areas/orden')
  @HttpCode(HttpStatus.NO_CONTENT)
  async reordenarAreas(@Body() body: { idsAreas?: unknown }, @CurrentUser() user: Autor) {
    await this.gestionarUseCase.reordenarAreas(body, user);
  }

  @Patch('areas/:idArea')
  @HttpCode(HttpStatus.NO_CONTENT)
  async editarArea(@Param('idArea', ParseIntPipe) idArea: number, @Body() body: GeocercaDto, @CurrentUser() user: Autor) {
    await this.gestionarUseCase.editarArea(idArea, body, user);
  }

  @Delete('areas/:idArea')
  @HttpCode(HttpStatus.NO_CONTENT)
  async desactivarArea(@Param('idArea', ParseIntPipe) idArea: number, @CurrentUser() user: Autor) {
    await this.gestionarUseCase.desactivarArea(idArea, user);
  }

  @Post('areas/:idArea/zonas')
  async crearZona(@Param('idArea', ParseIntPipe) idArea: number, @Body() body: GeocercaDto, @CurrentUser() user: Autor) {
    return this.gestionarUseCase.crearZona(idArea, body, user);
  }

  @Patch('zonas/:idZona')
  @HttpCode(HttpStatus.NO_CONTENT)
  async editarZona(@Param('idZona', ParseIntPipe) idZona: number, @Body() body: GeocercaDto, @CurrentUser() user: Autor) {
    await this.gestionarUseCase.editarZona(idZona, body, user);
  }

  @Delete('zonas/:idZona')
  @HttpCode(HttpStatus.NO_CONTENT)
  async desactivarZona(@Param('idZona', ParseIntPipe) idZona: number, @CurrentUser() user: Autor) {
    await this.gestionarUseCase.desactivarZona(idZona, user);
  }
}
