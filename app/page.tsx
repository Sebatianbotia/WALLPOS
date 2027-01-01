"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  Search,
  Plus,
  Minus,
  ArrowRight,
  PackagePlus,
  Loader2,
  X,
  Receipt,
  Check,
  Printer,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { Producto, MetodoPago, Venta, GrupoAcompanante, AcompananteSeleccionado, ConfiguracionComanda, CategoriaProducto, TipoServicio, ReglaDescuento } from "@/types";
import { esDescuentoVigenteHoy, calcularMontoDescuento } from "@/lib/descuentos";
import { repartirPagoMixto } from "@/lib/pagos";
import { versionItems } from "@/lib/pedidos";
import { formatearMoneda, formatearFechaHora, obtenerInfoMetodoPago } from "@/lib/formatters";
import {
  CONFIG_COMANDA_DEFECTO,
  obtenerConfiguracionComanda,
  imprimirComanda,
  encolarImpresionComandaVenta,
} from "@/lib/impresionComanda";
import ModalConfiguracionComanda from "@/components/ModalConfiguracionComanda";
import { Paginacion, SelectorCategoria, usePaginacion } from "@/components/CatalogoControles";
import PagoMixtoInputs from "@/components/PagoMixtoInputs";
import PedidosParaLlevarPanel, { PedidoLlevarResumen } from "@/components/PedidosParaLlevarPanel";
import { useAuth } from "@/components/AuthProvider";
import { rolParaImpresion } from "@/lib/sedesCliente";
import { hasPermission } from "@/lib/roles";

interface ItemCarrito {
  itemKey: string;
  /** Presente si el producto ya estaba en el pedido que se está modificando. */
  itemId?: string;
  producto: Producto;
  cantidad: number;
  acompanantes?: AcompananteSeleccionado[];
  notas?: string;
}

interface EstadoPersonalizacion {
  producto: Producto;
  grupos: GrupoAcompanante[];
  seleccion: Record<string, string>;
  cantidad: number;
  incluirAcompanantes: boolean;
}

function generarItemKey(prodId: string, acomp?: AcompananteSeleccionado[]): string {
  if (!acomp || acomp.length === 0) return prodId;
  const str = [...acomp]
    .sort((a, b) => a.grupo.localeCompare(b.grupo))
    .map((a) => `${a.grupo}:${a.opcion}`)
    .join("|");
  return `${prodId}-${str}`;
}

