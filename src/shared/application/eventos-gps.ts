/**
 * Evento interno (EventEmitter2, en el mismo proceso) que emite el repositorio de GPS después de guardar un cambio de
 * asignación (un GPS vinculado, movido a otra máquina o desvinculado). Lo escucha TrackingGateway para que el mapa web
 * mueva el marcador del GPS a su máquina nueva sin esperar a que el equipo vuelva a reportar.
 */
export const EVENTO_GPS_REASIGNADO = 'gps.reasignado';
