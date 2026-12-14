"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import {
  Search,
  Plus,
  Minus,
  Trash2,
  X,
  Loader2,
  RotateCcw,
  ChevronDown,
  Check,
  ShoppingBag,
  Receipt,
} from "lucide-react";
import {
  MovimientoCaja,
  MetricasCaja,
  PeriodoFiltro,
  TipoMovimientoCaja,
  MetodoPago,
} from "@/types";
import {
  formatearMoneda,
  formatearFechaHora,
  obtenerInfoMetodoPago,
} from "@/lib/formatters";
import PedidosParaLlevarPanel from "@/components/PedidosParaLlevarPanel";
import { useAuth } from "@/components/AuthProvider";
import { hasPermission } from "@/lib/roles";

const METODOS_PAGO_OPCIONES = [
  { id: "todos", label: "Todos los métodos", dotClass: "bg-zinc-500" },
  { id: "efectivo", label: "Efectivo", dotClass: "bg-emerald-400" },
  { id: "transferencia", label: "Transferencia", dotClass: "bg-purple-400" },
] as const;

const TIPOS_OPCIONES = [
  { id: "todos", label: "Todos los movimientos", dotClass: "bg-zinc-500" },
  { id: "ingreso", label: "Solo ingresos", dotClass: "bg-emerald-400" },
  { id: "egreso", label: "Solo egresos", dotClass: "bg-red-400" },
] as const;

const MOTIVOS_SUGERIDOS: Record<TipoMovimientoCaja, string[]> = {
  ingreso: ["Base inicial de caja", "Ingreso adicional", "Ajuste a favor", "Aporte de socio"],
  egreso: ["Compra de insumos", "Pago a proveedor", "Domicilio / Transporte", "Retiro de caja"],
};

