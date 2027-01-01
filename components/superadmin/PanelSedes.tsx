"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, Loader2, Pencil, Plus, Power, RefreshCw, X } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { crearSede, editarSede, listarSedesAdmin, type DatosSede, type Sede } from "@/lib/sedesCliente";

const VACIO: DatosSede = { nombre: "", direccion: "", telefono: "", nit: "" };

const claseInput =
  "w-full h-10 bg-zinc-950 border border-zinc-800 rounded-lg px-3 text-sm md:text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500";

/** Pestaña Sedes: listar, crear, editar y activar/desactivar. */
export default function PanelSedes() {
  const { refreshUser } = useAuth();
  const [sedes, setSedes] = useState<Sede[] | null>(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  // null = formulario cerrado; "" = sede nueva; id = editando esa sede
  const [editando, setEditando] = useState<string | null>(null);
  const [form, setForm] = useState<DatosSede>(VACIO);
  const [guardando, setGuardando] = useState(false);
  const [cambiandoEstado, setCambiandoEstado] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      setSedes(await listarSedesAdmin());
      // El selector de sede de la barra lateral también debe ver la sede nueva o desactivada
      refreshUser().catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar las sedes.");
      setSedes((prev) => prev ?? []);
    }
  }, [refreshUser]);

  useEffect(() => {
    let vivo = true;
    listarSedesAdmin()
      .then((l) => vivo && setSedes(l))
      .catch((e) => {
        if (!vivo) return;
        setError(e instanceof Error ? e.message : "No se pudieron cargar las sedes.");
        setSedes([]);
      });
    return () => {
      vivo = false;
    };
  }, []);

  function abrirNueva() {
    setError("");
    setAviso("");
    setForm(VACIO);
    setEditando("");
  }

  function abrirEdicion(s: Sede) {
    setError("");
    setAviso("");
    setForm({ nombre: s.nombre, direccion: s.direccion || "", telefono: s.telefono || "", nit: s.nit || "" });
    setEditando(s._id);
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    const datos: DatosSede = {
      nombre: form.nombre.trim(),
      direccion: form.direccion?.trim() || "",
      telefono: form.telefono?.trim() || "",
      nit: form.nit?.trim() || "",
    };
    if (!datos.nombre) {
      setError("La sede necesita un nombre.");
      return;
    }
    setError("");
    setGuardando(true);
    try {
      if (editando) {
        await editarSede(editando, datos);
        setAviso(`Sede "${datos.nombre}" actualizada.`);
      } else {
        await crearSede(datos);
        setAviso(`Sede "${datos.nombre}" creada con mesas y configuración por defecto. El menú empieza vacío: cópialo desde otra sede en "Copiar menú".`);
      }
      setEditando(null);
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la sede.");
    } finally {
      setGuardando(false);
    }
  }

  async function alternarActiva(s: Sede) {
    if (s.activa) {
      const ok = confirm(
        `¿Desactivar la sede "${s.nombre}"?\n\nSu personal no podrá trabajar en ella hasta que la actives de nuevo. Sus ventas y datos se conservan.`
      );
      if (!ok) return;
    }
    setError("");
    setAviso("");
    setCambiandoEstado(s._id);
    try {
      await editarSede(s._id, { activa: !s.activa });
      setAviso(s.activa ? `Sede "${s.nombre}" desactivada.` : `Sede "${s.nombre}" activada.`);
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cambiar el estado de la sede.");
    } finally {
      setCambiandoEstado(null);
    }
  }

  const campo = (k: keyof DatosSede, label: string, placeholder: string, extra?: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label className="space-y-1 block">
      <span className="text-[11px] font-medium text-zinc-400 block">{label}</span>
      <input
        value={form[k] || ""}
        onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))}
        placeholder={placeholder}
        className={claseInput}
        {...extra}
      />
    </label>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">Sedes ({sedes?.length ?? 0})</h2>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Cada sede tiene sus propias mesas, menú, precios, caja y ventas.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={cargar}
            className="h-9 px-3 rounded-lg border border-zinc-800 hover:bg-zinc-800 text-xs text-zinc-300 inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualizar</span>
          </button>
          <button
            type="button"
            onClick={abrirNueva}
            className="h-9 px-3.5 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nueva sede</span>
          </button>
        </div>
      </div>

      {error && <div className="border-l-2 border-red-500 pl-3 py-1 text-xs text-red-300">{error}</div>}
      {aviso && <div className="border-l-2 border-emerald-500 pl-3 py-1 text-xs text-emerald-300">{aviso}</div>}

      {editando !== null && (
        <form onSubmit={guardar} className="border border-zinc-800 rounded-xl bg-zinc-900/30 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-zinc-100">{editando ? "Editar sede" : "Nueva sede"}</h3>
            <button
              type="button"
              onClick={() => setEditando(null)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
              aria-label="Cerrar formulario"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {campo("nombre", "Nombre", "Ej: Sede Norte", { required: true, maxLength: 80, id: "sede-nombre" })}
            {campo("nit", "NIT", "Ej: 900.123.456-7", { maxLength: 40 })}
            {campo("direccion", "Dirección", "Ej: Calle 10 # 5-20", { maxLength: 160 })}
            {campo("telefono", "Teléfono", "Ej: 300 123 4567", { maxLength: 40, inputMode: "tel" })}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditando(null)}
              className="h-10 md:h-9 px-3 rounded-lg border border-zinc-800 hover:bg-zinc-800 text-xs text-zinc-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="h-10 md:h-9 px-4 bg-zinc-100 hover:bg-white disabled:opacity-50 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
            >
              {guardando && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{editando ? "Guardar cambios" : "Crear sede"}</span>
            </button>
          </div>
        </form>
      )}

      {sedes === null ? (
        <div className="py-10 flex justify-center text-zinc-500">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : sedes.length === 0 ? (
        <p className="text-xs text-zinc-500 py-4">No hay sedes para mostrar.</p>
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {sedes.map((s) => (
            <li
              key={s._id}
              className={`border rounded-xl p-4 space-y-3 ${
                s.activa ? "border-zinc-800 bg-zinc-900/30" : "border-zinc-800/60 bg-zinc-950 opacity-75"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex items-start gap-2.5">
                  <Building2 className="w-4 h-4 mt-0.5 text-indigo-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-zinc-100 truncate">{s.nombre}</p>
                    <span
                      className={`inline-block mt-1 text-[10px] px-1.5 py-0.5 rounded border ${
                        s.activa
                          ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
                          : "bg-red-500/10 text-red-300 border-red-500/30"
                      }`}
                    >
                      {s.activa ? "Activa" : "Inactiva"}
                    </span>
                  </div>
                </div>
              </div>
              <dl className="text-[11px] text-zinc-400 space-y-0.5">
                <div className="flex gap-1.5">
                  <dt className="text-zinc-600 shrink-0">Dirección:</dt>
                  <dd className="truncate">{s.direccion || "—"}</dd>
                </div>
                <div className="flex gap-1.5">
                  <dt className="text-zinc-600 shrink-0">Teléfono:</dt>
                  <dd className="truncate">{s.telefono || "—"}</dd>
                </div>
                <div className="flex gap-1.5">
                  <dt className="text-zinc-600 shrink-0">NIT:</dt>
                  <dd className="truncate">{s.nit || "—"}</dd>
                </div>
                {s.usuarios !== undefined && (
                  <div className="flex gap-1.5">
                    <dt className="text-zinc-600 shrink-0">Personal:</dt>
                    <dd>{s.usuarios} {s.usuarios === 1 ? "usuario" : "usuarios"}</dd>
                  </div>
                )}
              </dl>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => abrirEdicion(s)}
                  className="flex-1 h-9 rounded-lg border border-zinc-800 hover:bg-zinc-800 text-xs text-zinc-300 inline-flex items-center justify-center gap-1.5"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Editar</span>
                </button>
                <button
                  type="button"
                  disabled={cambiandoEstado === s._id}
                  onClick={() => alternarActiva(s)}
                  className={`flex-1 h-9 rounded-lg border text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-50 ${
                    s.activa
                      ? "border-red-500/30 text-red-300 hover:bg-red-500/10"
                      : "border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10"
                  }`}
                >
                  {cambiandoEstado === s._id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Power className="w-3.5 h-3.5" />
                  )}
                  <span>{s.activa ? "Desactivar" : "Activar"}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
