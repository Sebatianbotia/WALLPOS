"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Building2, Loader2, RefreshCw, Search } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import {
  ROLES_LISTA,
  actualizarUsuarioAdmin,
  esSuperadmin,
  listarSedesAdmin,
  listarUsuariosAdmin,
  metaRol,
  type RolCliente,
  type Sede,
  type UsuarioConSedes,
} from "@/lib/sedesCliente";

/** Pestaña Usuarios y sedes: todos los usuarios, sus sedes (varias) y su rol. */
export default function PanelUsuariosSedes() {
  const { user: yo } = useAuth();
  const [usuarios, setUsuarios] = useState<UsuarioConSedes[] | null>(null);
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [busqueda, setBusqueda] = useState("");
  const [filtroSede, setFiltroSede] = useState("todas");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const [u, s] = await Promise.allSettled([listarUsuariosAdmin(), listarSedesAdmin()]);
    if (u.status === "fulfilled") setUsuarios(u.value);
    else {
      setUsuarios((prev) => prev ?? []);
      setError(u.reason instanceof Error ? u.reason.message : "No se pudieron cargar los usuarios.");
    }
    if (s.status === "fulfilled") setSedes(s.value);
  }, []);

  useEffect(() => {
    let vivo = true;
    Promise.allSettled([listarUsuariosAdmin(), listarSedesAdmin()]).then(([u, s]) => {
      if (!vivo) return;
      if (u.status === "fulfilled") setUsuarios(u.value);
      else {
        setUsuarios([]);
        setError(u.reason instanceof Error ? u.reason.message : "No se pudieron cargar los usuarios.");
      }
      if (s.status === "fulfilled") setSedes(s.value);
    });
    return () => {
      vivo = false;
    };
  }, []);

  const nombreSede = useMemo(() => new Map(sedes.map((s) => [s._id, s.nombre])), [sedes]);

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return (usuarios || []).filter((u) => {
      if (q && !u.nombre.toLowerCase().includes(q) && !u.username.toLowerCase().includes(q)) return false;
      if (filtroSede !== "todas" && !esSuperadmin(u.rol) && !u.sedeIds.includes(filtroSede)) return false;
      return true;
    });
  }, [usuarios, busqueda, filtroSede]);

  async function guardar(u: UsuarioConSedes, cambios: { sedeIds?: string[]; rol?: RolCliente }) {
    setError("");
    setGuardando(u._id);
    try {
      await actualizarUsuarioAdmin(u._id, cambios);
      // Se refleja al instante; luego se confirma con lo que guardó el servidor
      setUsuarios((prev) => (prev || []).map((x) => (x._id === u._id ? { ...x, ...cambios } : x)));
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el cambio.");
    } finally {
      setGuardando(null);
    }
  }

  function alternarSede(u: UsuarioConSedes, sedeId: string) {
    const nuevas = u.sedeIds.includes(sedeId) ? u.sedeIds.filter((x) => x !== sedeId) : [...u.sedeIds, sedeId];
    if (nuevas.length === 0) {
      setError(`${u.nombre} debe quedar con al menos una sede.`);
      return;
    }
    guardar(u, { sedeIds: nuevas });
  }

  function cambiarRol(u: UsuarioConSedes, rol: RolCliente) {
    if (rol === u.rol) return;
    if (rol === "superadmin" && !confirm(`¿Dar a ${u.nombre} el rol Super admin?\n\nTendrá acceso total a todas las sedes, incluida esta pantalla.`)) return;
    if (u._id === yo?._id && !confirm("Vas a quitarte el rol Super admin y perderás el acceso a esta pantalla. ¿Continuar?")) return;
    guardar(u, { rol });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre o usuario"
            aria-label="Buscar usuario"
            className="w-full h-10 bg-zinc-950 border border-zinc-800 rounded-lg pl-9 pr-3 text-sm md:text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
          />
        </div>
        <div className="flex gap-2">
          <select
            value={filtroSede}
            onChange={(e) => setFiltroSede(e.target.value)}
            aria-label="Filtrar por sede"
            className="flex-1 sm:flex-none h-10 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-sm md:text-xs text-zinc-200"
          >
            <option value="todas">Todas las sedes</option>
            {sedes.map((s) => (
              <option key={s._id} value={s._id}>
                {s.nombre}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={cargar}
            title="Actualizar"
            aria-label="Actualizar"
            className="h-10 px-3 rounded-lg border border-zinc-800 hover:bg-zinc-800 text-zinc-300 inline-flex items-center"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {error && <div className="border-l-2 border-red-500 pl-3 py-1 text-xs text-red-300">{error}</div>}

      <p className="text-[11px] text-zinc-500">
        El rol es el mismo en todas las sedes del usuario. El Super admin entra a todas las sedes. Toca una sede para
        agregarla o quitarla.
      </p>

      {usuarios === null ? (
        <div className="py-10 flex justify-center text-zinc-500">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : visibles.length === 0 ? (
        <p className="text-xs text-zinc-500 py-4">No hay usuarios que coincidan.</p>
      ) : (
        <ul className="divide-y divide-zinc-800/70 border-y border-zinc-800/70">
          {visibles.map((u) => {
            const meta = metaRol(u.rol);
            const ocupado = guardando === u._id;
            // Sedes que el usuario tiene pero que ya no existen en la lista: se muestran para no perderlas de vista
            const huerfanas = u.sedeIds.filter((id) => !nombreSede.has(id));
            return (
              <li key={u._id} className="py-3.5 flex flex-col md:flex-row md:items-start gap-3 text-xs">
                <div className="min-w-0 md:w-56 shrink-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-zinc-100">{u.nombre}</span>
                    {!u.activo && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 border border-red-500/30">
                        Inactivo
                      </span>
                    )}
                    {ocupado && <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-500" />}
                  </div>
                  <span className="text-zinc-500 font-mono">@{u.username}</span>
                </div>

                <div className="flex-1 min-w-0">
                  {esSuperadmin(u.rol) ? (
                    <p className="text-[11px] text-zinc-400 py-1.5">Todas las sedes</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {sedes.map((s) => {
                        const tiene = u.sedeIds.includes(s._id);
                        return (
                          <button
                            key={s._id}
                            type="button"
                            aria-pressed={tiene}
                            disabled={ocupado}
                            onClick={() => alternarSede(u, s._id)}
                            title={tiene ? `Quitar de ${s.nombre}` : `Agregar a ${s.nombre}`}
                            className={`h-8 px-2.5 rounded-md border text-[11px] inline-flex items-center gap-1 disabled:opacity-50 ${
                              tiene
                                ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-200"
                                : "border-zinc-800 text-zinc-500 hover:text-zinc-300"
                            } ${!s.activa ? "line-through decoration-zinc-600" : ""}`}
                          >
                            <Building2 className="w-3 h-3" />
                            {s.nombre}
                          </button>
                        );
                      })}
                      {huerfanas.map((id) => (
                        <span key={id} className="h-8 px-2.5 rounded-md border border-zinc-800 text-[11px] text-zinc-600 inline-flex items-center">
                          Sede {id}
                        </span>
                      ))}
                      {u.sedeIds.length === 0 && (
                        <span className="text-[11px] text-amber-300 py-1.5">Sin sede: no puede entrar</span>
                      )}
                    </div>
                  )}
                </div>

                <select
                  value={u.rol}
                  disabled={ocupado}
                  onChange={(e) => cambiarRol(u, e.target.value as RolCliente)}
                  aria-label={`Rol de ${u.nombre}`}
                  className={`h-9 md:h-8 w-full md:w-40 shrink-0 bg-zinc-950 border rounded-lg px-2 text-xs ${meta.badgeClass}`}
                >
                  {ROLES_LISTA.map((r) => (
                    <option key={r} value={r} className="bg-zinc-950 text-zinc-200">
                      {metaRol(r).label}
                    </option>
                  ))}
                </select>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
