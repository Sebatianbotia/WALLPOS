"use client";

import { useEffect, useState, useRef } from "react";
import { useAuth } from "@/components/AuthProvider";
import { getTabClientId } from "@/lib/tabClientId";
import { Monitor } from "lucide-react";

export default function CajaSingleSessionGuard() {
  const { user } = useAuth();
  const [ocupadaPorOtro, setOcupadaPorOtro] = useState(false);
  const [reclamando, setReclamando] = useState(false);
  const clientIdRef = useRef<string>("");

  useEffect(() => {
    if (user?.rol !== "cajero") {
      setOcupadaPorOtro(false);
      return;
    }

    const clientId = getTabClientId();
    clientIdRef.current = clientId;
    let activo = true;

    const enviarHeartbeat = async () => {
      if (!activo) return;
      try {
        const res = await fetch("/api/caja/sesion-activa", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId, action: "heartbeat" }),
        });
        if (!activo) return;
        if (res.status === 401) {
          activo = false;
          const datos = await res.json().catch(() => null);
          // Borra el token de este equipo; si no, /login lo devolvería al sistema
          await fetch("/api/auth/logout", { method: "POST" });
          window.location.replace(datos?.sesionCerrada ? "/login?motivo=caja" : "/login");
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        setOcupadaPorOtro(Boolean(data?.ocupadaPorOtro));
      } catch {
        // Ignorar errores temporales de red
      }
    };

    enviarHeartbeat();
    const interval = setInterval(enviarHeartbeat, 4000);

    const liberar = () => {
      fetch(`/api/caja/sesion-activa?clientId=${encodeURIComponent(clientId)}`, {
        method: "DELETE",
        keepalive: true,
      }).catch(() => {});
    };
    window.addEventListener("beforeunload", liberar);

    return () => {
      activo = false;
      clearInterval(interval);
      window.removeEventListener("beforeunload", liberar);
    };
  }, [user?.rol]);

  async function usarAqui() {
    const clientId = clientIdRef.current || getTabClientId();
    setReclamando(true);
    try {
      const res = await fetch("/api/caja/sesion-activa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId, action: "claim" }),
      });
      if (res.ok) {
        setOcupadaPorOtro(false);
      }
    } finally {
      setReclamando(false);
    }
  }

  if (user?.rol !== "cajero" || !ocupadaPorOtro) return null;

  return (
    <div className="fixed inset-0 z-[100] bg-zinc-950/95 backdrop-blur-md flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 rounded-2xl p-6 text-center space-y-4 shadow-2xl">
        <div className="w-12 h-12 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto">
          <Monitor className="w-6 h-6 text-amber-400" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-zinc-100">
            Caja está abierta en otra pestaña
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Solo puede haber una sesión de Caja activa al mismo tiempo para evitar impresiones duplicadas.
          </p>
        </div>
        <button
          type="button"
          disabled={reclamando}
          onClick={usarAqui}
          className="w-full h-10 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-xs transition-colors disabled:opacity-50"
        >
          {reclamando ? "Activando..." : "Usar aquí"}
        </button>
      </div>
    </div>
  );
}
