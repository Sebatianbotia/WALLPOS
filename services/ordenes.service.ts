import { leerDbCompartida, readDb, writeDb, generateId, generateOrderCode } from "@/lib/localdb";
import { normalizarValorDomicilio } from "@/lib/domicilio";
import { ventasService } from "@/services/ventas.service";
import {
  AcompananteSeleccionado,
  EstadoCocinaItem,
  ItemOrden,
  MetodoPago,
  OrdenMesa,
  PagoParcial,
  TipoServicio,
  Venta,
} from "@/types";

export interface NuevoItemOrdenInput {
  idProducto: string;
  nombre?: string;
  precioUnitario?: number;
  cantidad: number;
  acompanantes?: AcompananteSeleccionado[];
  notas?: string;
}

function recalcularTotales(orden: OrdenMesa): OrdenMesa {
  const activos = orden.items.filter((i) => i.estadoCocina !== "cancelado");
  const subtotal = activos.reduce((sum, item) => sum + item.subtotal, 0);
  const descuento = Math.max(0, Math.min(subtotal, orden.descuento || 0));
  const propina = Math.max(0, orden.propina || 0);
  const valorDomicilio = normalizarValorDomicilio(orden.tipoServicio, orden.valorDomicilio);
  const total = Math.max(0, subtotal - descuento + propina + valorDomicilio);
  return {
    ...orden,
    subtotal,
    descuento,
    propina,
    valorDomicilio: valorDomicilio || undefined,
    total,
  };
}

