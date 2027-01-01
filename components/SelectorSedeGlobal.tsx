"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Loader2, LogOut, X } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import ElegirSede from "@/components/ElegirSede";
import { obtenerMisSedes, rutaTrasCambiarSede, type SedeResumida } from "@/lib/sedesCliente";

/**
 * Ventana para escoger o cambiar de sede. La abre la barra lateral (opcional) o el aviso
 * central de 409 "elige sede" (obligatoria: no se puede cerrar, solo elegir o salir).
 */
export default function SelectorSedeGlobal() {
  const pathname = usePathname();
  const { selectorSede, cerrarSelectorSede, sedeActiva } = useAuth();
  const [cargadas, setCargadas] = useState<SedeResumida[] | null>(null);
  const [activa, setActiva] = useState<string | null>(null);
  const [error, setError] = useState("");

  const abierto = Boolean(selectorSede) && pathname !== "/login";
  const necesitaCargar = abierto && !selectorSede?.sedes.length;

  useEffect(() => {
    if (!necesitaCargar) return;
    let vivo = true;
    obtenerMisSedes()
      .then((r) => {
        if (!vivo) return;
        setCargadas(r.sedes);
        setActiva(r.activa);
      })
      .catch((e) => vivo && setError(e instanceof Error ? e.message : "No se pudieron cargar las sedes."));
    return () => {
      vivo = false;
    };
  }, [necesitaCargar]);

  if (!abierto || !selectorSede) return null;

  const sedes = selectorSede.sedes.length ? selectorSede.sedes : cargadas;

  async function salir() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.assign("/login");
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Elegir sede"
      onClick={(e) => !selectorSede.obligatorio && e.target === e.currentTarget && cerrarSelectorSede()}
      className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-6"
    >
      <div className="w-full sm:max-w-sm bg-[#0d0d10] border-t sm:border border-zinc-800 rounded-t-2xl sm:rounded-2xl p-5 pb-7 sm:pb-5 space-y-5 max-h-[85dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <span className="text-[11px] font-semibold uppercase tracking-widest text-indigo-400">
            {selectorSede.obligatorio ? "Elige tu sede" : "Cambiar de sede"}
          </span>
          {!selectorSede.obligatorio && (
            <button
              type="button"
              onClick={cerrarSelectorSede}
              className="p-1.5 -m-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
              aria-label="Cerrar"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {error ? (
          <div className="border-l-2 border-red-500 pl-3 py-1 text-xs text-red-400">{error}</div>
        ) : !sedes ? (
          <div className="py-6 flex justify-center text-zinc-500">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : (
          <ElegirSede
            sedes={sedes}
            activaId={sedeActiva?._id ?? activa}
            titulo={selectorSede.obligatorio ? undefined : "¿A qué sede quieres pasar?"}
            motivo={selectorSede.motivo}
            alElegir={() => {
              // Recarga completa: cada pantalla vuelve a pedir los datos de la nueva sede
              window.location.assign(rutaTrasCambiarSede(window.location.pathname));
            }}
          />
        )}

        {selectorSede.obligatorio && (
          <button
            type="button"
            onClick={salir}
            className="w-full h-10 rounded-xl border border-zinc-800 hover:border-zinc-600 text-zinc-400 hover:text-zinc-200 text-xs font-medium inline-flex items-center justify-center gap-2"
          >
            <LogOut className="w-4 h-4" />
            <span>Cerrar sesión</span>
          </button>
        )}
      </div>
    </div>
  );
}
