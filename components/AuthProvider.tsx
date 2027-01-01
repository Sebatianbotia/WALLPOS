"use client";

import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { usePathname } from "next/navigation";
import { RolUsuario } from "@/types";
import {
  EVENTO_ELEGIR_SEDE,
  fijarSedePestana,
  instalarAvisoElegirSede,
  sedesDesdeMe,
  tomarAvisoPendiente,
  type AvisoElegirSede,
  type SedeResumida,
} from "@/lib/sedesCliente";

// Antes que cualquier página pida datos: así un 409 "elige sede" siempre se detecta
instalarAvisoElegirSede();

export interface ClientUser {
  _id: string;
  username: string;
  nombre: string;
  /** Puede llegar "superadmin" aunque RolUsuario aún no lo tenga: usar los ayudantes de lib/sedesCliente. */
  rol: RolUsuario;
  puedeEntregarObsequios?: boolean;
}

/** Selector de sede abierto: obligatorio cuando la sesión aún no tiene sede. */
export interface SelectorSedeEstado {
  obligatorio: boolean;
  sedes: SedeResumida[];
  /** Motivo del servidor (ej. "sedeDesactivada") para explicar por qué no hay sedes. */
  motivo?: string;
}

interface AuthContextValue {
  user: ClientUser | null;
  moduloCocinaActivo: boolean;
  propinaSugeridaPct: number;
  loading: boolean;
  refreshUser: () => Promise<void>;
  /** Sede de la sesión; null si el servidor no la informa (una sola sede). */
  sedeActiva: SedeResumida | null;
  /** Sedes a las que el usuario puede cambiar; vacío o una sola = sin selector. */
  sedes: SedeResumida[];
  /** En el sistema hay más de una sede (aunque el usuario tenga solo una): se muestra su nombre. */
  hayVariasSedes: boolean;
  selectorSede: SelectorSedeEstado | null;
  abrirSelectorSede: (obligatorio?: boolean, sedes?: SedeResumida[], motivo?: string) => void;
  cerrarSelectorSede: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  moduloCocinaActivo: false,
  propinaSugeridaPct: 10,
  loading: true,
  refreshUser: async () => {},
  sedeActiva: null,
  sedes: [],
  hayVariasSedes: false,
  selectorSede: null,
  abrirSelectorSede: () => {},
  cerrarSelectorSede: () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = useState<ClientUser | null>(null);
  const [moduloCocinaActivo, setModuloCocinaActivo] = useState<boolean>(false);
  const [propinaSugeridaPct, setPropinaSugeridaPct] = useState<number>(10);
  const [loading, setLoading] = useState(true);
  const [sedeActiva, setSedeActiva] = useState<SedeResumida | null>(null);
  const [sedes, setSedes] = useState<SedeResumida[]>([]);
  const [hayVariasSedes, setHayVariasSedes] = useState(false);
  const [selectorSede, setSelectorSede] = useState<SelectorSedeEstado | null>(null);

  const abrirSelectorSede = useCallback((obligatorio = false, lista: SedeResumida[] = [], motivo?: string) => {
    setSelectorSede((prev) =>
      // Un aviso obligatorio no se rebaja a opcional
      prev?.obligatorio && !obligatorio
        ? prev
        : { obligatorio, sedes: lista.length ? lista : prev?.sedes || [], motivo: motivo ?? prev?.motivo }
    );
  }, []);
  const cerrarSelectorSede = useCallback(() => {
    setSelectorSede((prev) => (prev?.obligatorio ? prev : null));
  }, []);

  // Cualquier ruta que responda 409 "elige sede" abre el selector, sin tocar cada página
  useEffect(() => {
    const avisar = (aviso: AvisoElegirSede) => {
      tomarAvisoPendiente();
      if (window.location.pathname === "/login") return;
      abrirSelectorSede(true, aviso.sedes || [], aviso.motivo);
    };
    const pendiente = tomarAvisoPendiente();
    if (pendiente) avisar(pendiente);
    const alEvento = (e: Event) => avisar((e as CustomEvent<AvisoElegirSede>).detail || { sedes: [] });
    window.addEventListener(EVENTO_ELEGIR_SEDE, alEvento);
    return () => window.removeEventListener(EVENTO_ELEGIR_SEDE, alEvento);
  }, [abrirSelectorSede]);

  const refreshUser = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user || null);
        setModuloCocinaActivo(Boolean(data.configuracionRestaurante?.moduloCocinaActivo));
        const pct = data.configuracionRestaurante?.propinaSugeridaPct;
        setPropinaSugeridaPct(typeof pct === "number" ? pct : 10);
        const infoSedes = sedesDesdeMe(data);
        setSedeActiva(infoSedes.sedeActiva);
        setSedes(infoSedes.sedes);
        setHayVariasSedes(infoSedes.hayVariasSedes);
        // Desde aquí cada /api/* de esta pestaña lleva su sede (X-Sede)
        fijarSedePestana(infoSedes.sedeActiva?._id ?? null);
        if (infoSedes.elegirSede && window.location.pathname !== "/login") {
          abrirSelectorSede(true, infoSedes.sedes, infoSedes.motivo);
        }
      } else {
        setUser(null);
        // 409 con elegirSede: el aviso central ya abrió el selector
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [abrirSelectorSede]);

  useEffect(() => {
    if (pathname === "/login") {
      setLoading(false);
      return;
    }
    if (!user) {
      refreshUser();
    }
  }, [pathname, user, refreshUser]);

  return (
    <AuthContext.Provider
      value={{
        user,
        moduloCocinaActivo,
        propinaSugeridaPct,
        loading,
        refreshUser,
        sedeActiva,
        sedes,
        hayVariasSedes,
        selectorSede,
        abrirSelectorSede,
        cerrarSelectorSede,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
