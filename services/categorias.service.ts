import { leerDbCompartida, readDb, writeDb, generateId } from "@/lib/localdb";
import { CategoriaProducto } from "@/types";

export const categoriasService = {
  obtenerTodas(): CategoriaProducto[] {
    const db = leerDbCompartida();
    return [...(db.categorias || [])].sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99));
  },

  crear(datos: { nombre: string; color?: string; orden?: number }): CategoriaProducto {
    const nombre = datos.nombre?.trim();
    if (!nombre) {
      throw new Error("El nombre de la categoría es obligatorio.");
    }
    const db = readDb();
    const categorias = db.categorias || [];
    const nueva: CategoriaProducto = {
      _id: generateId(),
      nombre,
      color: datos.color || "zinc",
      orden: typeof datos.orden === "number" ? datos.orden : categorias.length + 1,
    };
    db.categorias = [...categorias, nueva];
    writeDb(db);
    return nueva;
  },

  actualizar(
    id: string,
    datos: Partial<Omit<CategoriaProducto, "_id">>
  ): CategoriaProducto | null {
    const db = readDb();
    const categorias = db.categorias || [];
    const idx = categorias.findIndex((c) => c._id === id);
    if (idx === -1) return null;

    categorias[idx] = {
      ...categorias[idx],
      ...datos,
      nombre: datos.nombre !== undefined ? datos.nombre.trim() || categorias[idx].nombre : categorias[idx].nombre,
    };
    db.categorias = categorias;
    writeDb(db);
    return categorias[idx];
  },

  eliminar(id: string): boolean {
    const db = readDb();
    const categorias = db.categorias || [];
    const inicial = categorias.length;
    db.categorias = categorias.filter((c) => c._id !== id);
    if (db.categorias.length !== inicial) {
      // Desvincular productos que usaban esta categoría
      db.productos = db.productos.map((p) =>
        p.categoriaId === id ? { ...p, categoriaId: undefined } : p
      );
      writeDb(db);
      return true;
    }
    return false;
  },
};
