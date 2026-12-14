import { Injectable } from '@nestjs/common';
import type { OnApplicationShutdown } from '@nestjs/common';
import type { AvisoComandosPort } from '../application/ports/aviso-comandos.port';

// Aviso dentro del proceso (el Backend corre con una réplica; con más, el adaptador igual los encuentra al consultar)
@Injectable()
export class AvisoComandosEnMemoria implements AvisoComandosPort, OnApplicationShutdown {
  private readonly esperando = new Set<() => void>();

  // Cada uno se saca del Set al despertar: borrar el elemento ya visitado no altera el recorrido
  avisar() {
    for (const despertar of this.esperando) despertar();
  }

  esperar(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      if (signal?.aborted) return resolve();
      const despertar = () => {
        clearTimeout(temporizador);
        this.esperando.delete(despertar);
        signal?.removeEventListener('abort', despertar);
        resolve();
      };
      const temporizador = setTimeout(despertar, ms);
      this.esperando.add(despertar);
      signal?.addEventListener('abort', despertar, { once: true });
    });
  }

  // Al apagarse no se deja al adaptador colgado hasta el fin de su espera
  onApplicationShutdown() {
    this.avisar();
  }
}
