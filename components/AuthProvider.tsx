"use client";

import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { usePathname } from "next/navigation";
import { RolUsuario } from "@/types";

export interface ClientUser {
  _id: string;
  username: string;
  nombre: string;
  rol: RolUsuario;
  puedeEntregarObsequios?: boolean;
}

interface AuthContextValue {
  user: ClientUser | null;
  moduloCocinaActivo: boolean;
  propinaSugeridaPct: number;
  loading: boolean;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  moduloCocinaActivo: false,
  propinaSugeridaPct: 10,
  loading: true,
  refreshUser: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = useState<ClientUser | null>(null);
  const [moduloCocinaActivo, setModuloCocinaActivo] = useState<boolean>(false);
  const [propinaSugeridaPct, setPropinaSugeridaPct] = useState<number>(10);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user || null);
        setModuloCocinaActivo(Boolean(data.configuracionRestaurante?.moduloCocinaActivo));
        const pct = data.configuracionRestaurante?.propinaSugeridaPct;
        setPropinaSugeridaPct(typeof pct === "number" ? pct : 10);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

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
      value={{ user, moduloCocinaActivo, propinaSugeridaPct, loading, refreshUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
