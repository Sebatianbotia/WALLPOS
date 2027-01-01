"use client";

import { useState, useEffect, useCallback, useMemo, useRef, use } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Search,
  Plus,
  Minus,
  X,
  Check,
  Loader2,
  ChefHat,
  Receipt,
  ArrowRightLeft,
  CreditCard,
  Trash2,
  Printer,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import {
  AcompananteSeleccionado,
  CategoriaProducto,
  ConfiguracionComanda,
  GrupoAcompanante,
  Mesa,
  MetodoPago,
  OrdenMesa,
  PagoParcial,
  Producto,
  ReglaDescuento,
} from "@/types";
import { esDescuentoVigenteHoy, calcularMontoDescuento } from "@/lib/descuentos";
import { formatearMoneda } from "@/lib/formatters";
import { guardarPendientes, leerPendientes } from "@/lib/pendientesMesa";
import HistorialCambiosCuenta, { CuentaConCambios } from "@/components/HistorialCambiosCuenta";
import {
  CONFIG_COMANDA_DEFECTO,
  obtenerConfiguracionComanda,
  imprimirComandaOrden,
  encolarImpresionComandaOrden,
  imprimirCuenta,
  imprimirFacturaVenta,
} from "@/lib/impresionComanda";
import { Paginacion, SelectorCategoria, usePaginacion } from "@/components/CatalogoControles";
import { useAuth } from "@/components/AuthProvider";
import { rolParaImpresion } from "@/lib/sedesCliente";
import { hasPermission } from "@/lib/roles";

interface ItemPendiente {
  itemKey: string;
  producto: Producto;
  cantidad: number;
  acompanantes: AcompananteSeleccionado[];
  notas: string;
}

