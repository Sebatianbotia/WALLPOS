import { SEDE_POR_DEFECTO, sedeActualSiHay } from "@/lib/almacen";

export interface ActiveCajaSession {
  clientId: string;
  userId: string;
  userName: string;
  lastSeen: number;
}

const STALE_MS = 25000;

declare global {
  // Una pestaña de Caja activa por sede (solo en memoria: es un latido cada pocos segundos)
  var __wallposCajasActivas: Map<string, ActiveCajaSession> | undefined;
}

const cajas = () => (globalThis.__wallposCajasActivas ??= new Map());

/** Sin sede indicada, la de la petición (o la única). */
const sedeDe = (sedeId?: string | null) => sedeId || sedeActualSiHay() || SEDE_POR_DEFECTO;

export function getActiveCajaSession(sedeId?: string | null): ActiveCajaSession | null {
  const sede = sedeDe(sedeId);
  const current = cajas().get(sede) || null;
  if (!current) return null;
  if (Date.now() - current.lastSeen > STALE_MS) {
    cajas().delete(sede);
    return null;
  }
  return current;
}

export function setActiveCajaSession(session: ActiveCajaSession | null, sedeId?: string | null): void {
  const sede = sedeDe(sedeId);
  if (session) cajas().set(sede, session);
  else cajas().delete(sede);
}
