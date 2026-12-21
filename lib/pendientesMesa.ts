/**
 * Productos que el mesero agregó a una mesa y aún no envió a cocina. Se guardan en el equipo
 * para que no se pierdan si el celular se bloquea, cambia de app o recarga la página.
 */
const PREFIJO = "wallpos_pendientes_mesa_";
const VIGENCIA_MS = 12 * 60 * 60 * 1000;

interface Guardado<T> {
  ordenId: string | null;
  items: T[];
  guardadoEn: number;
}

/** Devuelve lo guardado solo si sigue siendo de la misma cuenta abierta de esa mesa. */
export function leerPendientes<T>(
  mesaId: string,
  ordenId: string | null,
  ahora: number = Date.now()
): T[] {
  try {
    const texto = localStorage.getItem(PREFIJO + mesaId);
    if (!texto) return [];
    const g = JSON.parse(texto) as Guardado<T>;
    const vigente =
      Array.isArray(g?.items) && g.ordenId === ordenId && ahora - g.guardadoEn < VIGENCIA_MS;
    if (!vigente) localStorage.removeItem(PREFIJO + mesaId);
    return vigente ? g.items : [];
  } catch {
    return [];
  }
}

export function guardarPendientes<T>(
  mesaId: string,
  ordenId: string | null,
  items: T[],
  ahora: number = Date.now()
): void {
  try {
    if (items.length === 0) localStorage.removeItem(PREFIJO + mesaId);
    else {
      const g: Guardado<T> = { ordenId, items, guardadoEn: ahora };
      localStorage.setItem(PREFIJO + mesaId, JSON.stringify(g));
    }
  } catch {
    // Sin espacio o almacenamiento bloqueado: se sigue trabajando solo en memoria
  }
}