const ESTADO_COCINA_BADGE: Record<string, { label: string; cls: string }> = {
  pendiente: { label: "Pendiente", cls: "bg-zinc-800 text-zinc-300 border-zinc-700" },
  preparando: { label: "Preparando", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  listo: { label: "Listo", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  entregado: { label: "Entregado", cls: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30" },
};

export default function MesaDetallePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: mesaId } = use(params);
  const router = useRouter();
  const { user, moduloCocinaActivo, propinaSugeridaPct } = useAuth();
  const puedeCobrar = hasPermission(user?.rol, "cobrar_orden");

  const [mesa, setMesa] = useState<Mesa | null>(null);
  const [orden, setOrden] = useState<OrdenMesa | null>(null);
  const [anuladas, setAnuladas] = useState<CuentaConCambios[]>([]);
  const [mesasLibres, setMesasLibres] = useState<Mesa[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [categorias, setCategorias] = useState<CategoriaProducto[]>([]);
  const [grupos, setGrupos] = useState<GrupoAcompanante[]>([]);
  const [configComanda, setConfigComanda] = useState<ConfiguracionComanda>(CONFIG_COMANDA_DEFECTO);

  const [cargando, setCargando] = useState(true);
  const [categoriaActiva, setCategoriaActiva] = useState<string>("todas");
  const [busqueda, setBusqueda] = useState("");
  const [pendientes, setPendientes] = useState<ItemPendiente[]>([]);
  const pendientesRecuperados = useRef(false);
  const [enviandoCocina, setEnviandoCocina] = useState(false);

  // Modal personalización
  const [personalizando, setPersonalizando] = useState<{
    producto: Producto;
    grupos: GrupoAcompanante[];
    seleccion: Record<string, string>;
    cantidad: number;
    notas: string;
  } | null>(null);

  // Modal transferir mesa
  const [modalTransferir, setModalTransferir] = useState(false);
  const [mesaDestinoId, setMesaDestinoId] = useState("");
  const [transfiriendo, setTransfiriendo] = useState(false);

  // Modal cobrar
  const [modalCobrar, setModalCobrar] = useState(false);
  const [metodoPago, setMetodoPago] = useState<MetodoPago>("efectivo");
  const [descuento, setDescuento] = useState<number>(0);
  const [tipoDescuentoManual, setTipoDescuentoManual] = useState<"monto" | "porcentaje">("monto");
  const [descuentoPctInput, setDescuentoPctInput] = useState<number>(0);
  const [propina, setPropina] = useState<number>(0);
  const [montoRecibido, setMontoRecibido] = useState<number>(0);
  const [pagosMixtos, setPagosMixtos] = useState<PagoParcial[]>([
    { metodoPago: "efectivo", monto: 0 },
    { metodoPago: "transferencia", monto: 0 },
  ]);
  const [cobrando, setCobrando] = useState(false);
  const [ordenMovilAbierta, setOrdenMovilAbierta] = useState(false);
  const [descuentosHoy, setDescuentosHoy] = useState<ReglaDescuento[]>([]);

  useEffect(() => {
    fetch("/api/configuracion/restaurante", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && Array.isArray(d.descuentos)) {
          setDescuentosHoy(d.descuentos.filter((reg: ReglaDescuento) => esDescuentoVigenteHoy(reg)));
        }
      })
      .catch(() => {});
  }, []);

  const cargarOrdenMesa = useCallback(async () => {
    try {
      const resMesa = await fetch(`/api/mesas/${mesaId}`, { cache: "no-store" });
      if (resMesa.ok) {
        const dataMesa = await resMesa.json();
        setMesa(dataMesa.mesa);
        setOrden(dataMesa.orden);
        setAnuladas(Array.isArray(dataMesa.anuladas) ? dataMesa.anuladas : []);
        if (dataMesa.mesa?.estado === "libre") {
          router.replace("/mesas");
        }
      }
    } catch (err) {
      console.error("Error refrescando mesa:", err);
    }
  }, [mesaId, router]);

  const cargarDatos = useCallback(async () => {
    try {
      const [resMesa, resProd, resCat, resGrupos, resMapa] = await Promise.all([
        fetch(`/api/mesas/${mesaId}`, { cache: "no-store" }),
        fetch("/api/productos"),
        fetch("/api/categorias"),
        fetch("/api/acompanantes"),
        fetch("/api/mesas", { cache: "no-store" }),
      ]);

      if (resMesa.ok) {
        const dataMesa = await resMesa.json();
        setMesa(dataMesa.mesa);
        setOrden(dataMesa.orden);
        setAnuladas(Array.isArray(dataMesa.anuladas) ? dataMesa.anuladas : []);
        if (dataMesa.mesa?.estado === "libre") {
          router.replace("/mesas");
          return;
        }
        // Lo que se agregó y no alcanzó a enviarse a cocina antes de bloquear el celular o recargar
        const guardados = leerPendientes<ItemPendiente>(mesaId, dataMesa.orden?._id ?? null);
        if (guardados.length > 0) setPendientes((prev) => (prev.length > 0 ? prev : guardados));
      }
      if (resProd.ok) setProductos(await resProd.json());
      if (resCat.ok) setCategorias(await resCat.json());
      if (resGrupos.ok) setGrupos(await resGrupos.json());
      if (resMapa.ok) {
        const mapa = await resMapa.json();
        const libres = (mapa.mesas || []).filter(
          (m: Mesa) => m._id !== mesaId && m.estado === "libre"
        );
        setMesasLibres(libres);
        if (libres.length > 0) setMesaDestinoId(libres[0]._id);
      }
    } catch (err) {
      console.error("Error cargando mesa:", err);
    } finally {
      pendientesRecuperados.current = true;
      setCargando(false);
    }
  }, [mesaId, router]);

  useEffect(() => {
    if (pendientesRecuperados.current) guardarPendientes(mesaId, orden?._id ?? null, pendientes);
  }, [mesaId, orden?._id, pendientes]);

  useEffect(() => {
    if (pendientes.length === 0) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [pendientes.length]);

  useEffect(() => {
    cargarDatos();
    obtenerConfiguracionComanda().then(setConfigComanda);
    const interval = setInterval(cargarOrdenMesa, 12000);
    window.addEventListener("pos-data-updated", cargarOrdenMesa);
    return () => {
      clearInterval(interval);
      window.removeEventListener("pos-data-updated", cargarOrdenMesa);
    };
  }, [cargarDatos, cargarOrdenMesa]);

  const productosFiltrados = useMemo(() => {
    return productos.filter((p) => {
      if (categoriaActiva !== "todas" && p.categoriaId !== categoriaActiva) return false;
      if (busqueda.trim()) {
        return p.nombre.toLowerCase().includes(busqueda.toLowerCase().trim());
      }
      return true;
    });
  }, [productos, categoriaActiva, busqueda]);
  const paginacion = usePaginacion(productosFiltrados, `${categoriaActiva}|${busqueda}`);

  function clickProducto(prod: Producto) {
    if (prod.disponible === false) return;
    const gruposAsignados = (prod.gruposAcompanantes || [])
      .map((gid) => grupos.find((g) => g._id === gid))
      .filter(Boolean) as GrupoAcompanante[];

    if (gruposAsignados.length > 0) {
      setPersonalizando({
        producto: prod,
        grupos: gruposAsignados,
        seleccion: {},
        cantidad: 1,
        notas: "",
      });
    } else {
      agregarPendiente(prod, [], 1, "");
    }
  }

  function agregarPendiente(
    prod: Producto,
    acomp: AcompananteSeleccionado[],
    cantidad: number,
    notas: string
  ) {
    const acompStr = [...acomp]
      .sort((a, b) => a.grupo.localeCompare(b.grupo))
      .map((a) => `${a.grupo}:${a.opcion}`)
      .join("|");
    const key = `${prod._id}-${acompStr}-${notas.trim()}`;

    setPendientes((prev) => {
      const idx = prev.findIndex((i) => i.itemKey === key);
      if (idx > -1) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], cantidad: copy[idx].cantidad + cantidad };
        return copy;
      }
      return [...prev, { itemKey: key, producto: prod, cantidad, acompanantes: acomp, notas: notas.trim() }];
    });
  }

  function confirmarPersonalizacion() {
    if (!personalizando) return;
    const acomp = Object.entries(personalizando.seleccion)
      .filter(([, opc]) => Boolean(opc && opc !== "Ninguno"))
      .map(([grupo, opcion]) => ({ grupo, opcion }));
    agregarPendiente(personalizando.producto, acomp, personalizando.cantidad, personalizando.notas);
    setPersonalizando(null);
  }

  async function enviarACocina(imprimir: boolean) {
    if (pendientes.length === 0 || enviandoCocina) return;
    setEnviandoCocina(true);
    try {
      let ordenId = orden?._id;
      if (!ordenId) {
        const resAbrir = await fetch(`/api/mesas/${mesaId}/abrir`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        if (!resAbrir.ok) {
          throw new Error("No se pudo iniciar la orden de la mesa");
        }
        const dataAbrir = await resAbrir.json();
        ordenId = dataAbrir.orden?._id;
        if (dataAbrir.mesa) setMesa(dataAbrir.mesa);
        if (dataAbrir.orden) setOrden(dataAbrir.orden);
      }

      if (!ordenId) {
        throw new Error("No se encontró una orden activa para esta mesa");
      }

      const res = await fetch(`/api/ordenes/${ordenId}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: pendientes.map((p) => ({
            idProducto: p.producto._id,
            nombre: p.producto.nombre,
            precioUnitario: p.producto.precio,
            cantidad: p.cantidad,
            acompanantes: p.acompanantes,
            notas: p.notas,
          })),
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Error al procesar la comanda");
      }
      const data = await res.json();
      setOrden(data.orden);
      setPendientes([]);
      if (imprimir) {
        const rolImpresion = configComanda.rolImpresionComanda || "cajero";
        if (rolParaImpresion(user?.rol) !== rolImpresion) {
          const ok = await encolarImpresionComandaOrden(
            data.orden,
            data.nuevosItems,
            configComanda,
            data.orden.rondaActual,
            user?.nombre || "Mesero"
          );
          if (!ok) throw new Error("No se pudo enviar la comanda a la cola de impresión");
        } else {
          await imprimirComandaOrden(data.orden, data.nuevosItems, configComanda, data.orden.rondaActual);
        }
      }
    } catch (err: any) {
      alert(err?.message || "Error al imprimir comanda");
    } finally {
      setEnviandoCocina(false);
    }
  }

  async function cambiarCantidadItemOrden(itemId: string, nuevaCantidad: number) {
    if (!orden) return;
    if (nuevaCantidad <= 0) {
      await cancelarItemOrden(itemId);
      return;
    }
    try {
      const res = await fetch(`/api/ordenes/${orden._id}/items`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId, cantidad: nuevaCantidad }),
      });
      if (res.ok) {
        setOrden(await res.json());
      }
    } catch (err) {
      console.error(err);
    }
  }

  async function actualizarNotaItemOrden(itemId: string, notas: string) {
    if (!orden) return;
    try {
      const res = await fetch(`/api/ordenes/${orden._id}/items`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId, notas }),
      });
      if (res.ok) {
        setOrden(await res.json());
      }
    } catch (err) {
      console.error(err);
    }
  }

  async function cancelarItemOrden(itemId: string) {
    if (!orden || !confirm("¿Cancelar este plato de la orden?")) return;
    try {
      const res = await fetch(`/api/ordenes/${orden._id}/items`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId, cancelar: true }),
      });
      if (res.ok) {
        setOrden(await res.json());
      }
    } catch (err) {
      console.error(err);
    }
  }

  async function pedirCuenta() {
    if (!mesa || !orden) return;
    try {
      const res = await fetch(`/api/mesas/${mesa._id}/cuenta`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setMesa(data.mesa);
        setOrden(data.orden);
        await imprimirCuenta(data.orden, configComanda, propinaSugeridaPct);
      }
    } catch (err) {
      console.error(err);
    }
  }

  async function transferirMesa() {
    if (!mesa || !mesaDestinoId || transfiriendo) return;
    setTransfiriendo(true);
    try {
      const res = await fetch(`/api/mesas/${mesa._id}/transferir`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mesaDestinoId }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Error al transferir");
      }
      setModalTransferir(false);
      router.push(`/mesas/${mesaDestinoId}`);
    } catch (err: any) {
      alert(err?.message || "Error al transferir mesa");
      setTransfiriendo(false);
    }
  }

  async function liberarMesaVacia() {
    if (!mesa || !confirm("¿Liberar esta mesa sin cobro?")) return;
    try {
      const res = await fetch(`/api/mesas/${mesa._id}/liberar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forzar: puedeCobrar }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "No se pudo liberar la mesa");
      }
      router.push("/mesas");
    } catch (err: any) {
      alert(err?.message || "Error al liberar mesa");
    }
  }

  const totalFinalCobro = useMemo(() => {
    const base = orden?.subtotal || 0;
    const desc = Math.max(0, Math.min(base, descuento));
    return Math.max(0, base - desc + Math.max(0, propina));
  }, [orden, descuento, propina]);

  const vueltoEfectivo = useMemo(() => {
    return Math.max(0, montoRecibido - totalFinalCobro);
  }, [montoRecibido, totalFinalCobro]);

  async function confirmarCobro() {
    if (!orden || cobrando) return;
    setCobrando(true);
    try {
      const res = await fetch(`/api/ordenes/${orden._id}/cobrar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          metodoPago,
          pagos: metodoPago === "mixto" ? pagosMixtos.filter((p) => p.monto > 0) : undefined,
          descuento,
          propina,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Error al cobrar");
      }
      const dataCobro = await res.json();
      if (configComanda.imprimirFacturaAlCobrar && dataCobro?.venta) {
        await imprimirFacturaVenta(
          {
            ...dataCobro.venta,
            ...(metodoPago === "efectivo" && montoRecibido > 0
              ? { montoRecibido, vuelto: vueltoEfectivo }
              : {}),
          } as any,
          configComanda
        );
      }
      setModalCobrar(false);
      router.push("/mesas");
    } catch (err: any) {
      alert(err?.message || "Error al cobrar la cuenta");
      setCobrando(false);
    }
  }

  if (cargando) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center text-zinc-400">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  const itemsActivos = (orden?.items || []).filter((i) => i.estadoCocina !== "cancelado");
  const totalPendientes = pendientes.reduce((s, i) => s + i.producto.precio * i.cantidad, 0);

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col pb-24 md:pb-10">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-800/80 px-4 py-3.5 md:px-8">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/mesas"
              className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-semibold text-zinc-100">{mesa?.nombre}</h1>
                {orden && (
                  <span className="text-[11px] font-mono bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded text-zinc-400">
                    {orden.codigo}
                  </span>
                )}
              </div>
              {mesa?.meseroNombre && (
                <p className="text-xs text-zinc-500">
                  Atendido por {mesa.meseroNombre}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {mesasLibres.length > 0 && (
              <button
                type="button"
                onClick={() => setModalTransferir(true)}
                className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>Cambiar Mesa</span>
              </button>
            )}
            {(itemsActivos.length === 0 || puedeCobrar) && (
              <button
                type="button"
                onClick={liberarMesaVacia}
                className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-red-400 hover:text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Liberar</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Split */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-4 py-5 pb-36 md:pb-24 md:px-8 lg:pb-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Menú (7 cols) */}
        <section className="lg:col-span-7 min-w-0 space-y-4">
          {/* Categoría y búsqueda */}
          <div className="flex flex-col sm:flex-row gap-2">
          <SelectorCategoria
            categorias={categorias}
            valor={categoriaActiva}
            onChange={setCategoriaActiva}
          />

          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar plato o bebida..."
              className="w-full h-9 bg-zinc-900/50 border border-zinc-800 rounded-lg pl-9 pr-8 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-zinc-600"
            />
            {busqueda && (
              <button
                type="button"
                onClick={() => setBusqueda("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          </div>

          {/* Grid de Productos */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 sm:gap-2.5">
            {paginacion.visibles.map((prod) => {
              const agotado = prod.disponible === false;
              return (
                <button
                  key={prod._id}
                  type="button"
                  disabled={agotado}
                  onClick={() => clickProducto(prod)}
                  className={`text-left p-2.5 sm:p-3 rounded-none border transition-colors flex flex-col justify-between min-h-[76px] sm:min-h-[104px] ${agotado
                    ? "bg-zinc-950/60 border-zinc-900 opacity-50 cursor-not-allowed"
                    : "bg-zinc-900/40 hover:bg-zinc-900 border-zinc-800/90 hover:border-zinc-600"
                    }`}
                >
                  <div>
                    <h4 className="text-xs font-medium text-zinc-100 line-clamp-2 leading-snug">
                      {prod.nombre}
                    </h4>
                    {agotado && (
                      <span className="inline-block mt-0.5 sm:mt-1 text-[10px] font-medium text-red-400">
                        Agotado
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between pt-1.5 sm:pt-2">
                    <span className="text-xs font-semibold tabular-nums text-emerald-400">
                      {formatearMoneda(prod.precio)}
                    </span>
                    {!agotado && <Plus className="w-3.5 h-3.5 text-zinc-500" />}
                  </div>
                </button>
              );
            })}
          </div>
          <Paginacion {...paginacion} />
        </section>

        {/* Comandero de Mesa (5 cols en desktop, desplegable hacia arriba en móvil y tablet) */}
        <section
          className={`fixed bottom-[64px] md:bottom-0 left-0 md:left-[var(--sidebar-offset,16rem)] right-0 z-40 bg-[#0d0d0d] border-t border-zinc-700/80 rounded-t-2xl shadow-2xl flex flex-col ${
            ordenMovilAbierta ? "max-h-[calc(100dvh-64px)] md:max-h-[100dvh]" : ""
          } lg:static lg:left-auto lg:bottom-auto lg:max-h-none lg:bg-transparent lg:border-0 lg:border-l lg:border-zinc-800/80 lg:pl-6 lg:rounded-none lg:shadow-none lg:z-auto lg:col-span-5 min-w-0 lg:sticky lg:top-20`}
        >
          {/* Barra inferior siempre visible en móvil */}
          <button
            type="button"
            onClick={() => setOrdenMovilAbierta((prev) => !prev)}
            className="lg:hidden shrink-0 w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-zinc-100">
                  Orden de Mesa
                </span>
                {pendientes.length > 0 && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[11px] font-semibold">
                    +{pendientes.reduce((s, p) => s + p.cantidad, 0)} nuevo
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 truncate mt-0.5">
                Cuenta: {itemsActivos.reduce((s, i) => s + i.cantidad, 0)} ítems · Total{" "}
                <span className="text-emerald-400 font-semibold">
                  {formatearMoneda((orden?.subtotal || 0) + totalPendientes)}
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
                  <span>Ver Orden</span>
                  <ChevronUp className="w-4 h-4" />
                </>
              )}
            </span>
          </button>

          <div
            className={`${
              ordenMovilAbierta
                ? "flex-1 min-h-0 overflow-y-auto px-4 pb-6 pt-3 border-t border-zinc-800/70"
                : "hidden"
            } lg:block lg:p-0 lg:max-h-none lg:overflow-visible lg:border-0 space-y-5`}
          >
          {/* Pedido nuevo / Por imprimir comanda */}
          {pendientes.length > 0 && (
            <div className="border-l-2 border-amber-500 pl-3.5 py-1 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                  <Printer className="w-3.5 h-3.5" />
                  Nuevo pedido ({pendientes.reduce((s, p) => s + p.cantidad, 0)})
                </span>
                <button
                  type="button"
                  onClick={() => setPendientes([])}
                  className="text-[11px] text-zinc-400 hover:text-red-400"
                >
                  Limpiar
                </button>
              </div>

              <div className="space-y-2 max-h-48 overflow-y-auto">
                {pendientes.map((p) => (
                  <div
                    key={p.itemKey}
                    className="rounded-xl bg-zinc-900/75 border border-amber-500/25 border-l-2 border-l-amber-400/80 px-3 py-2 space-y-1.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-white truncate">{p.producto.nombre}</p>
                        {p.acompanantes.length > 0 && (
                          <p className="text-[11px] text-zinc-400">
                            {p.acompanantes.map((a) => `${a.grupo}: ${a.opcion}`).join(" · ")}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setPendientes((prev) =>
                              prev
                                .map((x) =>
                                  x.itemKey === p.itemKey ? { ...x, cantidad: x.cantidad - 1 } : x
                                )
                                .filter((x) => x.cantidad > 0)
                            )
                          }
                          className="w-6 h-6 rounded border border-zinc-700 flex items-center justify-center"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-5 text-center tabular-nums">{p.cantidad}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setPendientes((prev) =>
                              prev.map((x) =>
                                x.itemKey === p.itemKey ? { ...x, cantidad: x.cantidad + 1 } : x
                              )
                            )
                          }
                          className="w-6 h-6 rounded border border-zinc-700 flex items-center justify-center"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={p.notas}
                      onChange={(e) =>
                        setPendientes((prev) =>
                          prev.map((x) =>
                            x.itemKey === p.itemKey ? { ...x, notas: e.target.value } : x
                          )
                        )
                      }
                      placeholder="Nota para este plato (ej: sin salsa)..."
                      className="w-full h-7 bg-zinc-950/70 border border-zinc-800 rounded px-2 text-[11px] text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-600"
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={enviandoCocina}
                  onClick={() => enviarACocina(false)}
                  className="h-9 bg-zinc-100 hover:bg-white text-zinc-950 font-semibold text-xs rounded-lg flex items-center justify-center gap-1.5"
                >
                  {enviandoCocina ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Agregar · {formatearMoneda(totalPendientes)}</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={enviandoCocina}
                  onClick={() => enviarACocina(true)}
                  className="h-9 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs rounded-lg flex items-center justify-center gap-1.5"
                >
                  {enviandoCocina ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <>
                      <Printer className="w-3.5 h-3.5" />
                      <span>Imprimir Comanda</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Items ya en cuenta */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-zinc-100">
                Cuenta de la Mesa ({itemsActivos.reduce((s, i) => s + i.cantidad, 0)} ítems)
              </h2>
              {orden && itemsActivos.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    const rolImpresion = configComanda.rolImpresionComanda || "cajero";
                    if (rolParaImpresion(user?.rol) !== rolImpresion) {
                      const ok = await encolarImpresionComandaOrden(
                        orden,
                        itemsActivos,
                        configComanda,
                        undefined,
                        user?.nombre || "Mesero"
                      );
                      alert(ok ? `Comanda enviada a ${rolImpresion === "admin" ? "Administrador" : "Caja"} para impresión.` : "Error al enviar a imprimir.");
                    } else {
                      imprimirComandaOrden(orden, itemsActivos, configComanda);
                    }
                  }}
                  className="h-8 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 transition-colors"
                >
                  <Printer className="w-3.5 h-3.5 text-amber-400" /> Reimprimir Comanda
                </button>
              )}
            </div>

            <div className="space-y-2 max-h-[280px] overflow-y-auto">
              {itemsActivos.length === 0 ? (
                <p className="py-8 text-center text-xs text-zinc-500">
                  Aún no hay productos cargados en esta mesa.
                </p>
              ) : (
                itemsActivos.map((item) => {
                  const badge = ESTADO_COCINA_BADGE[item.estadoCocina] || ESTADO_COCINA_BADGE.pendiente;
                  return (
                    <div
                      key={item.itemId}
                      className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 border-l-2 border-l-indigo-400/70 px-3 py-2.5 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-indigo-300 tabular-nums">
                            {item.cantidad}x
                          </span>
                          <span className="text-[13px] font-semibold text-white truncate">
                            {item.nombre}
                          </span>
                          {moduloCocinaActivo && (
                            <span className={`text-[10px] px-1.5 py-0.5 rounded border ${badge.cls}`}>
                              {badge.label}
                            </span>
                          )}
                        </div>
                        {item.acompanantes && item.acompanantes.length > 0 && (
                          <p className="text-[11px] text-zinc-400 mt-0.5">
                            {item.acompanantes.map((a) => `${a.grupo}: ${a.opcion}`).join(" · ")}
                          </p>
                        )}
                        <input
                          type="text"
                          defaultValue={item.notas || ""}
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val !== (item.notas || "")) {
                              actualizarNotaItemOrden(item.itemId, val);
                            }
                          }}
                          placeholder="Agregar nota..."
                          className="mt-1 w-full h-6 bg-transparent border-b border-zinc-800/80 text-[11px] text-amber-300/90 placeholder-zinc-600 focus:outline-none focus:border-zinc-600"
                        />
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="inline-flex items-center border border-zinc-800 rounded-md">
                          <button
                            type="button"
                            onClick={() => cambiarCantidadItemOrden(item.itemId, item.cantidad - 1)}
                            className="w-6 h-6 flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition-colors"
                            title="Disminuir cantidad"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-5 text-center text-xs font-medium tabular-nums text-zinc-200">
                            {item.cantidad}
                          </span>
                          <button
                            type="button"
                            onClick={() => cambiarCantidadItemOrden(item.itemId, item.cantidad + 1)}
                            className="w-6 h-6 flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition-colors"
                            title="Aumentar cantidad"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <span className="text-xs font-semibold tabular-nums text-zinc-200 min-w-[56px] text-right">
                          {formatearMoneda(item.subtotal)}
                        </span>
                        <button
                          type="button"
                          onClick={() => cancelarItemOrden(item.itemId)}
                          className="text-zinc-600 hover:text-red-400 p-0.5"
                          title="Cancelar ítem"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <HistorialCambiosCuenta
              cuentas={[...(orden ? [{ codigo: orden.codigo, cambios: orden.cambios }] : []), ...anuladas]}
            />
          </div>

          {/* Totales y Acciones de Cierre */}
          <div className="pt-3 border-t border-zinc-800 space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-zinc-400">Total Acumulado</span>
              <span className="text-2xl font-semibold tabular-nums text-emerald-400">
                {formatearMoneda(orden?.total || 0)}
              </span>
            </div>

            {puedeCobrar && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={itemsActivos.length === 0}
                  onClick={pedirCuenta}
                  className="h-10 px-3 rounded-xl border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-40 text-amber-300 text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>Imprimir Cuenta</span>
                </button>

                <button
                  type="button"
                  disabled={itemsActivos.length === 0}
                  onClick={() => {
                    const sub = orden?.subtotal || 0;
                    const propSug = Math.round((sub * propinaSugeridaPct) / 100);
                    setDescuento(0);
                    setTipoDescuentoManual("monto");
                    setDescuentoPctInput(0);
                    setPropina(propSug);
                    setMetodoPago("efectivo");
                    setMontoRecibido(0);
                    setPagosMixtos([
                      { metodoPago: "efectivo", monto: sub + propSug },
                      { metodoPago: "transferencia", monto: 0 },
                    ]);
                    setModalCobrar(true);
                  }}
                  className="h-10 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-zinc-950 text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Cobrar Mesa</span>
                </button>
              </div>
            )}
          </div>
          </div>
        </section>
      </div>

      {/* Modal Personalización */}
      {personalizando && (
        <div
          onClick={(e) => e.target === e.currentTarget && setPersonalizando(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-100">
                {personalizando.producto.nombre}
              </h3>
              <button type="button" onClick={() => setPersonalizando(null)} className="text-zinc-500">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {personalizando.grupos.map((g) => (
                <div key={g._id} className="space-y-2">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    {g.nombre}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {g.opciones.map((opc) => {
                      const sel = personalizando.seleccion[g.nombre] === opc;
                      return (
                        <button
                          key={opc}
                          type="button"
                          onClick={() =>
                            setPersonalizando((prev) =>
                              prev
                                ? {
                                  ...prev,
                                  seleccion: {
                                    ...prev.seleccion,
                                    [g.nombre]: sel ? "" : opc,
                                  },
                                }
                                : null
                            )
                          }
                          className={`px-3 py-2 rounded-lg border text-xs font-medium text-left flex items-center justify-between ${sel
                            ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                            : "bg-zinc-950 border-zinc-800 text-zinc-300"
                            }`}
                        >
                          <span className="truncate">{opc}</span>
                          {sel && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 block mb-1">
                  Notas para cocina (opcional)
                </label>
                <input
                  type="text"
                  value={personalizando.notas}
                  onChange={(e) =>
                    setPersonalizando((prev) => (prev ? { ...prev, notas: e.target.value } : null))
                  }
                  placeholder="Ej: Sin cebolla, bien cocido, aparte..."
                  className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100"
                />
              </div>
            </div>

            <div className="px-5 py-4 border-t border-zinc-800 flex items-center justify-between gap-3">
              <div className="inline-flex items-center border border-zinc-800 rounded-lg">
                <button
                  type="button"
                  onClick={() =>
                    setPersonalizando((p) => (p ? { ...p, cantidad: Math.max(1, p.cantidad - 1) } : null))
                  }
                  className="w-8 h-8 flex items-center justify-center"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-8 text-center text-xs font-semibold">{personalizando.cantidad}</span>
                <button
                  type="button"
                  onClick={() =>
                    setPersonalizando((p) => (p ? { ...p, cantidad: p.cantidad + 1 } : null))
                  }
                  className="w-8 h-8 flex items-center justify-center"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={confirmarPersonalizacion}
                className="flex-1 h-9 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold rounded-lg"
              >
                Agregar · {formatearMoneda(personalizando.producto.precio * personalizando.cantidad)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Transferir Mesa */}
      {modalTransferir && (
        <div
          onClick={(e) => e.target === e.currentTarget && setModalTransferir(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-sm p-5 space-y-4">
            <h3 className="text-sm font-semibold text-zinc-100">
              Transferir {mesa?.nombre} a otra mesa
            </h3>
            <select
              value={mesaDestinoId}
              onChange={(e) => setMesaDestinoId(e.target.value)}
              className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100"
            >
              {mesasLibres.map((m) => (
                <option key={m._id} value={m._id}>
                  {m.nombre}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setModalTransferir(false)}
                className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={transfiriendo}
                onClick={transferirMesa}
                className="flex-1 h-9 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
              >
                {transfiriendo ? "Transfiriendo..." : "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Cobrar Mesa */}
      {modalCobrar && orden && (
        <div
          onClick={(e) => e.target === e.currentTarget && setModalCobrar(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-zinc-100">
                Cobrar {mesa?.nombre}
              </h3>
              <button type="button" onClick={() => setModalCobrar(false)} className="text-zinc-500">
                <X className="w-4 h-4" />
              </button>
            </div>

            {descuentosHoy.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] text-zinc-400">Descuentos especiales vigentes hoy</p>
                <div className="flex flex-wrap gap-1.5">
                  {descuentosHoy.map((d) => {
                    const montoCalc = calcularMontoDescuento(orden?.subtotal || 0, d);
                    const activo = descuento === montoCalc && montoCalc > 0;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setDescuento(activo ? 0 : montoCalc)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors ${
                          activo
                            ? "bg-amber-500/20 border-amber-500 text-amber-300 font-semibold"
                            : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600"
                        }`}
                      >
                        {d.nombre} ({d.tipo === "porcentaje" ? `-${d.valor}%` : `-${formatearMoneda(d.valor)}`})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-zinc-400">Descuento independiente</label>
                  <div className="inline-flex rounded border border-zinc-800 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => {
                        setTipoDescuentoManual("monto");
                        setDescuentoPctInput(0);
                      }}
                      className={`px-1.5 py-0.5 text-[10px] ${
                        tipoDescuentoManual === "monto"
                          ? "bg-zinc-200 text-zinc-950 font-semibold"
                          : "bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      $
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTipoDescuentoManual("porcentaje");
                        const sub = orden?.subtotal || 0;
                        const pct = sub > 0 ? Math.round((descuento / sub) * 100) : 0;
                        setDescuentoPctInput(pct);
                      }}
                      className={`px-1.5 py-0.5 text-[10px] ${
                        tipoDescuentoManual === "porcentaje"
                          ? "bg-zinc-200 text-zinc-950 font-semibold"
                          : "bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      %
                    </button>
                  </div>
                </div>
                {tipoDescuentoManual === "monto" ? (
                  <input
                    type="number"
                    min={0}
                    value={descuento === 0 ? "" : descuento}
                    placeholder="0"
                    onChange={(e) => setDescuento(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100"
                  />
                ) : (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={descuentoPctInput === 0 ? "" : descuentoPctInput}
                      placeholder="0"
                      onChange={(e) => {
                        const pct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                        setDescuentoPctInput(pct);
                        setDescuento(Math.round(((orden?.subtotal || 0) * pct) / 100));
                      }}
                      className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100"
                    />
                    <span className="text-[11px] text-amber-400 shrink-0 tabular-nums">
                      -{formatearMoneda(descuento)}
                    </span>
                  </div>
                )}
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-zinc-400">Propina / Servicio</label>
                  {propinaSugeridaPct > 0 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPropina(0)}
                        className={`text-[10px] px-1.5 py-0.5 rounded border ${propina === 0
                          ? "bg-zinc-100 text-zinc-950 border-zinc-100"
                          : "border-zinc-800 text-zinc-400"
                          }`}
                      >
                        0%
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPropina(Math.round(((orden?.subtotal || 0) * propinaSugeridaPct) / 100))
                        }
                        className={`text-[10px] px-1.5 py-0.5 rounded border ${propina === Math.round(((orden?.subtotal || 0) * propinaSugeridaPct) / 100)
                          ? "bg-zinc-100 text-zinc-950 border-zinc-100"
                          : "border-zinc-800 text-zinc-400"
                          }`}
                      >
                        {propinaSugeridaPct}%
                      </button>
                    </div>
                  )}
                </div>
                <input
                  type="number"
                  min={0}
                  value={propina === 0 ? "" : propina}
                  placeholder="0"
                  onChange={(e) => setPropina(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] text-zinc-400 block mb-1.5">Método de Pago</label>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: "efectivo", label: "Efectivo" },
                  { id: "transferencia", label: "Transfer." },
                  { id: "tarjeta", label: "Tarjeta" },
                  { id: "nequi_daviplata", label: "Nequi/Dav." },
                  { id: "mixto", label: "Mixto" },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMetodoPago(m.id as MetodoPago)}
                    className={`h-8 rounded-lg text-xs font-medium border ${metodoPago === m.id
                      ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                      : "bg-zinc-950 border-zinc-800 text-zinc-300"
                      }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {metodoPago === "efectivo" && (
              <div className="space-y-2 bg-zinc-950/70 border border-zinc-800 rounded-xl p-3">
                <div className="flex items-center justify-between gap-3">
                  <label className="text-[11px] text-zinc-400">Monto recibido</label>
                  <input
                    type="number"
                    min={0}
                    value={montoRecibido || ""}
                    placeholder={String(totalFinalCobro)}
                    onChange={(e) => setMontoRecibido(Math.max(0, Number(e.target.value) || 0))}
                    className="w-36 h-9 bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 text-sm text-right font-semibold tabular-nums text-zinc-100"
                  />
                </div>
                <div className="flex items-center justify-between text-xs pt-1 border-t border-zinc-800/80">
                  <span className="text-zinc-400">Vuelto</span>
                  <span
                    className={`font-semibold tabular-nums ${montoRecibido > 0 && montoRecibido < totalFinalCobro
                      ? "text-red-400"
                      : "text-emerald-400"
                      }`}
                  >
                    {montoRecibido > 0 && montoRecibido < totalFinalCobro
                      ? `Faltan ${formatearMoneda(totalFinalCobro - montoRecibido)}`
                      : formatearMoneda(vueltoEfectivo)}
                  </span>
                </div>
              </div>
            )}

            {metodoPago === "mixto" && (
              <div className="space-y-2 bg-zinc-950/70 border border-zinc-800 rounded-xl p-3">
                {pagosMixtos.map((p, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <select
                      value={p.metodoPago}
                      onChange={(e) =>
                        setPagosMixtos((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, metodoPago: e.target.value as any } : x
                          )
                        )
                      }
                      className="h-8 bg-zinc-900 border border-zinc-800 rounded-lg px-2 text-xs"
                    >
                      <option value="efectivo">Efectivo</option>
                      <option value="transferencia">Transferencia</option>
                      <option value="tarjeta">Tarjeta</option>
                      <option value="nequi_daviplata">Nequi / Daviplata</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      value={p.monto}
                      onChange={(e) =>
                        setPagosMixtos((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, monto: Number(e.target.value) || 0 } : x
                          )
                        )
                      }
                      className="flex-1 h-8 bg-zinc-900 border border-zinc-800 rounded-lg px-2 text-xs text-right tabular-nums"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-zinc-800 flex items-baseline justify-between">
              <span className="text-xs text-zinc-400">Total Final</span>
              <span className="text-2xl font-semibold text-emerald-400 tabular-nums">
                {formatearMoneda(totalFinalCobro)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={cobrando}
                onClick={async () => {
                  const base = orden.subtotal || 0;
                  const desc = Math.max(0, Math.min(base, descuento));
                  const prop = Math.max(0, propina);
                  await imprimirFacturaVenta(
                    {
                      _id: orden._id,
                      fecha: new Date().toISOString(),
                      tipo: "mesa",
                      mesaNombre: orden.mesaNombre,
                      meseroNombre: orden.meseroNombre,
                      items: itemsActivos.map((i) => ({
                        productoId: i.idProducto,
                        nombre: i.nombre,
                        precio: i.precioUnitario,
                        cantidad: i.cantidad,
                        subtotal: i.subtotal,
                        notas: i.notas,
                      })),
                      subtotal: base,
                      descuento: desc,
                      propina: prop,
                      total: totalFinalCobro,
                      metodoPago,
                      estado: "completada",
                      ...(metodoPago === "efectivo" && montoRecibido > 0
                        ? { montoRecibido, vuelto: vueltoEfectivo }
                        : {}),
                    } as any,
                    configComanda
                  );
                }}
                className="h-10 border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-100 font-semibold text-xs rounded-xl flex items-center justify-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimir Factura</span>
              </button>

              <button
                type="button"
                disabled={cobrando || (metodoPago === "efectivo" && montoRecibido < totalFinalCobro)}
                onClick={confirmarCobro}
                className="h-10 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-zinc-950 font-semibold text-xs rounded-xl flex items-center justify-center gap-2"
              >
                {cobrando ? <Loader2 className="w-4 h-4 animate-spin" /> : "Confirmar Cobro"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
