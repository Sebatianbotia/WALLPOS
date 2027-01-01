"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  Printer,
  Receipt,
  Eye,
  DollarSign,
  Pencil,
  Trash2,
  RotateCcw,
  Loader2,
  X,
  Search,
  ShoppingBag,
  Truck,
} from "lucide-react";
import { MetodoPago, PagoParcial, Venta } from "@/types";
import { formatearMoneda, formatearFechaHora, obtenerInfoMetodoPago } from "@/lib/formatters";
import {
  obtenerConfiguracionComanda,
  imprimirComanda,
  encolarImpresionComandaVenta,
} from "@/lib/impresionComanda";
import PagoMixtoInputs from "@/components/PagoMixtoInputs";
import { repartirPagoMixto } from "@/lib/pagos";
import { useAuth } from "@/components/AuthProvider";
import { rolParaImpresion } from "@/lib/sedesCliente";

export interface PedidoLlevarItem {
  itemId: string;
  idProducto: string;
  nombre: string;
  precioUnitario: number;
  cantidad: number;
  subtotal: number;
  acompanantes?: { grupo: string; opcion: string }[];
  notas?: string;
}

export interface PedidoLlevarResumen {
  _id: string;
  ordenId: string;
  ventaId?: string;
  codigo: string;
  codigoOrden: string;
  tipoServicio: "llevar" | "domicilio";
  cliente: string;
  notas?: string;
  estado: "abierta" | "cuenta_pedida" | "pagada";
  fechaHora: string;
  items: PedidoLlevarItem[];
  subtotal: number;
  descuento: number;
  propina: number;
  valorDomicilio: number;
  total: number;
  metodoPago?: MetodoPago;
  pagos?: PagoParcial[];
  meseroNombre?: string;
  cajeroNombre?: string;
}

interface Props {
  onEditar: (pedido: PedidoLlevarResumen) => void;
  onCobroExitoso?: () => void;
  onPendientesChange?: (count: number) => void;
}