export default function PaginaCaja() {
  const { user } = useAuth();
  const puedeVerVentas = hasPermission(user?.rol, "ver_ventas");
  const [vistaCaja, setVistaCaja] = useState<"movimientos" | "para_llevar">("movimientos");
  const [pendientesParaLlevar, setPendientesParaLlevar] = useState(0);
  const [movimientos, setMovimientos] = useState<MovimientoCaja[]>([]);
  const [metricas, setMetricas] = useState<MetricasCaja>({
    totalIngresos: 0,
    totalIngresosEfectivo: 0,
    totalIngresosTransferencia: 0,
    totalEgresos: 0,
    gananciaNeta: 0,
    efectivoEnCaja: 0,
    totalMovimientos: 0,
  });
  const [cargando, setCargando] = useState(true);

  // Filtros
  const [periodo, setPeriodo] = useState<PeriodoFiltro>("hoy");
  const [fechaInicio, setFechaInicio] = useState("");
  const [fechaFin, setFechaFin] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [tipoFiltro, setTipoFiltro] = useState<string>("todos");
  const [metodoPago, setMetodoPago] = useState<string>("todos");

  // Dropdowns personalizados
  const [menuTipoAbierto, setMenuTipoAbierto] = useState(false);
  const [menuPagoAbierto, setMenuPagoAbierto] = useState(false);
  const menuTipoRef = useRef<HTMLDivElement | null>(null);
  const menuPagoRef = useRef<HTMLDivElement | null>(null);

  // Modal nuevo movimiento
  const [modalAbierto, setModalAbierto] = useState(false);
  const [nuevoTipo, setNuevoTipo] = useState<TipoMovimientoCaja>("egreso");
  const [nuevoMonto, setNuevoMonto] = useState("");
  const [nuevoMotivo, setNuevoMotivo] = useState("");
  const [nuevoMetodo, setNuevoMetodo] = useState<MetodoPago>("efectivo");
  const [nuevasNotas, setNuevasNotas] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  // Eliminación
  const [eliminandoId, setEliminandoId] = useState<string | null>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuTipoRef.current && !menuTipoRef.current.contains(e.target as Node)) {
        setMenuTipoAbierto(false);
      }
      if (menuPagoRef.current && !menuPagoRef.current.contains(e.target as Node)) {
        setMenuPagoAbierto(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenuTipoAbierto(false);
        setMenuPagoAbierto(false);
        if (!guardando) setModalAbierto(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [guardando]);

  const cargarMovimientos = useCallback(
    async (
      p: PeriodoFiltro = periodo,
      inicio: string = fechaInicio,
      fin: string = fechaFin,
      b: string = busqueda,
      t: string = tipoFiltro,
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
        if (t && t !== "todos") params.append("tipo", t);
        if (mp && mp !== "todos") params.append("metodoPago", mp);

        const res = await fetch(`/api/caja?${params.toString()}`);
        if (res.ok) {
          const data = await res.json();
          setMovimientos(data.movimientos || []);
          if (data.metricas) {
            setMetricas(data.metricas);
          }
        }
      } catch (err) {
        console.error("Error al cargar movimientos de caja:", err);
      } finally {
        setCargando(false);
      }
    },
    [periodo, fechaInicio, fechaFin, busqueda, tipoFiltro, metodoPago]
  );

  useEffect(() => {
    cargarMovimientos(periodo, fechaInicio, fechaFin, busqueda, tipoFiltro, metodoPago);
  }, [periodo, tipoFiltro, metodoPago]);

  useEffect(() => {
    fetch("/api/ordenes?scope=llevar_caja", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.pedidos)) {
          setPendientesParaLlevar(
            data.pedidos.filter((p: { estado: string }) => p.estado !== "pagada").length
          );
        }
      })
      .catch(() => {});
  }, []);

  function handlePeriodoChange(nuevoPeriodo: PeriodoFiltro) {
    setPeriodo(nuevoPeriodo);
    if (nuevoPeriodo !== "rango") {
      setFechaInicio("");
      setFechaFin("");
    }
  }

  function handleBuscar(e: React.FormEvent) {
    e.preventDefault();
    cargarMovimientos(periodo, fechaInicio, fechaFin, busqueda, tipoFiltro, metodoPago);
  }

  function limpiarFiltros() {
    setPeriodo("hoy");
    setFechaInicio("");
    setFechaFin("");
    setBusqueda("");
    setTipoFiltro("todos");
    setMetodoPago("todos");
  }

  function abrirModal(tipoInicial: TipoMovimientoCaja) {
    setNuevoTipo(tipoInicial);
    setNuevoMonto("");
    setNuevoMotivo("");
    setNuevoMetodo("efectivo");
    setNuevasNotas("");
    setErrorForm(null);
    setModalAbierto(true);
  }

  async function registrarMovimiento(e: React.FormEvent) {
    e.preventDefault();
    if (guardando) return;

    const montoNum = Number(nuevoMonto);
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      setErrorForm("Ingresa un monto válido mayor a cero.");
      return;
    }

    if (!nuevoMotivo.trim()) {
      setErrorForm("Debes escribir un motivo.");
      return;
    }

    setGuardando(true);
    setErrorForm(null);
    try {
      const res = await fetch("/api/caja", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipo: nuevoTipo,
          monto: montoNum,
          motivo: nuevoMotivo.trim(),
          metodoPago: nuevoMetodo,
          notas: nuevasNotas.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "No se pudo registrar el movimiento.");
      }

      setModalAbierto(false);
      await cargarMovimientos(periodo, fechaInicio, fechaFin, busqueda, tipoFiltro, metodoPago);
    } catch (err: any) {
      setErrorForm(err?.message || "Error al guardar el movimiento.");
    } finally {
      setGuardando(false);
    }
  }

  async function eliminarMovimiento(mov: MovimientoCaja) {
    if (mov.origen === "venta") return;
    if (
      !confirm(
        `¿Eliminar este ${mov.tipo} de ${formatearMoneda(mov.monto)} ("${mov.motivo}")?`
      )
    ) {
      return;
    }

    setEliminandoId(mov._id);
    try {
      const res = await fetch(`/api/caja/${mov._id}`, { method: "DELETE" });
      if (res.ok) {
        await cargarMovimientos(
          periodo,
          fechaInicio,
          fechaFin,
          busqueda,
          tipoFiltro,
          metodoPago
        );
      } else {
        const data = await res.json();
        alert(data?.error || "No se pudo eliminar el movimiento.");
      }
    } catch {
      alert("Error de conexión al eliminar el movimiento.");
    } finally {
      setEliminandoId(null);
    }
  }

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
        return "Todos";
    }
  }, [periodo, fechaInicio, fechaFin]);

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col pb-24 md:pb-10">
      {/* Header minimalista */}
      <header className="sticky top-0 z-20 bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-800/80 px-4 py-4 md:px-8">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
              Caja
            </h1>
            <p className="text-xs text-zinc-500 mt-0.5">
              Control de entradas por ventas, otros ingresos y salidas con motivo
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/"
              className="h-9 inline-flex items-center gap-2 px-3 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-zinc-400" />
              <span>Para Llevar</span>
            </Link>
            {puedeVerVentas && (
              <Link
                href="/ventas"
                className="h-9 inline-flex items-center gap-2 px-3 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Receipt className="w-3.5 h-3.5 text-zinc-400" />
                <span>Ventas</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Contenido plano sin cards */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 md:px-8 space-y-6">
        {/* Pestañas de Caja */}
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-zinc-900/70 border border-zinc-800/90">
          <button
            type="button"
            onClick={() => setVistaCaja("movimientos")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              vistaCaja === "movimientos"
                ? "bg-zinc-100 text-zinc-950"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Movimientos de Caja
          </button>
          <button
            type="button"
            onClick={() => setVistaCaja("para_llevar")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-2 ${
              vistaCaja === "para_llevar"
                ? "bg-zinc-100 text-zinc-950"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <span>Pedidos Para Llevar / Domicilio</span>
            {pendientesParaLlevar > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-zinc-950">
                {pendientesParaLlevar}
              </span>
            )}
          </button>
        </div>

        {vistaCaja === "para_llevar" ? (
          <PedidosParaLlevarPanel
            onCobroExitoso={() => cargarMovimientos()}
            onPendientesChange={setPendientesParaLlevar}
          />
        ) : (
          <>
        {/* Métricas planas */}
        <section className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-x-4 gap-y-5 xl:gap-x-0 xl:gap-y-0 xl:divide-x xl:divide-zinc-800/70 pb-6 border-b border-zinc-800/80">
          <div className="xl:pr-5 min-w-0 flex flex-col justify-between">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 truncate">
              Efectivo ({nombrePeriodoActual})
            </p>
            <p className="text-xl xl:text-2xl font-semibold tabular-nums text-emerald-400 tracking-tight mt-1.5 truncate">
              {formatearMoneda(metricas.totalIngresosEfectivo)}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1 truncate">
              Ingresos en efectivo
            </p>
          </div>

          <div className="xl:px-5 min-w-0 flex flex-col justify-between">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 truncate">
              Transferencia ({nombrePeriodoActual})
            </p>
            <p className="text-xl xl:text-2xl font-semibold tabular-nums text-purple-400 tracking-tight mt-1.5 truncate">
              {formatearMoneda(metricas.totalIngresosTransferencia)}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1 truncate">
              Ingresos por transferencia
            </p>
          </div>

          <div className="xl:px-5 min-w-0 flex flex-col justify-between">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 truncate">
              Egresos ({nombrePeriodoActual})
            </p>
            <p className="text-xl xl:text-2xl font-semibold tabular-nums text-red-400 tracking-tight mt-1.5 truncate">
              {formatearMoneda(metricas.totalEgresos)}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1 truncate">
              Salidas registradas
            </p>
          </div>

          <div className="xl:px-5 min-w-0 flex flex-col justify-between">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 truncate">
              Ganancia Neta ({nombrePeriodoActual})
            </p>
            <p
              className={`text-xl xl:text-2xl font-semibold tabular-nums tracking-tight mt-1.5 truncate ${
                metricas.gananciaNeta >= 0 ? "text-zinc-100" : "text-red-400"
              }`}
            >
              {formatearMoneda(metricas.gananciaNeta)}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1 truncate">
              Ingresos − Egresos
            </p>
          </div>

          <div className="xl:pl-5 min-w-0 flex flex-col justify-between">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 truncate">
              Efectivo en Caja
            </p>
            <p
              className={`text-xl xl:text-2xl font-semibold tabular-nums tracking-tight mt-1.5 truncate ${
                metricas.efectivoEnCaja >= 0 ? "text-zinc-100" : "text-red-400"
              }`}
            >
              {formatearMoneda(metricas.efectivoEnCaja)}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1 truncate">
              Acumulado en cajón
            </p>
          </div>
        </section>

        {/* Barra de Filtros */}
        <section className="pb-6 border-b border-zinc-800/80 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-zinc-900/60 border border-zinc-800/80">
              {[
                { id: "hoy", label: "Hoy" },
                { id: "ayer", label: "Ayer" },
                { id: "semana", label: "Esta Semana" },
                { id: "mes", label: "Este Mes" },
                { id: "rango", label: "Rango de Fechas" },
                { id: "todos", label: "Todos" },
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

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => abrirModal("ingreso")}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Registrar Ingreso</span>
              </button>
              <button
                type="button"
                onClick={() => abrirModal("egreso")}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-medium bg-red-600 hover:bg-red-500 text-white rounded-lg transition-colors whitespace-nowrap"
              >
                <Minus className="w-3.5 h-3.5" />
                <span>Registrar Egreso</span>
              </button>
            </div>
          </div>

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
                onClick={() =>
                  cargarMovimientos(
                    "rango",
                    fechaInicio,
                    fechaFin,
                    busqueda,
                    tipoFiltro,
                    metodoPago
                  )
                }
                className="px-3.5 py-1.5 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium rounded-lg transition-colors"
              >
                Aplicar rango
              </button>
            </div>
          )}

          {/* Búsqueda y Dropdowns Personalizados */}
          <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            <form onSubmit={handleBuscar} className="w-full md:w-80 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500" />
              <input
                type="text"
                placeholder="Buscar por motivo, venta o nota..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="w-full h-9 bg-zinc-900/50 border border-zinc-800/90 rounded-lg pl-9 pr-8 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-600 focus:bg-zinc-900 transition-colors"
              />
              {busqueda && (
                <button
                  type="button"
                  onClick={() => {
                    setBusqueda("");
                    cargarMovimientos(
                      periodo,
                      fechaInicio,
                      fechaFin,
                      "",
                      tipoFiltro,
                      metodoPago
                    );
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>

            <div className="flex flex-wrap items-center justify-end gap-2">
              {/* Dropdown Tipo */}
              <div ref={menuTipoRef} className="relative">
                {(() => {
                  const sel =
                    TIPOS_OPCIONES.find((t) => t.id === tipoFiltro) || TIPOS_OPCIONES[0];
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => setMenuTipoAbierto((v) => !v)}
                        aria-expanded={menuTipoAbierto}
                        className="h-9 px-3 rounded-lg bg-zinc-900/50 hover:bg-zinc-900 border border-zinc-800/90 hover:border-zinc-700 flex items-center gap-2 text-xs text-zinc-200 transition-colors"
                      >
                        <span className={`w-2 h-2 rounded-full ${sel.dotClass}`} />
                        <span className="text-zinc-500">Tipo:</span>
                        <span className="font-medium text-zinc-100">
                          {sel.id === "todos"
                            ? "Todos"
                            : sel.id === "ingreso"
                            ? "Ingresos"
                            : "Egresos"}
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-zinc-500 transition-transform ${
                            menuTipoAbierto ? "rotate-180 text-zinc-300" : ""
                          }`}
                        />
                      </button>

                      {menuTipoAbierto && (
                        <div className="absolute right-0 mt-1.5 w-52 bg-zinc-950/95 backdrop-blur-xl border border-zinc-800 rounded-xl shadow-2xl py-1.5 z-30">
                          {TIPOS_OPCIONES.map((op) => {
                            const activo = tipoFiltro === op.id;
                            return (
                              <button
                                key={op.id}
                                type="button"
                                onClick={() => {
                                  setTipoFiltro(op.id);
                                  setMenuTipoAbierto(false);
                                }}
                                className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between transition-colors ${
                                  activo
                                    ? "bg-zinc-900 text-zinc-100 font-medium"
                                    : "text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200"
                                }`}
                              >
                                <span className="flex items-center gap-2.5">
                                  <span className={`w-2 h-2 rounded-full ${op.dotClass}`} />
                                  <span>{op.label}</span>
                                </span>
                                {activo && <Check className="w-3.5 h-3.5 text-zinc-200" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              {/* Dropdown Método de Pago */}
              <div ref={menuPagoRef} className="relative">
                {(() => {
                  const sel =
                    METODOS_PAGO_OPCIONES.find((m) => m.id === metodoPago) ||
                    METODOS_PAGO_OPCIONES[0];
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => setMenuPagoAbierto((v) => !v)}
                        aria-expanded={menuPagoAbierto}
                        className="h-9 px-3 rounded-lg bg-zinc-900/50 hover:bg-zinc-900 border border-zinc-800/90 hover:border-zinc-700 flex items-center gap-2 text-xs text-zinc-200 transition-colors"
                      >
                        <span className={`w-2 h-2 rounded-full ${sel.dotClass}`} />
                        <span className="text-zinc-500">Pago:</span>
                        <span className="font-medium text-zinc-100">
                          {sel.id === "todos" ? "Todos" : sel.label}
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-zinc-500 transition-transform ${
                            menuPagoAbierto ? "rotate-180 text-zinc-300" : ""
                          }`}
                        />
                      </button>

                      {menuPagoAbierto && (
                        <div className="absolute right-0 mt-1.5 w-52 bg-zinc-950/95 backdrop-blur-xl border border-zinc-800 rounded-xl shadow-2xl py-1.5 z-30">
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
                                  <span className={`w-2 h-2 rounded-full ${op.dotClass}`} />
                                  <span>{op.label}</span>
                                </span>
                                {activo && <Check className="w-3.5 h-3.5 text-zinc-200" />}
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
                className="h-9 px-3 inline-flex items-center gap-1.5 text-zinc-400 hover:text-zinc-200 bg-zinc-900/50 hover:bg-zinc-900 border border-zinc-800/90 hover:border-zinc-700 rounded-lg text-xs font-medium transition-colors"
                title="Reiniciar filtros"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Limpiar</span>
              </button>
            </div>
          </div>
        </section>

        {/* Tabla plana de movimientos */}
        <section>
          {cargando ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-500">
              <Loader2 className="w-6 h-6 animate-spin text-zinc-400" />
              <p className="text-xs">Consultando movimientos...</p>
            </div>
          ) : movimientos.length === 0 ? (
            <div className="py-16 text-center space-y-2.5">
              <h3 className="text-sm font-medium text-zinc-300">
                Sin movimientos de caja en {nombrePeriodoActual.toLowerCase()}
              </h3>
              <p className="text-xs text-zinc-500">
                Las ventas se registran aquí automáticamente y puedes agregar ingresos o
                egresos manuales.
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
                      setTipoFiltro("todos");
                      setMetodoPago("todos");
                    }}
                    className="px-3.5 py-1.5 rounded-lg border border-zinc-800 hover:border-zinc-700 text-xs text-zinc-300 hover:text-white transition-colors"
                  >
                    Ver todos los movimientos
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 text-zinc-500 font-medium uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 pr-4">Fecha y Hora</th>
                    <th className="py-3 px-4">Tipo</th>
                    <th className="py-3 px-4">Motivo</th>
                    <th className="py-3 px-4">Método</th>
                    <th className="py-3 px-4 text-right">Monto</th>
                    <th className="py-3 pl-4 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {movimientos.map((m) => {
                    const esIngreso = m.tipo === "ingreso";
                    const infoPago = obtenerInfoMetodoPago(m.metodoPago || "efectivo");

                    return (
                      <tr key={m._id} className="hover:bg-zinc-900/40 transition-colors">
                        <td className="py-3.5 pr-4 text-zinc-400 whitespace-nowrap">
                          {formatearFechaHora(m.fechaHora)}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="inline-flex items-center gap-2 text-xs font-medium">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                esIngreso ? "bg-emerald-400" : "bg-red-400"
                              }`}
                            />
                            <span className={esIngreso ? "text-emerald-300" : "text-red-300"}>
                              {esIngreso ? "Ingreso" : "Egreso"}
                            </span>
                            <span className="text-[11px] text-zinc-500 font-normal">
                              · {m.origen === "venta" ? "Venta" : "Manual"}
                            </span>
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-zinc-200">{m.motivo}</p>
                          {m.notas && (
                            <p className="text-[11px] text-zinc-500 mt-0.5">{m.notas}</p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-zinc-300 whitespace-nowrap">
                          {infoPago.label}
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right font-semibold tabular-nums text-sm whitespace-nowrap ${
                            esIngreso ? "text-emerald-400" : "text-red-400"
                          }`}
                        >
                          {esIngreso ? "+" : "-"} {formatearMoneda(m.monto)}
                        </td>
                        <td className="py-3.5 pl-4 text-right whitespace-nowrap">
                          {m.origen === "venta" ? (
                            <Link
                              href="/ventas"
                              className="text-[11px] text-zinc-500 hover:text-zinc-300 transition-colors"
                              title="Gestionar desde Registro de Ventas"
                            >
                              Ver venta
                            </Link>
                          ) : (
                            <button
                              type="button"
                              disabled={eliminandoId === m._id}
                              onClick={() => eliminarMovimiento(m)}
                              className="p-1.5 rounded-md text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50"
                              title="Eliminar movimiento"
                            >
                              {eliminandoId === m._id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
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

      {/* Modal Nuevo Movimiento */}
      {modalAbierto && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !guardando) setModalAbierto(false);
          }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl max-w-md w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div>
                <h3 className="text-base font-semibold text-zinc-100">
                  Registrar Movimiento en Caja
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Registra una entrada adicional o una salida con motivo
                </p>
              </div>
              <button
                type="button"
                disabled={guardando}
                onClick={() => setModalAbierto(false)}
                className="text-zinc-500 hover:text-zinc-300 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={registrarMovimiento} className="space-y-4">
              {errorForm && (
                <div className="border-l-2 border-red-500 pl-3 py-1 text-xs text-red-300">
                  {errorForm}
                </div>
              )}

              {/* Selector Ingreso / Egreso */}
              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                  Tipo de movimiento
                </label>
                <div className="inline-flex w-full p-1 rounded-lg bg-zinc-950 border border-zinc-800">
                  {(["ingreso", "egreso"] as const).map((t) => {
                    const activo = nuevoTipo === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setNuevoTipo(t)}
                        className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-colors ${
                          activo
                            ? t === "ingreso"
                              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                              : "bg-red-500/20 text-red-300 border border-red-500/30"
                            : "text-zinc-400 hover:text-zinc-200 border border-transparent"
                        }`}
                      >
                        {t === "ingreso" ? "Ingreso (Entrada)" : "Egreso (Salida)"}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Monto */}
              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                  Monto ($)
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  step="any"
                  placeholder="Ej. 25000"
                  value={nuevoMonto}
                  onChange={(e) => setNuevoMonto(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm font-semibold tabular-nums text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                />
              </div>

              {/* Motivo */}
              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                  Motivo
                </label>
                <input
                  type="text"
                  required
                  placeholder={
                    nuevoTipo === "egreso"
                      ? "Ej. Compra de hielo, pago de domicilio..."
                      : "Ej. Base inicial de caja, ingreso extra..."
                  }
                  value={nuevoMotivo}
                  onChange={(e) => setNuevoMotivo(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {MOTIVOS_SUGERIDOS[nuevoTipo].map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => setNuevoMotivo(sug)}
                      className="text-[11px] text-zinc-400 hover:text-zinc-100 px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 hover:border-zinc-700 transition-colors"
                    >
                      {sug}
                    </button>
                  ))}
                </div>
              </div>

              {/* Método de pago */}
              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                  Método
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { id: "efectivo", label: "Efectivo" },
                    { id: "transferencia", label: "Transferencia" },
                  ].map((mp) => (
                    <button
                      key={mp.id}
                      type="button"
                      onClick={() => setNuevoMetodo(mp.id as MetodoPago)}
                      className={`h-8 px-3 rounded-lg text-xs font-medium border text-left transition-colors ${
                        nuevoMetodo === mp.id
                          ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                          : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {mp.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Notas */}
              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                  Notas (opcional)
                </label>
                <input
                  type="text"
                  placeholder="Detalle adicional..."
                  value={nuevasNotas}
                  onChange={(e) => setNuevasNotas(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  disabled={guardando}
                  onClick={() => setModalAbierto(false)}
                  className="py-2 px-4 border border-zinc-800 hover:bg-zinc-800 text-zinc-300 text-xs font-medium rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardando}
                  className="py-2 px-4 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {guardando && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {nuevoTipo === "ingreso" ? "Guardar Ingreso" : "Guardar Egreso"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
