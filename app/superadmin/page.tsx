"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Crown, Loader2 } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { esSuperadmin } from "@/lib/sedesCliente";
import { getHomeRouteForRole } from "@/lib/roles";
import PanelSedes from "@/components/superadmin/PanelSedes";
import PanelUsuariosSedes from "@/components/superadmin/PanelUsuariosSedes";
import PanelCopiarMenu from "@/components/superadmin/PanelCopiarMenu";
import PanelResumen from "@/components/superadmin/PanelResumen";

const PESTANAS = [
  { id: "sedes", label: "Sedes" },
  { id: "usuarios", label: "Usuarios y sedes" },
  { id: "menu", label: "Copiar menú" },
  { id: "resumen", label: "Resumen" },
] as const;

type Pestana = (typeof PESTANAS)[number]["id"];

export default function SuperadminPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [pestana, setPestana] = useState<Pestana>("sedes");
  const permitido = esSuperadmin(user?.rol);

  // Solo el dueño entra; a cualquier otro se le devuelve a su pantalla de inicio
  useEffect(() => {
    if (!loading && user && !permitido) router.replace(getHomeRouteForRole(user.rol));
  }, [loading, user, permitido, router]);

  if (!permitido) {
    return (
      <div className="min-h-screen flex items-center justify-center text-zinc-500">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col pb-24 md:pb-12">
      <header className="sticky top-0 z-20 bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-800/70 px-4 pt-6 pb-0 sm:px-6 md:px-10 md:pt-7">
        <div className="max-w-5xl mx-auto">
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-zinc-100 flex items-center gap-2">
            <Crown className="w-5 h-5 text-fuchsia-400" />
            <span>Super admin</span>
          </h1>
          <p className="text-xs text-zinc-500 mt-1">
            Sedes, personal por sede, copia de menús y resumen de todas las sedes
          </p>

          <nav className="flex items-center gap-5 md:gap-6 mt-5 overflow-x-auto [scrollbar-width:none]">
            {PESTANAS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPestana(p.id)}
                className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                  pestana === p.id
                    ? "border-zinc-100 text-zinc-100"
                    : "border-transparent text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {p.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-6 sm:px-6 md:px-10 md:py-8">
        {pestana === "resumen" && <PanelResumen />}
        {pestana === "sedes" && <PanelSedes />}
        {pestana === "usuarios" && <PanelUsuariosSedes />}
        {pestana === "menu" && <PanelCopiarMenu />}
      </main>
    </div>
  );
}
