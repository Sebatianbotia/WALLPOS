"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  Gift,
  Search,
  Plus,
  Minus,
  Trash2,
  Eye,
  X,
  Loader2,
  PackagePlus,
  BarChart3,
  ShoppingBag,
  Check,
  RotateCcw,
  Printer,
  Pencil,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import {
  ProductoObsequio,
  RegistroObsequio,
  MetricasObsequios,
  PeriodoFiltro,
  MetodoPago,
} from "@/types";
import { formatearMoneda, formatearFechaHora } from "@/lib/formatters";
import { useAuth } from "@/components/AuthProvider";
import { rolParaImpresion } from "@/lib/sedesCliente";
import {
  obtenerConfiguracionComanda,
  imprimirComandaObsequio,
  encolarImpresionComandaObsequio,
} from "@/lib/impresionComanda";

type TabObsequios = "registrar" | "registros" | "productos";

interface ItemCarritoObsequio {
  idProducto: string;
  nombre: string;
  precioNormal: number;
  precioEspecial: number;
  cantidad: number;
}

export default function PaginaObsequios() {
  const { user } = useAuth();
  const [tab, setTab] = useState<TabObsequios>("registrar");

  // Catálogo propio de productos de obsequio
  const [productosObsequio, setProductosObsequio] = useState<ProductoObsequio[]>([]);
  const [busquedaCatalogo, setBusquedaCatalogo] = useState("");

  // Formulario de crear/editar producto de obsequio
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [formNombre, setFormNombre] = useState("");
  const [formCategoria, setFormCategoria] = useState("Cortesía");
  const [formPrecio, setFormPrecio] = useState<number>(0);
  const [formDescripcion, setFormDescripcion] = useState("");
  const [guardandoProducto, setGuardandoProducto] = useState(false);

  // Carrito de obsequio
  const [carrito, setCarrito] = useState<ItemCarritoObsequio[]>([]);
  const [beneficiario, setBeneficiario] = useState("");
  const [motivo, setMotivo] = useState("");
  const [metodoPago, setMetodoPago] = useState<MetodoPago>("efectivo");
  const [registrando, setRegistrando] = useState(false);
  const [ordenMovilAbierta, setOrdenMovilAbierta] = useState(false);

  // Registros y estadísticas
  const [registros, setRegistros] = useState<RegistroObsequio[]>([]);
  const [metricas, setMetricas] = useState<MetricasObsequios>({
    totalRegistros: 0,
    productosGratuitosEntregados: 0,
    productosEspecialesEntregados: 0,
    totalProductosEntregados: 0,
    totalRecaudado: 0,
    valorComercialRegalado: 0,
  });
  const [cargandoRegistros, setCargandoRegistros] = useState(false);
  const [periodo, setPeriodo] = useState<PeriodoFiltro>("hoy");
  const [fechaInicio, setFechaInicio] = useState("");
  const [fechaFin, setFechaFin] = useState("");
  const [busquedaRegistros, setBusquedaRegistros] = useState("");
  const [registroSeleccionado, setRegistroSeleccionado] =
    useState<RegistroObsequio | null>(null);

  const cargarObsequios = useCallback(
    async (
      p: PeriodoFiltro = periodo,
      ini: string = fechaInicio,
      fin: string = fechaFin,
      q: string = busquedaRegistros
    ) => {
      setCargandoRegistros(true);
      try {
        const params = new URLSearchParams();
        params.set("periodo", p);
        if (p === "rango") {
          if (ini) params.set("fechaInicio", ini);
          if (fin) params.set("fechaFin", fin);
        }
        if (q.trim()) params.set("busqueda", q.trim());

        const res = await fetch(`/api/obsequios?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        setProductosObsequio(data.productosObsequio || []);
        setRegistros(data.registros || []);
        if (data.metricas) setMetricas(data.metricas);
      } finally {
        setCargandoRegistros(false);
      }
    },
    [periodo, fechaInicio, fechaFin, busquedaRegistros]
  );

  useEffect(() => {
    cargarObsequios("hoy", "", "", "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const productosDisponibles = useMemo(() => {
    const q = busquedaCatalogo.trim().toLowerCase();
    return productosObsequio.filter((p) => {
      if (!p.disponible) return false;
      if (q && !p.nombre.toLowerCase().includes(q) && !(p.categoria || "").toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [productosObsequio, busquedaCatalogo]);

  function agregarAlCarrito(prod: ProductoObsequio) {
    setCarrito((prev) => {
      const idx = prev.findIndex((i) => i.idProducto === prod._id);
      if (idx >= 0) {
        const copia = [...prev];
        copia[idx] = { ...copia[idx], cantidad: copia[idx].cantidad + 1 };
        return copia;
      }
      return [
        ...prev,
        {
          idProducto: prod._id,
          nombre: prod.nombre,
          precioNormal: prod.precio,
          precioEspecial: prod.precio,
          cantidad: 1,
        },
      ];
    });
  }

  function actualizarPrecioItem(idProducto: string, nuevoPrecio: number) {
    setCarrito((prev) =>
      prev.map((i) =>
        i.idProducto === idProducto
          ? { ...i, precioEspecial: Math.max(0, nuevoPrecio) }
          : i
      )
    );
  }

  function actualizarCantidadItem(idProducto: string, delta: number) {
    setCarrito((prev) =>
      prev
        .map((i) =>
          i.idProducto === idProducto
            ? { ...i, cantidad: i.cantidad + delta }
            : i
        )
        .filter((i) => i.cantidad > 0)
    );
  }

  const totalCarrito = useMemo(
    () => carrito.reduce((s, i) => s + i.precioEspecial * i.cantidad, 0),
    [carrito]
  );

  async function imprimirRegistroObsequio(reg: RegistroObsequio) {
    const cfg = await obtenerConfiguracionComanda();
    const rolImpresion = cfg.rolImpresionComanda || "cajero";
    if (user?.rol && rolParaImpresion(user.rol) !== rolImpresion) {
      const encolada = await encolarImpresionComandaObsequio(reg, cfg, user?.nombre || "Admin");
      if (!encolada) {
        alert("No se pudo enviar la comanda a imprimir. Reimprímela desde los registros.");
      }
    } else {
      await imprimirComandaObsequio(reg, cfg);
    }
  }

  async function registrarObsequio() {
    if (carrito.length === 0 || registrando) return;
    setRegistrando(true);
    try {
      const res = await fetch("/api/obsequios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          beneficiario: beneficiario.trim() || "Cortesía / Cliente",
          motivo: motivo.trim(),
          metodoPago: totalCarrito === 0 ? "cortesia" : metodoPago,
          items: carrito,
          creadoPor: user?.nombre || "Admin",
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err?.error || "Error al registrar obsequio");
      }
      const dataCreado = await res.json();
      setCarrito([]);
      setBeneficiario("");
      setMotivo("");
      if (dataCreado?.registro) {
        await imprimirRegistroObsequio(dataCreado.registro);
      }
      await cargarObsequios(periodo, fechaInicio, fechaFin, busquedaRegistros);
      setTab("registros");
    } catch (err: any) {
      alert(err?.message || "No se pudo registrar el obsequio");
    } finally {
      setRegistrando(false);
    }
  }

  function limpiarFormProducto() {
    setEditandoId(null);
    setFormNombre("");
    setFormCategoria("Cortesía");
    setFormPrecio(0);
    setFormDescripcion("");
  }

  function empezarEditarProducto(prod: ProductoObsequio) {
    setEditandoId(prod._id);
    setFormNombre(prod.nombre);
    setFormCategoria(prod.categoria || "Cortesía");
    setFormPrecio(prod.precio);
    setFormDescripcion(prod.descripcion || "");
  }

  async function guardarProductoObsequio(e: React.FormEvent) {
    e.preventDefault();
    if (!formNombre.trim() || guardandoProducto) return;
    setGuardandoProducto(true);
    try {
      const res = await fetch("/api/obsequios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accion: editandoId ? "actualizar_producto" : "crear_producto",
          id: editandoId || undefined,
          nombre: formNombre.trim(),
          categoria: formCategoria.trim() || "Obsequio",
          precio: Math.max(0, Number(formPrecio) || 0),
          descripcion: formDescripcion.trim(),
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err?.error || "Error al guardar producto de obsequio");
      }
      limpiarFormProducto();
      await cargarObsequios(periodo, fechaInicio, fechaFin, busquedaRegistros);
    } catch (err: any) {
      alert(err?.message || "No se pudo guardar");
    } finally {
      setGuardandoProducto(false);
    }
  }

  async function toggleDisponibleProducto(prod: ProductoObsequio) {
    await fetch("/api/obsequios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accion: "actualizar_producto",
        id: prod._id,
        disponible: !prod.disponible,
      }),
    });
    await cargarObsequios(periodo, fechaInicio, fechaFin, busquedaRegistros);
  }

  async function eliminarProductoObsequio(id: string) {
    if (!confirm("¿Eliminar este producto de obsequio?")) return;
    await fetch("/api/obsequios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accion: "eliminar_producto", id }),
    });
    if (editandoId === id) limpiarFormProducto();
    await cargarObsequios(periodo, fechaInicio, fechaFin, busquedaRegistros);
  }

  async function eliminarRegistro(id: string) {
    if (!confirm("¿Eliminar este registro de obsequio?")) return;
    const res = await fetch(`/api/obsequios?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      if (registroSeleccionado?._id === id) setRegistroSeleccionado(null);
      await cargarObsequios(periodo, fechaInicio, fechaFin, busquedaRegistros);
    }
  }

  function seleccionarPeriodo(nuevo: PeriodoFiltro) {
    setPeriodo(nuevo);
    if (nuevo !== "rango") {
      cargarObsequios(nuevo, "", "", busquedaRegistros);
    }
  }

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-zinc-100 p-4 pb-36 md:p-6 lg:pb-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Encabezado */}
        <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-zinc-800/80 pb-5">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
                <Gift className="w-5 h-5 text-amber-400" />
              </div>
              <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
                Obsequios y Cortesías
              </h1>
            </div>
            <p className="text-xs text-zinc-400 mt-1">
              Crea tus propios productos de obsequio (gratuitos o con precio especial) y lleva su registro independiente sin afectar las ventas.
            </p>
          </div>

          <div className="inline-flex bg-zinc-900 border border-zinc-800 rounded-lg p-1 gap-1 self-start flex-wrap">
            <button
              type="button"
              onClick={() => setTab("registrar")}
              className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                tab === "registrar"
                  ? "bg-zinc-100 text-zinc-950"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              Entregar Obsequio
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("registros");
                cargarObsequios(periodo, fechaInicio, fechaFin, busquedaRegistros);
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                tab === "registros"
                  ? "bg-zinc-100 text-zinc-950"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Registros y Estadísticas
            </button>
            <button
              type="button"
              onClick={() => setTab("productos")}
              className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                tab === "productos"
                  ? "bg-zinc-100 text-zinc-950"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <PackagePlus className="w-3.5 h-3.5" />
              Productos de Obsequio ({productosObsequio.length})
            </button>
          </div>
        </header>

        {/* TAB 1: ENTREGAR OBSEQUIO */}
        {tab === "registrar" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-4">
              <div className="flex items-center gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={busquedaCatalogo}
                    onChange={(e) => setBusquedaCatalogo(e.target.value)}
                    placeholder="Buscar producto de obsequio..."
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-9 pr-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setTab("productos")}
                  className="px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-600 text-xs text-zinc-200 inline-flex items-center gap-1.5 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nuevo Producto
                </button>
              </div>

              {productosDisponibles.length === 0 ? (
                <div className="border border-dashed border-zinc-800 rounded-xl p-10 text-center space-y-3">
                  <Gift className="w-8 h-8 text-amber-400/70 mx-auto" />
                  <div>
                    <p className="text-sm font-medium text-zinc-200">
                      Aún no has registrado productos de obsequio
                    </p>
                    <p className="text-xs text-zinc-500 mt-1">
                      Crea primero los productos exclusivos de obsequio (ej: Salchipapa Cortesía, Bebida Obsequio $0, Promo Especial).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab("productos")}
                    className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <PackagePlus className="w-3.5 h-3.5" />
                    Crear Producto de Obsequio
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {productosDisponibles.map((prod) => (
                    <button
                      key={prod._id}
                      type="button"
                      onClick={() => agregarAlCarrito(prod)}
                      className="text-left p-3 rounded-xl bg-zinc-900/70 border border-zinc-800/80 hover:border-amber-500/40 hover:bg-zinc-900 transition-colors flex flex-col justify-between gap-2"
                    >
                      <div>
                        {prod.categoria && (
                          <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 mb-1">
                            {prod.categoria}
                          </span>
                        )}
                        <p className="text-xs font-medium text-zinc-100 line-clamp-2">
                          {prod.nombre}
                        </p>
                        {prod.descripcion && (
                          <p className="text-[11px] text-zinc-500 mt-0.5 line-clamp-1">
                            {prod.descripcion}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span
                          className={`text-xs font-semibold ${
                            prod.precio === 0
                              ? "text-emerald-400"
                              : "text-amber-400"
                          }`}
                        >
                          {prod.precio === 0
                            ? "Gratis ($0)"
                            : formatearMoneda(prod.precio)}
                        </span>
                        <span className="w-6 h-6 rounded-md bg-zinc-800 flex items-center justify-center text-zinc-300">
                          <Plus className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Carrito de Obsequio (5 cols en desktop, desplegable hacia arriba en móvil y tablet) */}
            <div className="fixed bottom-[64px] md:bottom-0 left-0 md:left-[var(--sidebar-offset,16rem)] right-0 z-40 bg-[#0d0d0d] border-t border-zinc-700/80 rounded-t-2xl shadow-2xl lg:static lg:left-auto lg:bottom-auto lg:bg-transparent lg:border-0 lg:rounded-none lg:shadow-none lg:z-auto lg:col-span-5 min-w-0">
              {/* Barra inferior siempre visible en móvil */}
              <button
                type="button"
                onClick={() => setOrdenMovilAbierta((prev) => !prev)}
                className="lg:hidden w-full px-4 py-4 flex items-center justify-between gap-3 text-left"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-zinc-100">
                      Detalle del Obsequio
                    </span>
                    {carrito.length > 0 && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[11px] font-semibold">
                        {carrito.reduce((s, i) => s + i.cantidad, 0)} ítem(s)
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 truncate mt-0.5">
                    Total{" "}
                    <span className={totalCarrito === 0 ? "text-emerald-400 font-semibold" : "text-amber-400 font-semibold"}>
                      {totalCarrito === 0 ? "Gratuito ($0)" : formatearMoneda(totalCarrito)}
                    </span>
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-800 text-zinc-100 text-xs font-semibold shrink-0">
                  {ordenMovilAbierta ? (
                    <>
                      <span>Ocultar</span>
                      <ChevronDown className="w-4 h-4" />
                    </>
                  ) : (
                    <>
                      <span>Ver Obsequio</span>
                      <ChevronUp className="w-4 h-4" />
                    </>
                  )}
                </span>
              </button>

              <div
                className={`${
                  ordenMovilAbierta
                    ? "max-h-[78vh] overflow-y-auto px-4 pb-6 pt-3 border-t border-zinc-800/70"
                    : "hidden"
                } lg:block lg:bg-zinc-900/60 lg:border lg:border-zinc-800/80 lg:rounded-xl lg:p-4 lg:max-h-none lg:overflow-visible space-y-4 lg:sticky lg:top-4`}
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-zinc-100">
                    Detalle del Obsequio ({carrito.reduce((s, i) => s + i.cantidad, 0)})
                  </h2>
                  {carrito.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCarrito([])}
                      className="text-[11px] text-zinc-400 hover:text-red-400"
                    >
                      Limpiar
                    </button>
                  )}
                </div>

                <div className="divide-y divide-zinc-800/70 max-h-72 overflow-y-auto">
                  {carrito.length === 0 ? (
                    <p className="py-8 text-center text-xs text-zinc-500">
                      Selecciona productos de obsequio para registrar la entrega.
                    </p>
                  ) : (
                    carrito.map((item) => (
                      <div key={item.idProducto} className="py-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-zinc-100 truncate">
                              {item.nombre}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                actualizarCantidadItem(item.idProducto, -1)
                              }
                              className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="text-xs font-medium w-5 text-center">
                              {item.cantidad}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                actualizarCantidadItem(item.idProducto, 1)
                              }
                              className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <label className="text-[11px] text-zinc-400">
                            Precio:
                          </label>
                          <input
                            type="number"
                            min={0}
                            step={100}
                            value={item.precioEspecial}
                            onChange={(e) =>
                              actualizarPrecioItem(
                                item.idProducto,
                                Number(e.target.value) || 0
                              )
                            }
                            className="w-24 bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-xs text-zinc-100"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              actualizarPrecioItem(item.idProducto, 0)
                            }
                            className={`px-2 py-1 rounded text-[11px] font-medium border ${
                              item.precioEspecial === 0
                                ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                                : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            Gratis ($0)
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-3 pt-2 border-t border-zinc-800/80">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Beneficiario / Cliente
                    </label>
                    <input
                      type="text"
                      value={beneficiario}
                      onChange={(e) => setBeneficiario(e.target.value)}
                      placeholder="Nombre de quien recibe (opcional)"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Motivo / Notas
                    </label>
                    <input
                      type="text"
                      value={motivo}
                      onChange={(e) => setMotivo(e.target.value)}
                      placeholder="Ej: Cortesía cumpleaños, degustación, empleado..."
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100"
                    />
                  </div>

                  {totalCarrito > 0 && (
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Método de pago
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {(["efectivo", "transferencia"] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setMetodoPago(m)}
                            className={`py-2 rounded-lg text-xs font-medium border capitalize ${
                              metodoPago === m
                                ? "bg-zinc-100 text-zinc-950 border-zinc-100"
                                : "bg-zinc-950 text-zinc-400 border-zinc-800"
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="bg-zinc-950/70 border border-zinc-800/70 rounded-lg p-3 flex justify-between text-sm font-semibold text-zinc-100">
                    <span>Total</span>
                    <span
                      className={
                        totalCarrito === 0
                          ? "text-emerald-400"
                          : "text-amber-400"
                      }
                    >
                      {totalCarrito === 0
                        ? "Gratuito ($0)"
                        : formatearMoneda(totalCarrito)}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={carrito.length === 0 || registrando}
                    onClick={registrarObsequio}
                    className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 text-xs font-semibold transition-colors flex items-center justify-center gap-2"
                  >
                    {registrando ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Gift className="w-4 h-4" />
                    )}
                    <span>Registrar e Imprimir Comanda</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: REGISTROS Y ESTADÍSTICAS */}
        {tab === "registros" && (
          <div className="space-y-5">
            <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex bg-zinc-950 border border-zinc-800 rounded-lg p-1 gap-1">
                  {(
                    [
                      { id: "hoy", label: "Día (Hoy)" },
                      { id: "semana", label: "Semana" },
                      { id: "mes", label: "Mes" },
                      { id: "rango", label: "Rango de fechas" },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => seleccionarPeriodo(p.id)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                        periodo === p.id
                          ? "bg-zinc-100 text-zinc-950"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 flex-1 max-w-sm">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={busquedaRegistros}
                      onChange={(e) => setBusquedaRegistros(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          cargarObsequios(
                            periodo,
                            fechaInicio,
                            fechaFin,
                            busquedaRegistros
                          );
                        }
                      }}
                      placeholder="Buscar por código, cliente, producto..."
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-zinc-100"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      cargarObsequios(
                        periodo,
                        fechaInicio,
                        fechaFin,
                        busquedaRegistros
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-100"
                  >
                    Filtrar
                  </button>
                </div>
              </div>

              {periodo === "rango" && (
                <div className="flex flex-wrap items-end gap-3 pt-2 border-t border-zinc-800/70">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Desde
                    </label>
                    <input
                      type="date"
                      value={fechaInicio}
                      onChange={(e) => setFechaInicio(e.target.value)}
                      className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Hasta
                    </label>
                    <input
                      type="date"
                      value={fechaFin}
                      onChange={(e) => setFechaFin(e.target.value)}
                      className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      cargarObsequios(
                        "rango",
                        fechaInicio,
                        fechaFin,
                        busquedaRegistros
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-zinc-100 text-zinc-950 text-xs font-medium"
                  >
                    Aplicar rango
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFechaInicio("");
                      setFechaFin("");
                      setBusquedaRegistros("");
                      seleccionarPeriodo("hoy");
                    }}
                    className="px-3 py-1.5 rounded-lg border border-zinc-800 text-xs text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" /> Limpiar
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-xl p-4">
                <p className="text-[11px] text-zinc-400">
                  Productos gratuitos entregados
                </p>
                <p className="text-2xl font-semibold text-emerald-400 mt-1">
                  {metricas.productosGratuitosEntregados}
                </p>
              </div>
              <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-xl p-4">
                <p className="text-[11px] text-zinc-400">
                  Con precio especial (&gt; $0)
                </p>
                <p className="text-2xl font-semibold text-amber-400 mt-1">
                  {metricas.productosEspecialesEntregados}
                </p>
              </div>
              <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-xl p-4">
                <p className="text-[11px] text-zinc-400">
                  Total registros / entregas
                </p>
                <p className="text-2xl font-semibold text-zinc-100 mt-1">
                  {metricas.totalRegistros}
                </p>
              </div>
              <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-xl p-4">
                <p className="text-[11px] text-zinc-400">Total recaudado</p>
                <p className="text-2xl font-semibold text-zinc-100 mt-1">
                  {formatearMoneda(metricas.totalRecaudado)}
                </p>
              </div>
            </div>

            <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-xl overflow-hidden">
              {cargandoRegistros ? (
                <div className="py-12 flex items-center justify-center text-xs text-zinc-400 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Cargando registros...
                </div>
              ) : registros.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-500">
                  No hay obsequios registrados en este período.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-zinc-950/70 text-zinc-400 border-b border-zinc-800">
                      <tr>
                        <th className="px-4 py-3 font-medium">Código</th>
                        <th className="px-4 py-3 font-medium">Fecha</th>
                        <th className="px-4 py-3 font-medium">Beneficiario</th>
                        <th className="px-4 py-3 font-medium">Productos</th>
                        <th className="px-4 py-3 font-medium">Motivo</th>
                        <th className="px-4 py-3 font-medium text-right">
                          Total
                        </th>
                        <th className="px-4 py-3 font-medium text-right">
                          Acciones
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70">
                      {registros.map((reg) => (
                        <tr
                          key={reg._id}
                          className="hover:bg-zinc-900/60 transition-colors"
                        >
                          <td className="px-4 py-3 font-mono text-zinc-200">
                            {reg.codigo}
                          </td>
                          <td className="px-4 py-3 text-zinc-400 whitespace-nowrap">
                            {formatearFechaHora(reg.fechaHora)}
                          </td>
                          <td className="px-4 py-3 text-zinc-200">
                            {reg.beneficiario}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap gap-1">
                              {reg.items.map((it, idx) => (
                                <span
                                  key={idx}
                                  className={`px-2 py-0.5 rounded text-[11px] border ${
                                    it.esGratuito
                                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                                      : "bg-amber-500/10 border-amber-500/30 text-amber-300"
                                  }`}
                                >
                                  {it.cantidad}x {it.nombre} (
                                  {it.esGratuito
                                    ? "Gratis"
                                    : formatearMoneda(it.precioEspecial)}
                                  )
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-zinc-400 max-w-xs truncate">
                            {reg.motivo || "—"}
                          </td>
                          <td className="px-4 py-3 text-right font-medium">
                            {reg.total === 0 ? (
                              <span className="text-emerald-400">Gratuito</span>
                            ) : (
                              <span className="text-amber-400">
                                {formatearMoneda(reg.total)}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => imprimirRegistroObsequio(reg)}
                              className="p-1.5 text-zinc-400 hover:text-amber-400"
                              title="Imprimir comanda de obsequio"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRegistroSeleccionado(reg)}
                              className="p-1.5 text-zinc-400 hover:text-zinc-100"
                              title="Ver detalle"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => eliminarRegistro(reg._id)}
                              className="p-1.5 text-zinc-400 hover:text-red-400"
                              title="Eliminar"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: PRODUCTOS DE OBSEQUIO (CRUD PROPIO) */}
        {tab === "productos" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={guardarProductoObsequio}
              className="lg:col-span-4 bg-zinc-900/60 border border-zinc-800/80 rounded-xl p-4 space-y-3 h-fit"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-100">
                  {editandoId
                    ? "Editar Producto de Obsequio"
                    : "Nuevo Producto de Obsequio"}
                </h2>
                {editandoId && (
                  <button
                    type="button"
                    onClick={limpiarFormProducto}
                    className="text-[11px] text-zinc-400 hover:text-zinc-200"
                  >
                    Cancelar
                  </button>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Nombre del producto *
                </label>
                <input
                  type="text"
                  required
                  value={formNombre}
                  onChange={(e) => setFormNombre(e.target.value)}
                  placeholder="Ej: Salchipapa Cortesía, Bebida Obsequio..."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Etiqueta / Categoría
                  </label>
                  <input
                    type="text"
                    value={formCategoria}
                    onChange={(e) => setFormCategoria(e.target.value)}
                    placeholder="Cortesía / Promo"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Precio ($0 = Gratis)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={formPrecio}
                    onChange={(e) =>
                      setFormPrecio(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Descripción (opcional)
                </label>
                <input
                  type="text"
                  value={formDescripcion}
                  onChange={(e) => setFormDescripcion(e.target.value)}
                  placeholder="Detalle breve del obsequio..."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100"
                />
              </div>

              <button
                type="submit"
                disabled={guardandoProducto}
                className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-2"
              >
                {guardandoProducto ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <PackagePlus className="w-3.5 h-3.5" />
                )}
                <span>
                  {editandoId ? "Guardar Cambios" : "Registrar Producto de Obsequio"}
                </span>
              </button>
            </form>

            <div className="lg:col-span-8 bg-zinc-900/50 border border-zinc-800/80 rounded-xl overflow-hidden">
              {productosObsequio.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-500">
                  No hay productos de obsequio registrados todavía.
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-950/70 text-zinc-400 border-b border-zinc-800">
                    <tr>
                      <th className="px-4 py-3 font-medium">Producto</th>
                      <th className="px-4 py-3 font-medium">Categoría</th>
                      <th className="px-4 py-3 font-medium">Precio</th>
                      <th className="px-4 py-3 font-medium">Estado</th>
                      <th className="px-4 py-3 font-medium text-right">
                        Acciones
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {productosObsequio.map((prod) => (
                      <tr key={prod._id} className="hover:bg-zinc-900/50">
                        <td className="px-4 py-3">
                          <p className="font-medium text-zinc-100">
                            {prod.nombre}
                          </p>
                          {prod.descripcion && (
                            <p className="text-[11px] text-zinc-500">
                              {prod.descripcion}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-zinc-400">
                          {prod.categoria || "Obsequio"}
                        </td>
                        <td className="px-4 py-3 font-semibold">
                          {prod.precio === 0 ? (
                            <span className="text-emerald-400">Gratis ($0)</span>
                          ) : (
                            <span className="text-amber-400">
                              {formatearMoneda(prod.precio)}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => toggleDisponibleProducto(prod)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border ${
                              prod.disponible
                                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                                : "bg-zinc-950 border-zinc-800 text-zinc-500"
                            }`}
                          >
                            {prod.disponible && <Check className="w-3 h-3" />}
                            {prod.disponible ? "Activo" : "Inactivo"}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => empezarEditarProducto(prod)}
                            className="p-1.5 text-zinc-400 hover:text-zinc-100"
                            title="Editar"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => eliminarProductoObsequio(prod._id)}
                            className="p-1.5 text-zinc-400 hover:text-red-400"
                            title="Eliminar"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Modal Detalle de Registro */}
      {registroSeleccionado && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-zinc-950 border border-zinc-800 rounded-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  Obsequio {registroSeleccionado.codigo}
                </h3>
                <p className="text-[11px] text-zinc-400">
                  {formatearFechaHora(registroSeleccionado.fechaHora)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRegistroSeleccionado(null)}
                className="text-zinc-400 hover:text-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 text-xs">
              <p>
                <span className="text-zinc-400">Beneficiario: </span>
                <span className="text-zinc-100">
                  {registroSeleccionado.beneficiario}
                </span>
              </p>
              {registroSeleccionado.motivo && (
                <p>
                  <span className="text-zinc-400">Motivo: </span>
                  <span className="text-zinc-100">
                    {registroSeleccionado.motivo}
                  </span>
                </p>
              )}
              {registroSeleccionado.creadoPor && (
                <p>
                  <span className="text-zinc-400">Registrado por: </span>
                  <span className="text-zinc-100">
                    {registroSeleccionado.creadoPor}
                  </span>
                </p>
              )}
            </div>

            <div className="border-t border-zinc-800 pt-3 space-y-2">
              {registroSeleccionado.items.map((it, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="text-zinc-100">
                      {it.cantidad}x {it.nombre}
                    </p>
                  </div>
                  <span
                    className={
                      it.esGratuito ? "text-emerald-400" : "text-amber-400"
                    }
                  >
                    {it.esGratuito ? "Gratis ($0)" : formatearMoneda(it.subtotal)}
                  </span>
                </div>
              ))}
            </div>

            <div className="border-t border-zinc-800 pt-3 space-y-2 text-xs">
              <div className="flex justify-between text-sm font-semibold text-zinc-100">
                <span>Total cobrado</span>
                <span>{formatearMoneda(registroSeleccionado.total)}</span>
              </div>
              <button
                type="button"
                onClick={() => imprimirRegistroObsequio(registroSeleccionado)}
                className="w-full mt-2 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs inline-flex items-center justify-center gap-2"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimir Comanda de Obsequio</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
