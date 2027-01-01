"use client";

import { useState } from "react";
import { Building2, Check, Loader2 } from "lucide-react";
import { ErrorApi, elegirSedeActiva, mensajeSinSedes, type SedeResumida } from "@/lib/sedesCliente";

interface Props {
  sedes: SedeResumida[];
  /** Sede marcada como actual (si ya hay una). */
  activaId?: string | null;
  /** Se llama cuando el servidor ya fijó la sede de la sesión. */
  alElegir: (sede: SedeResumida) => void | Promise<void>;
  /** Texto del encabezado; por defecto "¿En qué sede vas a trabajar?". */
  titulo?: string;
  /** Motivo del servidor cuando no hay sedes (ej. "sedeDesactivada"). */
  motivo?: string;
}

/** Lista de sedes para escoger. Fija la sede en la sesión (POST /api/sedes/activa). */
export default function ElegirSede({ sedes, activaId, alElegir, titulo, motivo }: Props) {
  const [enviando, setEnviando] = useState<string | null>(null);
  const [error, setError] = useState("");
  // Cajero: otra sesión tiene la Caja de esa sede; se ofrece cerrarla, como en el login
  const [cajaOcupada, setCajaOcupada] = useState<{ sede: SedeResumida; detalle: string } | null>(null);

  async function elegir(sede: SedeResumida, cerrarOtraCaja = false) {
    if (enviando) return;
    setError("");
    setEnviando(sede._id);
    try {
      await elegirSedeActiva(sede._id, cerrarOtraCaja);
      setCajaOcupada(null);
      await alElegir(sede);
    } catch (e) {
      const caja =
        e instanceof ErrorApi && e.status === 409
          ? (e.datos as { cajaAbierta?: { nombre?: string; dispositivo?: string } } | undefined)?.cajaAbierta
          : undefined;
      if (caja) {
        setCajaOcupada({ sede, detalle: `${caja.nombre || "Otro cajero"} · ${caja.dispositivo || "Otro equipo"}` });
      } else {
        setError(e instanceof Error ? e.message : "No se pudo cambiar de sede.");
      }
      setEnviando(null);
    }
  }

  if (cajaOcupada) {
    return (
      <div role="alertdialog" aria-labelledby="caja-ocupada-sede" className="space-y-4">
        <div className="space-y-1.5">
          <h2 id="caja-ocupada-sede" className="text-sm font-semibold text-zinc-100">
            Ya hay una sesión de Caja abierta en {cajaOcupada.sede.nombre}
          </h2>
          <p className="text-xs text-zinc-400">{cajaOcupada.detalle}</p>
          <p className="text-xs text-zinc-400">Si entras aquí, esa sesión se cerrará y perderá lo que no haya guardado.</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={Boolean(enviando)}
            onClick={() => setCajaOcupada(null)}
            className="flex-1 h-10 border border-zinc-800 hover:border-zinc-600 text-zinc-300 text-xs font-semibold rounded-lg"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={Boolean(enviando)}
            onClick={() => elegir(cajaOcupada.sede, true)}
            className="flex-1 h-10 bg-zinc-100 hover:bg-white disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 text-xs font-semibold rounded-lg"
          >
            {enviando ? "Entrando..." : "Cerrarla y entrar"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-zinc-100">
          {titulo || "¿En qué sede vas a trabajar?"}
        </h2>
        <p className="text-xs text-zinc-500">
          Los pedidos, la caja y el menú son de la sede que elijas.
        </p>
      </div>

      {error && (
        <div className="border-l-2 border-red-500 pl-3 py-1 text-xs text-red-400">{error}</div>
      )}

      {motivo === "sedeDesactivada" && sedes.length > 0 && (
        <div className="border-l-2 border-amber-500 pl-3 py-1 text-xs text-amber-300">
          La sede en la que estabas fue desactivada. Elige otra.
        </div>
      )}

      {sedes.length === 0 ? (
        <p className="text-xs text-zinc-500">{mensajeSinSedes(motivo)}</p>
      ) : (
        <ul className="space-y-2">
          {sedes.map((s) => {
            const actual = s._id === activaId;
            const cargando = enviando === s._id;
            return (
              <li key={s._id}>
                <button
                  type="button"
                  disabled={Boolean(enviando)}
                  onClick={() => elegir(s)}
                  className={`w-full min-h-12 flex items-center gap-3 px-3.5 py-3 rounded-xl border text-left text-sm transition-colors disabled:opacity-60 ${
                    actual
                      ? "border-indigo-500/60 bg-indigo-500/10 text-zinc-100"
                      : "border-zinc-800 bg-zinc-900/50 hover:bg-zinc-800/70 hover:border-zinc-700 text-zinc-200"
                  }`}
                >
                  <Building2 className="w-4 h-4 shrink-0 text-indigo-400" />
                  <span className="flex-1 min-w-0 truncate font-medium">{s.nombre}</span>
                  {cargando ? (
                    <Loader2 className="w-4 h-4 animate-spin text-zinc-400" />
                  ) : actual ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-indigo-300">
                      <Check className="w-3.5 h-3.5" /> Actual
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