export default function PedidosParaLlevarPanel({
  onEditar,
  onCobroExitoso,
  onPendientesChange,
}: Props) {
  const { user } = useAuth();
  const [pedidos, setPedidos] = useState<PedidoLlevarResumen[]>([]);
  const [cargando, setCargando] = useState(true);
  const [filtroEstado, setFiltroEstado] = useState<"todos" | "pendientes" | "pagadas">("todos");
  const [busqueda, setBusqueda] = useState("");
  const [pedidoDetalle, setPedidoDetalle] = useState<PedidoLlevarResumen | null>(null);
  const [pedidoCobrar, setPedidoCobrar] = useState<PedidoLlevarResumen | null>(null);

  const [pedidoCancelar, setPedidoCancelar] = useState<PedidoLlevarResumen | null>(null);
  const [cancelando, setCancelando] = useState(false);
  const [errorCancelar, setErrorCancelar] = useState<string | null>(null);

  // Estado cobro modal
  const [metodoPago, setMetodoPago] = useState<MetodoPago>("efectivo");
  const [efectivoMixto, setEfectivoMixto] = useState<number>(0);
  const [montoRecibido, setMontoRecibido] = useState<number>(0);
  const [descuentoTipo, setDescuentoTipo] = useState<"monto" | "porcentaje">("monto");
  const [descuentoValor, setDescuentoValor] = useState<number>(0);
  const [valorDomicilio, setValorDomicilio] = useState<number>(0);
  const [cobrando, setCobrando] = useState(false);

  const cargarPedidos = useCallback(async () => {
    setCargando(true);
    try {
      const res = await fetch("/api/ordenes?scope=llevar_caja", {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        const lista: PedidoLlevarResumen[] = Array.isArray(data?.pedidos)
          ? data.pedidos
          : [];
        setPedidos(lista);
        onPendientesChange?.(lista.filter((p) => p.estado !== "pagada").length);
      }
    } catch (err) {
      console.error("Error al cargar pedidos para llevar:", err);
    } finally {
      setCargando(false);
    }
  }, [onPendientesChange]);

  useEffect(() => {
    cargarPedidos();
  }, [cargarPedidos]);

  const pedidosFiltrados = useMemo(() => {
    return pedidos.filter((p) => {
      if (filtroEstado === "pendientes" && p.estado === "pagada") return false;
      if (filtroEstado === "pagadas" && p.estado !== "pagada") return false;
      if (busqueda.trim()) {
        const q = busqueda.toLowerCase();
        const match =
          p.codigo.toLowerCase().includes(q) ||
          p.codigoOrden.toLowerCase().includes(q) ||
          p.cliente.toLowerCase().includes(q) ||
          (p.notas || "").toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [pedidos, filtroEstado, busqueda]);

  const pendientesCount = useMemo(
    () => pedidos.filter((p) => p.estado !== "pagada").length,
    [pedidos]
  );

  function aVentaVirtual(p: PedidoLlevarResumen): Venta {
    return {
      _id: p.ventaId || p._id,
      codigo: p.codigo,
      fechaHora: p.fechaHora,
      cliente: p.cliente,
      metodoPago: p.metodoPago || "efectivo",
      subtotal: p.subtotal,
      descuento: p.descuento,
      propina: p.propina,
      valorDomicilio: p.valorDomicilio,
      total: p.total,
      notas: p.notas,
      tipoServicio: p.tipoServicio,
      items: (p.items || []).map((it) => ({
        idProducto: it.idProducto,
        nombre: it.nombre,
        precioUnitario: it.precioUnitario,
        cantidad: it.cantidad,
        subtotal: it.subtotal,
        acompanantes: it.acompanantes,
        notas: it.notas,
      })),
    };
  }

  async function manejarImprimirFactura(p: PedidoLlevarResumen) {
    const cfg = await obtenerConfiguracionComanda();
    const venta = aVentaVirtual(p);
    await imprimirComanda(venta, {
      ...cfg,
      tituloComanda: "FACTURA DE VENTA",
      incluirPrecios: true,
    });
  }

  async function manejarReimprimirComandaCocina(p: PedidoLlevarResumen) {
    const cfg = await obtenerConfiguracionComanda();
    const venta = aVentaVirtual(p);
    const cfgCocina = {
      ...cfg,
      tituloComanda:
        cfg.tituloComanda &&
        cfg.tituloComanda !== "FACTURA DE VENTA" &&
        cfg.tituloComanda !== "CUENTA DE MESA"
          ? cfg.tituloComanda
          : "COMANDA DE COCINA",
      incluirPrecios: false,
    };
    const rolImpresion = cfg.rolImpresionComanda || "cajero";
    if (user?.rol && rolParaImpresion(user.rol) !== rolImpresion) {
      const ok = await encolarImpresionComandaVenta(
        venta,
        cfgCocina,
        user.nombre || "Admin"
      );
      alert(
        ok
          ? "Comanda enviada a la cola de impresión de Caja."
          : "No se pudo enviar la comanda a imprimir. Intenta de nuevo."
      );
    } else {
      await imprimirComanda(venta, cfgCocina);
    }
  }

  async function confirmarCancelacion() {
    if (!pedidoCancelar || cancelando) return;
    const pedido = pedidoCancelar;
    setCancelando(true);
    setErrorCancelar(null);
    try {
      const res = await fetch(`/api/ordenes/${pedido.ordenId}`, { method: "DELETE" });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error || "No se pudo cancelar el pedido.");
      }
    } catch (err) {
      setErrorCancelar(
        err instanceof TypeError ? "Sin conexión. Intenta de nuevo." : (err as Error).message
      );
      setCancelando(false);
      return;
    }
    setPedidoCancelar(null);
    setCancelando(false);
    cargarPedidos();

    // Avisar a Cocina para que no lo prepare
    const cfg = await obtenerConfiguracionComanda();
    if (!cfg.activada) return;
    const base = aVentaVirtual(pedido);
    const aviso: Venta = {
      ...base,
      codigo: `${pedido.codigoOrden} · CANCELADO`,
      fechaHora: new Date().toISOString(),
      items: base.items.map((it) => ({ ...it, nombre: `CANCELADO: ${it.nombre}` })),
    };
    const cfgCocina = { ...cfg, incluirPrecios: false };
    if (user?.rol && rolParaImpresion(user.rol) !== (cfg.rolImpresionComanda || "cajero")) {
      if (!(await encolarImpresionComandaVenta(aviso, cfgCocina, user.nombre || "Admin"))) {
        alert("El pedido se canceló, pero el aviso no se pudo enviar a imprimir. Avisa a Cocina.");
      }
    } else {
      await imprimirComanda(aviso, cfgCocina);
    }
  }

  function abrirCobro(p: PedidoLlevarResumen) {
    setPedidoCobrar(p);
    setMetodoPago("efectivo");
    setMontoRecibido(0);
    setEfectivoMixto(0);
    setDescuentoTipo("monto");
    setDescuentoValor(p.descuento || 0);
    setValorDomicilio(p.valorDomicilio || 0);
  }

  const descuentoCalculado = useMemo(() => {
    if (!pedidoCobrar) return 0;
    if (descuentoValor <= 0) return 0;
    if (descuentoTipo === "porcentaje") {
      return Math.round(
        (pedidoCobrar.subtotal * Math.min(100, descuentoValor)) / 100
      );
    }
    return Math.min(pedidoCobrar.subtotal, Math.round(descuentoValor));
  }, [pedidoCobrar, descuentoTipo, descuentoValor]);

  const totalCobrar = useMemo(() => {
    if (!pedidoCobrar) return 0;
    return Math.max(0, pedidoCobrar.subtotal - descuentoCalculado + valorDomicilio);
  }, [pedidoCobrar, descuentoCalculado, valorDomicilio]);

  const vuelto = useMemo(() => {
    if (metodoPago !== "efectivo") return 0;
    return Math.max(0, montoRecibido - totalCobrar);
  }, [metodoPago, montoRecibido, totalCobrar]);

  async function confirmarCobro() {
    if (!pedidoCobrar || cobrando) return;
    if (metodoPago === "efectivo" && montoRecibido < totalCobrar) {
      alert("El monto recibido en efectivo debe ser mayor o igual al total a cobrar.");
      return;
    }

    setCobrando(true);
    try {
      const res = await fetch(`/api/ordenes/${pedidoCobrar.ordenId}/cobrar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          metodoPago,
          pagos: metodoPago === "mixto" ? repartirPagoMixto(totalCobrar, efectivoMixto) : undefined,
          descuento: descuentoCalculado,
          propina: 0,
          valorDomicilio,
          cliente: pedidoCobrar.cliente,
          notas: pedidoCobrar.notas,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error || "No se pudo cobrar el pedido.");
      }
      const data = await res.json();
      const ventaCreada: Venta = data.venta;

      const cfg = await obtenerConfiguracionComanda();
      if (cfg.imprimirFacturaAlCobrar && ventaCreada) {
        await imprimirComanda(
          {
            ...ventaCreada,
            ...(metodoPago === "efectivo"
              ? { montoRecibido, vuelto }
              : {}),
          } as Venta,
          {
            ...cfg,
            tituloComanda: "FACTURA DE VENTA",
            incluirPrecios: true,
          }
        );
      }

      setPedidoCobrar(null);
      await cargarPedidos();
      onCobroExitoso?.();
    } catch (err: any) {
      alert(err?.message || "Error al cobrar pedido.");
    } finally {
      setCobrando(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Barra superior filtros */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "todos", label: `Todos (${pedidos.length})` },
            { id: "pendientes", label: `Pendientes (${pendientesCount})` },
            {
              id: "pagadas",
              label: `Cobrados (${pedidos.length - pendientesCount})`,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() =>
                setFiltroEstado(tab.id as "todos" | "pendientes" | "pagadas")
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                filtroEstado === tab.id
                  ? "bg-zinc-100 text-zinc-950"
                  : "bg-zinc-900/70 text-zinc-400 hover:text-zinc-200 border border-zinc-800"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar cliente, código o nota..."
              className="w-full h-9 pl-9 pr-3 bg-zinc-900/60 border border-zinc-800 rounded-lg text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-zinc-600"
            />
          </div>
          <button
            type="button"
            onClick={cargarPedidos}
            disabled={cargando}
            className="h-9 px-3 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-300 hover:text-white inline-flex items-center gap-1.5"
            title="Actualizar lista"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${cargando ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
        </div>
      </div>

      {/* Lista de pedidos */}
      {cargando ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-zinc-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Cargando pedidos para llevar y domicilio...</span>
        </div>
      ) : pedidosFiltrados.length === 0 ? (
        <div className="py-12 text-center border border-dashed border-zinc-800 rounded-xl text-xs text-zinc-500">
          No hay pedidos para llevar o domicilio registrados con este filtro.
        </div>
      ) : (
        <div className="overflow-x-auto border border-zinc-800/80 rounded-xl bg-zinc-900/20">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-800/80 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                <th className="py-3 px-4">Pedido</th>
                <th className="py-3 px-3">Tipo</th>
                <th className="py-3 px-3">Cliente / Notas</th>
                <th className="py-3 px-3">Estado</th>
                <th className="py-3 px-3 text-right">Total</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60 text-xs">
              {pedidosFiltrados.map((p) => {
                const pagado = p.estado === "pagada";
                return (
                  <tr
                    key={p._id}
                    className="hover:bg-zinc-900/50 transition-colors align-middle"
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-mono font-semibold text-zinc-100">
                        {p.codigo}
                      </p>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        {formatearFechaHora(p.fechaHora)}
                      </p>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-500/15 text-indigo-300 border border-indigo-500/20">
                        {p.tipoServicio === "domicilio" ? (
                          <>
                            <Truck className="w-3 h-3" />
                            Domicilio
                          </>
                        ) : (
                          <>
                            <ShoppingBag className="w-3 h-3" />
                            Para Llevar
                          </>
                        )}
                      </span>
                    </td>

                    <td className="py-3 px-3 max-w-[220px]">
                      <p className="font-medium text-zinc-100 truncate">
                        {p.cliente}
                      </p>
                      {p.notas ? (
                        <p className="text-[11px] text-amber-300/90 truncate mt-0.5">
                          {p.notas}
                        </p>
                      ) : p.meseroNombre ? (
                        <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                          Tomó: {p.meseroNombre}
                        </p>
                      ) : null}
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          pagado
                            ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/20"
                            : "bg-amber-500/15 text-amber-300 border border-amber-500/20"
                        }`}
                      >
                        {pagado ? "Pagado" : "Pendiente"}
                      </span>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap text-right font-semibold tabular-nums text-emerald-400">
                      {formatearMoneda(p.total)}
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className={`flex flex-wrap justify-end gap-1.5 ${pagado ? "" : "w-[17.5rem] ml-auto"}`}>
                        <button
                          type="button"
                          onClick={() => setPedidoDetalle(p)}
                          className="h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 inline-flex items-center gap-1"
                          title="Ver detalle del pedido"
                        >
                          <Eye className="w-3.5 h-3.5 text-zinc-400" />
                          <span>Ver</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => manejarImprimirFactura(p)}
                          className="h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 inline-flex items-center gap-1"
                          title="Imprimir factura"
                        >
                          <Receipt className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Factura</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => manejarReimprimirComandaCocina(p)}
                          className="h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 inline-flex items-center gap-1"
                          title="Reimprimir comanda para cocina"
                        >
                          <Printer className="w-3.5 h-3.5 text-amber-400" />
                          <span>Cocina</span>
                        </button>
                        {!pagado && (
                          <button
                            type="button"
                            onClick={() => onEditar(p)}
                            className="h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 inline-flex items-center gap-1"
                            title="Agregar o quitar productos antes de cobrar"
                          >
                            <Pencil className="w-3.5 h-3.5 text-indigo-300" />
                            <span>Editar</span>
                          </button>
                        )}
                        {!pagado && (
                          <button
                            type="button"
                            onClick={() => abrirCobro(p)}
                            className="h-8 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold inline-flex items-center gap-1"
                            title="Cobrar pedido"
                          >
                            <DollarSign className="w-3.5 h-3.5" />
                            <span>Cobrar</span>
                          </button>
                        )}
                        {!pagado && (
                          <button
                            type="button"
                            onClick={() => {
                              setErrorCancelar(null);
                              setPedidoCancelar(p);
                            }}
                            className="h-8 px-2.5 rounded-lg border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-300 inline-flex items-center gap-1"
                            title="Cancelar el pedido completo"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Cancelar</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Ver Detalle del Pedido */}
      {pedidoDetalle && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setPedidoDetalle(null);
          }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl w-full max-w-md max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  Pedido {pedidoDetalle.codigo} ·{" "}
                  {pedidoDetalle.tipoServicio === "domicilio"
                    ? "Domicilio"
                    : "Para Llevar"}
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {pedidoDetalle.cliente} ·{" "}
                  {formatearFechaHora(pedidoDetalle.fechaHora)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPedidoDetalle(null)}
                className="text-zinc-400 hover:text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3">
              {pedidoDetalle.items.map((it) => (
                <div
                  key={it.itemId}
                  className="border-b border-zinc-800/70 pb-2.5 last:border-none"
                >
                  <div className="flex items-start justify-between gap-2 text-xs">
                    <div>
                      <p className="font-medium text-zinc-100">
                        {it.cantidad}x {it.nombre}
                      </p>
                      {it.acompanantes && it.acompanantes.length > 0 && (
                        <p className="text-[11px] text-zinc-400 mt-0.5">
                          {it.acompanantes
                            .map((a) => `${a.grupo}: ${a.opcion}`)
                            .join(" · ")}
                        </p>
                      )}
                      {it.notas && (
                        <p className="text-[11px] text-amber-300 mt-0.5">
                          Nota: {it.notas}
                        </p>
                      )}
                    </div>
                    <span className="font-medium tabular-nums text-zinc-200">
                      {formatearMoneda(it.subtotal)}
                    </span>
                  </div>
                </div>
              ))}

              {pedidoDetalle.notas && (
                <div className="p-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-amber-300">
                  <span className="font-semibold">Notas del pedido:</span>{" "}
                  {pedidoDetalle.notas}
                </div>
              )}

              <div className="pt-2 border-t border-zinc-800 space-y-1 text-xs">
                <div className="flex justify-between text-zinc-400">
                  <span>Subtotal</span>
                  <span>{formatearMoneda(pedidoDetalle.subtotal)}</span>
                </div>
                {pedidoDetalle.descuento > 0 && (
                  <div className="flex justify-between text-amber-400">
                    <span>Descuento</span>
                    <span>-{formatearMoneda(pedidoDetalle.descuento)}</span>
                  </div>
                )}
                {pedidoDetalle.valorDomicilio > 0 && (
                  <div className="flex justify-between text-zinc-400">
                    <span>Domicilio</span>
                    <span>{formatearMoneda(pedidoDetalle.valorDomicilio)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-semibold text-emerald-400 pt-1">
                  <span>Total</span>
                  <span>{formatearMoneda(pedidoDetalle.total)}</span>
                </div>
                {pedidoDetalle.pagos?.map((p) => (
                  <div key={p.metodoPago} className="flex justify-between text-zinc-400">
                    <span>{obtenerInfoMetodoPago(p.metodoPago).label}</span>
                    <span className="tabular-nums text-zinc-200">{formatearMoneda(p.monto)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950/50 flex flex-wrap gap-2 justify-end">
              <button
                type="button"
                onClick={() => manejarReimprimirComandaCocina(pedidoDetalle)}
                className="h-9 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-100 inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5 text-amber-400" />
                <span>Reimprimir Comanda Cocina</span>
              </button>
              <button
                type="button"
                onClick={() => manejarImprimirFactura(pedidoDetalle)}
                className="h-9 px-3 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 font-semibold text-xs inline-flex items-center gap-1.5"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>Imprimir Factura</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Cancelar Pedido */}
      {pedidoCancelar && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !cancelando) setPedidoCancelar(null);
          }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="titulo-cancelar-pedido"
            className="bg-zinc-900 border border-zinc-800 rounded-xl w-full max-w-sm p-5 space-y-4 shadow-2xl"
          >
            <h3 id="titulo-cancelar-pedido" className="text-sm font-semibold text-zinc-100">
              ¿Estás seguro de cancelar el pedido?
            </h3>
            <div className="text-xs text-zinc-400 space-y-1.5">
              <p className="text-zinc-200">
                {pedidoCancelar.codigoOrden} · {pedidoCancelar.cliente} ·{" "}
                {formatearMoneda(pedidoCancelar.total)}
              </p>
              <p>No se cobrará ni quedará en Caja. Esta acción no se puede deshacer.</p>
            </div>
            {errorCancelar && (
              <p role="alert" className="text-xs text-red-300">
                {errorCancelar}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                autoFocus
                disabled={cancelando}
                onClick={() => setPedidoCancelar(null)}
                className="h-10 rounded-lg border border-zinc-700 hover:bg-zinc-800 text-zinc-200 text-xs font-medium disabled:opacity-50"
              >
                No, conservarlo
              </button>
              <button
                type="button"
                disabled={cancelando}
                onClick={confirmarCancelacion}
                className="h-10 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {cancelando && <Loader2 className="w-4 h-4 animate-spin" />}
                {cancelando ? "Cancelando..." : "Sí, cancelar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Cobrar Pedido Pendiente */}
      {pedidoCobrar && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !cobrando) setPedidoCobrar(null);
          }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl w-full max-w-sm p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-100">
                Cobrar {pedidoCobrar.codigo} ({pedidoCobrar.cliente})
              </h3>
              <button
                type="button"
                onClick={() => !cobrando && setPedidoCobrar(null)}
                className="text-zinc-400 hover:text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {pedidoCobrar.tipoServicio === "domicilio" && (
                <div>
                  <label
                    htmlFor="cobro-valor-domicilio"
                    className="text-xs text-zinc-400 block mb-1"
                  >
                    Valor del domicilio
                  </label>
                  <input
                    id="cobro-valor-domicilio"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={valorDomicilio || ""}
                    onChange={(e) =>
                      setValorDomicilio(Math.max(0, Math.round(Number(e.target.value)) || 0))
                    }
                    placeholder="0"
                    className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-sm text-zinc-100"
                  />
                </div>
              )}

              <div>
                <label className="text-xs text-zinc-400 block mb-1">
                  Descuento independiente
                </label>
                <div className="flex gap-2">
                  <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
                    {(["monto", "porcentaje"] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setDescuentoTipo(t)}
                        className={`px-2.5 py-1 text-xs rounded-md ${
                          descuentoTipo === t
                            ? "bg-zinc-100 text-zinc-950 font-semibold"
                            : "text-zinc-400"
                        }`}
                      >
                        {t === "monto" ? "$" : "%"}
                      </button>
                    ))}
                  </div>
                  <input
                    type="number"
                    min={0}
                    value={descuentoValor || ""}
                    onChange={(e) =>
                      setDescuentoValor(Math.max(0, Number(e.target.value) || 0))
                    }
                    placeholder="0"
                    className="flex-1 px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-zinc-100"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs text-zinc-400 block mb-1">
                  Método de pago
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(["efectivo", "transferencia", "mixto"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMetodoPago(m)}
                      className={`h-9 rounded-lg text-xs font-medium border ${
                        metodoPago === m
                          ? "bg-zinc-100 text-zinc-950 border-zinc-100"
                          : "bg-zinc-950 text-zinc-300 border-zinc-800"
                      }`}
                    >
                      {obtenerInfoMetodoPago(m).label}
                    </button>
                  ))}
                </div>
              </div>

              {metodoPago === "mixto" && (
                <PagoMixtoInputs
                  total={totalCobrar}
                  efectivo={efectivoMixto}
                  onEfectivoChange={setEfectivoMixto}
                />
              )}

              {metodoPago === "efectivo" && (
                <div className="space-y-2">
                  <div>
                    <label className="text-xs text-zinc-400 block mb-1">
                      Monto recibido
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={montoRecibido === 0 ? "" : montoRecibido}
                      placeholder="0"
                      onChange={(e) =>
                        setMontoRecibido(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-sm text-zinc-100"
                    />
                  </div>
                  <div className="flex justify-between text-xs text-zinc-300">
                    <span>Vuelto:</span>
                    <span className="font-semibold text-emerald-400">
                      {formatearMoneda(vuelto)}
                    </span>
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-zinc-800 flex justify-between items-baseline">
                <span className="text-xs text-zinc-400">Total a cobrar</span>
                <span className="text-xl font-bold text-emerald-400">
                  {formatearMoneda(totalCobrar)}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={cobrando}
              onClick={confirmarCobro}
              className="w-full h-10 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-xs flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {cobrando ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Cobrando...</span>
                </>
              ) : (
                <span>Confirmar Cobro</span>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
