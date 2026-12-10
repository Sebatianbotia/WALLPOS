"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  Search,
  Plus,
  Edit2,
  Trash2,
  X,
  Loader2,
  Check,
  ShoppingBag,
  Receipt,
} from "lucide-react";
import Link from "next/link";
import { Producto, GrupoAcompanante, CategoriaProducto, AreaPreparacion } from "@/types";
import { formatearMoneda } from "@/lib/formatters";
import CategoriasMenuPanel from "@/components/CategoriasMenuPanel";

export default function PaginaProductos() {
  const [pestaña, setPestaña] = useState<"productos" | "categorias" | "acompanantes">("productos");

  // Estado Productos
  const [productos, setProductos] = useState<Producto[]>([]);
  const [categorias, setCategorias] = useState<CategoriaProducto[]>([]);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState("");
  const [categoriaFiltro, setCategoriaFiltro] = useState("");

  // Estado Grupos de Acompañantes
  const [grupos, setGrupos] = useState<GrupoAcompanante[]>([]);
  const [cargandoGrupos, setCargandoGrupos] = useState(true);

  // Crear Producto Form
  const [nombre, setNombre] = useState("");
  const [precio, setPrecio] = useState("");
  const [categoriaIdCrear, setCategoriaIdCrear] = useState("");
  const [areaCrear, setAreaCrear] = useState<AreaPreparacion>("cocina");
  const [gruposSeleccionadosCrear, setGruposSeleccionadosCrear] = useState<string[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [mostrarModalCrear, setMostrarModalCrear] = useState(false);

  // Editar Producto
  const [editando, setEditando] = useState<Producto | null>(null);
  const [editNombre, setEditNombre] = useState("");
  const [editPrecio, setEditPrecio] = useState("");
  const [editCategoriaId, setEditCategoriaId] = useState("");
  const [editArea, setEditArea] = useState<AreaPreparacion>("cocina");
  const [editGrupos, setEditGrupos] = useState<string[]>([]);
  const [guardandoEdit, setGuardandoEdit] = useState(false);

  // Eliminar Producto
  const [eliminandoId, setEliminandoId] = useState<string | null>(null);

  // Modal Grupo Acompañante (Crear / Editar)
  const [modalGrupo, setModalGrupo] = useState<{
    abierto: boolean;
    esEdicion: boolean;
    id?: string;
    nombre: string;
    opciones: string[];
    nuevaOpcionTexto: string;
  }>({
    abierto: false,
    esEdicion: false,
    nombre: "",
    opciones: [],
    nuevaOpcionTexto: "",
  });
  const [guardandoGrupo, setGuardandoGrupo] = useState(false);
  const [eliminandoGrupoId, setEliminandoGrupoId] = useState<string | null>(null);

  // Cargar Productos
  const cargarProductos = useCallback(async () => {
    setCargando(true);
    try {
      const res = await fetch("/api/productos");
      if (res.ok) {
        const data = await res.json();
        setProductos(data || []);
      }
    } catch {
      console.error("Error al cargar productos.");
    } finally {
      setCargando(false);
    }
  }, []);

  // Cargar Acompañantes
  const cargarGrupos = useCallback(async () => {
    setCargandoGrupos(true);
    try {
      const res = await fetch("/api/acompanantes");
      if (res.ok) {
        const data = await res.json();
        setGrupos(data || []);
      }
    } catch {
      console.error("Error al cargar grupos de acompañantes.");
    } finally {
      setCargandoGrupos(false);
    }
  }, []);

  const cargarCategorias = useCallback(async () => {
    try {
      const res = await fetch("/api/categorias");
      if (res.ok) {
        setCategorias((await res.json()) || []);
      }
    } catch {
      console.error("Error al cargar categorías.");
    }
  }, []);

  useEffect(() => {
    cargarProductos();
    cargarGrupos();
    cargarCategorias();
  }, [cargarProductos, cargarGrupos, cargarCategorias]);

  const productosFiltrados = useMemo(() => {
    const q = busqueda.toLowerCase().trim();
    return productos.filter((p) => {
      if (categoriaFiltro === "sin_categoria" && p.categoriaId) return false;
      if (categoriaFiltro && categoriaFiltro !== "sin_categoria" && p.categoriaId !== categoriaFiltro) {
        return false;
      }
      if (q && !p.nombre.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [productos, busqueda, categoriaFiltro]);

  // Manejo de toggle de grupo en modal crear
  function toggleGrupoCrear(grupoId: string) {
    setGruposSeleccionadosCrear((prev) =>
      prev.includes(grupoId) ? prev.filter((id) => id !== grupoId) : [...prev, grupoId]
    );
  }

  // Manejo de toggle de grupo en modal editar
  function toggleGrupoEditar(grupoId: string) {
    setEditGrupos((prev) =>
      prev.includes(grupoId) ? prev.filter((id) => id !== grupoId) : [...prev, grupoId]
    );
  }

  async function agregarProducto(e: React.FormEvent) {
    e.preventDefault();
    if (!nombre.trim() || !precio) return;
    setGuardando(true);
    try {
      const res = await fetch("/api/productos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: nombre.trim(),
          precio: parseFloat(precio),
          categoriaId: categoriaIdCrear || undefined,
          areaPreparacion: areaCrear,
          gruposAcompanantes: gruposSeleccionadosCrear,
        }),
      });
      if (res.ok) {
        setNombre("");
        setPrecio("");
        setCategoriaIdCrear("");
        setAreaCrear("cocina");
        setGruposSeleccionadosCrear([]);
        setMostrarModalCrear(false);
        await cargarProductos();
      } else {
        alert("Error al registrar el producto.");
      }
    } catch {
      alert("Error de conexión al guardar el producto.");
    } finally {
      setGuardando(false);
    }
  }

  function abrirEdicion(producto: Producto) {
    setEditando(producto);
    setEditNombre(producto.nombre);
    setEditPrecio(String(producto.precio));
    setEditCategoriaId(producto.categoriaId || "");
    setEditArea(producto.areaPreparacion || "cocina");
    setEditGrupos(Array.isArray(producto.gruposAcompanantes) ? producto.gruposAcompanantes : []);
  }

  function cerrarEdicion() {
    setEditando(null);
    setEditNombre("");
    setEditPrecio("");
    setEditGrupos([]);
  }

  async function guardarEdicion(e: React.FormEvent) {
    e.preventDefault();
    if (!editando || !editNombre.trim() || !editPrecio) return;
    setGuardandoEdit(true);
    try {
      const res = await fetch(`/api/productos/${editando._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: editNombre.trim(),
          precio: parseFloat(editPrecio),
          categoriaId: editCategoriaId || undefined,
          areaPreparacion: editArea,
          gruposAcompanantes: editGrupos,
        }),
      });
      if (res.ok) {
        cerrarEdicion();
        await cargarProductos();
      } else {
        alert("Error al actualizar producto.");
      }
    } catch {
      alert("Error de conexión al actualizar.");
    } finally {
      setGuardandoEdit(false);
    }
  }

  async function toggleDisponible(prod: Producto) {
    try {
      const res = await fetch(`/api/productos/${prod._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ disponible: prod.disponible === false }),
      });
      if (res.ok) {
        await cargarProductos();
      }
    } catch {
      alert("Error al cambiar disponibilidad.");
    }
  }

  async function eliminarProducto(id: string, nombreProducto: string) {
    if (!confirm(`¿Estás seguro de eliminar "${nombreProducto}" del catálogo?`)) return;
    setEliminandoId(id);
    try {
      const res = await fetch(`/api/productos/${id}`, { method: "DELETE" });
      if (res.ok) {
        await cargarProductos();
      } else {
        alert("No se pudo eliminar el producto.");
      }
    } catch {
      alert("Error al eliminar producto.");
    } finally {
      setEliminandoId(null);
    }
  }

  // ACOMPAÑANTES: Abrir Crear
  function abrirModalNuevoGrupo() {
    setModalGrupo({
      abierto: true,
      esEdicion: false,
      nombre: "",
      opciones: [],
      nuevaOpcionTexto: "",
    });
  }

  // ACOMPAÑANTES: Abrir Editar
  function abrirModalEditarGrupo(g: GrupoAcompanante) {
    setModalGrupo({
      abierto: true,
      esEdicion: true,
      id: g._id,
      nombre: g.nombre,
      opciones: [...g.opciones],
      nuevaOpcionTexto: "",
    });
  }

  function agregarOpcionAlGrupo() {
    const texto = modalGrupo.nuevaOpcionTexto.trim();
    if (!texto) return;
    if (modalGrupo.opciones.includes(texto)) {
      alert("Esta opción ya existe en la lista.");
      return;
    }
    setModalGrupo((prev) => ({
      ...prev,
      opciones: [...prev.opciones, texto],
      nuevaOpcionTexto: "",
    }));
  }

  function quitarOpcionDelGrupo(index: number) {
    setModalGrupo((prev) => ({
      ...prev,
      opciones: prev.opciones.filter((_, i) => i !== index),
    }));
  }

  async function guardarGrupoAcompanante(e: React.FormEvent) {
    e.preventDefault();
    if (!modalGrupo.nombre.trim()) {
      alert("El nombre del grupo es obligatorio.");
      return;
    }
    if (modalGrupo.opciones.length === 0) {
      alert("Debes agregar al menos una opción o sabor al grupo.");
      return;
    }

    setGuardandoGrupo(true);
    try {
      if (modalGrupo.esEdicion && modalGrupo.id) {
        const res = await fetch(`/api/acompanantes/${modalGrupo.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nombre: modalGrupo.nombre.trim(),
            opciones: modalGrupo.opciones,
          }),
        });
        if (res.ok) {
          setModalGrupo((prev) => ({ ...prev, abierto: false }));
          await cargarGrupos();
          await cargarProductos();
        } else {
          alert("Error al actualizar el grupo.");
        }
      } else {
        const res = await fetch("/api/acompanantes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nombre: modalGrupo.nombre.trim(),
            opciones: modalGrupo.opciones,
          }),
        });
        if (res.ok) {
          setModalGrupo((prev) => ({ ...prev, abierto: false }));
          await cargarGrupos();
        } else {
          alert("Error al crear el grupo.");
        }
      }
    } catch {
      alert("Error al procesar el grupo.");
    } finally {
      setGuardandoGrupo(false);
    }
  }

  async function eliminarGrupoAcompanante(id: string, nombreGrupo: string) {
    if (!confirm(`¿Eliminar el grupo "${nombreGrupo}"? Los productos que lo tenían asignado ya no lo incluirán.`)) {
      return;
    }
    setEliminandoGrupoId(id);
    try {
      const res = await fetch(`/api/acompanantes/${id}`, { method: "DELETE" });
      if (res.ok) {
        await cargarGrupos();
        await cargarProductos();
      } else {
        alert("No se pudo eliminar el grupo.");
      }
    } catch {
      alert("Error al eliminar el grupo.");
    } finally {
      setEliminandoGrupoId(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col pb-24 md:pb-10">
      {/* Header minimalista */}
      <header className="sticky top-0 z-20 bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-800/80 px-4 pt-4 pb-0 md:px-8">
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
                Catálogo de Productos
              </h1>
              <p className="text-xs text-zinc-500 mt-0.5">
                Administración de productos, precios y acompañantes
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/"
                className="h-9 inline-flex items-center gap-2 px-3 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap"
                title="Ir al Punto de Venta"
              >
                <ShoppingBag className="w-3.5 h-3.5 text-zinc-400" />
                <span>Punto de Venta</span>
              </Link>
              <Link
                href="/ventas"
                className="h-9 inline-flex items-center gap-2 px-3 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap"
                title="Ver registro de ventas y reportes"
              >
                <Receipt className="w-3.5 h-3.5 text-zinc-400" />
                <span>Historial</span>
              </Link>
              {pestaña === "productos" ? (
                <button
                  onClick={() => setMostrarModalCrear(true)}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-medium bg-zinc-100 hover:bg-white text-zinc-950 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nuevo Producto</span>
                </button>
              ) : (
                <button
                  onClick={abrirModalNuevoGrupo}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-medium bg-zinc-100 hover:bg-white text-zinc-950 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nuevo Grupo</span>
                </button>
              )}
            </div>
          </div>

          {/* Pestañas subrayadas minimalistas */}
          <nav className="flex items-center gap-6 mt-4">
            <button
              type="button"
              onClick={() => setPestaña("productos")}
              className={`pb-3 text-xs font-medium border-b-2 transition-colors ${
                pestaña === "productos"
                  ? "border-zinc-100 text-zinc-100"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Menú ({productos.length})
            </button>
            <button
              type="button"
              onClick={() => setPestaña("categorias")}
              className={`pb-3 text-xs font-medium border-b-2 transition-colors ${
                pestaña === "categorias"
                  ? "border-zinc-100 text-zinc-100"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Categorías ({categorias.length})
            </button>
            <button
              type="button"
              onClick={() => setPestaña("acompanantes")}
              className={`pb-3 text-xs font-medium border-b-2 transition-colors ${
                pestaña === "acompanantes"
                  ? "border-zinc-100 text-zinc-100"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Acompañantes / Opciones ({grupos.length})
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content (Sin cards) */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 md:px-8 space-y-6">
        {pestaña === "productos" ? (
          <>
            {/* Barra de búsqueda y filtro por categoría */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-zinc-800/80">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full sm:w-auto">
                <div className="relative w-full sm:w-72">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500" />
                  <input
                    type="text"
                    placeholder="Buscar producto por nombre..."
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    className="w-full h-9 bg-zinc-900/50 border border-zinc-800/90 rounded-lg pl-9 pr-8 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-600 focus:bg-zinc-900 transition-colors"
                  />
                  {busqueda && (
                    <button
                      onClick={() => setBusqueda("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <select
                  value={categoriaFiltro}
                  onChange={(e) => setCategoriaFiltro(e.target.value)}
                  className="h-9 bg-zinc-900/50 border border-zinc-800/90 rounded-lg px-3 text-xs text-zinc-200 focus:outline-none focus:border-zinc-600 focus:bg-zinc-900 transition-colors"
                >
                  <option value="">Todas las categorías</option>
                  {categorias.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.nombre}
                    </option>
                  ))}
                  <option value="sin_categoria">Sin categoría</option>
                </select>
              </div>

              <div className="text-xs text-zinc-500">
                Total en catálogo:{" "}
                <strong className="text-zinc-200 font-medium tabular-nums">
                  {productos.length}
                </strong>{" "}
                productos
              </div>
            </div>

            {/* Tabla de Productos plana */}
            <section>
              {cargando ? (
                <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-500">
                  <Loader2 className="w-6 h-6 animate-spin text-zinc-400" />
                  <p className="text-xs">Cargando productos...</p>
                </div>
              ) : productosFiltrados.length === 0 ? (
                <div className="py-16 text-center space-y-2">
                  <h3 className="text-sm font-medium text-zinc-300">
                    {productos.length === 0 ? "No hay productos registrados" : "No hay coincidencias"}
                  </h3>
                  <p className="text-xs text-zinc-500">
                    {productos.length === 0
                      ? "Comienza creando tu primer producto con su precio y opciones."
                      : `No se encontraron productos para "${busqueda}".`}
                  </p>
                  {productos.length === 0 && (
                    <div className="pt-2">
                      <button
                        onClick={() => setMostrarModalCrear(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-zinc-100 hover:bg-white text-zinc-950 rounded-lg transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Crear Producto</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-zinc-800 text-zinc-500 font-medium uppercase tracking-wider text-[11px]">
                      <tr>
                        <th className="py-3 pr-4">Producto</th>
                        <th className="py-3 px-4">Categoría / Área</th>
                        <th className="py-3 px-4">Acompañantes</th>
                        <th className="py-3 px-4">Estado</th>
                        <th className="py-3 px-4 text-right">Precio Unitario</th>
                        <th className="py-3 pl-4 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {productosFiltrados.map((prod) => {
                        const gruposDelProd = (prod.gruposAcompanantes || [])
                          .map((gid) => grupos.find((g) => g._id === gid))
                          .filter(Boolean) as GrupoAcompanante[];
                        const catNombre = categorias.find((c) => c._id === prod.categoriaId)?.nombre;
                        const disponible = prod.disponible !== false;

                        return (
                          <tr key={prod._id} className="hover:bg-zinc-900/40 transition-colors">
                            <td className="py-3.5 pr-4 font-medium text-zinc-100">
                              {prod.nombre}
                            </td>
                            <td className="py-3.5 px-4 text-zinc-400">
                              <span>{catNombre || "Sin categoría"}</span>
                              <span className="text-[11px] text-zinc-500 block capitalize">
                                {prod.areaPreparacion || "cocina"}
                              </span>
                            </td>
                            <td className="py-3.5 px-4">
                              {gruposDelProd.length > 0 ? (
                                <span className="text-xs text-zinc-400 leading-relaxed">
                                  {gruposDelProd.map((g, idx) => (
                                    <span key={g._id} title={g.opciones.join(", ")}>
                                      {idx > 0 && (
                                        <span className="mx-1.5 text-zinc-600">·</span>
                                      )}
                                      <span className="text-zinc-300 hover:text-zinc-100 transition-colors">
                                        {g.nombre}
                                      </span>
                                    </span>
                                  ))}
                                </span>
                              ) : (
                                <span className="text-[11px] text-zinc-600">
                                  Venta directa
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <button
                                type="button"
                                onClick={() => toggleDisponible(prod)}
                                className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                                  disponible
                                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                                    : "bg-red-500/15 text-red-400 border-red-500/30"
                                }`}
                              >
                                {disponible ? "Disponible" : "Agotado"}
                              </button>
                            </td>
                            <td className="py-3.5 px-4 text-right font-semibold tabular-nums text-emerald-400 text-sm">
                              {formatearMoneda(prod.precio)}
                            </td>
                            <td className="py-3.5 pl-4 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  onClick={() => abrirEdicion(prod)}
                                  className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
                                  title="Editar producto"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  disabled={eliminandoId === prod._id}
                                  onClick={() => eliminarProducto(prod._id, prod.nombre)}
                                  className="p-1.5 rounded-md text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50"
                                  title="Eliminar producto"
                                >
                                  {eliminandoId === prod._id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : pestaña === "categorias" ? (
          <CategoriasMenuPanel categorias={categorias} onRecargar={cargarCategorias} />
        ) : (
          /* PESTAÑA 2: GRUPOS DE ACOMPAÑANTES (SIN CARDS) */
          <div className="space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-zinc-800/80">
              <div>
                <h2 className="text-sm font-medium text-zinc-100">
                  Grupos de Acompañantes y Opciones
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5 max-w-2xl">
                  Define opciones como Siropes, Perlas Explosivas o Bordes y asígnalos a
                  tus productos.
                </p>
              </div>

              <button
                onClick={abrirModalNuevoGrupo}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-medium bg-zinc-100 hover:bg-white text-zinc-950 rounded-lg transition-colors shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nuevo Grupo</span>
              </button>
            </div>

            {cargandoGrupos ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-500">
                <Loader2 className="w-6 h-6 animate-spin text-zinc-400" />
                <p className="text-xs">Cargando grupos de acompañantes...</p>
              </div>
            ) : grupos.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <h3 className="text-sm font-medium text-zinc-300">
                  No hay grupos de acompañantes
                </h3>
                <p className="text-xs text-zinc-500">
                  Crea grupos como &quot;Siropes&quot;, &quot;Perlas Explosivas&quot; o &quot;Bordes&quot; con sus sabores.
                </p>
                <div className="pt-2">
                  <button
                    onClick={abrirModalNuevoGrupo}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-zinc-100 hover:bg-white text-zinc-950 rounded-lg transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Crear primer grupo</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-zinc-800/70">
                {grupos.map((g) => {
                  const asignados = productos.filter((p) =>
                    p.gruposAcompanantes?.includes(g._id)
                  ).length;
                  return (
                    <div
                      key={g._id}
                      className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-zinc-900/30 px-2 -mx-2 rounded-lg transition-colors"
                    >
                      <div className="space-y-2 min-w-0 flex-1">
                        <div className="flex items-baseline gap-3">
                          <h3 className="text-sm font-medium text-zinc-100">{g.nombre}</h3>
                          <span className="text-[11px] text-zinc-500">
                            {g.opciones.length} opciones · {asignados} producto(s)
                          </span>
                        </div>

                        <p className="text-xs text-zinc-400 leading-relaxed">
                          {g.opciones.join(" · ")}
                        </p>
                      </div>

                      <div className="inline-flex items-center gap-1 shrink-0 self-end md:self-center">
                        <button
                          onClick={() => abrirModalEditarGrupo(g)}
                          className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
                          title="Editar grupo"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          disabled={eliminandoGrupoId === g._id}
                          onClick={() => eliminarGrupoAcompanante(g._id, g.nombre)}
                          className="p-1.5 rounded-md text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50"
                          title="Eliminar grupo"
                        >
                          {eliminandoGrupoId === g._id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* MODAL CREAR PRODUCTO */}
      {mostrarModalCrear && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl max-w-lg w-full p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div>
                <h3 className="text-base font-semibold text-zinc-100">Nuevo Producto</h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Registra el producto y sus acompañantes
                </p>
              </div>
              <button
                onClick={() => setMostrarModalCrear(false)}
                className="text-zinc-500 hover:text-zinc-300 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={agregarProducto} className="space-y-4">
              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                  Nombre del Producto
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Soda 14oz, Soda 16oz, Cerveza..."
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                  Precio de Venta ($)
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  step="any"
                  placeholder="Ej. 7000"
                  value={precio}
                  onChange={(e) => setPrecio(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                    Categoría
                  </label>
                  <select
                    value={categoriaIdCrear}
                    onChange={(e) => setCategoriaIdCrear(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100"
                  >
                    <option value="">Sin categoría</option>
                    {categorias.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                    Área de Preparación
                  </label>
                  <select
                    value={areaCrear}
                    onChange={(e) => setAreaCrear(e.target.value as AreaPreparacion)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100"
                  >
                    <option value="cocina">Cocina</option>
                    <option value="bar">Bar / Bebidas</option>
                    <option value="postres">Postres</option>
                    <option value="general">General</option>
                  </select>
                </div>
              </div>

              {/* ASIGNACIÓN DE GRUPOS DE ACOMPAÑANTES */}
              <div className="pt-3 border-t border-zinc-800 space-y-2">
                <label className="text-xs font-medium text-zinc-300 block">
                  Acompañantes que incluye este producto
                </label>
                <p className="text-[11px] text-zinc-500">
                  Marca los grupos de opciones que se deberán seleccionar al vender este producto.
                </p>

                {grupos.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-2">
                    No tienes grupos de acompañantes creados. Puedes crearlos en la pestaña &quot;Acompañantes&quot;.
                  </p>
                ) : (
                  <div className="divide-y divide-zinc-800/70 max-h-44 overflow-y-auto pr-1">
                    {grupos.map((g) => {
                      const seleccionado = gruposSeleccionadosCrear.includes(g._id);
                      return (
                        <button
                          key={g._id}
                          type="button"
                          onClick={() => toggleGrupoCrear(g._id)}
                          className="w-full text-left py-2.5 text-xs flex items-center justify-between gap-3 hover:bg-zinc-800/30 px-1.5 rounded-md transition-colors"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-zinc-200 block">{g.nombre}</span>
                            <span className="text-[11px] text-zinc-500 block truncate max-w-xs">
                              {g.opciones.join(", ")}
                            </span>
                          </div>
                          <div
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                              seleccionado
                                ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                                : "border-zinc-700 bg-zinc-950"
                            }`}
                          >
                            {seleccionado && <Check className="w-3 h-3" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex gap-2 justify-end pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setMostrarModalCrear(false)}
                  className="py-2 px-4 border border-zinc-800 hover:bg-zinc-800 text-zinc-300 text-xs font-medium rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardando}
                  className="py-2 px-4 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {guardando && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Guardar Producto</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDITAR PRODUCTO */}
      {editando && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl max-w-lg w-full p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-100">Editar Producto</h3>
              <button onClick={cerrarEdicion} className="text-zinc-500 hover:text-zinc-300 p-1">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={guardarEdicion} className="space-y-4">
              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                  Nombre del Producto
                </label>
                <input
                  type="text"
                  required
                  value={editNombre}
                  onChange={(e) => setEditNombre(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                  Precio de Venta ($)
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  step="any"
                  value={editPrecio}
                  onChange={(e) => setEditPrecio(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                    Categoría
                  </label>
                  <select
                    value={editCategoriaId}
                    onChange={(e) => setEditCategoriaId(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100"
                  >
                    <option value="">Sin categoría</option>
                    {categorias.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                    Área de Preparación
                  </label>
                  <select
                    value={editArea}
                    onChange={(e) => setEditArea(e.target.value as AreaPreparacion)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100"
                  >
                    <option value="cocina">Cocina</option>
                    <option value="bar">Bar / Bebidas</option>
                    <option value="postres">Postres</option>
                    <option value="general">General</option>
                  </select>
                </div>
              </div>

              {/* ASIGNACIÓN DE GRUPOS DE ACOMPAÑANTES EN EDICIÓN */}
              <div className="pt-3 border-t border-zinc-800 space-y-2">
                <label className="text-xs font-medium text-zinc-300 block">
                  Acompañantes que incluye este producto
                </label>
                <p className="text-[11px] text-zinc-500">
                  Marca o desmarca los grupos que aplican a este producto.
                </p>

                {grupos.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-2">
                    No tienes grupos de acompañantes creados.
                  </p>
                ) : (
                  <div className="divide-y divide-zinc-800/70 max-h-44 overflow-y-auto pr-1">
                    {grupos.map((g) => {
                      const seleccionado = editGrupos.includes(g._id);
                      return (
                        <button
                          key={g._id}
                          type="button"
                          onClick={() => toggleGrupoEditar(g._id)}
                          className="w-full text-left py-2.5 text-xs flex items-center justify-between gap-3 hover:bg-zinc-800/30 px-1.5 rounded-md transition-colors"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-zinc-200 block">{g.nombre}</span>
                            <span className="text-[11px] text-zinc-500 block truncate max-w-xs">
                              {g.opciones.join(", ")}
                            </span>
                          </div>
                          <div
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                              seleccionado
                                ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                                : "border-zinc-700 bg-zinc-950"
                            }`}
                          >
                            {seleccionado && <Check className="w-3 h-3" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex gap-2 justify-end pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={cerrarEdicion}
                  className="py-2 px-4 border border-zinc-800 hover:bg-zinc-800 text-zinc-300 text-xs font-medium rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoEdit}
                  className="py-2 px-4 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {guardandoEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Guardar Cambios</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL CREAR / EDITAR GRUPO DE ACOMPAÑANTES */}
      {modalGrupo.abierto && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl max-w-md w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div>
                <h3 className="text-base font-semibold text-zinc-100">
                  {modalGrupo.esEdicion ? "Editar Grupo de Acompañantes" : "Nuevo Grupo de Acompañantes"}
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Define el nombre del grupo y sus sabores/opciones
                </p>
              </div>
              <button
                onClick={() => setModalGrupo((prev) => ({ ...prev, abierto: false }))}
                className="text-zinc-500 hover:text-zinc-300 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={guardarGrupoAcompanante} className="space-y-4">
              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                  Nombre del Grupo
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Siropes, Perlas Explosivas, Bordes..."
                  value={modalGrupo.nombre}
                  onChange={(e) => setModalGrupo((prev) => ({ ...prev, nombre: e.target.value }))}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                  Agregar Opciones / Sabores
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Ej. Fresa, Maracuyá, Sal Tajín..."
                    value={modalGrupo.nuevaOpcionTexto}
                    onChange={(e) => setModalGrupo((prev) => ({ ...prev, nuevaOpcionTexto: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        agregarOpcionAlGrupo();
                      }
                    }}
                    className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                  />
                  <button
                    type="button"
                    onClick={agregarOpcionAlGrupo}
                    className="px-3 py-2 border border-zinc-800 hover:bg-zinc-800 text-zinc-200 text-xs font-medium rounded-lg transition-colors"
                  >
                    Agregar
                  </button>
                </div>
              </div>

              {/* Lista de opciones añadidas */}
              <div>
                <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider block mb-1.5">
                  Opciones en este grupo ({modalGrupo.opciones.length})
                </label>
                {modalGrupo.opciones.length === 0 ? (
                  <p className="text-xs text-zinc-600 italic">No has agregado opciones aún.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pt-1">
                    {modalGrupo.opciones.map((opc, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs bg-zinc-950 border border-zinc-800 text-zinc-200"
                      >
                        <span>{opc}</span>
                        <button
                          type="button"
                          onClick={() => quitarOpcionDelGrupo(idx)}
                          className="text-zinc-500 hover:text-red-400"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex gap-2 justify-end pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setModalGrupo((prev) => ({ ...prev, abierto: false }))}
                  className="py-2 px-4 border border-zinc-800 hover:bg-zinc-800 text-zinc-300 text-xs font-medium rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoGrupo}
                  className="py-2 px-4 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {guardandoGrupo && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{modalGrupo.esEdicion ? "Guardar Cambios" : "Crear Grupo"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
