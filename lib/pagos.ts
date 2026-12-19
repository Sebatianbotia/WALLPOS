import { MetodoPago, PagoParcial } from "@/types";

const METODOS_PARCIALES: PagoParcial["metodoPago"][] = [
  "efectivo",
  "transferencia",
  "tarjeta",
  "nequi_daviplata",
  "otro",
];

/** Reparte el total entre efectivo y transferencia; lo que no es efectivo va por transferencia. */
export function repartirPagoMixto(total: number, efectivo: number): PagoParcial[] {
  const enEfectivo = Math.max(0, Math.min(total, efectivo));
  return [
    { metodoPago: "efectivo", monto: enEfectivo },
    { metodoPago: "transferencia", monto: total - enEfectivo },
  ];
}

/**
 * Deja el pago mixto cuadrado con el total, para que Caja sume exactamente lo vendido.
 * Lo que sobra es vuelto y sale del efectivo.
 */
export function cuadrarPagoMixto(
  pagos: PagoParcial[] | undefined,
  total: number
): { metodoPago: MetodoPago; pagos?: PagoParcial[] } {
  const montos = new Map<PagoParcial["metodoPago"], number>();
  for (const p of Array.isArray(pagos) ? pagos : []) {
    const monto = Number(p?.monto) || 0;
    if (monto === 0) continue;
    if (monto < 0 || !Number.isFinite(monto) || !METODOS_PARCIALES.includes(p.metodoPago)) {
      throw new Error("Uno de los pagos parciales no es válido.");
    }
    montos.set(p.metodoPago, (montos.get(p.metodoPago) || 0) + monto);
  }

  const suma = [...montos.values()].reduce((s, m) => s + m, 0);
  if (suma + 0.01 < total) {
    throw new Error("La suma de los pagos parciales es menor al total a pagar.");
  }
  const vuelto = suma - total;
  if (vuelto > 0.01) {
    const efectivo = montos.get("efectivo") || 0;
    if (vuelto > efectivo) {
      throw new Error("Los pagos que no son en efectivo superan el total a pagar.");
    }
    montos.set("efectivo", efectivo - vuelto);
  }

  const limpios = [...montos]
    .filter(([, monto]) => monto > 0)
    .map(([metodoPago, monto]) => ({ metodoPago, monto }));
  return limpios.length > 1
    ? { metodoPago: "mixto", pagos: limpios }
    : { metodoPago: limpios[0]?.metodoPago || "efectivo" };
}