export const ordenesService = {
  obtenerActivas(): OrdenMesa[] {
    const db = leerDbCompartida();
    return (db.ordenes || [])
      .filter((o) => o.estado === "abierta" || o.estado === "cuenta_pedida")
      .sort((a, b) => new Date(a.creadaAt).getTime() - new Date(b.creadaAt).getTime());
  },

  obtenerPorId(id: string): OrdenMesa | null {
    const db = leerDbCompartida();
    return (db.ordenes || []).find((o) => o._id === id) || null;
  },

  crearOrdenDirecta(datos: {
    tipoServicio: Exclude<TipoServicio, "mesa">;
    cliente?: string;
    notas?: string;
    valorDomicilio?: number;
    items: NuevoItemOrdenInput[];
    meseroId?: string;
    meseroNombre?: string;
  }): OrdenMesa {
    if (!datos.items || datos.items.length === 0) {
      throw new Error("Debes agregar al menos un producto a la orden.");
    }

    const db = readDb();
    const ahora = new Date().toISOString();

    const itemsProcesados: ItemOrden[] = datos.items.map((input) => {
      const prod = db.productos.find((p) => p._id === input.idProducto);
      const cantidad = Math.max(1, Math.floor(Number(input.cantidad) || 1));
      const precio = prod ? Number(prod.precio) : Number(input.precioUnitario) || 0;
      const nombre = prod?.nombre || input.nombre?.trim() || "Producto";

      return {
        itemId: generateId(),
        idProducto: input.idProducto,
        nombre,
        precioUnitario: precio,
        cantidad,
        subtotal: precio * cantidad,
        acompanantes: Array.isArray(input.acompanantes) ? input.acompanantes : [],
        notas: input.notas?.trim() || undefined,
        areaPreparacion: prod?.areaPreparacion || "cocina",
        estadoCocina: "pendiente",
        ronda: 1,
        enviadoCocinaAt: ahora,
      };
    });

    const nuevaOrden = recalcularTotales({
      _id: generateId(),
      codigo: generateOrderCode((db.ordenes || []).length),
      tipoServicio: datos.tipoServicio,
      meseroId: datos.meseroId,
      meseroNombre: datos.meseroNombre,
      cliente: datos.cliente?.trim() || "Para Llevar",
      estado: "abierta",
      items: itemsProcesados,
      rondaActual: 1,
      subtotal: 0,
      descuento: 0,
      propina: 0,
      valorDomicilio: datos.valorDomicilio,
      total: 0,
      notas: datos.notas?.trim() || undefined,
      creadaAt: ahora,
      actualizadaAt: ahora,
    });

    db.ordenes = [...(db.ordenes || []), nuevaOrden];
    writeDb(db);
    return nuevaOrden;
  },

  agregarItems(ordenId: string, itemsInput: NuevoItemOrdenInput[]): { orden: OrdenMesa; nuevosItems: ItemOrden[] } {
    if (!itemsInput || itemsInput.length === 0) {
      throw new Error("Debes enviar al menos un producto.");
    }

    const db = readDb();
    const idx = (db.ordenes || []).findIndex((o) => o._id === ordenId);
    if (idx === -1) throw new Error("Orden no encontrada.");

    const orden = db.ordenes![idx];
    if (orden.estado === "pagada" || orden.estado === "cancelada") {
      throw new Error("No se pueden agregar productos a una orden cerrada.");
    }

    const ahora = new Date().toISOString();
    const nuevaRonda = (orden.rondaActual || 0) + 1;

    const nuevosItems: ItemOrden[] = itemsInput.map((input) => {
      const prod = db.productos.find((p) => p._id === input.idProducto);
      const cantidad = Math.max(1, Math.floor(Number(input.cantidad) || 1));
      const precio = prod ? Number(prod.precio) : Number(input.precioUnitario) || 0;
      const nombre = prod?.nombre || input.nombre?.trim() || "Producto";

      return {
        itemId: generateId(),
        idProducto: input.idProducto,
        nombre,
        precioUnitario: precio,
        cantidad,
        subtotal: precio * cantidad,
        acompanantes: Array.isArray(input.acompanantes) ? input.acompanantes : [],
        notas: input.notas?.trim() || undefined,
        areaPreparacion: prod?.areaPreparacion || "cocina",
        estadoCocina: "pendiente",
        ronda: nuevaRonda,
        enviadoCocinaAt: ahora,
      };
    });

    const actualizada = recalcularTotales({
      ...orden,
      items: [...orden.items, ...nuevosItems],
      rondaActual: nuevaRonda,
      actualizadaAt: ahora,
    });

    db.ordenes![idx] = actualizada;
    writeDb(db);
    return { orden: actualizada, nuevosItems };
  },

  actualizarItem(
    ordenId: string,
    itemId: string,
    datos: { cantidad?: number; notas?: string; cancelar?: boolean }
  ): OrdenMesa {
    const db = readDb();
    const idx = (db.ordenes || []).findIndex((o) => o._id === ordenId);
    if (idx === -1) throw new Error("Orden no encontrada.");

    const orden = db.ordenes![idx];
    if (orden.estado === "pagada" || orden.estado === "cancelada") {
      throw new Error("La orden ya está cerrada.");
    }

    const itemIdx = orden.items.findIndex((i) => i.itemId === itemId);
    if (itemIdx === -1) throw new Error("Ítem no encontrado en la orden.");

    const item = orden.items[itemIdx];
    const ahora = new Date().toISOString();

    if (datos.cancelar) {
      orden.items[itemIdx] = {
        ...item,
        estadoCocina: "cancelado",
      };
    } else {
      const nuevaCantidad =
        datos.cantidad !== undefined ? Math.max(1, Math.floor(Number(datos.cantidad) || 1)) : item.cantidad;
      orden.items[itemIdx] = {
        ...item,
        cantidad: nuevaCantidad,
        subtotal: item.precioUnitario * nuevaCantidad,
        notas: datos.notas !== undefined ? datos.notas.trim() || undefined : item.notas,
      };
    }

    const actualizada = recalcularTotales({
      ...orden,
      actualizadaAt: ahora,
    });

    db.ordenes![idx] = actualizada;
    writeDb(db);
    return actualizada;
  },

  actualizarEstadoCocina(
    ordenId: string,
    datos: { itemId?: string; ronda?: number; estado: EstadoCocinaItem }
  ): OrdenMesa {
    const estadosValidos: EstadoCocinaItem[] = [
      "pendiente",
      "preparando",
      "listo",
      "entregado",
      "cancelado",
    ];
    if (!estadosValidos.includes(datos.estado)) {
      throw new Error("Estado de cocina inválido.");
    }

    const db = readDb();
    const idx = (db.ordenes || []).findIndex((o) => o._id === ordenId);
    if (idx === -1) throw new Error("Orden no encontrada.");

    const orden = db.ordenes![idx];
    const ahora = new Date().toISOString();

    orden.items = orden.items.map((item) => {
      if (item.estadoCocina === "cancelado") return item;
      const coincideItem = datos.itemId ? item.itemId === datos.itemId : true;
      const coincideRonda = datos.ronda !== undefined ? item.ronda === datos.ronda : true;
      if (coincideItem && coincideRonda) {
        return {
          ...item,
          estadoCocina: datos.estado,
          listoAt: datos.estado === "listo" ? ahora : item.listoAt,
        };
      }
      return item;
    });

    const actualizada = recalcularTotales({
      ...orden,
      actualizadaAt: ahora,
    });

    db.ordenes![idx] = actualizada;
    writeDb(db);
    return actualizada;
  },

  cobrarOrden(
    ordenId: string,
    datos: {
      metodoPago: MetodoPago;
      pagos?: PagoParcial[];
      descuento?: number;
      propina?: number;
      valorDomicilio?: number;
      cliente?: string;
      notas?: string;
      cajeroNombre?: string;
    }
  ): { orden: OrdenMesa; venta: Venta } {
    const db = readDb();
    const idx = (db.ordenes || []).findIndex((o) => o._id === ordenId);
    if (idx === -1) throw new Error("Orden no encontrada.");

    const orden = db.ordenes![idx];
    if (orden.estado === "pagada") {
      throw new Error("Esta orden ya fue cobrada.");
    }
    if (orden.estado === "cancelada") {
      throw new Error("No se puede cobrar una orden cancelada.");
    }

    const itemsActivos = orden.items.filter((i) => i.estadoCocina !== "cancelado");
    if (itemsActivos.length === 0) {
      throw new Error("La orden no tiene productos activos para cobrar.");
    }

    const subtotal = itemsActivos.reduce((s, i) => s + i.subtotal, 0);
    const descuento = Math.max(0, Math.min(subtotal, Number(datos.descuento) || 0));
    const propina = Math.max(0, Number(datos.propina) || 0);
    const valorDomicilio = normalizarValorDomicilio(
      orden.tipoServicio,
      datos.valorDomicilio ?? orden.valorDomicilio
    );
    const totalFinal = Math.max(0, subtotal - descuento + propina + valorDomicilio);

    if (datos.metodoPago === "mixto") {
      const sumaPagos = (datos.pagos || []).reduce((s, p) => s + (Number(p.monto) || 0), 0);
      if (sumaPagos + 0.01 < totalFinal) {
        throw new Error("La suma de los pagos parciales es menor al total a pagar.");
      }
    }

    const venta = ventasService.crear({
      cliente: datos.cliente?.trim() || orden.cliente || (orden.mesaNombre ? `Mesa ${orden.mesaNombre}` : "Consumidor Final"),
      metodoPago: datos.metodoPago,
      pagos: datos.pagos,
      descuento,
      propina,
      valorDomicilio,
      notas: datos.notas?.trim() || orden.notas,
      ordenId: orden._id,
      tipoServicio: orden.tipoServicio,
      mesaId: orden.mesaId,
      mesaNombre: orden.mesaNombre,
      meseroNombre: orden.meseroNombre,
      cajeroNombre: datos.cajeroNombre,
      comensales: orden.comensales,
      items: itemsActivos.map((i) => ({
        idProducto: i.idProducto,
        nombre: i.nombre,
        precioUnitario: i.precioUnitario,
        cantidad: i.cantidad,
        acompanantes: i.acompanantes,
        notas: i.notas,
      })),
    });

    // Re-leer db tras ventasService.crear para no sobrescribir venta ni movimientosCaja
    const dbActualizada = readDb();
    const ordenIdx2 = (dbActualizada.ordenes || []).findIndex((o) => o._id === ordenId);
    const ahora = new Date().toISOString();

    if (ordenIdx2 !== -1) {
      dbActualizada.ordenes![ordenIdx2] = {
        ...dbActualizada.ordenes![ordenIdx2],
        descuento,
        propina,
        valorDomicilio: valorDomicilio || undefined,
        subtotal,
        total: totalFinal,
        estado: "pagada",
        cerradaAt: ahora,
        actualizadaAt: ahora,
      };
    }

    if (orden.mesaId) {
      const mesaIdx = dbActualizada.mesas.findIndex((m) => m._id === orden.mesaId);
      if (mesaIdx !== -1) {
        dbActualizada.mesas[mesaIdx] = {
          ...dbActualizada.mesas[mesaIdx],
          estado: "libre",
          ordenActualId: null,
          meseroId: undefined,
          meseroNombre: undefined,
          comensales: undefined,
          horaApertura: null,
        };
      }
    }

    writeDb(dbActualizada);
    return {
      orden: dbActualizada.ordenes![ordenIdx2],
      venta,
    };
  },
};
