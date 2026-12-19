/**
 * Formatea un valor numérico a moneda colombiana (COP).
 * Ejemplo: 15000 -> "$ 15.000"
 */
export function formatearMoneda(valor: number): string {
  if (isNaN(valor) || valor === null || valor === undefined) return "$ 0";
  return valor.toLocaleString("es-CO", {
    style: "currency",
    currency: "COP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

/**
 * Formatea una fecha ISO a formato legible con fecha y hora.
 * Ejemplo: "21 oct 2026, 02:30 p. m."
 */
export function formatearFechaHora(isoString: string): string {
  if (!isoString) return "-";
  const fecha = new Date(isoString);
  if (isNaN(fecha.getTime())) return "-";
  return fecha.toLocaleString("es-CO", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

/**
 * Formatea una fecha ISO a solo fecha.
 * Ejemplo: "21 oct 2026"
 */
export function formatearFecha(isoString: string): string {
  if (!isoString) return "-";
  const fecha = new Date(isoString);
  if (isNaN(fecha.getTime())) return "-";
  return fecha.toLocaleDateString("es-CO", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Formatea una fecha ISO a solo hora.
 * Ejemplo: "02:30 p. m."
 */
export function formatearHora(isoString: string): string {
  if (!isoString) return "-";
  const fecha = new Date(isoString);
  if (isNaN(fecha.getTime())) return "-";
  return fecha.toLocaleTimeString("es-CO", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

/**
 * Devuelve una etiqueta amigable y clase CSS de badge para el método de pago.
 */
export function obtenerInfoMetodoPago(metodo: string): { label: string; colorClass: string } {
  switch (metodo) {
    case "efectivo":
      return {
        label: "Efectivo",
        colorClass: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
      };
    case "tarjeta":
      return {
        label: "Tarjeta",
        colorClass: "bg-blue-500/10 text-blue-400 border-blue-500/20",
      };
    case "transferencia":
      return {
        label: "Transferencia",
        colorClass: "bg-purple-500/10 text-purple-400 border-purple-500/20",
      };
    case "mixto":
      return {
        label: "Mixto",
        colorClass: "bg-amber-500/10 text-amber-400 border-amber-500/20",
      };
    case "nequi_daviplata":
      return {
        label: "Nequi / Daviplata",
        colorClass: "bg-pink-500/10 text-pink-400 border-pink-500/20",
      };
    default:
      return {
        label: "Otro",
        colorClass: "bg-zinc-500/10 text-zinc-400 border-zinc-500/20",
      };
  }
}
