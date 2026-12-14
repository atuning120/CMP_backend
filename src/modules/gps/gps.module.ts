import { Module } from '@nestjs/common';
import { GpsController } from './interface/http/controllers/gps.controller';
import { ListarGpsUseCase } from './application/use-cases/listar-gps.use-case';
import { RegistrarGpsUseCase } from './application/use-cases/registrar-gps.use-case';
import { EditarGpsUseCase } from './application/use-cases/editar-gps.use-case';
import { CambiarAsignacionGpsUseCase } from './application/use-cases/cambiar-asignacion-gps.use-case';
import { GPS_REPOSITORY } from './domain/repositories/gps.repository.port';
import { GpsPostgresqlRepository } from './infrastructure/persistence/repositories/gps.postgresql-repository';
import { GpsComandosController } from './interface/http/controllers/gps-comandos.controller';
import { AdaptadorComandosController } from './interface/http/controllers/adaptador-comandos.controller';
import { ComandosGpsUseCase } from './application/use-cases/comandos-gps.use-case';
import { ComandosAdaptadorUseCase } from './application/use-cases/comandos-adaptador.use-case';
import { COMANDOS_GPS_REPOSITORY } from './domain/repositories/comandos-gps.repository.port';
import { ComandosGpsPostgresqlRepository } from './infrastructure/persistence/repositories/comandos-gps.postgresql-repository';
import { AVISO_COMANDOS } from './application/ports/aviso-comandos.port';
import { AvisoComandosEnMemoria } from './infrastructure/aviso-comandos.memoria';

// GPS reales (Jimi LL301), la máquina en que está cada uno y los comandos que les manda el ADMIN (por el adaptador).
// Sus posiciones las guarda el módulo tracking
@Module({
  controllers: [GpsController, GpsComandosController, AdaptadorComandosController],
  providers: [
    { provide: GPS_REPOSITORY, useClass: GpsPostgresqlRepository },
    { provide: COMANDOS_GPS_REPOSITORY, useClass: ComandosGpsPostgresqlRepository },
    { provide: AVISO_COMANDOS, useClass: AvisoComandosEnMemoria },
    ComandosGpsUseCase,
    ComandosAdaptadorUseCase,
    ListarGpsUseCase,
    RegistrarGpsUseCase,
    EditarGpsUseCase,
    CambiarAsignacionGpsUseCase,
  ],
})
export class GpsModule {}
