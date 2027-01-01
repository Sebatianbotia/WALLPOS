"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, User, Loader2, LogIn, Store } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import ElegirSede from "@/components/ElegirSede";
import { normalizarListaSedes, type SedeResumida } from "@/lib/sedesCliente";

interface CajaAbierta {
  nombre: string;
  dispositivo?: string;
  ultimoAcceso: string;
}

function describirUltimoUso(iso: string): string {
  const minutos = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutos < 2) return "en uso ahora";
  if (minutos < 60) return `último uso hace ${minutos} min`;
  return `último uso hace ${Math.floor(minutos / 60)} h`;
}

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);
  const [cajaAbierta, setCajaAbierta] = useState<CajaAbierta | null>(null);
  // Usuario con varias sedes: el login responde elegirSede y se escoge antes de entrar
  const [sedesParaElegir, setSedesParaElegir] = useState<{ sedes: SedeResumida[]; homeRoute: string } | null>(null);
  const router = useRouter();
  const { refreshUser } = useAuth();

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("motivo") === "caja") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- la URL solo existe en el navegador
      setError("Tu sesión de Caja se cerró: se abrió en otro equipo o la cerró un administrador.");
    }
  }, []);

  function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    iniciarSesion(false);
  }

  async function iniciarSesion(cerrarOtraCaja: boolean) {
    setError("");
    setCargando(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ username, password, cerrarOtraCaja }),
      });

      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.elegirSede === true) {
          setSedesParaElegir({
            sedes: normalizarListaSedes(data.sedes),
            homeRoute: data.homeRoute || "/mesas",
          });
          setCargando(false);
          return;
        }
        await entrar(data.homeRoute || "/mesas");
      } else {
        const data = await res.json();
        setCajaAbierta(res.status === 409 && data.cajaAbierta ? data.cajaAbierta : null);
        if (!data.cajaAbierta) setError(data.error || "Credenciales incorrectas");
        setCargando(false);
      }
    } catch {
      setError("Error de conexión. Inténtalo de nuevo.");
      setCargando(false);
    }
  }

  async function entrar(homeRoute: string) {
    await refreshUser();
    router.push(homeRoute);
    router.refresh();
  }

  return (
    <div className="min-h-screen w-full bg-[#09090b] flex items-center justify-center p-6">
      <div className="w-full max-w-sm mx-auto space-y-8">
        <div className="space-y-2 pb-6 border-b border-zinc-800/80">
          <div className="flex items-center gap-2.5 text-indigo-400">
            <Store className="w-5 h-5" />
            <span className="text-xs font-semibold uppercase tracking-widest">
              WallPos
            </span>
          </div>
          <h1 className="text-2xl font-semibold text-zinc-100 tracking-tight">
            Iniciar sesión
          </h1>
          <p className="text-xs text-zinc-500">
            Ingresa con tu usuario asignado para acceder al sistema
          </p>
        </div>

        {sedesParaElegir ? (
          <div className="space-y-5">
            <ElegirSede
              sedes={sedesParaElegir.sedes}
              alElegir={() => entrar(sedesParaElegir.homeRoute)}
            />
            <button
              type="button"
              onClick={async () => {
                // La sesión ya existe sin sede: se cierra para volver a un login limpio
                await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
                setSedesParaElegir(null);
                setPassword("");
              }}
              className="w-full h-10 border border-zinc-800 hover:border-zinc-600 text-zinc-400 hover:text-zinc-200 text-xs font-semibold rounded-lg transition-colors"
            >
              Volver
            </button>
          </div>
        ) : cajaAbierta ? (
          <div role="alertdialog" aria-labelledby="caja-abierta" className="space-y-5">
            <div className="space-y-1.5">
              <h2 id="caja-abierta" className="text-sm font-semibold text-zinc-100">
                Ya hay una sesión de Caja abierta
              </h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {cajaAbierta.nombre} · {cajaAbierta.dispositivo || "Otro equipo"} ·{" "}
                {describirUltimoUso(cajaAbierta.ultimoAcceso)}
              </p>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Si entras aquí, esa sesión se cerrará y perderá lo que no haya guardado.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={cargando}
                onClick={() => setCajaAbierta(null)}
                className="flex-1 h-10 border border-zinc-800 hover:border-zinc-600 text-zinc-300 text-xs font-semibold rounded-lg transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={cargando}
                onClick={() => iniciarSesion(true)}
                className="flex-1 h-10 bg-zinc-100 hover:bg-white disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 text-xs font-semibold rounded-lg transition-colors"
              >
                {cargando ? "Entrando..." : "Cerrarla y entrar"}
              </button>
            </div>
          </div>
        ) : (
        <form onSubmit={handleLogin} className="space-y-5">
          {error && (
            <div className="border-l-2 border-red-500 pl-3 py-1 text-xs text-red-400">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider block">
              Usuario
            </label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Ingresa tu usuario"
                required
                className="w-full h-10 bg-zinc-950 border border-zinc-800 rounded-lg pl-9 pr-3 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider block">
              Contraseña
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                className="w-full h-10 bg-zinc-950 border border-zinc-800 rounded-lg pl-9 pr-3 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={cargando}
            className="w-full h-10 flex items-center justify-center gap-2 bg-zinc-100 hover:bg-white disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
          >
            {cargando ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verificando...</span>
              </>
            ) : (
              <>
                <span>Ingresar</span>
                <LogIn className="w-4 h-4" />
              </>
            )}
          </button>
        </form>
        )}
      </div>
    </div>
  );
}
