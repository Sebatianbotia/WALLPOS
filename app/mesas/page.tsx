"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  UtensilsCrossed,
  Clock,
  Plus,
  Settings2,
  Trash2,
  Loader2,
  X,
  ChefHat,
  Receipt,
  RefreshCw,
  Move,
  Check,
  GripVertical,
  LayoutGrid,
  Map as MapIcon,
  Wallet,
  DoorOpen,
  Coffee,
  Bath,
  Square,
  Shapes,
} from "lucide-react";
import { ElementoPlano, Mesa, OrdenMesa, TipoElementoPlano, ZonaMesa } from "@/types";
import { formatearMoneda } from "@/lib/formatters";
import { useAuth } from "@/components/AuthProvider";
import { hasPermission } from "@/lib/roles";

const GRID_STEP = 20;
const CARD_W = 176;
const CARD_H = 104;
const CANVAS_MIN_W = 960;
const CANVAS_MIN_H = 580;

const ELEMENTO_CONFIG: Record<
  TipoElementoPlano,
  {
    label: string;
    icon: typeof Wallet;
    cls: string;
    ancho: number;
    alto: number;
  }
> = {
  caja: {
    label: "Caja",
    icon: Wallet,
    cls: "bg-emerald-950/30 border-emerald-500/40 text-emerald-300",
    ancho: 140,
    alto: 68,
  },
  entrada: {
    label: "Entrada",
    icon: DoorOpen,
    cls: "bg-sky-950/30 border-sky-500/40 text-sky-300",
    ancho: 120,
    alto: 52,
  },
  cocina: {
    label: "Cocina",
    icon: ChefHat,
    cls: "bg-amber-950/30 border-amber-500/40 text-amber-300",
    ancho: 200,
    alto: 92,
  },
  barra: {
    label: "Barra",
    icon: Coffee,
    cls: "bg-purple-950/30 border-purple-500/40 text-purple-300",
    ancho: 220,
    alto: 68,
  },
  banos: {
    label: "Baños",
    icon: Bath,
    cls: "bg-zinc-900/80 border-zinc-600/50 text-zinc-300",
    ancho: 120,
    alto: 68,
  },
  muro: {
    label: "Muro / Separador",
    icon: Square,
    cls: "bg-zinc-800/80 border-zinc-600 text-zinc-400",
    ancho: 200,
    alto: 28,
  },
};

function snap(val: number): number {
  return Math.max(0, Math.round(val / GRID_STEP) * GRID_STEP);
}

function tiempoTranscurrido(iso?: string | null): string {
  if (!iso) return "";
  const diffMin = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (diffMin < 60) return `${diffMin}m`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return `${h}h ${m}m`;
}

