import { AsyncLocalStorage } from "async_hooks";

export interface ContextoSede {
  /** undefined = petición sin sede elegida (varias sedes y la sesión no eligió). */
  sedeId?: string;
  /** Se marca si algo pidió la sede y no la había: la respuesta termina en 409 elegirSede. */
  sedeFaltante?: boolean;
  /** Número de orden más alto de lo que la petición encoló para guardar (0 = nada). */
  seq?: number;
  /** Por qué la sesión quedó sin sede (ej. "sedeDesactivada"), para avisarlo en pantalla. */
  motivoSinSede?: string;
  /** Rol de quien hace la petición (lo anota conSede): decide qué parte del estado ve. */
  rolUsuario?: string;
  /** Contexto de afuera (enSede dentro de una petición): lo encolado también le cuenta. */
  padre?: ContextoSede;
}

// En globalThis: Next carga los módulos una vez por ruta y cada copia tendría su propio contexto
declare global {
  var __wallposContextoSede: AsyncLocalStorage<ContextoSede> | undefined;
}
const almacenContexto = (globalThis.__wallposContextoSede ??= new AsyncLocalStorage<ContextoSede>());

/** Ejecuta fn con la sede fijada: todo lo que lea o escriba datos dentro de fn usa esa sede. */
export function enSede<T>(sedeId: string, fn: () => T): T {
  const padre = almacenContexto.getStore();
  return almacenContexto.run(padre ? { sedeId, padre } : { sedeId }, fn);
}

/**
 * Ejecuta fn como una petición (con o sin sede) y devuelve también su contexto, para saber
 * después si algo intentó usar la sede sin tenerla.
 */
export function enPeticion<T>(
  sedeId: string | null,
  fn: () => T,
  extra: Pick<ContextoSede, "motivoSinSede" | "rolUsuario"> = {}
): { resultado: T; contexto: ContextoSede } {
  const contexto: ContextoSede = sedeId ? { sedeId, ...extra } : { ...extra };
  return { resultado: almacenContexto.run(contexto, fn), contexto };
}

/** Sede fijada por el contexto actual, si hay. */
export function sedeDelContexto(): string | undefined {
  return almacenContexto.getStore()?.sedeId;
}

/** Anota en la petición que se necesitó una sede que no estaba elegida. */
export function marcarSedeFaltante(): void {
  const store = almacenContexto.getStore();
  if (store) store.sedeFaltante = true;
}

/**
 * Anota en la petición el número de orden de lo que encoló para guardar: al responder, la
 * ruta espera solo a eso (ver conSede).
 */
export function anotarSecuencia(seq: number): void {
  for (let store = almacenContexto.getStore(); store; store = store.padre) {
    if (seq > (store.seq ?? 0)) store.seq = seq;
  }
}

/** Rol de quien hace la petición (si la petición pasó por conSede). */
export function rolDelContexto(): string | undefined {
  for (let store = almacenContexto.getStore(); store; store = store.padre) {
    if (store.rolUsuario) return store.rolUsuario;
  }
  return undefined;
}

/** Motivo por el que la petición no tiene sede (lo anota conSede), si hay. */
export function motivoSinSedeDelContexto(): string | undefined {
  return almacenContexto.getStore()?.motivoSinSede;
}
