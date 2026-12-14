export const AVISO_COMANDOS = Symbol('AVISO_COMANDOS');

/**
 * Despierta al long-polling del adaptador cuando el ADMIN manda un comando, para que salga al tiro y no al final de la
 * espera. Es solo un atajo: si el aviso no llega (otra réplica del Backend), el adaptador lo encuentra en su próxima
 * consulta (cada ~25 s), porque el comando ya está guardado.
 */
export interface AvisoComandosPort {
  avisar(): void;
  // Resuelve con el próximo aviso, al cumplirse `ms` o si se aborta `signal` (el adaptador cortó la conexión)
  esperar(ms: number, signal?: AbortSignal): Promise<void>;
}
