"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function HistorialRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/ventas");
  }, [router]);

  return (
    <div className="min-h-screen bg-[#09090b] flex flex-col items-center justify-center gap-3 text-zinc-400">
      <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
      <p className="text-xs">Redirigiendo a Registro de Ventas...</p>
    </div>
  );
}