export default function MapaMesasPage() {
  const router = useRouter();
  const { user, moduloCocinaActivo } = useAuth();
  const puedeConfigurar = hasPermission(user?.rol, "gestionar_mesas_config");

  const [zonas, setZonas] = useState<ZonaMesa[]>([]);
  const [mesas, setMesas] = useState<Mesa[]>([]);
  const [elementosPlano, setElementosPlano] = useState<ElementoPlano[]>([]);
  const [ordenesActivas, setOrdenesActivas] = useState<OrdenMesa[]>([]);
  const [zonaActiva, setZonaActiva] = useState<string>("");
  const [cargando, setCargando] = useState(true);

  // Vista y Modo Diseño (arrastrar mesas y elementos)
  const [vistaPlano, setVistaPlano] = useState(true);
  const [modoDiseno, setModoDiseno] = useState(false);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const justDraggedRef = useRef(false);
  const dragRef = useRef<{
    kind: "mesa" | "elemento";
    id: string;
    w: number;
    h: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    currentX: number;
    currentY: number;
    moved: boolean;
  } | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const [mesaConfirmarAbrir, setMesaConfirmarAbrir] = useState<Mesa | null>(null);
  const [abriendoMesaId, setAbriendoMesaId] = useState<string | null>(null);

  // Modal rápida Crear Mesa
  const [modalNuevaMesa, setModalNuevaMesa] = useState(false);
  const [nuevaMesaNombre, setNuevaMesaNombre] = useState("");
  const [nuevaMesaZonaId, setNuevaMesaZonaId] = useState("");
  const [guardandoConfig, setGuardandoConfig] = useState(false);

  // Modal agregar Elemento del Restaurante (Caja, Entrada, Cocina...)
  const [modalElemento, setModalElemento] = useState(false);
  const [elementoTipo, setElementoTipo] = useState<TipoElementoPlano>("caja");
  const [elementoEtiqueta, setElementoEtiqueta] = useState("Caja");
  const [elementoZonaId, setElementoZonaId] = useState("");

  // Modal Zonas y Mesas
  const [modalZonas, setModalZonas] = useState(false);
  const [nuevaZonaNombre, setNuevaZonaNombre] = useState("");

  const cargarMapa = useCallback(async (silencioso = false) => {
    if (!silencioso) setCargando(true);
    try {
      const res = await fetch("/api/mesas", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setZonas(data.zonas || []);
        setMesas(data.mesas || []);
        setElementosPlano(data.elementosPlano || []);
        setOrdenesActivas(data.ordenesActivas || []);
        if (data.zonas?.length > 0) {
          setZonaActiva((prev) => prev || data.zonas[0]._id);
          setNuevaMesaZonaId((prev) => prev || data.zonas[0]._id);
          setElementoZonaId((prev) => prev || data.zonas[0]._id);
        }
      }
    } catch (err) {
      console.error("Error al cargar mapa de mesas:", err);
    } finally {
      if (!silencioso) setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargarMapa();
    const interval = setInterval(() => {
      if (!dragRef.current) cargarMapa(true);
    }, 8000);
    const onRemoteUpdate = () => {
      if (!dragRef.current) cargarMapa(true);
    };
    window.addEventListener("pos-data-updated", onRemoteUpdate);
    return () => {
      clearInterval(interval);
      window.removeEventListener("pos-data-updated", onRemoteUpdate);
    };
  }, [cargarMapa]);

  const ordenPorMesa = useMemo(() => {
    const map = new Map<string, OrdenMesa>();
    for (const o of ordenesActivas) {
      if (o.mesaId) map.set(o.mesaId, o);
    }
    return map;
  }, [ordenesActivas]);

  const mesasFiltradas = useMemo(() => {
    if (zonaActiva === "todas") return mesas;
    return mesas.filter((m) => m.zonaId === zonaActiva);
  }, [mesas, zonaActiva]);

  const elementosFiltrados = useMemo(() => {
    if (zonaActiva === "todas") return elementosPlano;
    return elementosPlano.filter((el) => el.zonaId === zonaActiva);
  }, [elementosPlano, zonaActiva]);

  const guardarPosicionMesa = useCallback(async (mesaId: string, posX: number, posY: number) => {
    try {
      await fetch(`/api/mesas/${mesaId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ posX, posY }),
      });
    } catch (err) {
      console.error("Error guardando posición de mesa:", err);
    }
  }, []);

  const guardarPosicionElemento = useCallback(async (id: string, posX: number, posY: number) => {
    try {
      await fetch("/api/mesas/elementos", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, posX, posY }),
      });
    } catch (err) {
      console.error("Error guardando posición de elemento:", err);
    }
  }, []);

  const guardarTamanoMesa = useCallback(async (mesaId: string, ancho: number, alto: number) => {
    try {
      await fetch(`/api/mesas/${mesaId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ancho, alto }),
      });
    } catch (err) {
      console.error("Error guardando tamaño de mesa:", err);
    }
  }, []);

  const guardarTamanoElemento = useCallback(async (id: string, ancho: number, alto: number) => {
    try {
      await fetch("/api/mesas/elementos", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ancho, alto }),
      });
    } catch (err) {
      console.error("Error guardando tamaño de elemento:", err);
    }
  }, []);

  function iniciarRedimension(
    e: React.PointerEvent,
    kind: "mesa" | "elemento",
    id: string,
    origW: number,
    origH: number,
    minW: number,
    minH: number
  ) {
    if (!puedeConfigurar) return;
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startY = e.clientY;
    let curW = origW;
    let curH = origH;
    let resized = false;
    setDraggingId(id);

    const handleMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) resized = true;

      curW = Math.max(minW, Math.min(600, snap(origW + dx)));
      curH = Math.max(minH, Math.min(500, snap(origH + dy)));

      if (kind === "mesa") {
        setMesas((prev) =>
          prev.map((m) => (m._id === id ? { ...m, ancho: curW, alto: curH } : m))
        );
      } else {
        setElementosPlano((prev) =>
          prev.map((el) => (el._id === id ? { ...el, ancho: curW, alto: curH } : el))
        );
      }
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      setDraggingId(null);

      if (resized) {
        justDraggedRef.current = true;
        setTimeout(() => {
          justDraggedRef.current = false;
        }, 80);

        if (kind === "mesa") {
          guardarTamanoMesa(id, curW, curH);
        } else {
          guardarTamanoElemento(id, curW, curH);
        }
      }
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
  }

  function iniciarArrastre(
    e: React.PointerEvent,
    kind: "mesa" | "elemento",
    id: string,
    origX: number,
    origY: number,
    w: number,
    h: number
  ) {
    const desdeHandle = Boolean((e.target as HTMLElement).closest("[data-drag-handle]"));
    if (!modoDiseno && !(puedeConfigurar && desdeHandle)) return;
    if ((e.target as HTMLElement).closest("[data-no-drag]")) return;

    e.preventDefault();
    e.stopPropagation();

    dragRef.current = {
      kind,
      id,
      w,
      h,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX,
      origY,
      currentX: origX,
      currentY: origY,
      moved: false,
    };
    setDraggingId(id);

    const handleMove = (ev: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;

      const dx = ev.clientX - drag.startClientX;
      const dy = ev.clientY - drag.startClientY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        drag.moved = true;
      }

      const canvasRect = canvasRef.current?.getBoundingClientRect();
      const maxX = Math.max(CANVAS_MIN_W - drag.w, (canvasRect?.width || CANVAS_MIN_W) - drag.w - 12);
      const maxY = Math.max(CANVAS_MIN_H - drag.h, (canvasRect?.height || CANVAS_MIN_H) - drag.h - 12);

      const nextX = Math.min(maxX, snap(drag.origX + dx));
      const nextY = Math.min(maxY, snap(drag.origY + dy));
      drag.currentX = nextX;
      drag.currentY = nextY;

      if (drag.kind === "mesa") {
        setMesas((prev) =>
          prev.map((m) => (m._id === drag.id ? { ...m, posX: nextX, posY: nextY } : m))
        );
      } else {
        setElementosPlano((prev) =>
          prev.map((el) => (el._id === drag.id ? { ...el, posX: nextX, posY: nextY } : el))
        );
      }
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);

      const drag = dragRef.current;
      dragRef.current = null;
      setDraggingId(null);

      if (drag?.moved) {
        justDraggedRef.current = true;
        setTimeout(() => {
          justDraggedRef.current = false;
        }, 80);

        if (drag.kind === "mesa") {
          guardarPosicionMesa(drag.id, drag.currentX, drag.currentY);
        } else {
          guardarPosicionElemento(drag.id, drag.currentX, drag.currentY);
        }
      }
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
  }

  function clickMesa(mesa: Mesa) {
    if (modoDiseno || justDraggedRef.current) return;
    if (mesa.estado === "ocupada" || mesa.estado === "cuenta_pedida") {
      router.push(`/mesas/${mesa._id}`);
      return;
    }
    setMesaConfirmarAbrir(mesa);
  }

  async function confirmarAbrirMesa() {
    if (!mesaConfirmarAbrir || abriendoMesaId) return;
    const idMesa = mesaConfirmarAbrir._id;
    setAbriendoMesaId(idMesa);
    try {
      const res = await fetch(`/api/mesas/${idMesa}/abrir`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "No se pudo abrir la mesa");
      }
      setMesaConfirmarAbrir(null);
      router.push(`/mesas/${idMesa}`);
    } catch (err: any) {
      alert(err?.message || "Error al abrir la mesa");
      setAbriendoMesaId(null);
    }
  }

  async function crearZona(e: React.FormEvent) {
    e.preventDefault();
    if (!nuevaZonaNombre.trim() || guardandoConfig) return;
    setGuardandoConfig(true);
    try {
      const res = await fetch("/api/mesas/zonas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: nuevaZonaNombre.trim() }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Error al crear zona");
      }
      setNuevaZonaNombre("");
      await cargarMapa(true);
    } catch (err: any) {
      alert(err?.message || "Error al crear zona");
    } finally {
      setGuardandoConfig(false);
    }
  }

  async function eliminarZona(id: string) {
    if (!confirm("¿Eliminar esta zona?")) return;
    try {
      const res = await fetch(`/api/mesas/zonas?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "No se pudo eliminar");
      }
      await cargarMapa(true);
    } catch (err: any) {
      alert(err?.message || "Error al eliminar zona");
    }
  }

  async function crearMesa(e: React.FormEvent) {
    e.preventDefault();
    if (!nuevaMesaNombre.trim() || guardandoConfig) return;
    setGuardandoConfig(true);
    try {
      const zonaTarget =
        nuevaMesaZonaId || (zonaActiva !== "todas" ? zonaActiva : zonas[0]?._id) || "zona-salon";
      const res = await fetch("/api/mesas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: nuevaMesaNombre.trim(),
          zonaId: zonaTarget,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Error al crear mesa");
      }
      setNuevaMesaNombre("");
      setModalNuevaMesa(false);
      await cargarMapa(true);
    } catch (err: any) {
      alert(err?.message || "Error al crear mesa");
    } finally {
      setGuardandoConfig(false);
    }
  }

  async function eliminarMesa(id: string, nombre: string) {
    if (!confirm(`¿Eliminar la mesa "${nombre}"?`)) return;
    try {
      const res = await fetch(`/api/mesas/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "No se pudo eliminar");
      }
      await cargarMapa(true);
    } catch (err: any) {
      alert(err?.message || "Error al eliminar mesa");
    }
  }

  async function crearElemento(e: React.FormEvent) {
    e.preventDefault();
    if (guardandoConfig) return;
    setGuardandoConfig(true);
    try {
      const zonaTarget =
        elementoZonaId || (zonaActiva !== "todas" ? zonaActiva : zonas[0]?._id) || "zona-salon";
      const cfg = ELEMENTO_CONFIG[elementoTipo];
      const res = await fetch("/api/mesas/elementos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipo: elementoTipo,
          etiqueta: elementoEtiqueta.trim() || cfg.label,
          zonaId: zonaTarget,
          ancho: cfg.ancho,
          alto: cfg.alto,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Error al agregar elemento");
      }
      setModalElemento(false);
      setVistaPlano(true);
      await cargarMapa(true);
    } catch (err: any) {
      alert(err?.message || "Error al agregar elemento");
    } finally {
      setGuardandoConfig(false);
    }
  }

  async function rotarElemento(el: ElementoPlano) {
    const nuevoAncho = el.alto;
    const nuevoAlto = el.ancho;
    setElementosPlano((prev) =>
      prev.map((x) => (x._id === el._id ? { ...x, ancho: nuevoAncho, alto: nuevoAlto } : x))
    );
    await fetch("/api/mesas/elementos", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: el._id, ancho: nuevoAncho, alto: nuevoAlto }),
    });
  }

  async function eliminarElemento(id: string) {
    try {
      const res = await fetch(`/api/mesas/elementos?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setElementosPlano((prev) => prev.filter((e) => e._id !== id));
      }
    } catch (err) {
      console.error(err);
    }
  }

  async function autoOrdenarMesas() {
    const actualizadas = mesasFiltradas.map((m, idx) => ({
      id: m._id,
      posX: 20 + (idx % 4) * 200,
      posY: 20 + Math.floor(idx / 4) * 140,
    }));
    setMesas((prev) =>
      prev.map((m) => {
        const found = actualizadas.find((a) => a.id === m._id);
        return found ? { ...m, posX: found.posX, posY: found.posY } : m;
      })
    );
    await Promise.all(actualizadas.map((a) => guardarPosicionMesa(a.id, a.posX, a.posY)));
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 pb-24 md:pb-10">
      {/* Header limpio: solo Actualizar y Zonas y Mesas */}
      <header className="sticky top-0 z-20 bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-800/80 px-4 py-4 md:px-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
              Mapa de Mesas
            </h1>
            <p className="text-xs text-zinc-500 mt-0.5">
              {modoDiseno
                ? "Arrastra mesas, caja, entrada o cocina para diseñar la distribución de tu restaurante"
                : "Selecciona una mesa para abrir cuenta, tomar pedido o cobrar"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => cargarMapa()}
              className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5 text-zinc-400" />
              <span>Actualizar</span>
            </button>

            {puedeConfigurar && (
              <button
                type="button"
                onClick={() => setModalZonas(true)}
                className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors"
              >
                <Settings2 className="w-3.5 h-3.5 text-zinc-400" />
                <span>Zonas y Mesas</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-5 md:px-8 space-y-4">
        {/* Barra inferior: Zonas a la izquierda + Acciones de construcción (Nueva Mesa, Elementos, Acomodar, Plano/Lista) a la derecha */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {!vistaPlano && (
              <button
                type="button"
                onClick={() => setZonaActiva("todas")}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  zonaActiva === "todas"
                    ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                    : "bg-zinc-900/50 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Todas ({mesas.length})
              </button>
            )}
            {zonas.map((z) => {
              const count = mesas.filter((m) => m.zonaId === z._id).length;
              return (
                <button
                  key={z._id}
                  type="button"
                  onClick={() => setZonaActiva(z._id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                    zonaActiva === z._id
                      ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                      : "bg-zinc-900/50 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {z.nombre} ({count})
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {puedeConfigurar && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setNuevaMesaZonaId(
                      zonaActiva !== "todas" ? zonaActiva : zonas[0]?._id || ""
                    );
                    setModalNuevaMesa(true);
                  }}
                  className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-medium bg-zinc-100 hover:bg-white text-zinc-950 rounded-lg transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nueva Mesa</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setElementoZonaId(
                      zonaActiva !== "todas" ? zonaActiva : zonas[0]?._id || ""
                    );
                    setElementoTipo("caja");
                    setElementoEtiqueta("Caja");
                    setModalElemento(true);
                  }}
                  className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 rounded-lg transition-colors"
                >
                  <Shapes className="w-3.5 h-3.5 text-zinc-400" />
                  <span>+ Área / Objeto</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setVistaPlano(true);
                    setModoDiseno((prev) => !prev);
                  }}
                  className={`h-8 inline-flex items-center gap-1.5 px-3 text-xs font-medium rounded-lg border transition-colors ${
                    modoDiseno
                      ? "bg-emerald-500 hover:bg-emerald-400 border-emerald-400 text-zinc-950 font-semibold"
                      : "bg-indigo-600/20 hover:bg-indigo-600/30 border-indigo-500/40 text-indigo-300"
                  }`}
                >
                  {modoDiseno ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Listo</span>
                    </>
                  ) : (
                    <>
                      <Move className="w-3.5 h-3.5" />
                      <span>Acomodar Mesas</span>
                    </>
                  )}
                </button>

                {modoDiseno && (
                  <button
                    type="button"
                    onClick={autoOrdenarMesas}
                    className="h-8 px-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs text-zinc-300"
                  >
                    Auto-alinear
                  </button>
                )}
              </>
            )}

            <div className="inline-flex bg-zinc-900 p-0.5 rounded-lg border border-zinc-800 text-xs">
              <button
                type="button"
                onClick={() => {
                  setVistaPlano(true);
                  if (!zonaActiva || zonaActiva === "todas") {
                    setZonaActiva(zonas[0]?._id || "");
                  }
                }}
                className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 ${
                  vistaPlano ? "bg-zinc-100 text-zinc-950 font-medium" : "text-zinc-400"
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Plano</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setVistaPlano(false);
                  setModoDiseno(false);
                }}
                className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 ${
                  !vistaPlano ? "bg-zinc-100 text-zinc-950 font-medium" : "text-zinc-400"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Lista</span>
              </button>
            </div>
          </div>
        </div>

        {/* Banner Modo Diseño */}
        {modoDiseno && (
          <div className="border-l-2 border-indigo-500 pl-3 py-1 text-xs text-indigo-200 flex items-center gap-2">
            <Move className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            <span>
              <strong>Modo Diseño:</strong> Arrastra mesas o áreas (Caja, Entrada, Cocina, Barra, Baños, Muros) para construir tu plano. Todo se guarda automáticamente.
            </span>
          </div>
        )}

        {/* Contenido Principal */}
        {cargando ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-500">
            <Loader2 className="w-6 h-6 animate-spin text-zinc-400" />
            <p className="text-xs">Cargando plano del restaurante...</p>
          </div>
        ) : mesasFiltradas.length === 0 && elementosFiltrados.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            <UtensilsCrossed className="w-8 h-8 text-zinc-600 mx-auto" />
            <div>
              <p className="text-sm text-zinc-300 font-medium">El plano está vacío en esta zona</p>
              <p className="text-xs text-zinc-500 mt-1">
                Agrega mesas o áreas (Caja, Entrada, Cocina) para armar tu restaurante.
              </p>
            </div>
          </div>
        ) : vistaPlano ? (
          /* PLANO INTERACTIVO DEL RESTAURANTE (con scroll horizontal, sin líneas blancas) */
          <div className="w-full overflow-x-auto bg-[#0b0b0f]">
            <div
              ref={canvasRef}
              style={{
                minWidth: `${CANVAS_MIN_W}px`,
                height: `600px`,
                backgroundImage: modoDiseno
                  ? "radial-gradient(rgba(99,102,241,0.28) 1px, transparent 1px)"
                  : "radial-gradient(rgba(255,255,255,0.05) 1px, transparent 1px)",
                backgroundSize: `${GRID_STEP}px ${GRID_STEP}px`,
              }}
              className="relative w-full select-none overflow-hidden"
            >
              {/* ELEMENTOS ARQUITECTÓNICOS DEL RESTAURANTE (Caja, Entrada, Cocina, Barra, Baños, Muro) */}
              {elementosFiltrados.map((el) => {
                const cfg = ELEMENTO_CONFIG[el.tipo] || ELEMENTO_CONFIG.muro;
                const Icon = cfg.icon;
                const isDragging = draggingId === el._id;
                const esMuro = el.tipo === "muro";

                return (
                  <div
                    key={el._id}
                    onPointerDown={(e) =>
                      iniciarArrastre(e, "elemento", el._id, el.posX, el.posY, el.ancho, el.alto)
                    }
                    style={{
                      left: `${el.posX}px`,
                      top: `${el.posY}px`,
                      width: `${el.ancho}px`,
                      height: `${el.alto}px`,
                      touchAction: modoDiseno ? "none" : "auto",
                    }}
                    className={`group absolute rounded-lg border border-dashed flex items-center justify-between px-2.5 transition-shadow ${
                      cfg.cls
                    } ${
                      modoDiseno
                        ? isDragging
                          ? "cursor-grabbing z-30 ring-2 ring-indigo-400"
                          : "cursor-grab z-10 hover:ring-1 hover:ring-indigo-400/60"
                        : "z-0"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {puedeConfigurar && (
                        <span
                          data-drag-handle
                          style={{ touchAction: "none" }}
                          title="Arrastrar elemento"
                          className="cursor-grab active:cursor-grabbing opacity-60 hover:opacity-100 shrink-0"
                        >
                          <GripVertical className="w-3 h-3" />
                        </span>
                      )}
                      {!esMuro && <Icon className="w-3.5 h-3.5 shrink-0" />}
                      <span className="text-[11px] font-semibold tracking-wide truncate uppercase">
                        {el.etiqueta}
                      </span>
                    </div>

                    {modoDiseno && (
                      <div className="flex items-center gap-0.5 shrink-0" data-no-drag>
                        {esMuro && (
                          <button
                            type="button"
                            onClick={() => rotarElemento(el)}
                            title="Rotar muro"
                            className="px-1 py-0.5 text-[10px] rounded hover:bg-zinc-700/60 text-zinc-300"
                          >
                            ↻
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => eliminarElemento(el._id)}
                          title="Eliminar elemento"
                          className="p-0.5 rounded hover:text-red-400 opacity-75 hover:opacity-100"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    {puedeConfigurar && (
                      <div
                        data-no-drag
                        onPointerDown={(e) =>
                          iniciarRedimension(
                            e,
                            "elemento",
                            el._id,
                            el.ancho,
                            el.alto,
                            esMuro ? 20 : 80,
                            esMuro ? 20 : 40
                          )
                        }
                        onClick={(e) => e.stopPropagation()}
                        title="Arrastra para cambiar el tamaño"
                        style={{ touchAction: "none" }}
                        className={`absolute bottom-0 right-0 w-3.5 h-3.5 cursor-nwse-resize flex items-end justify-end p-0.5 transition-opacity ${
                          modoDiseno ? "opacity-90" : "opacity-0 group-hover:opacity-80 hover:!opacity-100"
                        }`}
                      >
                        <span className="w-2 h-2 border-r-2 border-b-2 border-current rounded-br-[1px]" />
                      </div>
                    )}
                  </div>
                );
              })}

              {/* MESAS DEL RESTAURANTE */}
              {mesasFiltradas.map((mesa, idx) => {
                const orden = ordenPorMesa.get(mesa._id);
                const zona = zonas.find((z) => z._id === mesa.zonaId);
                const itemsListos = orden
                  ? orden.items.filter((i) => i.estadoCocina === "listo").length
                  : 0;

                const esLibre = mesa.estado === "libre";
                const esCuenta = mesa.estado === "cuenta_pedida";
                const esOcupada = mesa.estado === "ocupada";
                const isDragging = draggingId === mesa._id;

                const fallbackX = 20 + (idx % 4) * 200;
                const fallbackY = 20 + Math.floor(idx / 4) * 140;
                const x = typeof mesa.posX === "number" ? mesa.posX : fallbackX;
                const y = typeof mesa.posY === "number" ? mesa.posY : fallbackY;
                const w = typeof mesa.ancho === "number" ? mesa.ancho : CARD_W;
                const h = typeof mesa.alto === "number" ? mesa.alto : CARD_H;

                return (
                  <div
                    key={mesa._id}
                    onPointerDown={(e) =>
                      iniciarArrastre(e, "mesa", mesa._id, x, y, w, h)
                    }
                    onClick={() => clickMesa(mesa)}
                    style={{
                      left: `${x}px`,
                      top: `${y}px`,
                      width: `${w}px`,
                      height: `${h}px`,
                      touchAction: modoDiseno ? "none" : "auto",
                    }}
                    className={`group absolute p-2.5 rounded-none border flex flex-col justify-between transition-colors ${
                      modoDiseno
                        ? isDragging
                          ? "cursor-grabbing z-30 ring-2 ring-indigo-400 bg-zinc-900 border-indigo-400"
                          : "cursor-grab z-20 hover:border-indigo-400 bg-zinc-900/95 border-zinc-700"
                        : isDragging
                        ? "cursor-grabbing z-30 ring-2 ring-indigo-400"
                        : "cursor-pointer z-10"
                    } ${
                      !modoDiseno &&
                      (esCuenta
                        ? "bg-amber-950/30 border-amber-500/50 hover:border-amber-400"
                        : esOcupada
                        ? "bg-orange-950/35 border-orange-500/60 hover:border-orange-400"
                        : "bg-emerald-950/25 border-emerald-500/45 hover:border-emerald-400 hover:bg-emerald-950/40")
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="min-w-0 flex items-center gap-1">
                        {puedeConfigurar && (
                          <span
                            data-drag-handle
                            onClick={(e) => e.stopPropagation()}
                            title="Arrastra desde aquí para mover la mesa"
                            style={{ touchAction: "none" }}
                            className="p-0.5 -ml-1 rounded text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 cursor-grab active:cursor-grabbing shrink-0"
                          >
                            <GripVertical className="w-3.5 h-3.5" />
                          </span>
                        )}
                        <div className="min-w-0">
                          <h3 className="text-xs font-semibold text-zinc-100 truncate leading-tight">
                            {mesa.nombre}
                          </h3>
                          <p className="text-[10px] text-zinc-500 truncate">
                            {zona?.nombre || "Salón"}
                          </p>
                        </div>
                      </div>

                      {modoDiseno ? (
                        <button
                          type="button"
                          data-no-drag
                          disabled={esOcupada || esCuenta}
                          onClick={(e) => {
                            e.stopPropagation();
                            eliminarMesa(mesa._id, mesa.nombre);
                          }}
                          className="p-0.5 rounded text-zinc-500 hover:text-red-400 disabled:opacity-25"
                          title={esOcupada || esCuenta ? "Mesa ocupada" : "Eliminar mesa"}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      ) : (
                        <span
                          className={`text-[10px] font-medium px-1.5 py-0.5 rounded border shrink-0 ${
                            esCuenta
                              ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                              : esOcupada
                              ? "bg-orange-500/15 text-orange-300 border-orange-500/35"
                              : "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                          }`}
                        >
                          {esCuenta ? "Cuenta" : esOcupada ? "Ocupada" : "Libre"}
                        </span>
                      )}
                    </div>

                    {moduloCocinaActivo && itemsListos > 0 && !modoDiseno && (
                      <div className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-300 bg-emerald-500/15 rounded px-1.5 py-0.5 w-fit">
                        <ChefHat className="w-2.5 h-2.5" />
                        <span>{itemsListos} listo(s)</span>
                      </div>
                    )}

                    <div className="pt-1.5 border-t border-zinc-800/60 flex items-center justify-between gap-2 text-[11px]">
                      {esLibre ? (
                        <>
                          <span className="text-zinc-500">Disponible</span>
                          {!modoDiseno && (
                            <span className="font-medium text-emerald-400">Abrir →</span>
                          )}
                        </>
                      ) : (
                        <>
                          <span className="inline-flex items-center gap-1 text-zinc-400">
                            <Clock className="w-3 h-3" />
                            {mesa.horaApertura ? tiempoTranscurrido(mesa.horaApertura) : "Activa"}
                          </span>
                          <span className="font-semibold tabular-nums text-zinc-100">
                            {formatearMoneda(orden?.total || 0)}
                          </span>
                        </>
                      )}
                    </div>

                    {puedeConfigurar && (
                      <div
                        data-no-drag
                        onPointerDown={(e) =>
                          iniciarRedimension(e, "mesa", mesa._id, w, h, 100, 60)
                        }
                        onClick={(e) => e.stopPropagation()}
                        title="Arrastra la esquina para cambiar el tamaño"
                        style={{ touchAction: "none" }}
                        className={`absolute bottom-0.5 right-0.5 w-3.5 h-3.5 cursor-nwse-resize flex items-end justify-end p-0.5 text-zinc-400 hover:text-zinc-100 transition-opacity ${
                          modoDiseno ? "opacity-90" : "opacity-0 group-hover:opacity-80 hover:!opacity-100"
                        }`}
                      >
                        <span className="w-2 h-2 border-r-2 border-b-2 border-current rounded-br-[1px]" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* VISTA LISTA COMPACTA (sin cards) */
          <div className="divide-y divide-zinc-800/80">
            {mesasFiltradas.map((mesa) => {
              const orden = ordenPorMesa.get(mesa._id);
              const zona = zonas.find((z) => z._id === mesa.zonaId);
              const esLibre = mesa.estado === "libre";
              const esCuenta = mesa.estado === "cuenta_pedida";
              const esOcupada = mesa.estado === "ocupada";

              return (
                <button
                  key={mesa._id}
                  type="button"
                  onClick={() => clickMesa(mesa)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-4 hover:bg-zinc-900/60 transition-colors text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        esCuenta
                          ? "bg-amber-400"
                          : esOcupada
                          ? "bg-orange-400"
                          : "bg-emerald-400"
                      }`}
                    />
                    <div className="min-w-0">
                      <span className="text-sm font-medium text-zinc-100 block truncate">
                        {mesa.nombre}
                      </span>
                      <span className="text-[11px] text-zinc-500">{zona?.nombre || "Salón"}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 shrink-0 text-xs">
                    {!esLibre && mesa.horaApertura && (
                      <span className="text-zinc-400 inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {tiempoTranscurrido(mesa.horaApertura)}
                      </span>
                    )}
                    {!esLibre ? (
                      <span className="font-semibold tabular-nums text-zinc-100 min-w-[70px] text-right">
                        {formatearMoneda(orden?.total || 0)}
                      </span>
                    ) : (
                      <span className="text-emerald-400 font-medium">Abrir →</span>
                    )}
                    {esCuenta && <Receipt className="w-3.5 h-3.5 text-amber-400" />}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      {/* Modal Confirmar Abrir Mesa (solo botones Abrir mesa / Cancelar) */}
      {mesaConfirmarAbrir && (
        <div
          onClick={(e) => e.target === e.currentTarget && setMesaConfirmarAbrir(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-xs p-6 space-y-5 shadow-2xl">
            <div className="space-y-1 text-center">
              <h2 className="text-base font-semibold text-zinc-100">
                {mesaConfirmarAbrir.nombre}
              </h2>
              <p className="text-xs text-zinc-400">
                ¿Deseas abrir esta mesa para tomar pedido?
              </p>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={Boolean(abriendoMesaId)}
                onClick={() => setMesaConfirmarAbrir(null)}
                className="flex-1 h-10 rounded-xl border border-zinc-800 hover:bg-zinc-800 text-xs font-medium text-zinc-300 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={Boolean(abriendoMesaId)}
                onClick={confirmarAbrirMesa}
                className="flex-1 h-10 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                {abriendoMesaId ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  "Abrir mesa"
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Rápido Crear Mesa */}
      {modalNuevaMesa && puedeConfigurar && (
        <div
          onClick={(e) => e.target === e.currentTarget && setModalNuevaMesa(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={crearMesa}
            className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-sm p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-zinc-100">Crear Nueva Mesa</h2>
              <button
                type="button"
                onClick={() => setModalNuevaMesa(false)}
                className="text-zinc-500 hover:text-zinc-200 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="text-xs font-medium text-zinc-400 block mb-1">
                Nombre o Número de Mesa
              </label>
              <input
                type="text"
                required
                autoFocus
                value={nuevaMesaNombre}
                onChange={(e) => setNuevaMesaNombre(e.target.value)}
                placeholder="Ej: Mesa 7, Barra 3, VIP 1"
                className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-600"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-zinc-400 block mb-1">
                Zona del Restaurante
              </label>
              <select
                value={nuevaMesaZonaId}
                onChange={(e) => setNuevaMesaZonaId(e.target.value)}
                className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100 focus:outline-none focus:border-zinc-600"
              >
                {zonas.map((z) => (
                  <option key={z._id} value={z._id}>
                    {z.nombre}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={guardandoConfig}
              className="w-full h-10 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold rounded-xl flex items-center justify-center gap-2"
            >
              {guardandoConfig ? <Loader2 className="w-4 h-4 animate-spin" /> : "Crear Mesa"}
            </button>
          </form>
        </div>
      )}

      {/* Modal Agregar Elemento / Área al Plano (Caja, Entrada, Cocina, Barra, Baños, Muro) */}
      {modalElemento && puedeConfigurar && (
        <div
          onClick={(e) => e.target === e.currentTarget && setModalElemento(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={crearElemento}
            className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-zinc-100">
                  Agregar Área al Plano
                </h2>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Ubica puntos clave para construir el mapa de tu restaurante
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalElemento(false)}
                className="text-zinc-500 hover:text-zinc-200 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(Object.keys(ELEMENTO_CONFIG) as TipoElementoPlano[]).map((tipo) => {
                const cfg = ELEMENTO_CONFIG[tipo];
                const Icon = cfg.icon;
                const activo = elementoTipo === tipo;
                return (
                  <button
                    key={tipo}
                    type="button"
                    onClick={() => {
                      setElementoTipo(tipo);
                      setElementoEtiqueta(cfg.label);
                    }}
                    className={`p-3 rounded-xl border text-left flex flex-col gap-1.5 transition-colors ${
                      activo
                        ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                        : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="text-xs font-medium">{cfg.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1">
                  Etiqueta en el plano
                </label>
                <input
                  type="text"
                  value={elementoEtiqueta}
                  onChange={(e) => setElementoEtiqueta(e.target.value)}
                  placeholder="Ej: Caja Principal"
                  className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1">
                  Zona
                </label>
                <select
                  value={elementoZonaId}
                  onChange={(e) => setElementoZonaId(e.target.value)}
                  className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100"
                >
                  {zonas.map((z) => (
                    <option key={z._id} value={z._id}>
                      {z.nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={guardandoConfig}
              className="w-full h-10 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold rounded-xl flex items-center justify-center gap-2"
            >
              {guardandoConfig ? <Loader2 className="w-4 h-4 animate-spin" /> : "Agregar al Plano"}
            </button>
          </form>
        </div>
      )}

      {/* Modal Zonas y Listado de Mesas */}
      {modalZonas && puedeConfigurar && (
        <div
          onClick={(e) => e.target === e.currentTarget && setModalZonas(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
              <h2 className="text-base font-semibold text-zinc-100">Zonas y Mesas</h2>
              <button
                type="button"
                onClick={() => setModalZonas(false)}
                className="text-zinc-500 hover:text-zinc-200 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              <div className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Zonas del Restaurante
                </h3>
                <form onSubmit={crearZona} className="flex gap-2">
                  <input
                    type="text"
                    value={nuevaZonaNombre}
                    onChange={(e) => setNuevaZonaNombre(e.target.value)}
                    placeholder="Nueva zona (ej: VIP, Segundo Piso)"
                    className="flex-1 h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-600"
                  />
                  <button
                    type="submit"
                    disabled={guardandoConfig}
                    className="h-9 px-3 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium rounded-lg inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Agregar
                  </button>
                </form>

                <div className="flex flex-wrap gap-2">
                  {zonas.map((z) => (
                    <div
                      key={z._id}
                      className="inline-flex items-center gap-2 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs"
                    >
                      <span>{z.nombre}</span>
                      <button
                        type="button"
                        onClick={() => eliminarZona(z._id)}
                        className="text-zinc-500 hover:text-red-400"
                        title="Eliminar zona"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-4 border-t border-zinc-800">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Mesas Existentes ({mesas.length})
                </h3>
                <div className="divide-y divide-zinc-800/80 border border-zinc-800 rounded-xl overflow-hidden">
                  {mesas.map((m) => {
                    const zona = zonas.find((z) => z._id === m.zonaId);
                    return (
                      <div
                        key={m._id}
                        className="flex items-center justify-between px-3.5 py-2.5 bg-zinc-950/60 text-xs"
                      >
                        <div>
                          <span className="font-medium text-zinc-100">{m.nombre}</span>
                          <span className="text-zinc-500 ml-2">{zona?.nombre}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => eliminarMesa(m._id, m.nombre)}
                          disabled={m.estado === "ocupada" || m.estado === "cuenta_pedida"}
                          className="text-zinc-500 hover:text-red-400 disabled:opacity-30 p-1"
                          title="Eliminar mesa"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
