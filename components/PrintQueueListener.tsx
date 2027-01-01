"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { rolParaImpresion } from "@/lib/sedesCliente";
import {
  obtenerConfiguracionComanda,
  imprimirTrabajoDeCola,
  type ResultadoImpresion,
} from "@/lib/impresionComanda";
import {
  obtenerPuertoSerialAutorizado,
  seleccionarImpresoraSerial,
  soportaWebSerial,
} from "@/lib/escposSerial";
import { getTabClientId } from "@/lib/tabClientId";
import {
  equipoUsaBluetooth,
  EVENTO_DIALOGO_IMPRESION,
  pareceAndroid,
} from "@/lib/bluetoothDirecto";
import { prepararSonido, sonarNotificacion } from "@/lib/sonidoNotificacion";
import BluetoothDirectoPanel from "@/components/BluetoothDirectoPanel";

const CLAVE_AVISO_OCULTO = "wallpos_aviso_bluetooth_oculto";

interface TrabajoFallido {
  id: string;
  descripcion: string;
  error?: string;
}

export default function PrintQueueListener() {
  const { user } = useAuth();
  const [pedirVinculacionSerial, setPedirVinculacionSerial] = useState(false);
  const [ofrecerBluetooth, setOfrecerBluetooth] = useState(false);
  const [fallidos, setFallidos] = useState<TrabajoFallido[]>([]);

  useEffect(() => {
    // El superadmin imprime como el admin
    const rol = rolParaImpresion(user?.rol);
    if (rol !== "cajero" && rol !== "admin") return;
    let activo = true;
    let procesando = false;
    let revisarOtraVez = false;
    const clientId = getTabClientId();

    const enviarAccion = (datos: Record<string, unknown>) =>
      fetch("/api/impresion", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId, ...datos }),
      });

    const informarResultado = async (id: string, resultado: ResultadoImpresion) => {
      for (let intento = 0; intento < 5; intento++) {
        try {
          const res = await enviarAccion({ accion: "resultado", id, ...resultado });
          if (res.status < 500) return;
        } catch {
          // Red caída: reintentar para no dejar el trabajo sin confirmar
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
    };

    // Pide los trabajos de a uno; el servidor decide si este equipo es el que imprime
    const procesarCola = async () => {
      if (procesando) {
        revisarOtraVez = true;
        return;
      }
      procesando = true;
      try {
        while (activo) {
          revisarOtraVez = false;
          const res = await enviarAccion({ accion: "reclamar" });
          if (!res.ok) break;
          const data = await res.json();
          if (activo) setFallidos(Array.isArray(data?.fallidos) ? data.fallidos : []);
          if (!data?.trabajo) {
            if (revisarOtraVez) continue;
            break;
          }
          // Los reintentos automáticos de la misma comanda no vuelven a sonar
          if ((data.trabajo.intentos || 1) === 1) sonarNotificacion();
          let resultado: ResultadoImpresion;
          try {
            resultado = await imprimirTrabajoDeCola(data.trabajo);
          } catch (err) {
            console.error("Error al imprimir trabajo de la cola:", err);
            resultado = { ok: false, error: "No se pudo preparar la comanda." };
          }
          await informarResultado(data.trabajo.id, resultado);
        }
      } catch {
        // Ignorar errores de red temporales: se vuelve a revisar en el próximo ciclo
      } finally {
        procesando = false;
      }
    };

    const iniciarEscucha = () => {
      procesarCola();
      const eventSource = new EventSource("/api/impresion/stream");
      eventSource.onopen = procesarCola;
      eventSource.onmessage = procesarCola;
      const fallbackInterval = setInterval(procesarCola, 4000);
      return () => {
        clearInterval(fallbackInterval);
        eventSource.close();
      };
    };

    const revisarPuertoSerial = async () => {
      const cfg = await obtenerConfiguracionComanda();
      if (!activo || rol !== (cfg.rolImpresionComanda || "cajero")) return;
      if (cfg.modoImpresion === "escpos_serial" && soportaWebSerial()) {
        const puerto = await obtenerPuertoSerialAutorizado();
        if (!puerto && activo) setPedirVinculacionSerial(true);
      }
    };

    const quitarSonido = prepararSonido();
    revisarPuertoSerial();
    const cerrarEscucha = iniciarEscucha();

    const onSerialNeeded = () => {
      if (activo) setPedirVinculacionSerial(true);
    };
    window.addEventListener("wallpos:serial-printer-needed", onSerialNeeded);

    // Apareció el cuadro de impresión en la tablet: ofrecer que las próximas salgan solas
    const onDialogo = () => {
      if (pareceAndroid() && !equipoUsaBluetooth() && !sessionStorage.getItem(CLAVE_AVISO_OCULTO)) {
        setOfrecerBluetooth(true);
      }
    };
    window.addEventListener(EVENTO_DIALOGO_IMPRESION, onDialogo);

    return () => {
      activo = false;
      cerrarEscucha();
      quitarSonido();
      setFallidos([]);
      window.removeEventListener("wallpos:serial-printer-needed", onSerialNeeded);
      window.removeEventListener(EVENTO_DIALOGO_IMPRESION, onDialogo);
    };
  }, [user?.rol]);

  async function resolverFallido(id: string, accion: "reintentar" | "descartar") {
    try {
      const res = await fetch("/api/impresion", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion, id }),
      });
      if (res.ok || res.status === 404) {
        setFallidos((prev) => prev.filter((f) => f.id !== id));
      }
    } catch {
      // El aviso sigue visible para volver a intentarlo
    }
  }

  if (!pedirVinculacionSerial && !ofrecerBluetooth && fallidos.length === 0) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-4 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] space-y-2">
      {fallidos.length > 0 && (
        <div
          role="alert"
          className="bg-zinc-900 border border-rose-500/60 rounded-xl p-3.5 shadow-2xl text-xs text-zinc-200 space-y-2.5 max-h-[50vh] overflow-y-auto"
        >
          <p className="font-semibold text-rose-300">
            {fallidos.length === 1
              ? "1 comanda sin imprimir"
              : `${fallidos.length} comandas sin imprimir`}
          </p>
          {fallidos.map((f) => (
            <div key={f.id} className="border-t border-zinc-800 pt-2 space-y-1.5">
              <p className="font-medium text-zinc-100 break-words">{f.descripcion}</p>
              <p className="text-zinc-400 leading-relaxed">{f.error}</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => resolverFallido(f.id, "reintentar")}
                  className="px-3 py-1.5 rounded-lg bg-rose-500 text-white font-semibold hover:bg-rose-400 transition-colors"
                >
                  Reintentar
                </button>
                <button
                  type="button"
                  onClick={() => resolverFallido(f.id, "descartar")}
                  className="px-2.5 py-1.5 rounded-lg text-zinc-400 hover:text-zinc-200"
                >
                  Ya salió / Descartar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {ofrecerBluetooth && (
        <div className="bg-zinc-900 border border-emerald-500/50 rounded-xl p-3.5 shadow-2xl text-xs text-zinc-200 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold text-emerald-300">¿Imprimir sin confirmar cada vez?</p>
            <button
              type="button"
              onClick={() => {
                sessionStorage.setItem(CLAVE_AVISO_OCULTO, "1");
                setOfrecerBluetooth(false);
              }}
              className="text-zinc-400 hover:text-zinc-200 shrink-0"
            >
              Cerrar
            </button>
          </div>
          <BluetoothDirectoPanel />
        </div>
      )}
      {pedirVinculacionSerial && (
        <div className="bg-zinc-900 border border-amber-500/50 rounded-xl p-3.5 shadow-2xl text-xs text-zinc-200 space-y-2">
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
      )}
    </div>
  );
}
