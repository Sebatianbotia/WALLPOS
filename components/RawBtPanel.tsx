"use client";

import { useState, useSyncExternalStore } from "react";
import {
  generarVentaPrueba,
  imprimirComanda,
  obtenerConfiguracionComanda,
} from "@/lib/impresionComanda";
import {
  enviarARawBt,
  equipoUsaRawBt,
  guardarUsoRawBt,
  suscribirUsoRawBt,
  URL_PLAY_SERVIDOR,
} from "@/lib/rawbt";

export function useRawBtActivo(): boolean {
  return useSyncExternalStore(suscribirUsoRawBt, equipoUsaRawBt, () => false);
}

/** Activa la impresión sin confirmación por RawBT en el equipo donde se muestra. */
export default function RawBtPanel() {
  const activo = useRawBtActivo();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function activar() {
    setOcupado(true);
    setError(null);
    // Espera larga: la primera vez Chrome puede pedir permiso para conectarse a la app
    const res = await enviarARawBt(null, { conexionMs: 60_000 });
    if (res.ok) guardarUsoRawBt(true);
    else setError(res.error || "No se pudo conectar con RawBT.");
    setOcupado(false);
  }

  async function probar() {
    setOcupado(true);
    setError(null);
    const config = await obtenerConfiguracionComanda();
    const ok = await imprimirComanda(generarVentaPrueba(), config);
    if (!ok) setError("No se pudo imprimir la prueba.");
    setOcupado(false);
  }

  return (
    <div className="space-y-2.5 text-xs">
      <p className="text-zinc-400 leading-relaxed">
        {activo
          ? "Activo en este equipo: las comandas salen por RawBT sin confirmar."
          : "Las comandas saldrán solas por la impresora que ya tienes en RawBT. Se activa una sola vez en la tablet de Caja."}
      </p>

      {!activo && (
        <ol className="list-decimal pl-4 space-y-1 text-zinc-400 leading-relaxed">
          <li>
            Instala{" "}
            <a
              href={URL_PLAY_SERVIDOR}
              target="_blank"
              rel="noreferrer"
              className="text-emerald-300 underline"
            >
              Server for RawBT
            </a>{" "}
            y ábrela para iniciar el servidor.
          </li>
          <li>Pulsa Activar. Si Chrome pide permiso, acéptalo.</li>
        </ol>
      )}

      {error && (
        <p role="alert" className="text-rose-300 leading-relaxed">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {activo ? (
          <>
            <button
              type="button"
              disabled={ocupado}
              onClick={probar}
              className="px-3 py-1.5 rounded-lg bg-zinc-100 text-zinc-950 font-semibold hover:bg-white transition-colors disabled:opacity-50"
            >
              {ocupado ? "Imprimiendo..." : "Imprimir prueba"}
            </button>
            <button
              type="button"
              disabled={ocupado}
              onClick={() => guardarUsoRawBt(false)}
              className="px-2.5 py-1.5 rounded-lg text-zinc-400 hover:text-zinc-200"
            >
              Desactivar
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={ocupado}
            onClick={activar}
            className="px-3 py-1.5 rounded-lg bg-emerald-500 text-zinc-950 font-semibold hover:bg-emerald-400 transition-colors disabled:opacity-50"
          >
            {ocupado ? "Conectando..." : "Activar"}
          </button>
        )}
      </div>
    </div>
  );
}
