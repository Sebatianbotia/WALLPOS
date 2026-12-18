import { TipoServicio } from "@/types";

/** Valor cobrado por llevar el pedido. Solo aplica a domicilios; vacío o inválido cuenta como 0. */
export function normalizarValorDomicilio(
  tipoServicio: TipoServicio | undefined,
  valor: unknown
): number {
  if (tipoServicio !== "domicilio") return 0;
  const n = Math.round(Number(valor));
  return Number.isFinite(n) && n > 0 ? n : 0;
}
