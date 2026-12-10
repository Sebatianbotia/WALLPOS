import { readDb, writeDb, generateId } from "@/lib/localdb";
import { GrupoAcompanante } from "@/types";

export const acompanantesService = {
  obtenerTodos(): GrupoAcompanante[] {
    const db = readDb();
    return db.gruposAcompanantes || [];
  },

  obtenerPorId(id: string): GrupoAcompanante | null {
    const db = readDb();
    return (db.gruposAcompanantes || []).find((g) => g._id === id) || null;
  },

  crear(nombre: string, opciones: string[]): GrupoAcompanante {
    const db = readDb();
    if (!Array.isArray(db.gruposAcompanantes)) {
      db.gruposAcompanantes = [];
    }

    const opcionesLimpias = opciones
      .map((o) => o.trim())
      .filter((o) => o.length > 0);

    const nuevo: GrupoAcompanante = {
      _id: generateId(),
      nombre: nombre.trim(),
      opciones: opcionesLimpias,
    };

    db.gruposAcompanantes.push(nuevo);
    writeDb(db);
    return nuevo;
  },

  actualizar(
    id: string,
    datos: Partial<Omit<GrupoAcompanante, "_id">>
  ): GrupoAcompanante | null {
    const db = readDb();
    if (!Array.isArray(db.gruposAcompanantes)) {
      db.gruposAcompanantes = [];
    }

    const index = db.gruposAcompanantes.findIndex((g) => g._id === id);
    if (index === -1) return null;

    const actual = db.gruposAcompanantes[index];
    const opcionesLimpias = datos.opciones
      ? datos.opciones.map((o) => o.trim()).filter((o) => o.length > 0)
      : actual.opciones;

    db.gruposAcompanantes[index] = {
      ...actual,
      nombre: datos.nombre !== undefined ? datos.nombre.trim() : actual.nombre,
      opciones: opcionesLimpias,
    };

    writeDb(db);
    return db.gruposAcompanantes[index];
  },

  eliminar(id: string): boolean {
    const db = readDb();
    if (!Array.isArray(db.gruposAcompanantes)) return false;

    const inicial = db.gruposAcompanantes.length;
    db.gruposAcompanantes = db.gruposAcompanantes.filter((g) => g._id !== id);

    // También desasociar este grupo de los productos que lo tengan
    if (Array.isArray(db.productos)) {
      db.productos.forEach((p) => {
        if (p.gruposAcompanantes) {
          p.gruposAcompanantes = p.gruposAcompanantes.filter((gid) => gid !== id);
        }
      });
    }

    if (db.gruposAcompanantes.length !== inicial) {
      writeDb(db);
      return true;
    }
    return false;
  },
};
