"use client";

import { repartirPagoMixto } from "@/lib/pagos";

interface Props {
  total: number;
  efectivo: number;
  onEfectivoChange: (monto: number) => void;
}

/** Al escribir uno de los dos montos, el otro se completa solo con lo que falta. */
export default function PagoMixtoInputs({ total, efectivo, onEfectivoChange }: Props) {
  const aMonto = (texto: string) =>
    Math.max(0, Math.min(total, Math.round(Number(texto)) || 0));

  return (
    <div className="grid grid-cols-2 gap-2">
      {repartirPagoMixto(total, efectivo).map(({ metodoPago, monto }) => (
        <label key={metodoPago} className="text-[11px] text-zinc-400">
          <span className="block mb-1">
            {metodoPago === "efectivo" ? "En efectivo" : "Por transferencia"}
          </span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={total}
            name={`mixto-${metodoPago}`}
            value={monto || ""}
            placeholder="0"
            onChange={(e) => {
              const valor = aMonto(e.target.value);
              onEfectivoChange(metodoPago === "efectivo" ? valor : total - valor);
            }}
            className="w-full h-9 px-3 bg-zinc-950 border border-zinc-800 rounded-lg text-xs tabular-nums text-zinc-100 focus:outline-none focus:border-zinc-600"
          />
        </label>
      ))}
    </div>
  );
}
