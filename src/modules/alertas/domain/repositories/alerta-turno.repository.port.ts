export const ALERTA_TURNO_REPOSITORY = Symbol('ALERTA_TURNO_REPOSITORY');

// Un turno que pasa estas horas abierto genera la alerta de turno extendido (a las 13 h se cierra solo)
export const HORAS_AVISO_TURNO_EXTENDIDO = 10;
// Turnos del mismo operador separados por menos de este descanso forman una sola jornada (p. ej. cambió de
// máquina porque la suya falló): la fatiga se mide por jornada, no por turno
export const HORAS_DESCANSO_ENTRE_JORNADAS = 8;

// Un GPS real con esta batería o menos abre una alerta BATERIA_BAJA (el mismo umbral que marca "batería baja" en /flota/gps)
export const BATERIA_BAJA_PORCENTAJE = 20;
// La alerta termina cuando el GPS vuelve a reportar esto o más (lo cargaron). Más alto que el umbral: la batería se
// estima con el voltaje y sube y baja un par de puntos sin que nadie lo cargue
export const BATERIA_RECARGADA_PORCENTAJE = 30;

// Alertas de turno: se calculan desde TURNO y TURNO_ESTADO (fuente de verdad), no se guardan aparte
// - TURNO_EXTENDIDO: el turno llegó a las 10 h (fecha = inicio + 10 h)
// - CIERRE_AUTOMATICO: el sistema lo cerró a las 13 h, probablemente porque el operador olvidó finalizarlo
// - JORNADA_EXTENDIDA: el operador sumó 10 h trabajadas en una jornada de varios turnos (fecha = el momento en que
//   las cruzó, dentro del turno en que pasó). Un turno solo que llega a 10 h ya es TURNO_EXTENDIDO
// - MANTENCION: el operador marcó un estado operacional de la categoría MANTENCION (falla, mantención, siniestro; en
//   rojo en el mapa). Una por cada vez que lo marca (fecha = inicio del estado); sigue activa mientras no lo cambie
// Alerta de GPS, guardada en ALERTA (no hay turno ni operador; solo el panel web la pide, con incluirGps):
// - BATERIA_BAJA: un GPS instalado en una máquina reportó BATERIA_BAJA_PORCENTAJE o menos (fecha = esa posición). Sigue
//   activa hasta que reporta BATERIA_RECARGADA_PORCENTAJE o más, o deja la máquina
export type TipoAlertaTurno = 'TURNO_EXTENDIDO' | 'CIERRE_AUTOMATICO' | 'JORNADA_EXTENDIDA' | 'MANTENCION' | 'BATERIA_BAJA';

// Prefijo del id de cada tipo de alerta: '<prefijo>-<id_turno>', o '<prefijo>-<id_turno_estado>' en MANTENCION
export const PREFIJO_ALERTA: Record<TipoAlertaTurno, string> = {
  TURNO_EXTENDIDO: 'E',
  JORNADA_EXTENDIDA: 'J',
  CIERRE_AUTOMATICO: 'A',
  MANTENCION: 'M',
  BATERIA_BAJA: 'B',
};

// Registro de quién atendió la alerta (ATENCION_ALERTA). La primera es la atención; las siguientes, notas posteriores
export interface AtencionAlerta {
  usuario: string; // nombre de quien la registró
  fecha: Date;
  comentario: string | null;
}

// Filtro por atención: las que nadie ha atendido o las que ya tienen al menos una atención
export type EstadoAtencionAlerta = 'TODAS' | 'PENDIENTES' | 'ATENDIDAS';

export interface AlertaTurno {
  id: string; // 'E-<id_turno>', 'A-<id_turno>' o 'J-<id_turno>': un turno puede tener varias; 'B-<id_alerta>' las de GPS
  tipo: TipoAlertaTurno;
  fecha: Date;
  operador: string | null; // null en las de GPS
  maquina: { id: number; nombre: string };
  // null en las de GPS
  turno: {
    id: number;
    estado: string; // EN_CURSO: la alerta de turno extendido sigue activa
    horaInicio: Date;
    horaTermino: Date | null;
    horometroInicial: number | null;
    horometroFinal: number | null;
    // Cierre automático sin horómetro: el inicial del turno siguiente de la máquina (valor sugerido y máximo al regularizar)
    horometroSiguiente?: number | null;
  } | null;
  // Última ubicación registrada del turno
  area: string | null;
  zona: string | null;
  // Solo JORNADA_EXTENDIDA: desde cuándo trabaja, en cuántos turnos y cuántas horas lleva (hasta el fin del turno
  // de la alerta, o hasta ahora si sigue en curso)
  jornada: { inicio: Date; turnos: number; horas: number } | null;
  // Solo MANTENCION: el estado que marcó el operador, desde cuándo y hasta cuándo (null = sigue en él)
  detencion: { estado: string; inicio: Date; fin: Date | null } | null;
  // Solo BATERIA_BAJA: el GPS, la batería al detectarse y la última que reportó, y cuándo terminó (null = sigue baja)
  gps: { id: number; imei: string; bateria: number; bateriaActual: number | null; fin: Date | null } | null;
  atenciones: AtencionAlerta[]; // vacío = pendiente
}

export interface CursorAlerta {
  fecha: Date;
  id: string;
}

export interface FiltroAlertas {
  incluirExtendidos: boolean;
  incluirCierresAutomaticos: boolean;
  incluirMantenciones: boolean;
  incluirBaterias: boolean;
  estado: EstadoAtencionAlerta;
  desde: Date; // inclusive
  hasta: Date | null; // exclusiva; null = hasta ahora
  despuesDe: CursorAlerta | null; // paginación: alertas que van después de esta en el orden descendente
  limite: number;
}

export interface AlertaTurnoRepositoryPort {
  listar(filtro: FiltroAlertas): Promise<AlertaTurno[]>;
  // Lo que requiere acción ahora (contador): operadores trabajando que ya pasaron las horas de aviso (en su turno o
  // sumando su jornada) más máquinas con turno en curso detenidas en un estado de mantención; con incluirGps, también
  // los GPS con batería baja
  contarActivas(incluirGps: boolean): Promise<number>;
  // La alerta existe (las de turno se calculan: se valida antes de atenderla) y su turno (null en las de GPS); null si
  // no existe. id es el número del id de la alerta: id_turno, id_turno_estado en MANTENCION o id_alerta en BATERIA_BAJA
  buscarAlerta(tipo: TipoAlertaTurno, id: number): Promise<{ idTurno: number | null } | null>;
  // Abre y cierra los episodios de batería baja según lo último que reportó cada GPS. Devuelve cuántos cambiaron
  revisarBaterias(): Promise<number>;
}
