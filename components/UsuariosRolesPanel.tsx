"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Plus,
  Trash2,
  Loader2,
  ShieldCheck,
  UserCheck,
  UserX,
  KeyRound,
  MonitorSmartphone,
  LogOut,
  RefreshCw,
  ChevronDown,
  Building2,
} from "lucide-react";
import { RolUsuario, SesionUsuario, UsuarioPublico } from "@/types";
import { useAuth } from "@/components/AuthProvider";
import {
  ROLES_LISTA,
  asignarSedesUsuario,
  esSuperadmin,
  metaRol,
  obtenerMisSedes,
  type SedeResumida,
} from "@/lib/sedesCliente";

/** El backend de sedes agrega `sedeIds` a cada usuario (aún no está en types/index.ts). */
type UsuarioConSedes = UsuarioPublico & { sedeIds?: string[] };

function tiempoRelativo(iso: string): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (diffMin < 1) return "Ahora";
  if (diffMin < 60) return `Hace ${diffMin}m`;
  const h = Math.floor(diffMin / 60);
  if (h < 24) return `Hace ${h}h`;
  return `Hace ${Math.floor(h / 24)}d`;
}

export default function UsuariosRolesPanel() {
  const { user: yo, sedeActiva } = useAuth();
  const soySuperadmin = esSuperadmin(yo?.rol);
  // Roles que puedo ver y asignar: un admin no crea superadmins
  const rolesVisibles = ROLES_LISTA.filter((r) => r !== "superadmin" || soySuperadmin);
  const [usuarios, setUsuarios] = useState<UsuarioConSedes[]>([]);
  // Sedes que puedo asignar (las mías; el superadmin, todas). Con una sola, nada cambia en pantalla.
  const [sedesAsignables, setSedesAsignables] = useState<SedeResumida[]>([]);
  const variasSedes = sedesAsignables.length > 1;
  const [sedesNuevo, setSedesNuevo] = useState<string[]>([]);
  const [guardandoSedes, setGuardandoSedes] = useState<string | null>(null);
  const [sesiones, setSesiones] = useState<SesionUsuario[]>([]);
  const [sesionActualId, setSesionActualId] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  // Form crear usuario (desplegable)
  const [formAbierto, setFormAbierto] = useState(false);
  const [nombre, setNombre] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [rol, setRol] = useState<RolUsuario>("mesero");
  const [creando, setCreando] = useState(false);

  const cargarTodo = useCallback(async () => {
    setCargando(true);
    try {
      const [resUsers, resSesiones] = await Promise.all([
        fetch("/api/usuarios", { cache: "no-store" }),
        fetch("/api/auth/sesiones", { cache: "no-store" }),
      ]);
      if (resUsers.ok) {
        setUsuarios(await resUsers.json());
      }
      if (resSesiones.ok) {
        const dataSes = await resSesiones.json();
        setSesiones(dataSes.sesiones || []);
        setSesionActualId(dataSes.sesionActualId || null);
      }
    } catch {
      setError("No se pudieron cargar los usuarios.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargarTodo();
  }, [cargarTodo]);

  useEffect(() => {
    let vivo = true;
    obtenerMisSedes()
      .then((r) => vivo && setSedesAsignables(r.sedes))
      // Sin la ruta de sedes (una sola sede o backend viejo) la pantalla queda como antes
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);

  async function alternarSede(u: UsuarioConSedes, sedeId: string) {
    const actuales = u.sedeIds || [];
    const nuevas = actuales.includes(sedeId)
      ? actuales.filter((id) => id !== sedeId)
      : [...actuales, sedeId];
    if (nuevas.length === 0) {
      setError(`${u.nombre} debe quedar con al menos una sede.`);
      return;
    }
    setError("");
    setGuardandoSedes(u._id);
    try {
      // Solo las sedes que puedo asignar: las demás del usuario las conserva el servidor
      const mias = new Set(sedesAsignables.map((s) => s._id));
      await asignarSedesUsuario(u._id, mias.size ? nuevas.filter((id) => mias.has(id)) : nuevas);
      await cargarTodo();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron guardar las sedes");
    } finally {
      setGuardandoSedes(null);
    }
  }

  async function crearUsuario(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setCreando(true);
    try {
      const res = await fetch("/api/usuarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre,
          username,
          password,
          rol,
          // Sin elegir: la sede en la que estoy trabajando
          ...(variasSedes
            ? { sedeIds: sedesNuevo.length ? sedesNuevo : sedeActiva ? [sedeActiva._id] : [] }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error al crear usuario");
      setNombre("");
      setUsername("");
      setPassword("");
      setRol("mesero");
      setSedesNuevo([]);
      setFormAbierto(false);
      await cargarTodo();
    } catch (err: any) {
      setError(err?.message || "Error al crear usuario");
    } finally {
      setCreando(false);
    }
  }

  async function cambiarRol(id: string, nuevoRol: RolUsuario) {
    setError("");
    try {
      const res = await fetch(`/api/usuarios/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rol: nuevoRol }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error al cambiar rol");
      await cargarTodo();
    } catch (err: any) {
      setError(err?.message || "No se pudo cambiar el rol");
    }
  }

  async function toggleActivo(u: UsuarioPublico) {
    setError("");
    try {
      const res = await fetch(`/api/usuarios/${u._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activo: !u.activo }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error al actualizar estado");
      await cargarTodo();
    } catch (err: any) {
      setError(err?.message || "No se pudo actualizar el estado");
    }
  }

  async function cambiarPassword(u: UsuarioPublico) {
    const nueva = prompt(`Nueva contraseña para ${u.nombre} (mín. 4 caracteres):`);
    if (!nueva) return;
    setError("");
    try {
      const res = await fetch(`/api/usuarios/${u._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: nueva }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error al cambiar contraseña");
      alert("Contraseña actualizada correctamente.");
    } catch (err: any) {
      setError(err?.message || "No se pudo cambiar la contraseña");
    }
  }

  async function eliminarUsuario(u: UsuarioPublico) {
    if (!confirm(`¿Eliminar al usuario "${u.nombre}" (${u.username})?`)) return;
    setError("");
    try {
      const res = await fetch(`/api/usuarios/${u._id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error al eliminar usuario");
      await cargarTodo();
    } catch (err: any) {
      setError(err?.message || "No se pudo eliminar el usuario");
    }
  }

  async function cerrarSesionRemota(s: SesionUsuario) {
    if (!confirm(`¿Cerrar la sesión de ${s.nombre} (@${s.username})?`)) return;
    setError("");
    try {
      const res = await fetch(`/api/auth/sesiones?id=${encodeURIComponent(s._id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo cerrar la sesión");
      await cargarTodo();
    } catch (err: any) {
      setError(err?.message || "Error al cerrar sesión remota");
    }
  }

  return (
    <div className="space-y-8">
      {/* Descripción de Roles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-b border-zinc-800/80 pb-6">
        {rolesVisibles.map((r) => {
          const meta = metaRol(r);
          return (
            <div key={r} className="space-y-1">
              <span
                className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded border ${meta.badgeClass}`}
              >
                {meta.label}
              </span>
              <p className="text-[11px] text-zinc-400 leading-relaxed">{meta.descripcion}</p>
            </div>
          );
        })}
      </div>

      {error && (
        <div className="border-l-2 border-red-500 pl-3 py-1 text-xs text-red-300">{error}</div>
      )}

      {/* Crear nuevo usuario (desplegable) */}
      <div className="border-b border-zinc-800/80 pb-5">
        <button
          type="button"
          onClick={() => setFormAbierto((prev) => !prev)}
          className="w-full flex items-center justify-between gap-3 py-1 text-left group"
        >
          <span className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-400" />
            <span>Agregar Nuevo Usuario / Personal</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 group-hover:text-zinc-100 transition-colors">
            <span>{formAbierto ? "Ocultar" : "Desplegar"}</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-200 ${
                formAbierto ? "rotate-180" : ""
              }`}
            />
          </span>
        </button>

        {formAbierto && (
          <form onSubmit={crearUsuario} className="pt-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-zinc-400 block">
                  Nombre completo
                </label>
                <input
                  type="text"
                  required
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Ej: María Gómez"
                  className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-zinc-400 block">
                  Usuario
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Ej: mesero2"
                  className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-zinc-400 block">
                  Contraseña (mín. 4 caracteres)
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-zinc-400 block">
                  Rol asignado
                </label>
                <select
                  value={rol}
                  onChange={(e) => setRol(e.target.value as RolUsuario)}
                  className="w-full h-9 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100 focus:outline-none focus:border-zinc-500"
                >
                  <option value="mesero">Mesero</option>
                  <option value="cajero">Cajero</option>
                  <option value="cocina">Cocina / Bar</option>
                  <option value="admin">Administrador</option>
                  {soySuperadmin && <option value="superadmin">Super admin</option>}
                </select>
              </div>
            </div>

            {variasSedes && (
              <fieldset className="space-y-1.5">
                <legend className="text-[11px] font-medium text-zinc-400 mb-1.5">
                  Sedes donde trabaja{" "}
                  <span className="text-zinc-600">
                    (si no eliges, {sedeActiva?.nombre || "la sede actual"})
                  </span>
                </legend>
                <div className="flex flex-wrap gap-2">
                  {sedesAsignables.map((sd) => {
                    const marcada = sedesNuevo.includes(sd._id);
                    return (
                      <button
                        key={sd._id}
                        type="button"
                        aria-pressed={marcada}
                        onClick={() =>
                          setSedesNuevo((prev) =>
                            marcada ? prev.filter((x) => x !== sd._id) : [...prev, sd._id]
                          )
                        }
                        className={`h-8 px-3 rounded-lg border text-xs inline-flex items-center gap-1.5 ${
                          marcada
                            ? "border-indigo-500/60 bg-indigo-500/15 text-indigo-200"
                            : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        {sd.nombre}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormAbierto(false)}
                className="h-9 px-3 rounded-lg border border-zinc-800 hover:bg-zinc-800 text-xs text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creando}
                className="h-9 px-4 bg-zinc-100 hover:bg-white disabled:opacity-50 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5"
              >
                {creando ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>Crear Usuario</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Lista de Usuarios */}
      <div className="space-y-2 border-b border-zinc-800/80 pb-6">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
          Personal Registrado ({usuarios.length})
        </h3>
        {cargando ? (
          <div className="py-8 flex justify-center text-zinc-500">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/70">
            {usuarios.map((u) => (
              <div
                key={u._id}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-zinc-100">{u.nombre}</span>
                    <span className="text-zinc-500 font-mono">@{u.username}</span>
                    {esSuperadmin(u.rol) && (
                      <span className={`text-[10px] px-1.5 py-0.5 rounded border ${metaRol(u.rol).badgeClass}`}>
                        {metaRol(u.rol).label}
                      </span>
                    )}
                    {!u.activo && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 border border-red-500/30">
                        Inactivo
                      </span>
                    )}
                  </div>
                  {variasSedes && (
                    esSuperadmin(u.rol) ? (
                      <p className="mt-1.5 text-[11px] text-zinc-500">Todas las sedes</p>
                    ) : (
                      <div className="mt-1.5 flex flex-wrap gap-1.5" aria-label={`Sedes de ${u.nombre}`}>
                        {sedesAsignables.map((sd) => {
                          const tiene = (u.sedeIds || []).includes(sd._id);
                          return (
                            <button
                              key={sd._id}
                              type="button"
                              aria-pressed={tiene}
                              disabled={guardandoSedes === u._id}
                              onClick={() => alternarSede(u, sd._id)}
                              title={tiene ? `Quitar de ${sd.nombre}` : `Agregar a ${sd.nombre}`}
                              className={`h-7 px-2 rounded-md border text-[11px] inline-flex items-center gap-1 disabled:opacity-50 ${
                                tiene
                                  ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-200"
                                  : "border-zinc-800 text-zinc-500 hover:text-zinc-300"
                              }`}
                            >
                              <Building2 className="w-3 h-3" />
                              {sd.nombre}
                            </button>
                          );
                        })}
                      </div>
                    )
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={u.rol}
                    // Un admin no puede cambiar el rol del dueño
                    disabled={esSuperadmin(u.rol) && !soySuperadmin}
                    onChange={(e) => cambiarRol(u._id, e.target.value as RolUsuario)}
                    className="h-8 bg-zinc-950 border border-zinc-800 rounded-lg px-2 text-xs text-zinc-200 disabled:opacity-60"
                  >
                    {(soySuperadmin || esSuperadmin(u.rol)) && (
                      <option value="superadmin">Super admin</option>
                    )}
                    <option value="admin">Administrador</option>
                    <option value="cajero">Cajero</option>
                    <option value="mesero">Mesero</option>
                    <option value="cocina">Cocina / Bar</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => cambiarPassword(u)}
                    title="Cambiar contraseña"
                    className="h-8 px-2.5 rounded-lg border border-zinc-800 hover:bg-zinc-800 text-zinc-300 inline-flex items-center gap-1"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleActivo(u)}
                    title={u.activo ? "Desactivar usuario" : "Activar usuario"}
                    className={`h-8 px-2.5 rounded-lg border inline-flex items-center gap-1 ${
                      u.activo
                        ? "border-emerald-500/30 text-emerald-300 bg-emerald-500/10"
                        : "border-zinc-800 text-zinc-400 bg-zinc-950"
                    }`}
                  >
                    {u.activo ? (
                      <UserCheck className="w-3.5 h-3.5" />
                    ) : (
                      <UserX className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => eliminarUsuario(u)}
                    title="Eliminar usuario"
                    className="h-8 px-2.5 rounded-lg border border-zinc-800 hover:border-red-500/40 text-zinc-400 hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sesiones Activas */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
              <MonitorSmartphone className="w-4 h-4 text-emerald-400" />
              <span>Sesiones Activas ({sesiones.length})</span>
            </h3>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Control de terminales conectadas (Admin, Mesero, Cajero). Puedes cerrar sesiones remotas si es necesario.
            </p>
          </div>
          <button
            type="button"
            onClick={cargarTodo}
            className="h-8 px-2.5 rounded-lg border border-zinc-800 hover:bg-zinc-800 text-xs text-zinc-300 inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Actualizar</span>
          </button>
        </div>

        {sesiones.length === 0 ? (
          <p className="text-xs text-zinc-500 py-4">
            No hay sesiones registradas todavía (se registran al iniciar sesión).
          </p>
        ) : (
          <div className="divide-y divide-zinc-800/70">
            {sesiones.map((s) => {
              const esActual = sesionActualId === s._id;
              const roleMeta = metaRol(s.rol);
              return (
                <div
                  key={s._id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                      <span className="font-medium text-zinc-100">{s.nombre}</span>
                      <span className="text-zinc-500 font-mono">@{s.username}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded border ${roleMeta.badgeClass}`}
                      >
                        {roleMeta.label}
                      </span>
                      {esActual && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                          Esta sesión
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-500 pl-4">
                      {s.dispositivo || "Terminal"} · Última actividad: {tiempoRelativo(s.ultimoAcceso)}
                    </p>
                  </div>

                  {!esActual && (
                    <button
                      type="button"
                      onClick={() => cerrarSesionRemota(s)}
                      className="h-8 px-2.5 rounded-lg border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-xs inline-flex items-center gap-1.5"
                    >
                      <LogOut className="w-3 h-3" />
                      <span>Cerrar sesión</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
