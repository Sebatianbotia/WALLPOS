"use client";

import { useState } from "react";
import { Plus, Trash2, Loader2, Tag } from "lucide-react";
import { CategoriaProducto } from "@/types";

interface Props {
  categorias: CategoriaProducto[];
  onRecargar: () => Promise<void>;
}

export default function CategoriasMenuPanel({ categorias, onRecargar }: Props) {
  const [nombre, setNombre] = useState("");
  const [guardando, setGuardando] = useState(false);

  async function crearCategoria(e: React.FormEvent) {
    e.preventDefault();
    if (!nombre.trim() || guardando) return;
    setGuardando(true);
    try {
      const res = await fetch("/api/categorias", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: nombre.trim() }),
      });
      if (res.ok) {
        setNombre("");
        await onRecargar();
      } else {
        const err = await res.json();
        alert(err.error || "Error al crear categoría");
      }
    } finally {
      setGuardando(false);
    }
  }

  async function eliminarCategoria(cat: CategoriaProducto) {
    if (!confirm(`¿Eliminar la categoría "${cat.nombre}"?`)) return;
    const res = await fetch(`/api/categorias/${cat._id}`, { method: "DELETE" });
    if (res.ok) {
      await onRecargar();
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={crearCategoria} className="flex gap-2">
        <input
          type="text"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          placeholder="Nueva categoría (ej: Sopas, Parrilla, Cócteles)"
          className="flex-1 h-9 bg-zinc-900/60 border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100 placeholder-zinc-500"
        />
        <button
          type="submit"
          disabled={guardando}
          className="h-9 px-4 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
        >
          {guardando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
          <span>Agregar</span>
        </button>
      </form>

      <div className="divide-y divide-zinc-800/70">
        {categorias.map((c) => (
          <div key={c._id} className="py-3 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <Tag className="w-3.5 h-3.5 text-zinc-500" />
              <span className="font-medium text-zinc-100">{c.nombre}</span>
            </div>
            <button
              type="button"
              onClick={() => eliminarCategoria(c)}
              className="text-zinc-500 hover:text-red-400 p-1"
              title="Eliminar categoría"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
