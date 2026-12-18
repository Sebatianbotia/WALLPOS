import { leerDbCompartida, readDb, writeDb, generateId } from "@/lib/localdb";
import { AreaPreparacion, Producto } from "@/types";

const AREAS_VALIDAS: AreaPreparacion[] = ["cocina", "bar", "postres", "general"];

export const productosService = {
  obtenerTodos(): Producto[] {
    const db = leerDbCompartida();
    return db.productos || [];
  },

  obtenerPorId(id: string): Producto | null {
    const db = readDb();
    return db.productos.find((p) => p._id === id) || null;
  },

  crear(
    nombre: string,
    precio: number,
    gruposAcompanantes?: string[],
    opciones?: {
      descripcion?: string;
      categoriaId?: string;
      areaPreparacion?: AreaPreparacion;
      disponible?: boolean;
    }
  ): Producto {
    const db = readDb();
    const area =
      opciones?.areaPreparacion && AREAS_VALIDAS.includes(opciones.areaPreparacion)
        ? opciones.areaPreparacion
        : "cocina";

    const nuevo: Producto = {
      _id: generateId(),
      nombre: nombre.trim(),
      precio: Number(precio),
      descripcion: opciones?.descripcion?.trim() || undefined,
      categoriaId: opciones?.categoriaId?.trim() || undefined,
      areaPreparacion: area,
      disponible: opciones?.disponible !== false,
      gruposAcompanantes: Array.isArray(gruposAcompanantes) ? gruposAcompanantes : [],
    };
    db.productos.push(nuevo);
    writeDb(db);
    return nuevo;
  },

  actualizar(id: string, datos: Partial<Omit<Producto, "_id">>): Producto | null {
    const db = readDb();
    const index = db.productos.findIndex((p) => p._id === id);
    if (index === -1) return null;

    const actual = db.productos[index];
    const area =
      datos.areaPreparacion && AREAS_VALIDAS.includes(datos.areaPreparacion)
        ? datos.areaPreparacion
        : actual.areaPreparacion || "cocina";

    db.productos[index] = {
      ...actual,
      ...datos,
      nombre: datos.nombre !== undefined ? datos.nombre.trim() : actual.nombre,
      precio: datos.precio !== undefined ? Number(datos.precio) : actual.precio,
      descripcion:
        datos.descripcion !== undefined
          ? datos.descripcion.trim() || undefined
          : actual.descripcion,
      categoriaId:
        datos.categoriaId !== undefined
          ? datos.categoriaId || undefined
          : actual.categoriaId,
      areaPreparacion: area,
      disponible: datos.disponible !== undefined ? Boolean(datos.disponible) : actual.disponible !== false,
      gruposAcompanantes:
        datos.gruposAcompanantes !== undefined
          ? datos.gruposAcompanantes
          : actual.gruposAcompanantes || [],
    };

    writeDb(db);
    return db.productos[index];
  },

  eliminar(id: string): boolean {
    const db = readDb();
    const inicial = db.productos.length;
    db.productos = db.productos.filter((p) => p._id !== id);
    if (db.productos.length !== inicial) {
      writeDb(db);
      return true;
    }
    return false;
  },
};
