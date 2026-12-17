"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
  obtenerConfiguracionComanda,
  imprimirComanda,
  imprimirComandaOrden,
  imprimirComandaObsequio,
} from "@/lib/impresionComanda";
import {
  obtenerPuertoSerialAutorizado,
  seleccionarImpresoraSerial,
  soportaWebSerial,
} from "@/lib/escposSerial";

export default function PrintQueueListener() {
  const { user } = useAuth();
  const procesandoRef = useRef(false);
  const impresosRef = useRef<Set<string>>(new Set());
  const [pedirVinculacionSerial, setPedirVinculacionSerial] = useState(false);

  useEffect(() => {
    if (!user?.rol) return;
    let activo = true;
    let cerrarEscucha: (() => void) | undefined;

    const imprimirTrabajo = async (trabajo: any) => {
      if (!activo || !trabajo?.id) return;
      if (impresosRef.current.has(trabajo.id)) return;
      impresosRef.current.add(trabajo.id);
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

      if (cfg.modoImpresion === "escpos_serial" && soportaWebSerial()) {
        const puerto = await obtenerPuertoSerialAutorizado();
        if (!puerto && activo) {
          setPedirVinculacionSerial(true);
        }
      }

      const iniciarEscucha = () => {
        cargarPendientesIniciales();
        const eventSource = new EventSource("/api/impresion/stream");
        eventSource.onopen = () => {
          cargarPendientesIniciales();
        };
        eventSource.onmessage = (event) => {
          try {
            const trabajo = JSON.parse(event.data);
            imprimirTrabajo(trabajo);
          } catch {
            // Ignorar mensajes malformados
          }
        };
        const fallbackInterval = setInterval(() => {
          cargarPendientesIniciales();
        }, 4000);
        return () => {
          clearInterval(fallbackInterval);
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

    const onSerialNeeded = () => {
      if (activo) setPedirVinculacionSerial(true);
    };
    window.addEventListener("wallpos:serial-printer-needed", onSerialNeeded);

    return () => {
      activo = false;
      cerrarEscucha?.();
      window.removeEventListener("wallpos:serial-printer-needed", onSerialNeeded);
    };
  }, [user?.rol]);

  if (!pedirVinculacionSerial) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-4 right-4 z-50 max-w-xs bg-zinc-900 border border-amber-500/50 rounded-xl p-3.5 shadow-2xl text-xs text-zinc-200 space-y-2">
      <p className="font-semibold text-amber-300">
        Impresión directa sin diálogo pendiente
      </p>
      <p className="text-zinc-400 leading-relaxed">
        Selecciona tu impresora térmica una sola vez para que las próximas comandas y facturas se impriman automáticamente sin abrir el cuadro de impresión.
      </p>
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={async () => {
            const ok = await seleccionarImpresoraSerial();
            if (ok) setPedirVinculacionSerial(false);
          }}
          className="px-3 py-1.5 rounded-lg bg-amber-400 text-zinc-950 font-semibold hover:bg-amber-300 transition-colors"
        >
          Elegir impresora (1ª vez)
        </button>
        <button
          type="button"
          onClick={() => setPedirVinculacionSerial(false)}
          className="px-2.5 py-1.5 rounded-lg text-zinc-400 hover:text-zinc-200"
        >
          Luego
        </button>
      </div>
    </div>
  );
}
