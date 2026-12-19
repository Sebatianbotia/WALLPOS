"use client";

import { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { CategoriaProducto } from "@/types";

// Múltiplo de 2, 3 y 4: llena las filas en cualquier ancho de pantalla
const PRODUCTOS_POR_PAGINA = 12;

/** Divide la lista en páginas. Al cambiar `filtro` (categoría o búsqueda) vuelve a la primera. */
export function usePaginacion<T>(lista: T[], filtro: string) {
  const [filtroActual, setFiltroActual] = useState(filtro);
  const [elegida, setElegida] = useState(1);
  if (filtroActual !== filtro) {
    setFiltroActual(filtro);
    setElegida(1);
  }
  const total = Math.max(1, Math.ceil(lista.length / PRODUCTOS_POR_PAGINA));
  const pagina = Math.min(elegida, total);
  const inicio = (pagina - 1) * PRODUCTOS_POR_PAGINA;
  return {
    visibles: lista.slice(inicio, inicio + PRODUCTOS_POR_PAGINA),
    pagina,
    total,
    irA: setElegida,
  };
}

export function SelectorCategoria({
  categorias,
  valor,
  onChange,
}: {
  categorias: CategoriaProducto[];
  valor: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="relative sm:w-56 shrink-0">
      <select
        aria-label="Categoría"
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        className="w-full h-9 appearance-none bg-zinc-900 border border-zinc-800 rounded-lg pl-3 pr-9 text-xs font-medium text-zinc-100 truncate focus:outline-none focus:border-zinc-600 [color-scheme:dark]"
      >
        <option value="todas">Todas las categorías</option>
        {categorias.map((c) => (
          <option key={c._id} value={c._id}>
            {c.nombre}
          </option>
        ))}
      </select>
      <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500 pointer-events-none" />
    </div>
  );
}

export function Paginacion({
  pagina,
  total,
  irA,
}: {
  pagina: number;
  total: number;
  irA: (pagina: number) => void;
}) {
  if (total <= 1) return null;
  const clase =
    "h-10 px-4 inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed";
  return (
    <nav aria-label="Páginas de productos" className="flex items-center justify-between gap-3">
      <button
        type="button"
        disabled={pagina === 1}
        onClick={() => irA(pagina - 1)}
        className={clase}
      >
        <ChevronLeft className="w-4 h-4" />
        Anterior
      </button>
      <span aria-live="polite" className="text-xs tabular-nums text-zinc-400">
        Página {pagina} de {total}
      </span>
      <button
        type="button"
        disabled={pagina === total}
        onClick={() => irA(pagina + 1)}
        className={clase}
      >
        Siguiente
        <ChevronRight className="w-4 h-4" />
      </button>
    </nav>
  );
}
