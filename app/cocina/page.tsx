"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  ChefHat,
  Clock,
  RefreshCw,
  Check,
  Flame,
  Loader2,
  UtensilsCrossed,
  ShoppingBag,
} from "lucide-react";
import { AreaPreparacion, EstadoCocinaItem, OrdenMesa } from "@/types";
import { useAuth } from "@/components/AuthProvider";
import { esAdministrador } from "@/lib/sedesCliente";
import Link from "next/link";

function minutosDesde(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
}

export default function CocinaKDSPage() {
  const { moduloCocinaActivo, user, loading: cargandoAuth } = useAuth();
  const [ordenes, setOrdenes] = useState<OrdenMesa[]>([]);
  const [cargando, setCargando] = useState(true);
  const [areaFiltro, setAreaFiltro] = useState<AreaPreparacion | "todas">("todas");
  const [verListos, setVerListos] = useState(false);

  const cargarOrdenes = useCallback(async (silencioso = false) => {
    if (!silencioso) setCargando(true);
    try {
      const res = await fetch("/api/ordenes", { cache: "no-store" });
      if (res.ok) {
        setOrdenes(await res.json());
      }
    } catch (err) {
      console.error("Error cargando órdenes de cocina:", err);
    } finally {
      if (!silencioso) setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargarOrdenes();
    const interval = setInterval(() => cargarOrdenes(true), 5000);
    return () => clearInterval(interval);
  }, [cargarOrdenes]);

  async function cambiarEstado(ordenId: string, estado: EstadoCocinaItem, itemId?: string) {
    try {
      const res = await fetch(`/api/ordenes/${ordenId}/cocina`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId, estado }),
      });
      if (res.ok) {
        const actualizada = await res.json();
        setOrdenes((prev) => prev.map((o) => (o._id === ordenId ? actualizada : o)));
      }
    } catch (err) {
      console.error("Error actualizando estado:", err);
    }
  }

  const tarjetas = useMemo(() => {
    return ordenes
      .map((orden) => {
        const itemsFiltrados = orden.items.filter((item) => {
          if (item.estadoCocina === "cancelado") return false;
          if (item.estadoCocina === "entregado") return false;
          if (!verListos && item.estadoCocina === "listo") return false;
          if (verListos && item.estadoCocina !== "listo") return false;
          if (areaFiltro !== "todas" && item.areaPreparacion !== areaFiltro) return false;
          return true;
        });
        return { orden, items: itemsFiltrados };
      })
      .filter((t) => t.items.length > 0);
  }, [ordenes, areaFiltro, verListos]);

  if (!cargandoAuth && !moduloCocinaActivo) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full text-center space-y-4">
          <ChefHat className="w-10 h-10 text-zinc-600 mx-auto" />
          <div className="space-y-1">
            <h1 className="text-base font-semibold text-zinc-100">
              Módulo de Cocina desactivado
            </h1>
            <p className="text-xs text-zinc-400">
              Actualmente el restaurante opera en flujo directo (Toma de pedido → Imprimir comanda → Cerrar mesa).
            </p>
          </div>
          {esAdministrador(user?.rol) && (
            <Link
              href="/configuracion"
              className="inline-flex items-center justify-center h-9 px-4 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold"
            >
              Activar en Configuración
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 pb-24 md:pb-10">
      <header className="sticky top-0 z-20 bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-800/80 px-4 py-4 md:px-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-100 flex items-center gap-2">
              <ChefHat className="w-5 h-5 text-amber-400" />
              <span>Pantalla de Cocina (KDS)</span>
            </h1>
            <p className="text-xs text-zinc-500 mt-0.5">
              Comandas en tiempo real · Actualización automática cada 5s
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex bg-zinc-900 p-1 rounded-lg border border-zinc-800 text-xs">
              <button
                type="button"
                onClick={() => setVerListos(false)}
                className={`px-3 py-1 rounded-md font-medium transition-colors ${
                  !verListos ? "bg-zinc-100 text-zinc-950" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Por Preparar
              </button>
              <button
                type="button"
                onClick={() => setVerListos(true)}
                className={`px-3 py-1 rounded-md font-medium transition-colors ${
                  verListos ? "bg-emerald-500 text-zinc-950" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Listos
              </button>
            </div>

            <button
              type="button"
              onClick={() => cargarOrdenes()}
              className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Actualizar</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6 md:px-8 space-y-5">
        {/* Filtro de Área */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {[
            { id: "todas", label: "Todas las áreas" },
            { id: "cocina", label: "Cocina" },
            { id: "bar", label: "Bar / Bebidas" },
            { id: "postres", label: "Postres" },
          ].map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setAreaFiltro(a.id as any)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap ${
                areaFiltro === a.id
                  ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                  : "bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {a.label}
            </button>
          ))}
        </div>

        {cargando ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-500">
            <Loader2 className="w-6 h-6 animate-spin" />
            <p className="text-xs">Cargando comandas...</p>
          </div>
        ) : tarjetas.length === 0 ? (
          <div className="py-20 text-center">
            <ChefHat className="w-10 h-10 text-zinc-700 mx-auto mb-2" />
            <p className="text-sm font-medium text-zinc-300">
              {verListos ? "No hay platos listos pendientes de entrega" : "Todo al día en cocina"}
            </p>
            <p className="text-xs text-zinc-500 mt-1">
              Las nuevas comandas aparecerán aquí automáticamente.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/80">
            {tarjetas.map(({ orden, items }) => {
              const primerEnvio = items[0]?.enviadoCocinaAt || orden.creadaAt;
              const mins = minutosDesde(primerEnvio);
              const urgente = mins >= 15;
              const atencion = mins >= 8 && mins < 15;

              return (
                <div
                  key={orden._id}
                  className={`py-5 pl-4 border-l-2 flex flex-col gap-3 ${
                    urgente
                      ? "border-red-500"
                      : atencion
                      ? "border-amber-500"
                      : "border-zinc-700"
                  }`}
                >
                  {/* Header Ticket */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {orden.tipoServicio === "mesa" ? (
                        <UtensilsCrossed className="w-4 h-4 text-indigo-400 shrink-0" />
                      ) : (
                        <ShoppingBag className="w-4 h-4 text-emerald-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-zinc-100 truncate">
                          {orden.mesaNombre || (orden.tipoServicio === "domicilio" ? "Domicilio" : "Para Llevar")}
                        </h3>
                        <p className="text-[11px] text-zinc-500 truncate">
                          {orden.codigo} {orden.meseroNombre ? `· ${orden.meseroNombre}` : ""}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                        urgente
                          ? "bg-red-500/20 text-red-300"
                          : atencion
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-zinc-800 text-zinc-300"
                      }`}
                    >
                      <Clock className="w-3 h-3" />
                      {mins}m
                    </span>
                  </div>

                  {/* Items */}
                  <div className="divide-y divide-zinc-800/60">
                    {items.map((item) => (
                      <div key={item.itemId} className="py-2 flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-bold text-amber-400 tabular-nums">
                              {item.cantidad}x
                            </span>
                            <span className="text-sm font-medium text-zinc-100">
                              {item.nombre}
                            </span>
                          </div>
                          {item.acompanantes && item.acompanantes.length > 0 && (
                            <p className="text-xs text-zinc-400 mt-0.5">
                              {item.acompanantes.map((a) => `${a.grupo}: ${a.opcion}`).join(" · ")}
                            </p>
                          )}
                          {item.notas && (
                            <p className="text-xs font-medium text-amber-300 mt-0.5">
                              ⚠ {item.notas}
                            </p>
                          )}
                        </div>

                        <div className="shrink-0">
                          {item.estadoCocina === "pendiente" && (
                            <button
                              type="button"
                              onClick={() => cambiarEstado(orden._id, "preparando", item.itemId)}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-medium inline-flex items-center gap-1"
                            >
                              <Flame className="w-3 h-3" />
                              Preparar
                            </button>
                          )}
                          {item.estadoCocina === "preparando" && (
                            <button
                              type="button"
                              onClick={() => cambiarEstado(orden._id, "listo", item.itemId)}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <Check className="w-3 h-3" />
                              Listo
                            </button>
                          )}
                          {item.estadoCocina === "listo" && (
                            <button
                              type="button"
                              onClick={() => cambiarEstado(orden._id, "entregado", item.itemId)}
                              className="px-2.5 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/30 text-indigo-300 text-xs font-medium"
                            >
                              Entregado
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Footer acción rápida */}
                  {!verListos && (
                    <div className="pt-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => cambiarEstado(orden._id, "listo")}
                        className="h-8 px-3 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Marcar Todo Listo</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
