import type { ComandoGpsGuardado } from '../domain/repositories/comandos-gps.repository.port';

// Enviado y sin respuesta en este tiempo: probablemente se perdió (el adaptador usa el mismo plazo)
export const SIN_RESPUESTA_MS = 5 * 60 * 1000;
// Sin enviarse en este tiempo (el equipo no apareció): ya no se envía. El adaptador también lo descarta a las 24 h
export const EXPIRA_MS = 24 * 60 * 60 * 1000;

export type EstadoComando = 'PENDIENTE' | 'EN_COLA' | 'ENVIADO' | 'RESPONDIDO' | 'RECHAZADO' | 'SIN_RESPUESTA' | 'EXPIRADO';

// Lo que ve el panel web
export interface ComandoGps {
  idComando: number;
  gps: { idGps: number; imei: string; maquina: string | null };
  texto: string;
  estado: EstadoComando;
  respuesta: string | null;
  usuario: string | null;
  creado: Date;
  enviado: Date | null;
  respondido: Date | null;
}

export const estadoVisible = (comando: ComandoGpsGuardado, ahora: Date): EstadoComando => {
  const t = ahora.getTime();
  if ((comando.estado === 'PENDIENTE' || comando.estado === 'EN_COLA') && t - comando.creado.getTime() > EXPIRA_MS) return 'EXPIRADO';
  if (comando.estado === 'ENVIADO' && comando.enviado && t - comando.enviado.getTime() > SIN_RESPUESTA_MS) return 'SIN_RESPUESTA';
  return comando.estado;
};

export const paraPanel = (comando: ComandoGpsGuardado, ahora: Date): ComandoGps => ({ ...comando, estado: estadoVisible(comando, ahora) });
