export const COMANDOS_GPS_REPOSITORY = Symbol('COMANDOS_GPS_REPOSITORY');

// Lo que se guarda (COMANDO_GPS.estado). "Sin respuesta" y "expirado" se calculan al leer (ver comandos-gps.datos.ts)
export type EstadoGuardadoComando = 'PENDIENTE' | 'EN_COLA' | 'ENVIADO' | 'RESPONDIDO' | 'RECHAZADO';

// Un comando con lo necesario para el historial del panel
export interface ComandoGpsGuardado {
  idComando: number;
  gps: { idGps: number; imei: string; maquina: string | null };
  texto: string;
  estado: EstadoGuardadoComando;
  respuesta: string | null;
  usuario: string | null; // nombre de quien lo mandó
  creado: Date;
  enviado: Date | null;
  respondido: Date | null;
}

// Lo que se le entrega al adaptador
export interface ComandoParaAdaptador {
  idComando: number;
  imei: string;
  texto: string;
}

// Lo que el adaptador informa que pasó con un comando
export type ResultadoAdaptador =
  | { estado: 'ENVIADO'; fecha: Date }
  | { estado: 'RESPONDIDO'; fecha: Date; respuesta: string }
  | { estado: 'RECHAZADO'; fecha: Date; respuesta: string };

export interface ComandosGpsRepositoryPort {
  crear(idGps: number, texto: string, idUsuario: number): Promise<number>;
  buscar(idComando: number): Promise<ComandoGpsGuardado | null>;
  // El más reciente primero
  historial(filtro: { idGps?: number; limite: number }): Promise<ComandoGpsGuardado[]>;
  /*
   * Marca EN_COLA y devuelve los PENDIENTE creados desde `desde`. Con `incluirEnCola` también devuelve los EN_COLA (el
   * adaptador se reinició y perdió su cola en memoria). Dos llamadas a la vez nunca reciben el mismo PENDIENTE.
   */
  tomarPendientes(desde: Date, incluirEnCola: boolean): Promise<ComandoParaAdaptador[]>;
  // Aplica el resultado si es un avance (un comando RESPONDIDO o RECHAZADO ya no cambia). false si no existe el comando
  registrarResultado(idComando: number, resultado: ResultadoAdaptador): Promise<boolean>;
}