export default function PuntoDeVenta() {
  const { user } = useAuth();
  const puedeCobrar = hasPermission(user?.rol, "cobrar_orden");
  const puedeEditarMenu = hasPermission(user?.rol, "editar_menu");
  const puedeVerVentas = hasPermission(user?.rol, "ver_ventas");
  const [vistaParaLlevar, setVistaParaLlevar] = useState<"tomar" | "pedidos">("tomar");
  const [pendientesParaLlevar, setPendientesParaLlevar] = useState(0);

  useEffect(() => {
    if (!puedeCobrar) return;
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
  }, [puedeCobrar]);

  const [productos, setProductos] = useState<Producto[]>([]);
  const [categorias, setCategorias] = useState<CategoriaProducto[]>([]);
  const [categoriaActiva, setCategoriaActiva] = useState<string>("todas");
  const [grupos, setGrupos] = useState<GrupoAcompanante[]>([]);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState("");

  // Estado del Carrito / Venta en armado
  const [carrito, setCarrito] = useState<ItemCarrito[]>([]);
  const [tipoServicio, setTipoServicio] = useState<Exclude<TipoServicio, "mesa">>("llevar");
  const [valorDomicilioInput, setValorDomicilioInput] = useState<number>(0);
  const valorDomicilio = tipoServicio === "domicilio" ? valorDomicilioInput : 0;
  const [cliente, setCliente] = useState("");
  const [metodoPago, setMetodoPago] = useState<MetodoPago>("efectivo");
  const [efectivoMixto, setEfectivoMixto] = useState<number>(0);
  const [editando, setEditando] = useState<{ id: string; codigo: string; version: string } | null>(
    null
  );
  const [notas, setNotas] = useState("");
  const [procesandoVenta, setProcesandoVenta] = useState(false);
  const [ordenMovilAbierta, setOrdenMovilAbierta] = useState(false);
  const [descuento, setDescuento] = useState<number>(0);
  const [tipoDescuentoManual, setTipoDescuentoManual] = useState<"monto" | "porcentaje">("monto");
  const [descuentoPctInput, setDescuentoPctInput] = useState<number>(0);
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

  // Modal de Personalización de Acompañantes
  const [personalizando, setPersonalizando] = useState<EstadoPersonalizacion | null>(null);

  // Modal de venta exitosa
  const [ventaRealizada, setVentaRealizada] = useState<Venta | null>(null);

  // Configuración de Comandas
  const [configComanda, setConfigComanda] = useState<ConfiguracionComanda>(CONFIG_COMANDA_DEFECTO);
  const [modalConfigComanda, setModalConfigComanda] = useState(false);

  // Cargar catálogo y acompañantes
  const cargarDatos = useCallback(async () => {
    setCargando(true);
    try {
      const [resProd, resGrupos, resCat] = await Promise.all([
        fetch("/api/productos"),
        fetch("/api/acompanantes"),
        fetch("/api/categorias"),
      ]);
      if (resProd.ok && resGrupos.ok) {
        const dataProd = await resProd.json();
        const dataGrupos = await resGrupos.json();
        setProductos(dataProd || []);
        setGrupos(dataGrupos || []);
      }
      if (resCat.ok) {
        setCategorias((await resCat.json()) || []);
      }
    } catch (err) {
      console.error("Error al cargar datos:", err);
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargarDatos();
    obtenerConfiguracionComanda().then(setConfigComanda);
  }, [cargarDatos]);

  // Cerrar modal de personalización con tecla Escape
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && personalizando) {
        setPersonalizando(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [personalizando]);

  // Filtrado de productos por categoría y búsqueda
  const productosFiltrados = useMemo(() => {
    return productos.filter((p) => {
      if (categoriaActiva !== "todas" && p.categoriaId !== categoriaActiva) return false;
      if (!busqueda.trim()) return true;
      const q = busqueda.toLowerCase().trim();
      return p.nombre.toLowerCase().includes(q);
    });
  }, [productos, categoriaActiva, busqueda]);
  const paginacion = usePaginacion(productosFiltrados, `${categoriaActiva}|${busqueda}`);

  // Click en un producto del catálogo
  function clickProducto(prod: Producto) {
    if (prod.disponible === false) return;
    const gruposAsignados = (prod.gruposAcompanantes || [])
      .map((gid) => grupos.find((g) => g._id === gid))
      .filter(Boolean) as GrupoAcompanante[];

    if (gruposAsignados.length > 0) {
      // Abre el modal para que el cajero escoja opciones o decida vender sin acompañantes
      setPersonalizando({
        producto: prod,
        grupos: gruposAsignados,
        seleccion: {},
        cantidad: 1,
        incluirAcompanantes: true,
      });
    } else {
      // Producto directo sin acompañantes
      agregarAlCarrito(prod, [], 1);
    }
  }

  // Confirmar personalización desde el modal
  function confirmarPersonalizacion() {
    if (!personalizando) return;
    let acomp: AcompananteSeleccionado[] = [];
    if (personalizando.incluirAcompanantes) {
      acomp = Object.entries(personalizando.seleccion)
        .filter(([_, opcion]) => Boolean(opcion && opcion.trim() && opcion !== "Ninguno"))
        .map(([grupo, opcion]) => ({ grupo, opcion }));
    }
    agregarAlCarrito(personalizando.producto, acomp, personalizando.cantidad);
    setPersonalizando(null);
  }

  // Agregar directamente sin acompañantes desde el modal
  function agregarSinAcompanantes() {
    if (!personalizando) return;
    agregarAlCarrito(personalizando.producto, [], personalizando.cantidad);
    setPersonalizando(null);
  }

  // Agregar al carrito
  function agregarAlCarrito(
    prod: Producto,
    acomp: AcompananteSeleccionado[],
    cantidad: number = 1
  ) {
    const key = generarItemKey(prod._id, acomp);
    setCarrito((prev) => {
      const idx = prev.findIndex((item) => item.itemKey === key);
      if (idx > -1) {
        const updated = [...prev];
        updated[idx] = { ...updated[idx], cantidad: updated[idx].cantidad + cantidad };
        return updated;
      }
      return [
        ...prev,
        {
          itemKey: key,
          producto: prod,
          cantidad,
          acompanantes: acomp,
        },
      ];
    });
  }

  // Modificar cantidad en carrito
  function cambiarCantidad(itemKey: string, delta: number) {
    setCarrito((prev) => {
      return prev
        .map((item) => {
          if (item.itemKey === itemKey) {
            const nuevaCantidad = item.cantidad + delta;
            return nuevaCantidad > 0 ? { ...item, cantidad: nuevaCantidad } : null;
          }
          return item;
        })
        .filter(Boolean) as ItemCarrito[];
    });
  }

  // Quitar producto del carrito
  function quitarDelCarrito(itemKey: string) {
    setCarrito((prev) => prev.filter((item) => item.itemKey !== itemKey));
  }

  // Vaciar carrito
  function vaciarCarrito() {
    setCarrito([]);
    setEditando(null);
    setMetodoPago("efectivo");
    setEfectivoMixto(0);
    setCliente("");
    setNotas("");
    setValorDomicilioInput(0);
    setDescuento(0);
    setTipoDescuentoManual("monto");
    setDescuentoPctInput(0);
  }

  // Totales
  const subtotalVenta = useMemo(() => {
    return carrito.reduce((sum, item) => sum + item.producto.precio * item.cantidad, 0);
  }, [carrito]);

  const totalVenta = useMemo(() => {
    const desc = Math.max(0, Math.min(subtotalVenta, descuento));
    return Math.max(0, subtotalVenta - desc + valorDomicilio);
  }, [subtotalVenta, descuento, valorDomicilio]);

  const cantidadTotalItems = useMemo(() => {
    return carrito.reduce((sum, item) => sum + item.cantidad, 0);
  }, [carrito]);

  // Cargar en el ticket un pedido sin cobrar para modificarlo
  function editarPedido(p: PedidoLlevarResumen) {
    if (carrito.length > 0 && !confirm("Se vaciará el ticket que estás armando. ¿Continuar?")) return;
    vaciarCarrito();
    const usadas = new Set<string>();
    setCarrito(
      p.items.map((it) => {
        const base = generarItemKey(it.idProducto, it.acompanantes);
        const itemKey = usadas.has(base) ? `${base}-${it.itemId}` : base;
        usadas.add(itemKey);
        const enMenu = productos.find((x) => x._id === it.idProducto);
        return {
          itemKey,
          itemId: it.itemId,
          // Lo ya pedido conserva su precio aunque el menú haya cambiado
          producto: {
            ...(enMenu || { _id: it.idProducto, createdAt: "" }),
            nombre: it.nombre,
            precio: it.precioUnitario,
          } as Producto,
          cantidad: it.cantidad,
          acompanantes: it.acompanantes,
          notas: it.notas,
        };
      })
    );
    setTipoServicio(p.tipoServicio);
    setValorDomicilioInput(p.valorDomicilio || 0);
    setCliente(p.cliente);
    setNotas(p.notas || "");
    setEditando({ id: p.ordenId, codigo: p.codigoOrden, version: versionItems(p.items) });
    setVistaParaLlevar("tomar");
    setOrdenMovilAbierta(true);
  }

  async function guardarEdicion() {
    if (!editando || carrito.length === 0 || procesandoVenta) return;
    setProcesandoVenta(true);
    try {
      const res = await fetch(`/api/ordenes/${editando.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipoServicio,
          cliente: cliente.trim(),
          notas: notas.trim(),
          valorDomicilio,
          version: editando.version,
          items: carrito.map((item) => ({
            itemId: item.itemId,
            idProducto: item.producto._id,
            nombre: item.producto.nombre,
            precioUnitario: item.producto.precio,
            cantidad: item.cantidad,
            acompanantes: item.acompanantes || [],
            notas: item.notas?.trim() || undefined,
          })),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "No se pudo modificar el pedido.");

      vaciarCarrito();
      setOrdenMovilAbierta(false);
      setVistaParaLlevar("pedidos");

      if (configComanda.activada && data.cambios.length > 0) {
        const comanda: Venta = {
          _id: data.orden._id,
          codigo: `${data.orden.codigo} · MODIFICADO`,
          fechaHora: data.orden.actualizadaAt,
          cliente: data.orden.cliente,
          metodoPago: "efectivo",
          items: data.cambios,
          total: data.orden.total,
          notas: data.orden.notas,
        };
        const config = { ...configComanda, incluirPrecios: false };
        if (user?.rol && rolParaImpresion(user.rol) !== (configComanda.rolImpresionComanda || "cajero")) {
          if (!(await encolarImpresionComandaVenta(comanda, config, user.nombre || "Usuario"))) {
            alert("El pedido se modificó, pero el cambio no se pudo enviar a imprimir. Avisa a Cocina.");
          }
        } else {
          await imprimirComanda(comanda, config);
        }
      }
    } catch (error) {
      alert(error instanceof Error ? error.message : "No se pudo modificar el pedido.");
    } finally {
      setProcesandoVenta(false);
    }
  }

  // Registrar venta directa (y enviar a cocina)
  async function registrarVenta() {
    if (carrito.length === 0 || procesandoVenta) return;

    setProcesandoVenta(true);
    try {
      const pagos =
        metodoPago === "mixto" ? repartirPagoMixto(totalVenta, efectivoMixto) : undefined;
      const payload = {
        tipoServicio,
        cliente: cliente.trim() || (tipoServicio === "domicilio" ? "Domicilio" : "Para Llevar"),
        metodoPago,
        pagos,
        descuento,
        valorDomicilio,
        notas: notas.trim(),
        items: carrito.map((item) => ({
          idProducto: item.producto._id,
          nombre: item.producto.nombre,
          precioUnitario: item.producto.precio,
          cantidad: item.cantidad,
          acompanantes: item.acompanantes || [],
          notas: item.notas?.trim() || undefined,
        })),
      };

      // Crear también la orden en cocina para KDS
      const resOrden = await fetch("/api/ordenes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).catch(() => null);

      if (!puedeCobrar) {
        if (resOrden && resOrden.ok) {
          const ordenCreada = await resOrden.json();
          const ventaComanda = {
            _id: ordenCreada._id,
            codigo: ordenCreada.codigo,
            fechaHora: ordenCreada.creadaAt,
            cliente: ordenCreada.cliente,
            metodoPago: "efectivo" as const,
            items: ordenCreada.items,
            total: ordenCreada.total,
            notas: ordenCreada.notas,
          };
          const rolImpresion = configComanda.rolImpresionComanda || "cajero";
          if (rolParaImpresion(user?.rol) !== rolImpresion) {
            const encolada = await encolarImpresionComandaVenta(
              ventaComanda,
              { ...configComanda, incluirPrecios: false },
              user?.nombre || "Mesero"
            );
            if (!encolada) {
              alert(
                "El pedido se guardó, pero la comanda no se pudo enviar a imprimir. Avisa a Caja para que la reimprima."
              );
            }
          } else {
            await imprimirComanda(ventaComanda, { ...configComanda, incluirPrecios: false });
          }
        }
        vaciarCarrito();
        return;
      }

      let ventaGuardada: Venta;
      if (resOrden && resOrden.ok) {
        const ordenCreada = await resOrden.json();
        const resCobro = await fetch(`/api/ordenes/${ordenCreada._id}/cobrar`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            metodoPago,
            pagos,
            descuento,
            propina: 0,
            valorDomicilio,
            cliente: payload.cliente,
            notas: payload.notas,
          }),
        });
        if (!resCobro.ok) {
          const err = await resCobro.json().catch(() => null);
          throw new Error(err?.error || "Error al cobrar la orden");
        }
        const cobroData = await resCobro.json();
        ventaGuardada = cobroData.venta;
      } else {
        const res = await fetch("/api/ventas", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          const err = await res.json();
          throw new Error(err.error || "Error al registrar la venta");
        }

        ventaGuardada = await res.json();
      }

      setVentaRealizada(ventaGuardada);
      vaciarCarrito();

      // Si la generación de comandas está activada, imprimir o encolar según el rol configurado
      if (configComanda.activada) {
        const rolImpresion = configComanda.rolImpresionComanda || "cajero";
        if (user?.rol && rolParaImpresion(user.rol) !== rolImpresion) {
          const encolada = await encolarImpresionComandaVenta(
            ventaGuardada,
            configComanda,
            user.nombre || "Usuario"
          );
          if (!encolada) {
            alert(
              "La venta se guardó, pero la comanda no se pudo enviar a imprimir. Reimprímela desde la lista de pedidos."
            );
          }
        } else {
          await imprimirComanda(ventaGuardada, configComanda);
        }
      }
    } catch (error: any) {
      alert(error?.message || "Ocurrió un error al procesar la venta.");
    } finally {
      setProcesandoVenta(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col pb-24 md:pb-10">
      {/* Top Header minimalista */}
      <header className="sticky top-0 z-20 bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-800/80 px-4 py-4 md:px-8">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
              Para Llevar &amp; Domicilio
            </h1>
            <p className="text-xs text-zinc-500 mt-0.5">
              Pedidos rápidos de mostrador con envío directo a cocina
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {puedeCobrar && (
              <button
                onClick={() => setModalConfigComanda(true)}
                className="h-9 inline-flex items-center gap-2 px-3 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap"
                title="Configurar impresora y comandas"
              >
                <Printer className="w-3.5 h-3.5 text-zinc-400" />
                <span>Comandas</span>
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    configComanda.activada ? "bg-emerald-400" : "bg-zinc-600"
                  }`}
                />
              </button>
            )}
            {puedeEditarMenu && (
              <Link
                href="/productos"
                className="h-9 inline-flex items-center gap-2 px-3 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap"
                title="Administrar productos y acompañantes"
              >
                <PackagePlus className="w-3.5 h-3.5 text-zinc-400" />
                <span>Catálogo</span>
              </Link>
            )}
            {puedeVerVentas && (
              <Link
                href="/ventas"
                className="h-9 inline-flex items-center gap-2 px-3 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap"
                title="Ver registro de ventas y reportes"
              >
                <Receipt className="w-3.5 h-3.5 text-zinc-400" />
                <span>Historial</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      {puedeCobrar && (
        <div className="max-w-6xl w-full mx-auto px-4 pt-5 md:px-8">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-zinc-900/70 border border-zinc-800/90">
            <button
              type="button"
              onClick={() => setVistaParaLlevar("tomar")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                vistaParaLlevar === "tomar"
                  ? "bg-zinc-100 text-zinc-950"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Tomar Pedido
            </button>
            <button
              type="button"
              onClick={() => setVistaParaLlevar("pedidos")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-2 ${
                vistaParaLlevar === "pedidos"
                  ? "bg-zinc-100 text-zinc-950"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <span>Pedidos Registrados</span>
              {pendientesParaLlevar > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-zinc-950">
                  {pendientesParaLlevar}
                </span>
              )}
            </button>
          </div>
        </div>
      )}

      {vistaParaLlevar === "pedidos" && puedeCobrar ? (
        <div className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 md:px-8">
          <PedidosParaLlevarPanel onEditar={editarPedido} onPendientesChange={setPendientesParaLlevar} />
        </div>
      ) : (
      /* Main Layout: Lista de Productos a la izquierda, Panel Ticket a la derecha (Sin cards) */
      <div className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 pb-36 md:pb-24 md:px-8 lg:pb-6 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* PANEL IZQUIERDO: CATÁLOGO DE PRODUCTOS (7 cols) */}
        <section className="lg:col-span-7 min-w-0 flex flex-col gap-4">
          {/* Categoría y búsqueda */}
          <div className="flex flex-col sm:flex-row gap-2">
          {categorias.length > 0 && (
            <SelectorCategoria
              categorias={categorias}
              valor={categoriaActiva}
              onChange={setCategoriaActiva}
            />
          )}

          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500" />
            <input
              type="text"
              placeholder="Buscar producto por nombre..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="w-full h-9 bg-zinc-900/50 border border-zinc-800/90 rounded-lg pl-9 pr-9 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-zinc-600 focus:bg-zinc-900 transition-colors"
            />
            {busqueda && (
              <button
                onClick={() => setBusqueda("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          </div>

          {/* Tarjetas Cuadradas de Productos */}
          {cargando ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-500">
              <Loader2 className="w-6 h-6 animate-spin text-zinc-400" />
              <p className="text-xs">Cargando catálogo...</p>
            </div>
          ) : productosFiltrados.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <h3 className="text-sm font-medium text-zinc-300">
                {productos.length === 0 ? "No hay productos registrados" : "No hay coincidencias"}
              </h3>
              <p className="text-xs text-zinc-500">
                {productos.length === 0
                  ? "Agrega productos en el catálogo para comenzar a vender."
                  : `No encontramos productos con el término "${busqueda}".`}
              </p>
              {productos.length === 0 && (
                <div className="pt-2">
                  <Link
                    href="/productos"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-zinc-100 hover:bg-white text-zinc-950 rounded-lg transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Crear primer producto</span>
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 sm:gap-3">
              {paginacion.visibles.map((prod) => {
                const agotado = prod.disponible === false;
                const tieneAcomp =
                  Array.isArray(prod.gruposAcompanantes) && prod.gruposAcompanantes.length > 0;
                const cantEnCarrito = carrito
                  .filter((item) => item.producto._id === prod._id)
                  .reduce((sum, it) => sum + it.cantidad, 0);

                return (
                  <button
                    key={prod._id}
                    type="button"
                    disabled={agotado}
                    onClick={() => clickProducto(prod)}
                    className={`group relative min-h-[82px] sm:aspect-square w-full overflow-hidden text-left p-2.5 sm:p-3.5 rounded-none border transition-colors flex flex-col justify-between ${
                      agotado
                        ? "bg-zinc-950/60 border-zinc-900 opacity-50 cursor-not-allowed"
                        : cantEnCarrito > 0
                        ? "bg-zinc-900 border-zinc-500"
                        : "bg-zinc-900/40 hover:bg-zinc-900 border-zinc-800/90 hover:border-zinc-600"
                    }`}
                  >
                    {cantEnCarrito > 0 && (
                      <span className="absolute top-0 right-0 bg-zinc-100 text-zinc-950 text-[10px] sm:text-[11px] font-semibold tabular-nums px-1.5 sm:px-2 py-0.5">
                        {cantEnCarrito}
                      </span>
                    )}

                    <div className="pr-4 min-w-0">
                      <h4 className="text-xs sm:text-sm font-medium text-zinc-100 group-hover:text-white line-clamp-2 leading-snug break-words">
                        {prod.nombre}
                      </h4>
                      {tieneAcomp && (
                        <span className="text-[10px] sm:text-[11px] text-zinc-500 block mt-0.5 sm:mt-1 truncate">
                          Con opciones
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 w-full">
                      <span className="text-sm font-semibold tabular-nums text-emerald-400 truncate">
                        {formatearMoneda(prod.precio)}
                      </span>
                      <Plus className="w-3.5 h-3.5 shrink-0 text-zinc-500 group-hover:text-zinc-100 transition-colors" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          {!cargando && <Paginacion {...paginacion} />}
        </section>

        {/* PANEL DERECHO: TICKET DE VENTA (5 cols en desktop, desplegable hacia arriba en móvil y tablet) */}
        <section
          className={`fixed bottom-[64px] md:bottom-0 left-0 md:left-[var(--sidebar-offset,16rem)] right-0 z-40 bg-[#0d0d0d] border-t border-zinc-700/80 rounded-t-2xl shadow-2xl flex flex-col ${
            ordenMovilAbierta ? "max-h-[calc(100dvh-64px)] md:max-h-[100dvh]" : ""
          } lg:static lg:left-auto lg:bottom-auto lg:max-h-none lg:bg-transparent lg:border-0 lg:border-l lg:border-zinc-800/80 lg:pl-6 lg:rounded-none lg:shadow-none lg:z-auto lg:col-span-5 min-w-0 lg:sticky lg:top-24`}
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
                  {editando
                    ? `Modificando ${editando.codigo}`
                    : tipoServicio === "domicilio"
                      ? "Domicilio"
                      : "Para Llevar"}
                </span>
                {cantidadTotalItems > 0 && (
                  <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 text-[11px] font-semibold">
                    {cantidadTotalItems} ítem(s)
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 truncate mt-0.5">
                Total{" "}
                <span className="text-emerald-400 font-semibold">
                  {formatearMoneda(totalVenta)}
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
            } lg:block lg:p-0 lg:max-h-none lg:overflow-visible lg:border-0 divide-y divide-zinc-800/80`}
          >
          {/* Encabezado Ticket */}
          <div className="flex items-center justify-between pb-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                {editando ? `Modificando ${editando.codigo}` : "Ticket de Venta"}
              </h2>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                {cantidadTotalItems === 0
                  ? "Agrega productos desde la lista"
                  : `${cantidadTotalItems} artículo(s) en la orden`}
              </p>
            </div>
            {(carrito.length > 0 || editando) && (
              <button
                type="button"
                onClick={vaciarCarrito}
                className="text-xs text-zinc-400 hover:text-red-400 transition-colors"
              >
                {editando ? "Cancelar edición" : "Vaciar"}
              </button>
            )}
          </div>

          {/* Listado de Productos Agregados */}
          <div className="py-3 max-h-[300px] overflow-y-auto space-y-2">
            {carrito.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-xs text-zinc-400">No hay productos seleccionados.</p>
                <p className="text-[11px] text-zinc-600 mt-0.5">
                  Haz clic en un producto para añadirlo al ticket.
                </p>
              </div>
            ) : (
              carrito.map((item) => (
                <div
                  key={item.itemKey}
                  className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 border-l-2 border-l-indigo-400/70 px-3 py-2.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-semibold text-white truncate">
                        {item.producto.nombre}
                      </p>
                      <p className="text-[11px] text-zinc-400 tabular-nums">
                        {formatearMoneda(item.producto.precio)} c/u
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {/* Controles de Cantidad */}
                      <div className="inline-flex items-center border border-zinc-800 rounded-md">
                        <button
                          type="button"
                          onClick={() => cambiarCantidad(item.itemKey, -1)}
                          className="w-6 h-6 flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition-colors"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-6 text-center text-xs font-medium tabular-nums text-zinc-200">
                          {item.cantidad}
                        </span>
                        <button
                          type="button"
                          onClick={() => cambiarCantidad(item.itemKey, 1)}
                          className="w-6 h-6 flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      {/* Subtotal */}
                      <span className="text-xs font-semibold tabular-nums text-zinc-100 min-w-[60px] text-right">
                        {formatearMoneda(item.producto.precio * item.cantidad)}
                      </span>

                      <button
                        type="button"
                        onClick={() => quitarDelCarrito(item.itemKey)}
                        className="text-zinc-600 hover:text-red-400 p-0.5 transition-colors"
                        title="Eliminar ítem"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Resumen inline de acompañantes */}
                  {Array.isArray(item.acompanantes) && item.acompanantes.length > 0 ? (
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      {item.acompanantes.map((a) => `${a.grupo}: ${a.opcion}`).join(" · ")}
                    </p>
                  ) : (
                    Array.isArray(item.producto.gruposAcompanantes) &&
                    item.producto.gruposAcompanantes.length > 0 && (
                      <p className="text-[11px] text-zinc-600">Sin acompañantes</p>
                    )
                  )}

                  <input
                    type="text"
                    value={item.notas || ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCarrito((prev) =>
                        prev.map((x) =>
                          x.itemKey === item.itemKey ? { ...x, notas: val } : x
                        )
                      );
                    }}
                    placeholder="Nota para este producto (ej: sin salsa)..."
                    className="w-full h-7 bg-zinc-950/70 border border-zinc-800 rounded px-2 text-[11px] text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-600"
                  />
                </div>
              ))
            )}
          </div>

          {/* Datos de Cliente, Método de Pago y Notas */}
          <div className="py-4 space-y-3.5">
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { id: "llevar", label: "Para Llevar" },
                { id: "domicilio", label: "Domicilio" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTipoServicio(t.id as "llevar" | "domicilio")}
                  className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors ${
                    tipoServicio === t.id
                      ? "bg-indigo-600 border-indigo-500 text-white"
                      : "bg-zinc-950/80 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tipoServicio === "domicilio" && (
              <div>
                <label
                  htmlFor="valor-domicilio"
                  className="text-[11px] font-medium text-zinc-400 block mb-1"
                >
                  Valor del domicilio
                </label>
                <input
                  id="valor-domicilio"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  value={valorDomicilioInput || ""}
                  onChange={(e) =>
                    setValorDomicilioInput(Math.max(0, Math.round(Number(e.target.value)) || 0))
                  }
                  className="w-full h-9 bg-zinc-950/80 border border-zinc-800/90 rounded-lg px-3 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-600 focus:bg-zinc-950 transition-colors"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-medium text-zinc-400 block mb-1">
                  Cliente
                </label>
                <input
                  type="text"
                  placeholder="Consumidor Final"
                  value={cliente}
                  onChange={(e) => setCliente(e.target.value)}
                  className="w-full h-9 bg-zinc-950/80 border border-zinc-800/90 rounded-lg px-3 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-600 focus:bg-zinc-950 transition-colors"
                />
              </div>

              <div>
                <label className="text-[11px] font-medium text-zinc-400 block mb-1">
                  Notas
                </label>
                <input
                  type="text"
                  placeholder="Opcional..."
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  className="w-full h-9 bg-zinc-950/80 border border-zinc-800/90 rounded-lg px-3 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-600 focus:bg-zinc-950 transition-colors"
                />
              </div>
            </div>

            {!editando && (
            <div className="space-y-2">
              <label className="text-[11px] font-medium text-zinc-400 block">
                Método de Pago
              </label>
              <div className={`grid gap-1.5 ${puedeCobrar ? "grid-cols-3" : "grid-cols-2"}`}>
                {[
                  { id: "efectivo", label: "Efectivo" },
                  { id: "transferencia", label: puedeCobrar ? "Transfer." : "Transferencia" },
                  ...(puedeCobrar ? [{ id: "mixto", label: "Mixto" }] : []),
                ].map((m) => {
                  const isSelected = metodoPago === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMetodoPago(m.id as MetodoPago)}
                      className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors text-left truncate ${
                        isSelected
                          ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                          : "bg-zinc-950/80 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
              {metodoPago === "mixto" && (
                <PagoMixtoInputs
                  total={totalVenta}
                  efectivo={efectivoMixto}
                  onEfectivoChange={setEfectivoMixto}
                />
              )}
            </div>
            )}
          </div>

          {/* Totales y Botón de Venta */}
          <div className="pt-4 space-y-3">
            {puedeCobrar && !editando && (
              <div className="space-y-2.5">
                {descuentosHoy.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] text-zinc-400">Descuentos vigentes hoy</p>
                    <div className="flex flex-wrap gap-1.5">
                      {descuentosHoy.map((d) => {
                        const montoCalc = calcularMontoDescuento(subtotalVenta, d);
                        const activo = descuento === montoCalc && montoCalc > 0;
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => setDescuento(activo ? 0 : montoCalc)}
                            className={`px-2 py-1 rounded-lg text-[11px] border transition-colors ${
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

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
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
                          const pct =
                            subtotalVenta > 0 ? Math.round((descuento / subtotalVenta) * 100) : 0;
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
                      onChange={(e) => setDescuento(Math.max(0, Number(e.target.value) || 0))}
                      placeholder="0"
                      className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100"
                    />
                  ) : (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={descuentoPctInput === 0 ? "" : descuentoPctInput}
                        onChange={(e) => {
                          const pct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                          setDescuentoPctInput(pct);
                          setDescuento(Math.round((subtotalVenta * pct) / 100));
                        }}
                        placeholder="0"
                        className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100"
                      />
                      <span className="text-[11px] text-amber-400 shrink-0 tabular-nums">
                        -{formatearMoneda(descuento)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {valorDomicilio > 0 && (
              <div className="flex items-baseline justify-between text-xs text-zinc-400">
                <span>Domicilio</span>
                <span className="tabular-nums text-zinc-200">
                  {formatearMoneda(valorDomicilio)}
                </span>
              </div>
            )}
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-zinc-400">
                {editando ? "Nuevo total" : "Total a Pagar"}
              </span>
              <span className="text-2xl font-semibold tabular-nums text-emerald-400">
                {formatearMoneda(totalVenta)}
              </span>
            </div>

            <button
              type="button"
              disabled={carrito.length === 0 || procesandoVenta}
              onClick={editando ? guardarEdicion : registrarVenta}
              className={`w-full h-10 px-4 rounded-lg font-medium text-xs flex items-center justify-center gap-2 transition-colors ${
                carrito.length === 0 || procesandoVenta
                  ? "bg-zinc-900 text-zinc-600 cursor-not-allowed border border-zinc-800"
                  : "bg-zinc-100 hover:bg-white text-zinc-950"
              }`}
            >
              {procesandoVenta ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Procesando...</span>
                </>
              ) : (
                <span>
                  {editando
                    ? "Guardar cambios"
                    : puedeCobrar
                      ? "Cobrar e Imprimir Comanda"
                      : "Imprimir Comanda"}
                </span>
              )}
            </button>
          </div>
          </div>
        </section>
      </div>
      )}

      {/* MODAL DE PERSONALIZACIÓN DE ACOMPAÑANTES */}
      {personalizando && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setPersonalizando(null);
            }
          }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-start sm:items-center justify-center p-0 sm:p-4 overflow-hidden"
        >
          <div className="bg-zinc-900 border border-zinc-800 sm:rounded-xl w-full max-w-lg h-full sm:h-auto sm:max-h-[85vh] flex flex-col shadow-2xl overflow-hidden my-0 sm:my-auto">
            {/* Header Fijo */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800 bg-zinc-900 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-semibold text-zinc-100 truncate">
                  Personalizar {personalizando.producto.nombre}
                </h3>
                <p className="text-xs text-zinc-400 truncate mt-0.5">
                  Los acompañantes son opcionales
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPersonalizando(null)}
                className="text-zinc-500 hover:text-zinc-200 p-1 shrink-0 ml-2"
                title="Cerrar ventana (Esc)"
                aria-label="Cerrar ventana"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Cuerpo con Scroll Interno */}
            <div className="p-5 overflow-y-auto flex-1 min-h-0 space-y-5">
              {/* Selector de modo */}
              <div className="flex items-center justify-between pb-4 border-b border-zinc-800/80 gap-3">
                <div>
                  <span className="text-xs font-medium text-zinc-200 block">
                    Acompañantes
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    {personalizando.incluirAcompanantes
                      ? "Personaliza los sabores o deja en Ninguno"
                      : "Se agregará únicamente el producto base"}
                  </span>
                </div>
                <div className="inline-flex bg-zinc-950 p-1 rounded-lg border border-zinc-800 text-xs shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setPersonalizando((prev) =>
                        prev ? { ...prev, incluirAcompanantes: true } : null
                      )
                    }
                    className={`px-3 py-1 rounded-md font-medium transition-colors ${
                      personalizando.incluirAcompanantes
                        ? "bg-zinc-100 text-zinc-950"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Con opciones
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPersonalizando((prev) =>
                        prev ? { ...prev, incluirAcompanantes: false } : null
                      )
                    }
                    className={`px-3 py-1 rounded-md font-medium transition-colors ${
                      !personalizando.incluirAcompanantes
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Sin acompañantes
                  </button>
                </div>
              </div>

              {/* Grupos de opciones a seleccionar */}
              {personalizando.incluirAcompanantes ? (
                <div className="space-y-5">
                  {personalizando.grupos.map((g) => {
                    const valorActual = personalizando.seleccion[g.nombre] || "";
                    const tieneSeleccion = Boolean(valorActual);

                    return (
                      <div key={g._id} className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
                            {g.nombre}
                          </label>
                          <span
                            className={`text-xs ${
                              tieneSeleccion ? "text-zinc-100 font-medium" : "text-zinc-500"
                            }`}
                          >
                            {tieneSeleccion ? valorActual : "Ninguno"}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setPersonalizando((prev) => {
                                if (!prev) return null;
                                const nuevaSel = { ...prev.seleccion };
                                delete nuevaSel[g.nombre];
                                return { ...prev, seleccion: nuevaSel };
                              })
                            }
                            className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors flex items-center justify-between gap-1.5 ${
                              !tieneSeleccion
                                ? "bg-zinc-800 border-zinc-600 text-zinc-100"
                                : "bg-zinc-950/60 border-zinc-800 text-zinc-500 hover:text-zinc-300"
                            }`}
                          >
                            <span className="truncate">Ninguno</span>
                            {!tieneSeleccion && (
                              <Check className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                            )}
                          </button>

                          {g.opciones.map((opc, idx) => {
                            const esSeleccionado = valorActual === opc;
                            return (
                              <button
                                key={idx}
                                type="button"
                                onClick={() =>
                                  setPersonalizando((prev) => {
                                    if (!prev) return null;
                                    const nuevaSel = { ...prev.seleccion };
                                    if (nuevaSel[g.nombre] === opc) {
                                      delete nuevaSel[g.nombre];
                                    } else {
                                      nuevaSel[g.nombre] = opc;
                                    }
                                    return { ...prev, seleccion: nuevaSel };
                                  })
                                }
                                className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors flex items-center justify-between gap-1.5 ${
                                  esSeleccionado
                                    ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                                    : "bg-zinc-950/60 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                                }`}
                              >
                                <span className="truncate">{opc}</span>
                                {esSeleccionado && (
                                  <Check className="w-3.5 h-3.5 text-zinc-950 shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-6 text-center space-y-1">
                  <p className="text-xs font-medium text-zinc-200">Venta sin acompañantes</p>
                  <p className="text-[11px] text-zinc-500">
                    Este producto se agregará al ticket con su precio base.
                  </p>
                </div>
              )}
            </div>

            {/* Footer Fijo */}
            <div className="px-5 py-4 border-t border-zinc-800 bg-zinc-900 shrink-0 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="text-xs text-zinc-400">Cantidad</span>
                  <div className="inline-flex items-center border border-zinc-800 rounded-lg">
                    <button
                      type="button"
                      onClick={() =>
                        setPersonalizando((prev) =>
                          prev ? { ...prev, cantidad: Math.max(1, prev.cantidad - 1) } : null
                        )
                      }
                      className="w-7 h-7 flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
                      title="Disminuir"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-7 text-center text-xs font-medium tabular-nums text-zinc-100">
                      {personalizando.cantidad}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPersonalizando((prev) =>
                          prev ? { ...prev, cantidad: prev.cantidad + 1 } : null
                        )
                      }
                      className="w-7 h-7 flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
                      title="Aumentar"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="text-right">
                  <span className="text-[10px] text-zinc-500 uppercase tracking-wider block">
                    Subtotal
                  </span>
                  <span className="text-lg font-semibold tabular-nums text-emerald-400">
                    {formatearMoneda(personalizando.producto.precio * personalizando.cantidad)}
                  </span>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2">
                {personalizando.incluirAcompanantes ? (
                  <button
                    type="button"
                    onClick={agregarSinAcompanantes}
                    className="py-2 px-3 border border-zinc-800 hover:bg-zinc-800 text-zinc-300 text-xs font-medium rounded-lg transition-colors text-center"
                  >
                    Omitir acompañantes
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPersonalizando(null)}
                    className="flex-1 sm:flex-none py-2 px-4 border border-zinc-800 hover:bg-zinc-800 text-zinc-300 text-xs font-medium rounded-lg transition-colors text-center"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={confirmarPersonalizacion}
                    className="flex-1 sm:flex-none py-2 px-4 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium rounded-lg flex items-center justify-center gap-1.5 transition-colors text-center"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>
                      {personalizando.incluirAcompanantes
                        ? "Agregar al Ticket"
                        : "Agregar sin acompañantes"}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE VENTA EXITOSA */}
      {ventaRealizada && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl max-w-md w-full p-6 shadow-2xl space-y-5">
            <div className="pb-3 border-b border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-100">Venta Registrada</h3>
              <p className="text-xs text-zinc-400 mt-0.5">Comprobante generado exitosamente</p>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between text-zinc-400">
                <span>Código</span>
                <span className="font-mono font-semibold text-zinc-100">
                  {ventaRealizada.codigo}
                </span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Fecha</span>
                <span className="text-zinc-200">{formatearFechaHora(ventaRealizada.fechaHora)}</span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Cliente</span>
                <span className="text-zinc-200">{ventaRealizada.cliente}</span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Método de pago</span>
                <span className="capitalize text-zinc-200">{ventaRealizada.metodoPago}</span>
              </div>
              {ventaRealizada.pagos?.map((p) => (
                <div key={p.metodoPago} className="flex justify-between text-zinc-400">
                  <span>{obtenerInfoMetodoPago(p.metodoPago).label}</span>
                  <span className="tabular-nums text-zinc-200">{formatearMoneda(p.monto)}</span>
                </div>
              ))}

              <div className="pt-2.5 border-t border-zinc-800/80 space-y-1.5 max-h-36 overflow-y-auto">
                {ventaRealizada.items?.map((it, idx) => (
                  <div key={idx} className="text-[11px] text-zinc-300">
                    <div className="flex justify-between">
                      <span className="font-medium">
                        {it.cantidad}x {it.nombre}
                      </span>
                      <span className="font-semibold tabular-nums text-zinc-200">
                        {formatearMoneda(it.subtotal)}
                      </span>
                    </div>
                    {it.acompanantes && it.acompanantes.length > 0 && (
                      <p className="text-[10px] text-zinc-500 pl-2">
                        {it.acompanantes.map((a) => `${a.grupo}: ${a.opcion}`).join(" · ")}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {ventaRealizada.valorDomicilio ? (
                <div className="flex justify-between text-zinc-400">
                  <span>Domicilio</span>
                  <span className="tabular-nums text-zinc-200">
                    {formatearMoneda(ventaRealizada.valorDomicilio)}
                  </span>
                </div>
              ) : null}

              <div className="pt-2.5 border-t border-zinc-800 flex justify-between items-center text-sm">
                <span className="font-medium text-zinc-300">Total cobrado</span>
                <span className="font-semibold tabular-nums text-emerald-400 text-base">
                  {formatearMoneda(ventaRealizada.total)}
                </span>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    imprimirComanda(ventaRealizada, {
                      ...configComanda,
                      tituloComanda: "FACTURA DE VENTA",
                      incluirPrecios: true,
                    })
                  }
                  className="py-2 px-3 border border-zinc-800 hover:bg-zinc-800 text-zinc-200 rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  <Receipt className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Imprimir Factura</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    imprimirComanda(ventaRealizada, {
                      ...configComanda,
                      tituloComanda: configComanda.tituloComanda || "COMANDA DE COCINA",
                      incluirPrecios: false,
                    })
                  }
                  className="py-2 px-3 border border-zinc-800 hover:bg-zinc-800 text-zinc-200 rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5 text-amber-400" />
                  <span>Comanda Cocina</span>
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setVentaRealizada(null)}
                  className="flex-1 py-2 px-4 bg-zinc-100 hover:bg-white text-zinc-950 rounded-lg text-xs font-medium transition-colors"
                >
                  Nueva Venta
                </button>
                {puedeVerVentas && (
                  <Link
                    href="/ventas"
                    className="flex-1 py-2 px-4 border border-zinc-800 hover:bg-zinc-800 text-zinc-200 text-center rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                  >
                    <span>Ver Registro</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CONFIGURACIÓN DE COMANDAS */}
      <ModalConfiguracionComanda
        abierto={modalConfigComanda}
        onCerrar={() => setModalConfigComanda(false)}
        onGuardado={(cfg) => setConfigComanda(cfg)}
      />
    </div>
  );
}
