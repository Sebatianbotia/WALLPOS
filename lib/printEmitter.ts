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
