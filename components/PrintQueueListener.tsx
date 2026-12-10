"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
  obtenerConfiguracionComanda,
  imprimirComanda,
  imprimirComandaOrden,
  imprimirComandaObsequio,
} from "@/lib/impresionComanda";

export default function PrintQueueListener() {
  const { user } = useAuth();
  const procesandoRef = useRef(false);

  useEffect(() => {
    if (!user?.rol) return;
    let activo = true;
    let cerrarEscucha: (() => void) | undefined;

    const imprimirTrabajo = async (trabajo: any) => {
      if (!activo || !trabajo?.id) return;
      try {
        await fetch("/api/impresion", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: trabajo.id, estado: "impreso" }),
        });
        if (trabajo.tipo === "comanda_orden" && trabajo.payload) {
          const { orden, items, config, ronda } = trabajo.payload;
          await imprimirComandaOrden(orden, items, config, ronda);
        } else if (trabajo.tipo === "comanda_venta" && trabajo.payload) {
          const { venta, config } = trabajo.payload;
          await imprimirComanda(venta, config);
        } else if (trabajo.tipo === "comanda_obsequio" && trabajo.payload) {
          const { registro, config } = trabajo.payload;
          await imprimirComandaObsequio(registro, config);
        }
      } catch {
        // Ignorar errores de red temporales
      }
    };

    const cargarPendientesIniciales = async () => {
      if (procesandoRef.current || !activo) return;
      procesandoRef.current = true;
      try {
        const res = await fetch("/api/impresion?estado=pendiente", {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        const pendientes = Array.isArray(data?.trabajos) ? data.trabajos : [];
        for (const trabajo of pendientes) {
          if (!activo) break;
          await imprimirTrabajo(trabajo);
        }
      } catch {
        // Ignorar errores de red temporales
      } finally {
        procesandoRef.current = false;
      }
    };

    const iniciar = async () => {
      const cfg = await obtenerConfiguracionComanda();
      if (!activo) return;
      const rolObjetivo = cfg.rolImpresionComanda || "cajero";
      if (user.rol !== rolObjetivo) return;

      const iniciarEscucha = () => {
        cargarPendientesIniciales();
        const eventSource = new EventSource("/api/impresion/stream");
        eventSource.onmessage = (event) => {
          try {
            const trabajo = JSON.parse(event.data);
            imprimirTrabajo(trabajo);
          } catch {
            // Ignorar mensajes malformados
          }
        };
        return () => {
          eventSource.close();
        };
      };

      if (typeof navigator !== "undefined" && navigator.locks) {
        navigator.locks.request(`wallpos_printer_${rolObjetivo}`, () => {
          if (!activo) return;
          cerrarEscucha = iniciarEscucha();
          return new Promise<void>((resolve) => {
            const check = setInterval(() => {
              if (!activo) {
                clearInterval(check);
                resolve();
              }
            }, 500);
          });
        });
      } else {
        cerrarEscucha = iniciarEscucha();
      }
    };

    iniciar();

    return () => {
      activo = false;
      cerrarEscucha?.();
    };
  }, [user?.rol]);

  return null;
}
