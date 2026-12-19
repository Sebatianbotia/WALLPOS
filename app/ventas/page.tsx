"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import {
  Search,
  FileSpreadsheet,
  FileText,
  PackagePlus,
  Eye,
  Trash2,
  X,
  Loader2,
  RotateCcw,
  ShoppingBag,
  Printer,
  ChevronDown,
  Check,
} from "lucide-react";
import { Venta, MetricasVentas, PeriodoFiltro, MetodoPago } from "@/types";
import {
  formatearMoneda,
  formatearFechaHora,
  obtenerInfoMetodoPago,
} from "@/lib/formatters";
import { exportarVentasAExcel, exportarVentasAPDF, exportarVentasACSV } from "@/lib/exportUtils";
import { obtenerConfiguracionComanda, imprimirComanda } from "@/lib/impresionComanda";

const METODOS_PAGO_OPCIONES = [
  { id: "todos", label: "Todos los métodos", dotClass: "bg-zinc-500" },
  { id: "efectivo", label: "Efectivo", dotClass: "bg-emerald-400" },
  { id: "transferencia", label: "Transferencia", dotClass: "bg-purple-400" },
] as const;

export default function RegistroVentas() {
  const [ventas, setVentas] = useState<Venta[]>([]);
  const [metricas, setMetricas] = useState<MetricasVentas>({
    totalRecaudado: 0,
    totalVentas: 0,
    ticketPromedio: 0,
    productosVendidos: 0,
  });
  const [cargando, setCargando] = useState(true);

  // Estados de Filtro
  const [periodo, setPeriodo] = useState<PeriodoFiltro>("hoy");
  const [fechaInicio, setFechaInicio] = useState("");
  const [fechaFin, setFechaFin] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [metodoPago, setMetodoPago] = useState<string>("todos");
  const [menuPagoAbierto, setMenuPagoAbierto] = useState(false);
  const menuPagoRef = useRef<HTMLDivElement | null>(null);

  // Modal Detalle
  const [ventaSeleccionada, setVentaSeleccionada] = useState<Venta | null>(null);

  // Anulación / Eliminación
  const [anulandoId, setAnulandoId] = useState<string | null>(null);

  // Cerrar dropdown de pago al hacer clic fuera o presionar Escape
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuPagoRef.current && !menuPagoRef.current.contains(e.target as Node)) {
        setMenuPagoAbierto(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuPagoAbierto(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Cargar Ventas
  const cargarVentas = useCallback(
    async (
      p: PeriodoFiltro = periodo,
      inicio: string = fechaInicio,
      fin: string = fechaFin,
      b: string = busqueda,
      mp: string = metodoPago
    ) => {
      setCargando(true);
      try {
        const params = new URLSearchParams();
        if (p && p !== "todos" && p !== "rango") {
          params.append("periodo", p);
        }
        if (p === "rango") {
          if (inicio) params.append("start", inicio);
          if (fin) params.append("end", fin);
        }
        if (b.trim()) params.append("search", b.trim());
        if (mp && mp !== "todos") params.append("metodoPago", mp);

        const res = await fetch(`/api/ventas?${params.toString()}`);
        if (res.ok) {
          const data = await res.json();
          setVentas(data.ventas || []);
          setMetricas(data.metricas || {
            totalRecaudado: 0,
            totalVentas: 0,
            ticketPromedio: 0,
            productosVendidos: 0,
          });
        }
      } catch (err) {
        console.error("Error al cargar ventas:", err);
      } finally {
        setCargando(false);
      }
    },
    [periodo, fechaInicio, fechaFin, busqueda, metodoPago]
  );

  useEffect(() => {
    cargarVentas(periodo, fechaInicio, fechaFin, busqueda, metodoPago);
  }, [periodo, metodoPago]);

  function handlePeriodoChange(nuevoPeriodo: PeriodoFiltro) {
    setPeriodo(nuevoPeriodo);
    if (nuevoPeriodo !== "rango") {
      setFechaInicio("");
      setFechaFin("");
    }
  }

  function handleBuscar(e: React.FormEvent) {
    e.preventDefault();
    cargarVentas(periodo, fechaInicio, fechaFin, busqueda, metodoPago);
  }

  function limpiarFiltros() {
    setPeriodo("hoy");
    setFechaInicio("");
    setFechaFin("");
    setBusqueda("");
    setMetodoPago("todos");
  }

  // Nombre legible del período actual para títulos de reportes
  const nombrePeriodoActual = useMemo(() => {
    switch (periodo) {
      case "hoy":
        return "Hoy";
      case "ayer":
        return "Ayer";
      case "semana":
        return "Esta Semana";
      case "mes":
        return "Este Mes";
      case "rango":
        return fechaInicio && fechaFin
          ? `${fechaInicio} al ${fechaFin}`
          : "Rango de Fechas";
      default:
        return "Todas las Ventas";
    }
  }, [periodo, fechaInicio, fechaFin]);

  // Anular venta
  async function anularVenta(id: string, codigo: string) {
    if (!confirm(`¿Estás seguro de anular la venta "${codigo}"? Esta acción no se puede deshacer.`)) {
      return;
    }
    setAnulandoId(id);
    try {
      const res = await fetch(`/api/ventas/${id}`, { method: "DELETE" });
      if (res.ok) {
        if (ventaSeleccionada?._id === id) {
          setVentaSeleccionada(null);
        }
        await cargarVentas();
      } else {
        alert("No se pudo anular la venta.");
      }
    } catch {
      alert("Error al anular la venta.");
    } finally {
      setAnulandoId(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col pb-24 md:pb-10">
      {/* Header minimalista */}
      <header className="sticky top-0 z-20 bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-800/80 px-4 py-4 md:px-8">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
              Historial de Ventas
            </h1>
            <p className="text-xs text-zinc-500 mt-0.5">
              Control de transacciones, métricas y reportes
            </p>
          </div>

          {/* Navegación y Botones de Exportación */}
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/"
              className="h-9 inline-flex items-center gap-2 px-3 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap"
              title="Ir al Punto de Venta"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-zinc-400" />
              <span>Punto de Venta</span>
            </Link>

            <Link
              href="/productos"
              className="h-9 inline-flex items-center gap-2 px-3 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap"
              title="Catálogo y Acompañantes"
            >
              <PackagePlus className="w-3.5 h-3.5 text-zinc-400" />
              <span>Catálogo</span>
            </Link>

            <div className="hidden sm:block h-4 w-px bg-zinc-800 mx-1" />

            <button
              onClick={() => exportarVentasAExcel(ventas, nombrePeriodoActual, metricas)}
              disabled={ventas.length === 0}
              className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
              title="Exportar a Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <button
              onClick={() => exportarVentasAPDF(ventas, nombrePeriodoActual, metricas)}
              disabled={ventas.length === 0}
              className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
              title="Exportar a PDF"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <button
              onClick={() => exportarVentasACSV(ventas, nombrePeriodoActual)}
              disabled={ventas.length === 0}
              className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
              title="Exportar a CSV (Blob nativo)"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content (Sin cards, estructura plana con divisores) */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 md:px-8 space-y-6">
        {/* MÉTRICAS PLANAS */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-y-5 lg:gap-y-0 lg:divide-x lg:divide-zinc-800/70 pb-6 border-b border-zinc-800/80">
          <div className="lg:pr-6">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Total Recaudado
            </p>
            <p className="text-2xl font-semibold tabular-nums text-emerald-400 tracking-tight mt-1.5">
              {formatearMoneda(metricas.totalRecaudado)}
            </p>
          </div>

          <div className="lg:px-6">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Ventas Registradas
            </p>
            <p className="text-2xl font-semibold tabular-nums text-zinc-100 tracking-tight mt-1.5">
              {metricas.totalVentas}{" "}
              <span className="text-xs font-normal text-zinc-500">transacciones</span>
            </p>
          </div>

          <div className="lg:px-6">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Ticket Promedio
            </p>
            <p className="text-2xl font-semibold tabular-nums text-zinc-100 tracking-tight mt-1.5">
              {formatearMoneda(metricas.ticketPromedio)}
            </p>
          </div>

          <div className="lg:pl-6">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Productos Vendidos
            </p>
            <p className="text-2xl font-semibold tabular-nums text-zinc-100 tracking-tight mt-1.5">
              {metricas.productosVendidos}{" "}
              <span className="text-xs font-normal text-zinc-500">unidades</span>
            </p>
          </div>
        </section>

        {/* BARRA DE FILTROS PERSONALIZADA */}
        <section className="pb-6 border-b border-zinc-800/80 space-y-4">
          {/* Segmentos de Período */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-zinc-900/60 border border-zinc-800/80">
              {[
                { id: "hoy", label: "Hoy" },
                { id: "ayer", label: "Ayer" },
                { id: "semana", label: "Esta Semana" },
                { id: "mes", label: "Este Mes" },
                { id: "rango", label: "Rango de Fechas" },
                { id: "todos", label: "Todas" },
              ].map((p) => {
                const activo = periodo === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handlePeriodoChange(p.id as PeriodoFiltro)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                      activo
                        ? "bg-zinc-800 text-zinc-100 shadow-sm"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            <div className="text-xs text-zinc-500 flex items-center gap-2">
              <span>Período:</span>
              <span className="text-zinc-200 font-medium">{nombrePeriodoActual}</span>
            </div>
          </div>

          {/* Selector de Rango de Fechas */}
          {periodo === "rango" && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <div className="flex items-center gap-2">
                <span className="text-xs text-zinc-500">Desde</span>
                <input
                  type="date"
                  value={fechaInicio}
                  onChange={(e) => setFechaInicio(e.target.value)}
                  className="bg-zinc-900/60 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-zinc-600 [color-scheme:dark]"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-zinc-500">Hasta</span>
                <input
                  type="date"
                  value={fechaFin}
                  onChange={(e) => setFechaFin(e.target.value)}
                  className="bg-zinc-900/60 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-zinc-600 [color-scheme:dark]"
                />
              </div>

              <button
                type="button"
                onClick={() => cargarVentas("rango", fechaInicio, fechaFin, busqueda, metodoPago)}
                className="px-3.5 py-1.5 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium rounded-lg transition-colors"
              >
                Aplicar rango
              </button>
            </div>
          )}

          {/* Búsqueda y Dropdown Personalizado de Método de Pago */}
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <form onSubmit={handleBuscar} className="w-full sm:w-80 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500" />
              <input
                type="text"
                placeholder="Buscar por código, cliente o producto..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="w-full h-9 bg-zinc-900/50 border border-zinc-800/90 rounded-lg pl-9 pr-8 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-600 focus:bg-zinc-900 transition-colors"
              />
              {busqueda && (
                <button
                  type="button"
                  onClick={() => {
                    setBusqueda("");
                    cargarVentas(periodo, fechaInicio, fechaFin, "", metodoPago);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>

            <div className="flex items-center justify-end gap-2">
              {/* Custom Payment Dropdown */}
              <div ref={menuPagoRef} className="relative flex-1 sm:flex-none">
                {(() => {
                  const seleccionado =
                    METODOS_PAGO_OPCIONES.find((m) => m.id === metodoPago) ||
                    METODOS_PAGO_OPCIONES[0];
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => setMenuPagoAbierto((prev) => !prev)}
                        aria-expanded={menuPagoAbierto}
                        className="w-full sm:w-52 h-9 px-3 rounded-lg bg-zinc-900/50 hover:bg-zinc-900 border border-zinc-800/90 hover:border-zinc-700 flex items-center justify-between gap-2 text-xs text-zinc-200 transition-colors"
                      >
                        <span className="flex items-center gap-2 truncate">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${seleccionado.dotClass}`}
                          />
                          <span className="text-zinc-500">Pago:</span>
                          <span className="truncate font-medium text-zinc-100">
                            {seleccionado.id === "todos" ? "Todos" : seleccionado.label}
                          </span>
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-zinc-500 shrink-0 transition-transform duration-150 ${
                            menuPagoAbierto ? "rotate-180 text-zinc-300" : ""
                          }`}
                        />
                      </button>

                      {menuPagoAbierto && (
                        <div className="absolute right-0 mt-1.5 w-full sm:w-56 bg-zinc-950/95 backdrop-blur-xl border border-zinc-800 rounded-xl shadow-2xl py-1.5 z-30">
                          {METODOS_PAGO_OPCIONES.map((op) => {
                            const activo = metodoPago === op.id;
                            return (
                              <button
                                key={op.id}
                                type="button"
                                onClick={() => {
                                  setMetodoPago(op.id);
                                  setMenuPagoAbierto(false);
                                }}
                                className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between transition-colors ${
                                  activo
                                    ? "bg-zinc-900 text-zinc-100 font-medium"
                                    : "text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200"
                                }`}
                              >
                                <span className="flex items-center gap-2.5">
                                  <span
                                    className={`w-2 h-2 rounded-full shrink-0 ${op.dotClass}`}
                                  />
                                  <span>{op.label}</span>
                                </span>
                                {activo && (
                                  <Check className="w-3.5 h-3.5 text-zinc-200 shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              <button
                type="button"
                onClick={limpiarFiltros}
                className="h-9 px-3 inline-flex items-center gap-1.5 text-zinc-400 hover:text-zinc-200 bg-zinc-900/50 hover:bg-zinc-900 border border-zinc-800/90 hover:border-zinc-700 rounded-lg text-xs font-medium transition-colors shrink-0"
                title="Reiniciar filtros"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Limpiar</span>
              </button>
            </div>
          </div>
        </section>

        {/* TABLA DE VENTAS SIN CARD */}
        <section>
          {cargando ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-500">
              <Loader2 className="w-6 h-6 animate-spin text-zinc-400" />
              <p className="text-xs">Consultando transacciones...</p>
            </div>
          ) : ventas.length === 0 ? (
            <div className="py-16 text-center space-y-2.5">
              <h3 className="text-sm font-medium text-zinc-300">
                Sin ventas registradas en {nombrePeriodoActual.toLowerCase()}
              </h3>
              <p className="text-xs text-zinc-500">
                No hay transacciones que coincidan con los filtros activos.
              </p>
              {periodo !== "todos" && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPeriodo("todos");
                      setFechaInicio("");
                      setFechaFin("");
                      setBusqueda("");
                      setMetodoPago("todos");
                    }}
                    className="px-3.5 py-1.5 rounded-lg border border-zinc-800 hover:border-zinc-700 text-xs text-zinc-300 hover:text-white transition-colors"
                  >
                    Ver todas las ventas
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 text-zinc-500 font-medium uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 pr-4">Código</th>
                    <th className="py-3 px-4">Fecha y Hora</th>
                    <th className="py-3 px-4">Cliente</th>
                    <th className="py-3 px-4">Método de Pago</th>
                    <th className="py-3 px-4">Items</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 pl-4 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {ventas.map((v) => {
                    const infoPago = obtenerInfoMetodoPago(v.metodoPago);
                    const cantTotal = v.items?.reduce((s, it) => s + (it.cantidad || 0), 0) || 0;

                    return (
                      <tr key={v._id} className="hover:bg-zinc-900/40 transition-colors">
                        <td className="py-3.5 pr-4 font-mono font-semibold text-zinc-200">
                          {v.codigo || "-"}
                        </td>
                        <td className="py-3.5 px-4 text-zinc-400">
                          {formatearFechaHora(v.fechaHora)}
                        </td>
                        <td className="py-3.5 px-4 font-medium text-zinc-200">
                          {v.cliente || "Consumidor Final"}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-medium border ${infoPago.colorClass}`}
                          >
                            {infoPago.label}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-zinc-400">
                          <span className="text-zinc-200">{cantTotal}</span> items
                        </td>
                        <td className="py-3.5 px-4 text-right font-semibold tabular-nums text-emerald-400 text-sm">
                          {formatearMoneda(v.total)}
                        </td>
                        <td className="py-3.5 pl-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => setVentaSeleccionada(v)}
                              className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
                              title="Ver detalle de la venta"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              disabled={anulandoId === v._id}
                              onClick={() => anularVenta(v._id, v.codigo)}
                              className="p-1.5 rounded-md text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50"
                              title="Anular venta"
                            >
                              {anulandoId === v._id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {/* MODAL DETALLE DE VENTA */}
      {ventaSeleccionada && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl max-w-lg w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div>
                <h3 className="text-base font-semibold text-zinc-100">
                  Venta {ventaSeleccionada.codigo}
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {formatearFechaHora(ventaSeleccionada.fechaHora)}
                </p>
              </div>

              <button
                onClick={() => setVentaSeleccionada(null)}
                className="text-zinc-500 hover:text-zinc-300 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Datos Generales */}
            <div className="grid grid-cols-2 gap-3 text-xs pb-4 border-b border-zinc-800/80">
              <div>
                <span className="text-zinc-500 block">Cliente</span>
                <span className="font-medium text-zinc-200 mt-0.5 block">
                  {ventaSeleccionada.cliente || "Consumidor Final"}
                </span>
              </div>
              <div>
                <span className="text-zinc-500 block">Método de pago</span>
                <span className="font-medium text-zinc-200 capitalize mt-0.5 block">
                  {ventaSeleccionada.metodoPago}
                </span>
              </div>
              {ventaSeleccionada.notas && (
                <div className="col-span-2 pt-2">
                  <span className="text-zinc-500 block">Notas</span>
                  <span className="text-zinc-300 italic">{ventaSeleccionada.notas}</span>
                </div>
              )}
            </div>

            {/* Desglose de Productos */}
            <div className="space-y-2">
              <h4 className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                Desglose de Productos
              </h4>
              <div className="max-h-56 overflow-y-auto divide-y divide-zinc-800/70 pr-1">
                {ventaSeleccionada.items?.map((it, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-medium text-zinc-200">{it.nombre}</p>
                      {Array.isArray(it.acompanantes) && it.acompanantes.length > 0 && (
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5 text-[11px] text-zinc-400">
                          {it.acompanantes.map((a, i) => (
                            <span key={i}>
                              {a.grupo}: <span className="text-zinc-200">{a.opcion}</span>
                            </span>
                          ))}
                        </div>
                      )}
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        {it.cantidad} x {formatearMoneda(it.precioUnitario)}
                      </p>
                    </div>
                    <span className="font-semibold tabular-nums text-zinc-100">
                      {formatearMoneda(it.subtotal)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {ventaSeleccionada.valorDomicilio ? (
              <div className="pt-3 border-t border-zinc-800 flex justify-between text-xs text-zinc-300">
                <span>Domicilio</span>
                <span className="tabular-nums">
                  {formatearMoneda(ventaSeleccionada.valorDomicilio)}
                </span>
              </div>
            ) : null}

            {/* Total General */}
            <div className="pt-3 border-t border-zinc-800 flex justify-between items-center">
              <span className="text-sm font-medium text-zinc-300">Total Venta</span>
              <span className="text-xl font-semibold tabular-nums text-emerald-400">
                {formatearMoneda(ventaSeleccionada.total)}
              </span>
            </div>

            <div className="text-xs space-y-1">
              {ventaSeleccionada.pagos?.map((p) => (
                <div key={p.metodoPago} className="flex justify-between text-zinc-400">
                  <span>{obtenerInfoMetodoPago(p.metodoPago).label}</span>
                  <span className="tabular-nums text-zinc-200">{formatearMoneda(p.monto)}</span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const cfg = await obtenerConfiguracionComanda();
                    imprimirComanda(ventaSeleccionada, {
                      ...cfg,
                      tituloComanda: "FACTURA DE VENTA",
                      incluirPrecios: true,
                    });
                  }}
                  className="py-2 px-3 bg-zinc-800/80 hover:bg-zinc-700/80 border border-zinc-700/70 text-zinc-200 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5"
                  title="Imprimir factura con precios"
                >
                  <FileText className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Imprimir Factura</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const cfg = await obtenerConfiguracionComanda();
                    imprimirComanda(ventaSeleccionada, {
                      ...cfg,
                      tituloComanda: cfg.tituloComanda || "COMANDA DE COCINA",
                      incluirPrecios: false,
                    });
                  }}
                  className="py-2 px-3 bg-zinc-800/80 hover:bg-zinc-700/80 border border-zinc-700/70 text-zinc-200 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5"
                  title="Reimprimir comanda para cocina"
                >
                  <Printer className="w-3.5 h-3.5 text-amber-400" />
                  <span>Comanda Cocina</span>
                </button>
              </div>
              <button
                onClick={() => setVentaSeleccionada(null)}
                className="py-2 px-4 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium rounded-lg transition-colors"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
