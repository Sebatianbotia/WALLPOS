export interface ActiveCajaSession {
  clientId: string;
  userId: string;
  userName: string;
  lastSeen: number;
}

const STALE_MS = 25000;

declare global {
  var __wallposActiveCajaSession: ActiveCajaSession | null | undefined;
}

export function getActiveCajaSession(): ActiveCajaSession | null {
  const current = globalThis.__wallposActiveCajaSession || null;
  if (!current) return null;
  if (Date.now() - current.lastSeen > STALE_MS) {
    globalThis.__wallposActiveCajaSession = null;
    return null;
  }
  return current;
}

export function setActiveCajaSession(session: ActiveCajaSession | null): void {
  globalThis.__wallposActiveCajaSession = session;
}
