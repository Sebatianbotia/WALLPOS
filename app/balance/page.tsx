"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  FileSpreadsheet,
  FileText,
  Loader2,
  Search,
  TrendingUp,
  TrendingDown,
  Scale,
  Wallet,
  RotateCcw,
  X,
} from "lucide-react";
import { PeriodoFiltro } from "@/types";
import type { InformeBalance } from "@/services/balance.service";
import { formatearMoneda, formatearFechaHora, obtenerInfoMetodoPago } from "@/lib/formatters";
import { exportarBalanceAExcel, exportarBalanceAPDF } from "@/lib/exportUtils";

const PERIODOS: { id: PeriodoFiltro; label: string }[] = [
  { id: "hoy", label: "Hoy" },
  { id: "ayer", label: "Ayer" },
  { id: "semana", label: "Semana" },
  { id: "mes", label: "Este Mes" },
  { id: "todos", label: "Todo" },
  { id: "rango", label: "Rango" },
];

export default function BalancePage() {
  const [informe, setInforme] = useState<InformeBalance | null>(null);
  const [cargando, setCargando] = useState(true);

  const [periodo, setPeriodo] = useState<PeriodoFiltro>("mes");
  const [fechaInicio, setFechaInicio] = useState("");
  const [fechaFin, setFechaFin] = useState("");
  const [metodoPago, setMetodoPago] = useState("todos");
  const [busqueda, setBusqueda] = useState("");

  const cargarInforme = useCallback(async () => {
    setCargando(true);
    try {
      const params = new URLSearchParams();
      params.set("periodo", periodo);
      if (periodo === "rango") {
        if (fechaInicio) params.set("start", fechaInicio);
        if (fechaFin) params.set("end", fechaFin);
      }
      if (metodoPago !== "todos") params.set("metodoPago", metodoPago);
      if (busqueda.trim()) params.set("search", busqueda.trim());

      const res = await fetch(`/api/balance?${params.toString()}`, { cache: "no-store" });
      if (res.ok) {
        setInforme(await res.json());
      }
    } catch (err) {
      console.error("Error al cargar balance:", err);
    } finally {
      setCargando(false);
    }
  }, [periodo, fechaInicio, fechaFin, metodoPago, busqueda]);

  useEffect(() => {
    cargarInforme();
  }, [cargarInforme]);

  const periodoLabel = PERIODOS.find((p) => p.id === periodo)?.label || "Reporte";
  const r = informe?.resumen;
  const maxDiario = Math.max(
    1,
    ...(informe?.flujoDiario.map((d) => Math.max(d.ingresos, d.egresos)) || [1])
  );

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 pb-24 md:pb-12">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-800/80 px-4 py-4 md:px-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-100 flex items-center gap-2">
              <Scale className="w-5 h-5 text-indigo-400" />
              <span>Balance e Informe Financiero</span>
            </h1>
            <p className="text-xs text-zinc-500 mt-0.5">
              Consolidado detallado de ingresos, egresos, rentabilidad y flujo por método de pago
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/caja"
              className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-lg"
            >
              <Wallet className="w-3.5 h-3.5 text-zinc-400" />
              <span>Registrar en Caja</span>
            </Link>

            {informe && (
              <>
                <button
                  type="button"
                  onClick={() => exportarBalanceAExcel(informe, periodoLabel)}
                  className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 rounded-lg"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportarBalanceAPDF(informe, periodoLabel)}
                  className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium bg-zinc-100 hover:bg-white text-zinc-950 rounded-lg"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6 md:px-8 space-y-8">
        {/* Filtros */}
        <section className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-zinc-800/80">
          <div className="flex flex-wrap items-center gap-1.5">
            {PERIODOS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriodo(p.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  periodo === p.id
                    ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                    : "bg-zinc-900/50 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {p.label}
              </button>
            ))}

            {periodo === "rango" && (
              <div className="flex items-center gap-1.5 ml-1">
                <input
                  type="date"
                  value={fechaInicio}
                  onChange={(e) => setFechaInicio(e.target.value)}
                  className="h-8 bg-zinc-950 border border-zinc-800 rounded-lg px-2 text-xs text-zinc-200"
                />
                <span className="text-xs text-zinc-500">a</span>
                <input
                  type="date"
                  value={fechaFin}
                  onChange={(e) => setFechaFin(e.target.value)}
                  className="h-8 bg-zinc-950 border border-zinc-800 rounded-lg px-2 text-xs text-zinc-200"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={metodoPago}
              onChange={(e) => setMetodoPago(e.target.value)}
              className="h-8 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 text-xs text-zinc-200"
            >
              <option value="todos">Todos los métodos</option>
              <option value="efectivo">Efectivo</option>
              <option value="transferencia">Transferencia</option>
              <option value="tarjeta">Tarjeta</option>
              <option value="nequi_daviplata">Nequi / Daviplata</option>
              <option value="otro">Otro</option>
            </select>

            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar motivo o código..."
                className="h-8 w-48 bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-7 text-xs text-zinc-100 placeholder-zinc-600"
              />
              {busqueda && (
                <button
                  type="button"
                  onClick={() => setBusqueda("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={cargarInforme}
              className="h-8 px-2.5 rounded-lg border border-zinc-800 hover:bg-zinc-800 text-xs text-zinc-300"
              title="Actualizar"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>

        {cargando || !r || !informe ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-zinc-500">
            <Loader2 className="w-6 h-6 animate-spin" />
            <p className="text-xs">Calculando balance...</p>
          </div>
        ) : (
          <>
            {/* Resumen Principal (sin cards pesados, estructura de tira contable) */}
            <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-6 pb-7 border-b border-zinc-800/80">
              <div>
                <span className="text-[11px] text-zinc-500 flex items-center gap-1">
                  <TrendingUp className="w-3 h-3 text-emerald-400" />
                  Total Ingresos
                </span>
                <span className="text-xl font-semibold text-emerald-400 tabular-nums block mt-1">
                  {formatearMoneda(r.totalIngresos)}
                </span>
                <span className="text-[11px] text-zinc-500 block mt-0.5">
                  {r.cantidadIngresos} movs · Ventas {formatearMoneda(r.ingresosPorVentas)}
                </span>
              </div>

              <div>
                <span className="text-[11px] text-zinc-500 flex items-center gap-1">
                  <TrendingDown className="w-3 h-3 text-red-400" />
                  Total Egresos
                </span>
                <span className="text-xl font-semibold text-red-400 tabular-nums block mt-1">
                  {formatearMoneda(r.totalEgresos)}
                </span>
                <span className="text-[11px] text-zinc-500 block mt-0.5">
                  {r.cantidadEgresos} gasto(s) / retiro(s)
                </span>
              </div>

              <div>
                <span className="text-[11px] text-zinc-500 block">Balance Neto</span>
                <span
                  className={`text-xl font-semibold tabular-nums block mt-1 ${
                    r.balanceNeto >= 0 ? "text-zinc-100" : "text-red-400"
                  }`}
                >
                  {formatearMoneda(r.balanceNeto)}
                </span>
                <span className="text-[11px] text-zinc-500 block mt-0.5">
                  Margen: {r.margenNetoPct.toFixed(1)}%
                </span>
              </div>

              <div>
                <span className="text-[11px] text-zinc-500 block">Efectivo en Caja</span>
                <span className="text-xl font-semibold text-indigo-300 tabular-nums block mt-1">
                  {formatearMoneda(r.efectivoEnCaja)}
                </span>
                <span className="text-[11px] text-zinc-500 block mt-0.5">
                  Acumulado histórico
                </span>
              </div>

              <div>
                <span className="text-[11px] text-zinc-500 block">Ventas / Ticket Prom.</span>
                <span className="text-xl font-semibold text-zinc-100 tabular-nums block mt-1">
                  {r.totalVentas}
                </span>
                <span className="text-[11px] text-zinc-500 block mt-0.5">
                  Prom: {formatearMoneda(r.ticketPromedio)}
                </span>
              </div>

              <div>
                <span className="text-[11px] text-zinc-500 block">Propinas / Descuentos</span>
                <span className="text-xl font-semibold text-amber-300 tabular-nums block mt-1">
                  {formatearMoneda(r.totalPropinas)}
                </span>
                <span className="text-[11px] text-zinc-500 block mt-0.5">
                  Desc: {formatearMoneda(r.totalDescuentos)}
                </span>
              </div>
            </section>

            {/* Desglose por Método de Pago y Canal de Servicio */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-8 pb-7 border-b border-zinc-800/80">
              <div className="space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Desglose por Método de Pago
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-zinc-800 text-zinc-500 text-[11px]">
                      <tr>
                        <th className="py-2 pr-3">Método</th>
                        <th className="py-2 px-3 text-right">Ingresos</th>
                        <th className="py-2 px-3 text-right">Egresos</th>
                        <th className="py-2 pl-3 text-right">Neto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {informe.porMetodoPago.map((m) => (
                        <tr key={m.metodo}>
                          <td className="py-2.5 pr-3 font-medium text-zinc-200">{m.label}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-emerald-400">
                            {formatearMoneda(m.ingresos)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-red-400">
                            {formatearMoneda(m.egresos)}
                          </td>
                          <td className="py-2.5 pl-3 text-right tabular-nums font-semibold text-zinc-100">
                            {formatearMoneda(m.neto)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Ventas por Tipo de Servicio
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-zinc-800 text-zinc-500 text-[11px]">
                      <tr>
                        <th className="py-2 pr-3">Canal</th>
                        <th className="py-2 px-3 text-right">Órdenes</th>
                        <th className="py-2 pl-3 text-right">Recaudado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {informe.porTipoServicio.map((s) => (
                        <tr key={s.tipo}>
                          <td className="py-2.5 pr-3 font-medium text-zinc-200">{s.label}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-zinc-400">
                            {s.cantidad}
                          </td>
                          <td className="py-2.5 pl-3 text-right tabular-nums font-semibold text-zinc-100">
                            {formatearMoneda(s.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            {/* Composición de Ingresos y Egresos por Concepto */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-8 pb-7 border-b border-zinc-800/80">
              <div className="space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Ingresos por Concepto
                </h2>
                {informe.ingresosPorConcepto.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-4">Sin ingresos en este período.</p>
                ) : (
                  <div className="space-y-3">
                    {informe.ingresosPorConcepto.map((c) => (
                      <div key={c.motivo} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="text-zinc-200 font-medium">
                            {c.motivo} <span className="text-zinc-500">({c.cantidad})</span>
                          </span>
                          <span className="tabular-nums text-emerald-400 font-semibold">
                            {formatearMoneda(c.total)} · {c.porcentaje.toFixed(1)}%
                          </span>
                        </div>
                        <div className="h-1.5 bg-zinc-900 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-500/70 rounded-full"
                            style={{ width: `${Math.min(100, c.porcentaje)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Egresos por Motivo
                </h2>
                {informe.egresosPorMotivo.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-4">Sin egresos registrados en este período.</p>
                ) : (
                  <div className="space-y-3">
                    {informe.egresosPorMotivo.map((e) => (
                      <div key={e.motivo} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="text-zinc-200 font-medium">
                            {e.motivo} <span className="text-zinc-500">({e.cantidad})</span>
                          </span>
                          <span className="tabular-nums text-red-400 font-semibold">
                            {formatearMoneda(e.total)} · {e.porcentaje.toFixed(1)}%
                          </span>
                        </div>
                        <div className="h-1.5 bg-zinc-900 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-red-500/70 rounded-full"
                            style={{ width: `${Math.min(100, e.porcentaje)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Flujo Diario y Top Productos */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 pb-7 border-b border-zinc-800/80">
              <div className="lg:col-span-7 space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Flujo Diario (Ingresos vs Egresos)
                </h2>
                {informe.flujoDiario.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-4">Sin movimientos diarios en este rango.</p>
                ) : (
                  <div className="space-y-2.5">
                    {informe.flujoDiario.map((d) => (
                      <div key={d.fecha} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-zinc-300">{d.fecha}</span>
                          <div className="flex items-center gap-4 tabular-nums">
                            <span className="text-emerald-400">+{formatearMoneda(d.ingresos)}</span>
                            <span className="text-red-400">-{formatearMoneda(d.egresos)}</span>
                            <span
                              className={`font-semibold min-w-[85px] text-right ${
                                d.neto >= 0 ? "text-zinc-100" : "text-red-400"
                              }`}
                            >
                              {formatearMoneda(d.neto)}
                            </span>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-1 h-1.5">
                          <div className="bg-zinc-900 rounded-full overflow-hidden flex justify-end">
                            <div
                              className="h-full bg-emerald-500/70"
                              style={{ width: `${(d.ingresos / maxDiario) * 100}%` }}
                            />
                          </div>
                          <div className="bg-zinc-900 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-red-500/70"
                              style={{ width: `${(d.egresos / maxDiario) * 100}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Top Productos por Ingresos
                </h2>
                {informe.topProductos.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-4">Sin ventas de productos en este período.</p>
                ) : (
                  <div className="divide-y divide-zinc-800/60 text-xs">
                    {informe.topProductos.map((p, idx) => (
                      <div key={p.nombre} className="py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-zinc-500 mr-2 tabular-nums">#{idx + 1}</span>
                          <span className="text-zinc-200 font-medium truncate">{p.nombre}</span>
                        </div>
                        <div className="shrink-0 tabular-nums text-right">
                          <span className="text-zinc-400 mr-3">{p.cantidad} uds</span>
                          <span className="text-emerald-400 font-semibold">
                            {formatearMoneda(p.total)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Detalle Completo de Movimientos */}
            <section className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Detalle de Ingresos y Egresos ({informe.movimientos.length})
              </h2>
              {informe.movimientos.length === 0 ? (
                <p className="text-xs text-zinc-500 py-6">
                  No hay movimientos que coincidan con los filtros seleccionados.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-zinc-800 text-zinc-500 text-[11px] uppercase tracking-wider">
                      <tr>
                        <th className="py-2.5 pr-3">Fecha</th>
                        <th className="py-2.5 px-3">Tipo</th>
                        <th className="py-2.5 px-3">Motivo / Concepto</th>
                        <th className="py-2.5 px-3">Método</th>
                        <th className="py-2.5 px-3">Usuario</th>
                        <th className="py-2.5 pl-3 text-right">Monto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {informe.movimientos.map((m) => {
                        const infoMetodo = obtenerInfoMetodoPago(m.metodoPago || "efectivo");
                        const esIngreso = m.tipo === "ingreso";
                        return (
                          <tr key={m._id} className="hover:bg-zinc-900/30">
                            <td className="py-2.5 pr-3 text-zinc-400 whitespace-nowrap">
                              {formatearFechaHora(m.fechaHora)}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                                  esIngreso
                                    ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/25"
                                    : "bg-red-500/10 text-red-400 border-red-500/25"
                                }`}
                              >
                                {esIngreso ? "Ingreso" : "Egreso"}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-zinc-200">
                              <span>{m.motivo}</span>
                              {m.notas && (
                                <span className="block text-[11px] text-zinc-500">{m.notas}</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-zinc-400">{infoMetodo.label}</td>
                            <td className="py-2.5 px-3 text-zinc-500">{m.usuarioNombre || "-"}</td>
                            <td
                              className={`py-2.5 pl-3 text-right font-semibold tabular-nums whitespace-nowrap ${
                                esIngreso ? "text-emerald-400" : "text-red-400"
                              }`}
                            >
                              {esIngreso ? "+" : "-"}
                              {formatearMoneda(m.monto)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
