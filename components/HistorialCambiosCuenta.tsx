"use client";

import { CambioOrden } from "@/types";
import { formatearMoneda } from "@/lib/formatters";

export interface CuentaConCambios {
  codigo: string;
  cambios?: CambioOrden[];
}

const ACCION: Record<CambioOrden["accion"], string> = {
  anular_producto: "Anuló",
  reducir_cantidad: "Bajó cantidad",
  liberar_mesa: "Liberó la mesa",
  cancelar_pedido: "Canceló el pedido",
  modificar_pedido: "Modificó",
};

const ROL: Record<string, string> = { superadmin: "super admin", admin: "admin", cajero: "caja", mesero: "mesero", cocina: "cocina" };

const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit", second: "2-digit" });

/** Quién anuló, bajó cantidades o liberó la mesa, en esta cuenta y en las anuladas hace poco. */
export default function HistorialCambiosCuenta({ cuentas }: { cuentas: CuentaConCambios[] }) {
  const filas = cuentas
    .flatMap((c) => (c.cambios || []).map((cambio) => ({ ...cambio, codigo: c.codigo })))
    .sort((a, b) => (a.at < b.at ? 1 : -1));
  if (filas.length === 0) return null;

  return (
    <details className="rounded-lg border border-zinc-800 bg-zinc-950/60 text-[11px]">
      <summary className="cursor-pointer select-none px-3 py-2 text-zinc-400 hover:text-zinc-200">
        Cambios en esta mesa ({filas.length})
      </summary>
      <ul className="px-3 pb-2.5 space-y-1.5 max-h-48 overflow-y-auto">
        {filas.map((f, i) => (
          <li key={`${f.codigo}-${f.at}-${i}`} className="leading-snug">
            <span className="tabular-nums text-zinc-500">{hora(f.at)}</span>{" "}
            <span className="font-medium text-zinc-200">
              {f.por}
              {f.rol ? ` (${ROL[f.rol] || f.rol})` : ""}
            </span>{" "}
            <span className="text-rose-300">{ACCION[f.accion] || f.accion}</span>{" "}
            <span className="text-zinc-300">
              {f.detalle.replace(/por (\d+)$/, (_, n) => `por ${formatearMoneda(Number(n))}`)}
            </span>
            <span className="block text-zinc-600">
              {f.codigo}
              {f.equipo ? ` · ${f.equipo}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
