import { ReglaDescuento } from "@/types";

export const DIAS_SEMANA_CORTOS = [
  { id: 1, label: "Lun" },
  { id: 2, label: "Mar" },
  { id: 3, label: "Mié" },
  { id: 4, label: "Jue" },
  { id: 5, label: "Vie" },
  { id: 6, label: "Sáb" },
  { id: 0, label: "Dom" },
];

export function esDescuentoVigenteHoy(d: ReglaDescuento, fechaRef: Date = new Date()): boolean {
  if (!d.activo) return false;

  if (d.fechaEspecial && d.fechaEspecial.trim()) {
    const yyyy = fechaRef.getFullYear();
    const mm = String(fechaRef.getMonth() + 1).padStart(2, "0");
    const dd = String(fechaRef.getDate()).padStart(2, "0");
    const hoyIso = `${yyyy}-${mm}-${dd}`;
    if (d.fechaEspecial.trim() !== hoyIso) return false;
  }

  if (Array.isArray(d.diasSemana) && d.diasSemana.length > 0) {
    if (!d.diasSemana.includes(fechaRef.getDay())) return false;
  }

  return true;
}

export function calcularMontoDescuento(subtotal: number, d: ReglaDescuento): number {
  if (subtotal <= 0 || !d) return 0;
  if (d.tipo === "porcentaje") {
    const pct = Math.max(0, Math.min(100, d.valor));
    return Math.round((subtotal * pct) / 100);
  }
  return Math.max(0, Math.min(subtotal, Math.round(d.valor)));
}
