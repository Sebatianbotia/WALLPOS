import { EventEmitter } from "events";

const globalForPrint = globalThis as unknown as {
  __wallposPrintEmitter?: EventEmitter;
};

export const printEmitter =
  globalForPrint.__wallposPrintEmitter ??
  (() => {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(50);
    globalForPrint.__wallposPrintEmitter = emitter;
    return emitter;
  })();

/** Aviso de trabajo nuevo: lleva la sede para que cada pantalla solo oiga los de la suya. */
export interface AvisoTrabajo {
  id: string;
  sedeId: string | null;
}

export function avisarNuevoTrabajo(id: string, sedeId: string | null): void {
  printEmitter.emit("nuevo_trabajo", { id, sedeId } satisfies AvisoTrabajo);
}

/** Escucha los trabajos nuevos de una sede. Devuelve cómo dejar de escuchar. */
export function escucharNuevosTrabajos(sedeId: string | null, fn: (id: string) => void): () => void {
  const alAviso = (aviso: AvisoTrabajo) => {
    if (aviso && aviso.sedeId === sedeId) fn(aviso.id);
  };
  printEmitter.on("nuevo_trabajo", alAviso);
  return () => printEmitter.off("nuevo_trabajo", alAviso);
}
