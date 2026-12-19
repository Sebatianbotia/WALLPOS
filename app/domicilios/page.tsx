"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { InformeDomicilios, PeriodoFiltro } from "@/types";
import {
  formatearFecha,
  formatearFechaHora,
  formatearMoneda,
  obtenerInfoMetodoPago,
} from "@/lib/formatters";

const PERIODOS: { id: PeriodoFiltro; label: string }[] = [
  { id: "hoy", label: "Hoy" },
  { id: "ayer", label: "Ayer" },
  { id: "semana", label: "Esta Semana" },
  { id: "mes", label: "Este Mes" },
  { id: "rango", label: "Rango de Fechas" },
  { id: "todos", label: "Todos" },
];

const CLASE_FECHA =
  "bg-zinc-900/60 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-zinc-600 [color-scheme:dark]";

export default function PaginaDomicilios() {
  const [periodo, setPeriodo] = useState<PeriodoFiltro>("hoy");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [resultado, setResultado] = useState<{
    consulta: string;
    informe: InformeDomicilios | null;
  } | null>(null);

  const faltaRango = periodo === "rango" && !desde && !hasta;
  const params = new URLSearchParams();
  if (periodo === "rango") {
    if (desde) params.set("start", desde);
    if (hasta) params.set("end", hasta);
  } else if (periodo !== "todos") {
    params.set("periodo", periodo);
  }
  const consulta = faltaRango ? "" : `/api/domicilios?${params}`;

  useEffect(() => {
    if (!consulta) return;
    let vigente = true;
    const cargar = async () => {
      let informe: InformeDomicilios | null = null;
      try {
        const res = await fetch(consulta, { cache: "no-store" });
        if (res.ok) informe = await res.json();
      } catch {
        // Sin conexión: se muestra el aviso de error
      }
      if (vigente) setResultado({ consulta, informe });
    };
    cargar();
    window.addEventListener("pos-data-updated", cargar);
    return () => {
      vigente = false;
      window.removeEventListener("pos-data-updated", cargar);
    };
  }, [consulta]);

  const cargando = Boolean(consulta) && resultado?.consulta !== consulta;
  const informe = !cargando && consulta ? resultado?.informe : null;
  const metricas = informe && [
    {
      label: "Total en domicilios",
      valor: formatearMoneda(informe.resumen.total),
      clase: "text-emerald-400",
    },
    {
      label: "En efectivo",
      valor: formatearMoneda(informe.resumen.efectivo),
      clase: "text-zinc-100",
    },
    {
      label: "Por transferencia",
      valor: formatearMoneda(informe.resumen.transferencia),
      clase: "text-zinc-100",
    },
    ...(informe.resumen.mixto > 0
      ? [
          {
            label: "En pedidos con pago mixto",
            valor: formatearMoneda(informe.resumen.mixto),
            clase: "text-zinc-100",
          },
        ]
      : []),
    {
      label: "Domicilios cobrados",
      valor: String(informe.resumen.cantidad),
      clase: "text-zinc-100",
    },
  ];

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col pb-24 md:pb-10">
      <header className="sticky top-0 z-20 bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-800/80 px-4 py-4 md:px-8">
        <div className="max-w-6xl mx-auto">
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">Domicilios</h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Dinero cobrado por el envío de pedidos a domicilio
          </p>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 md:px-8 space-y-6">
        <section className="space-y-4">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-zinc-900/60 border border-zinc-800/80">
            {PERIODOS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={periodo === p.id}
                onClick={() => setPeriodo(p.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  periodo === p.id
                    ? "bg-zinc-800 text-zinc-100 shadow-sm"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {periodo === "rango" && (
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-zinc-500">
                Desde
                <input
                  type="date"
                  value={desde}
                  max={hasta || undefined}
                  onChange={(e) => setDesde(e.target.value)}
                  className={CLASE_FECHA}
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-zinc-500">
                Hasta
                <input
                  type="date"
                  value={hasta}
                  min={desde || undefined}
                  onChange={(e) => setHasta(e.target.value)}
                  className={CLASE_FECHA}
                />
              </label>
            </div>
          )}
        </section>

        {cargando ? (
          <div className="py-16 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-zinc-400" />
          </div>
        ) : faltaRango ? (
          <p className="py-16 text-center text-xs text-zinc-500">
            Elige al menos una fecha para ver los domicilios.
          </p>
        ) : !informe || !metricas ? (
          <p role="alert" className="py-16 text-center text-xs text-rose-300">
            No se pudieron cargar los domicilios. Cambia el filtro o recarga la página.
          </p>
        ) : (
          <>
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-5 pb-6 border-b border-zinc-800/80">
              {metricas.map((m) => (
                <div key={m.label} className="min-w-0">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 truncate">
                    {m.label}
                  </p>
                  <p
                    className={`text-xl xl:text-2xl font-semibold tabular-nums tracking-tight mt-1.5 truncate ${m.clase}`}
                  >
                    {m.valor}
                  </p>
                </div>
              ))}
            </section>

            {informe.domicilios.length === 0 && (
              <p className="py-12 text-center text-xs text-zinc-500">
                No hay domicilios cobrados en este período.
              </p>
            )}

            {informe.porDia.length > 1 && (
              <section className="space-y-2">
                <h2 className="text-sm font-semibold text-zinc-200">Total por día</h2>
                <ul className="divide-y divide-zinc-800/60 text-xs">
                  {informe.porDia.map((d) => (
                    <li key={d.fecha} className="flex items-center justify-between gap-3 py-2.5">
                      <span className="text-zinc-200">
                        {formatearFecha(`${d.fecha}T12:00:00`)}
                        <span className="text-zinc-500">
                          {" "}
                          · {d.cantidad} {d.cantidad === 1 ? "domicilio" : "domicilios"}
                        </span>
                      </span>
                      <span className="font-semibold tabular-nums text-emerald-400">
                        {formatearMoneda(d.total)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {informe.domicilios.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-sm font-semibold text-zinc-200">Detalle</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-zinc-800 text-zinc-500 font-medium uppercase tracking-wider text-[11px]">
                      <tr>
                        <th className="py-3 pr-4">Código</th>
                        <th className="py-3 px-4">Fecha y Hora</th>
                        <th className="py-3 px-4">Cliente</th>
                        <th className="py-3 px-4">Pago</th>
                        <th className="py-3 px-4 text-right">Domicilio</th>
                        <th className="py-3 pl-4 text-right">Total pedido</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {informe.domicilios.map((d) => (
                        <tr key={d._id} className="whitespace-nowrap">
                          <td className="py-3 pr-4 font-mono font-semibold text-zinc-200">
                            {d.codigo}
                          </td>
                          <td className="py-3 px-4 text-zinc-400">
                            {formatearFechaHora(d.fechaHora)}
                          </td>
                          <td className="py-3 px-4 text-zinc-200">{d.cliente}</td>
                          <td className="py-3 px-4 text-zinc-400">
                            {obtenerInfoMetodoPago(d.metodoPago).label}
                          </td>
                          <td className="py-3 px-4 text-right font-semibold tabular-nums text-emerald-400">
                            {formatearMoneda(d.valorDomicilio)}
                          </td>
                          <td className="py-3 pl-4 text-right tabular-nums text-zinc-300">
                            {formatearMoneda(d.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
