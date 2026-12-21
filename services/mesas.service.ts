import { leerDbCompartida, readDb, writeDb, generateId, generateOrderCode } from "@/lib/localdb";
import { anotarCambio, Autor } from "@/lib/auditoria";
import { ElementoPlano, Mesa, OrdenMesa, TipoElementoPlano, ZonaMesa } from "@/types";

const ELEMENTO_PRESETS: Record<TipoElementoPlano, { etiqueta: string; ancho: number; alto: number }> = {
  caja: { etiqueta: "Caja", ancho: 140, alto: 68 },
  entrada: { etiqueta: "Entrada", ancho: 120, alto: 52 },
  cocina: { etiqueta: "Cocina", ancho: 200, alto: 92 },
  barra: { etiqueta: "Barra", ancho: 220, alto: 68 },
  banos: { etiqueta: "Baños", ancho: 120, alto: 68 },
  muro: { etiqueta: "Muro / Separador", ancho: 200, alto: 28 },
};

export const mesasService = {
  obtenerMapa(): {
    zonas: ZonaMesa[];
    mesas: Mesa[];
    elementosPlano: ElementoPlano[];
    ordenesActivas: OrdenMesa[];
  } {
    const db = leerDbCompartida();
    const zonas = [...(db.zonas || [])].sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99));
    const mesas = [...(db.mesas || [])];
    const elementosPlano = [...(db.elementosPlano || [])];
    const ordenesActivas = (db.ordenes || []).filter(
      (o) => o.estado === "abierta" || o.estado === "cuenta_pedida"
    );
    return { zonas, mesas, elementosPlano, ordenesActivas };
  },

  obtenerPorId(id: string): Mesa | null {
    const db = readDb();
    return (db.mesas || []).find((m) => m._id === id) || null;
  },

  crearZona(nombre: string): ZonaMesa {
    const limpio = nombre?.trim();
    if (!limpio) throw new Error("El nombre de la zona es obligatorio.");
    const db = readDb();
    const zonas = db.zonas || [];
    const nueva: ZonaMesa = {
      _id: generateId(),
      nombre: limpio,
      orden: zonas.length + 1,
    };
    db.zonas = [...zonas, nueva];
    writeDb(db);
    return nueva;
  },

  eliminarZona(id: string): boolean {
    const db = readDb();
    const zonas = db.zonas || [];
    if (zonas.length <= 1) {
      throw new Error("Debe existir al menos una zona en el restaurante.");
    }
    const tieneMesas = (db.mesas || []).some((m) => m.zonaId === id);
    if (tieneMesas) {
      throw new Error("No puedes eliminar una zona que tiene mesas asignadas.");
    }
    const inicial = zonas.length;
    db.zonas = zonas.filter((z) => z._id !== id);
    if (db.zonas.length !== inicial) {
      writeDb(db);
      return true;
    }
    return false;
  },

  crearMesa(datos: { nombre: string; zonaId: string; posX?: number; posY?: number }): Mesa {
    const nombre = datos.nombre?.trim();
    if (!nombre) throw new Error("El nombre de la mesa es obligatorio.");

    const db = readDb();
    const zonaExiste = (db.zonas || []).some((z) => z._id === datos.zonaId);
    const zonaId = zonaExiste ? datos.zonaId : db.zonas?.[0]?._id || "zona-salon";

    const mesasEnZona = db.mesas.filter((m) => m.zonaId === zonaId);
    const idx = mesasEnZona.length;
    const defaultX = 20 + (idx % 4) * 200;
    const defaultY = 20 + Math.floor(idx / 4) * 140;

    const nueva: Mesa = {
      _id: generateId(),
      nombre,
      zonaId,
      posX: typeof datos.posX === "number" ? Math.max(0, Math.round(datos.posX)) : defaultX,
      posY: typeof datos.posY === "number" ? Math.max(0, Math.round(datos.posY)) : defaultY,
      estado: "libre",
      ordenActualId: null,
    };
    db.mesas.push(nueva);
    writeDb(db);
    return nueva;
  },

  actualizarMesa(
    id: string,
    datos: {
      nombre?: string;
      zonaId?: string;
      posX?: number;
      posY?: number;
      ancho?: number;
      alto?: number;
      estado?: "libre" | "reservada";
    }
  ): Mesa | null {
    const db = readDb();
    const idx = db.mesas.findIndex((m) => m._id === id);
    if (idx === -1) return null;

    const actual = db.mesas[idx];
    const proximoEstado =
      datos.estado && (actual.estado === "libre" || actual.estado === "reservada")
        ? datos.estado
        : actual.estado;

    db.mesas[idx] = {
      ...actual,
      nombre: datos.nombre !== undefined ? datos.nombre.trim() || actual.nombre : actual.nombre,
      zonaId: datos.zonaId !== undefined ? datos.zonaId : actual.zonaId,
      posX:
        typeof datos.posX === "number" && Number.isFinite(datos.posX)
          ? Math.max(0, Math.round(datos.posX))
          : actual.posX,
      posY:
        typeof datos.posY === "number" && Number.isFinite(datos.posY)
          ? Math.max(0, Math.round(datos.posY))
          : actual.posY,
      ancho:
        typeof datos.ancho === "number" && Number.isFinite(datos.ancho)
          ? Math.max(100, Math.min(600, Math.round(datos.ancho)))
          : actual.ancho,
      alto:
        typeof datos.alto === "number" && Number.isFinite(datos.alto)
          ? Math.max(60, Math.min(500, Math.round(datos.alto)))
          : actual.alto,
      estado: proximoEstado,
    };
    writeDb(db);
    return db.mesas[idx];
  },

  eliminarMesa(id: string): boolean {
    const db = readDb();
    const target = db.mesas.find((m) => m._id === id);
    if (!target) return false;
    if (target.estado === "ocupada" || target.estado === "cuenta_pedida") {
      throw new Error("No puedes eliminar una mesa que está ocupada.");
    }
    db.mesas = db.mesas.filter((m) => m._id !== id);
    writeDb(db);
    return true;
  },

  abrirMesa(
    mesaId: string,
    datos: {
      meseroId?: string;
      meseroNombre?: string;
      comensales?: number;
      cliente?: string;
      notas?: string;
    }
  ): { mesa: Mesa; orden: OrdenMesa } {
    const db = readDb();
    const idx = db.mesas.findIndex((m) => m._id === mesaId);
    if (idx === -1) throw new Error("Mesa no encontrada.");

    const mesa = db.mesas[idx];
    if (mesa.estado === "ocupada" || mesa.estado === "cuenta_pedida") {
      const ordenExistente = (db.ordenes || []).find((o) => o._id === mesa.ordenActualId);
      if (ordenExistente) {
        return { mesa, orden: ordenExistente };
      }
    }

    const ahora = new Date().toISOString();
    const zona = (db.zonas || []).find((z) => z._id === mesa.zonaId);

    const nuevaOrden: OrdenMesa = {
      _id: generateId(),
      codigo: generateOrderCode(db.ordenes || []),
      tipoServicio: "mesa",
      mesaId: mesa._id,
      mesaNombre: mesa.nombre,
      zonaNombre: zona?.nombre,
      meseroId: datos.meseroId,
      meseroNombre: datos.meseroNombre || "Mesero",
      cliente: datos.cliente?.trim() || undefined,
      estado: "abierta",
      items: [],
      rondaActual: 0,
      subtotal: 0,
      descuento: 0,
      propina: 0,
      total: 0,
      notas: datos.notas?.trim() || undefined,
      creadaAt: ahora,
      actualizadaAt: ahora,
    };

    db.ordenes = [...(db.ordenes || []), nuevaOrden];
    db.mesas[idx] = {
      ...mesa,
      estado: "ocupada",
      ordenActualId: nuevaOrden._id,
      meseroId: datos.meseroId,
      meseroNombre: datos.meseroNombre || "Mesero",
      horaApertura: ahora,
    };

    writeDb(db);
    return { mesa: db.mesas[idx], orden: nuevaOrden };
  },

  transferirMesa(mesaOrigenId: string, mesaDestinoId: string): { origen: Mesa; destino: Mesa; orden: OrdenMesa } {
    if (mesaOrigenId === mesaDestinoId) {
      throw new Error("La mesa de destino debe ser distinta a la de origen.");
    }

    const db = readDb();
    const idxOrigen = db.mesas.findIndex((m) => m._id === mesaOrigenId);
    const idxDestino = db.mesas.findIndex((m) => m._id === mesaDestinoId);

    if (idxOrigen === -1 || idxDestino === -1) {
      throw new Error("Mesa de origen o destino no encontrada.");
    }

    const origen = db.mesas[idxOrigen];
    const destino = db.mesas[idxDestino];

    if (origen.estado !== "ocupada" && origen.estado !== "cuenta_pedida") {
      throw new Error("La mesa de origen no tiene una orden activa.");
    }
    if (destino.estado !== "libre" && destino.estado !== "reservada") {
      throw new Error("La mesa de destino no está disponible.");
    }

    const ordenIdx = (db.ordenes || []).findIndex((o) => o._id === origen.ordenActualId);
    if (ordenIdx === -1) {
      throw new Error("No se encontró la orden activa de la mesa.");
    }

    const zonaDestino = (db.zonas || []).find((z) => z._id === destino.zonaId);
    const ahora = new Date().toISOString();

    db.ordenes![ordenIdx] = {
      ...db.ordenes![ordenIdx],
      mesaId: destino._id,
      mesaNombre: destino.nombre,
      zonaNombre: zonaDestino?.nombre,
      actualizadaAt: ahora,
    };

    db.mesas[idxDestino] = {
      ...destino,
      estado: origen.estado,
      ordenActualId: origen.ordenActualId,
      meseroId: origen.meseroId,
      meseroNombre: origen.meseroNombre,
      comensales: origen.comensales,
      horaApertura: origen.horaApertura,
    };

    db.mesas[idxOrigen] = {
      ...origen,
      estado: "libre",
      ordenActualId: null,
      meseroId: undefined,
      meseroNombre: undefined,
      comensales: undefined,
      horaApertura: null,
    };

    writeDb(db);
    return {
      origen: db.mesas[idxOrigen],
      destino: db.mesas[idxDestino],
      orden: db.ordenes![ordenIdx],
    };
  },

  solicitarCuenta(mesaId: string): { mesa: Mesa; orden: OrdenMesa } {
    const db = readDb();
    const idx = db.mesas.findIndex((m) => m._id === mesaId);
    if (idx === -1) throw new Error("Mesa no encontrada.");

    const mesa = db.mesas[idx];
    if (!mesa.ordenActualId) throw new Error("La mesa no tiene una orden abierta.");

    const ordenIdx = (db.ordenes || []).findIndex((o) => o._id === mesa.ordenActualId);
    if (ordenIdx === -1) throw new Error("Orden no encontrada.");

    const ahora = new Date().toISOString();
    db.mesas[idx] = { ...mesa, estado: "cuenta_pedida" };
    db.ordenes![ordenIdx] = {
      ...db.ordenes![ordenIdx],
      estado: "cuenta_pedida",
      actualizadaAt: ahora,
    };

    writeDb(db);
    return { mesa: db.mesas[idx], orden: db.ordenes![ordenIdx] };
  },

  liberarMesa(mesaId: string, forzarCancelacion: boolean = false, autor?: Autor): Mesa {
    const db = readDb();
    const idx = db.mesas.findIndex((m) => m._id === mesaId);
    if (idx === -1) throw new Error("Mesa no encontrada.");

    const mesa = db.mesas[idx];
    if (mesa.ordenActualId) {
      const ordenIdx = (db.ordenes || []).findIndex((o) => o._id === mesa.ordenActualId);
      if (ordenIdx !== -1) {
        const orden = db.ordenes![ordenIdx];
        const itemsActivos = orden.items.filter((i) => i.estadoCocina !== "cancelado");
        if (itemsActivos.length > 0 && !forzarCancelacion) {
          throw new Error(
            "La mesa tiene productos cargados. Cóbrala o solicita autorización para anularla."
          );
        }
        const ahora = new Date().toISOString();
        const sinCobrar = itemsActivos.reduce((s, i) => s + i.subtotal, 0);
        db.ordenes![ordenIdx] = anotarCambio(
          { ...orden, estado: "cancelada", cerradaAt: ahora, actualizadaAt: ahora },
          autor,
          "liberar_mesa",
          itemsActivos.length > 0
            ? `Con ${itemsActivos.length} producto(s) sin cobrar por ${sinCobrar}`
            : "Sin productos",
          ahora
        );
      }
    }

    db.mesas[idx] = {
      ...mesa,
      estado: "libre",
      ordenActualId: null,
      meseroId: undefined,
      meseroNombre: undefined,
      comensales: undefined,
      horaApertura: null,
    };

    writeDb(db);
    return db.mesas[idx];
  },

  crearElementoPlano(datos: {
    tipo: TipoElementoPlano;
    etiqueta?: string;
    zonaId?: string;
    posX?: number;
    posY?: number;
    ancho?: number;
    alto?: number;
  }): ElementoPlano {
    const preset = ELEMENTO_PRESETS[datos.tipo];
    if (!preset) {
      throw new Error("Tipo de elemento de plano inválido.");
    }

    const db = readDb();
    const zonaExiste = (db.zonas || []).some((z) => z._id === datos.zonaId);
    const zonaId = zonaExiste ? datos.zonaId! : db.zonas?.[0]?._id || "zona-salon";
    const count = (db.elementosPlano || []).length;

    const nuevo: ElementoPlano = {
      _id: generateId(),
      tipo: datos.tipo,
      etiqueta: datos.etiqueta?.trim() || preset.etiqueta,
      zonaId,
      posX: typeof datos.posX === "number" ? Math.max(0, Math.round(datos.posX)) : 40 + (count % 3) * 180,
      posY: typeof datos.posY === "number" ? Math.max(0, Math.round(datos.posY)) : 40 + Math.floor(count / 3) * 100,
      ancho: typeof datos.ancho === "number" && datos.ancho >= 20 ? Math.round(datos.ancho) : preset.ancho,
      alto: typeof datos.alto === "number" && datos.alto >= 20 ? Math.round(datos.alto) : preset.alto,
    };

    db.elementosPlano = [...(db.elementosPlano || []), nuevo];
    writeDb(db);
    return nuevo;
  },

  actualizarElementoPlano(
    id: string,
    datos: { etiqueta?: string; posX?: number; posY?: number; ancho?: number; alto?: number; zonaId?: string }
  ): ElementoPlano | null {
    const db = readDb();
    const lista = db.elementosPlano || [];
    const idx = lista.findIndex((e) => e._id === id);
    if (idx === -1) return null;

    const actual = lista[idx];
    lista[idx] = {
      ...actual,
      etiqueta: datos.etiqueta !== undefined ? datos.etiqueta.trim() || actual.etiqueta : actual.etiqueta,
      zonaId: datos.zonaId !== undefined ? datos.zonaId : actual.zonaId,
      posX:
        typeof datos.posX === "number" && Number.isFinite(datos.posX)
          ? Math.max(0, Math.round(datos.posX))
          : actual.posX,
      posY:
        typeof datos.posY === "number" && Number.isFinite(datos.posY)
          ? Math.max(0, Math.round(datos.posY))
          : actual.posY,
      ancho:
        typeof datos.ancho === "number" && datos.ancho >= 20
          ? Math.round(datos.ancho)
          : actual.ancho,
      alto:
        typeof datos.alto === "number" && datos.alto >= 20
          ? Math.round(datos.alto)
          : actual.alto,
    };

    db.elementosPlano = lista;
    writeDb(db);
    return lista[idx];
  },

  eliminarElementoPlano(id: string): boolean {
    const db = readDb();
    const lista = db.elementosPlano || [];
    const inicial = lista.length;
    db.elementosPlano = lista.filter((e) => e._id !== id);
    if (db.elementosPlano.length !== inicial) {
      writeDb(db);
      return true;
    }
    return false;
  },
};
