import { Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { VerificadorSesionService } from '../../../auth/application/services/verificador-sesion.service';
import { WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { OnGatewayInit } from '@nestjs/websockets';
import type { Namespace } from 'socket.io';
import { autenticarSocket } from '../../../../shared/infrastructure/websocket/autenticar-socket';
import { EVENTO_GPS_REASIGNADO } from '../../../../shared/application/eventos-gps';
import type { PosicionMaquina } from '../../domain/entities/posicion-gps';
import type { PublicadorPosicionesPort } from '../../application/ports/publicador-posiciones.port';

/**
 * Posiciones en tiempo real para el panel web (Socket.IO, namespace /tracking). El cliente se conecta con su JWT
 * en `auth.token`; sin token válido la conexión se rechaza. Cuando el JWT vence se corta la conexión y el panel
 * vuelve a conectarse con el token renovado. Eventos: `posiciones` con PosicionMaquina[], y `asignaciones` (sin datos)
 * cuando un GPS cambió de máquina: el panel vuelve a pedir las últimas posiciones (GET /tracking/ultimas).
 */
@WebSocketGateway({ namespace: '/tracking', cors: { origin: true } })
export class TrackingGateway implements OnGatewayInit, PublicadorPosicionesPort {
  private readonly logger = new Logger(TrackingGateway.name);

  @WebSocketServer()
  private readonly servidor: Namespace;

  constructor(
    private readonly jwtService: JwtService,
    private readonly verificadorSesion: VerificadorSesionService,
  ) {}

  afterInit(servidor: Namespace) {
    servidor.use(autenticarSocket(this.jwtService, this.verificadorSesion));
  }

  publicar(posiciones: PosicionMaquina[]) {
    this.servidor.emit('posiciones', posiciones);
    this.logger.debug(`Publicadas ${posiciones.length} posiciones`);
  }

  // Un GPS vinculado, movido o desvinculado: su marcador pasa a la máquina nueva sin esperar a que el equipo reporte
  @OnEvent(EVENTO_GPS_REASIGNADO)
  avisarReasignacion() {
    this.servidor.emit('asignaciones');
  }
}
