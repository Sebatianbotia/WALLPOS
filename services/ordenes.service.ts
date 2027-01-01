import { leerDbCompartida, readDb, writeDb, generateId, generateOrderCode } from "@/lib/localdb";
import { versionItems } from "@/lib/pedidos";
import { anotarCambio, Autor } from "@/lib/auditoria";
import { normalizarValorDomicilio } from "@/lib/domicilio";
import { ventasService } from "@/services/ventas.service";
import {
  AcompananteSeleccionado,
  DbSchema,
  EstadoCocinaItem,
  ItemOrden,
  ItemVenta,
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

/** Ítem enviado al modificar un pedido: con itemId ya existía; sin él, es nuevo. */
export interface ItemPedidoEditado extends NuevoItemOrdenInput {
  itemId?: string;
}

/** Error de datos del pedido que el cliente debe corregir (las rutas responden 400). */
export class ErrorPedido extends Error {
  status = 400;
}

export const MENSAJE_PRODUCTO_AJENO = "Ese producto no existe en esta sede; recarga el menú.";

/**
 * Ítem nuevo: nombre y precio salen SIEMPRE del producto de la sede activa, nunca de lo que
 * mande el cliente. Un id que no está en el menú de esta sede (ej. una pestaña que quedó con
 * el menú de otra sede, o un producto borrado) se rechaza.
 */
function crearItem(
  db: DbSchema,
  input: NuevoItemOrdenInput,
  ronda: number,
  ahora: string
): ItemOrden {
  const prod = db.productos.find((p) => p._id === input?.idProducto);
  if (!prod) throw new ErrorPedido(MENSAJE_PRODUCTO_AJENO);
  const cantidad = Math.max(1, Math.floor(Number(input.cantidad) || 1));
  const precio = Number(prod.precio) || 0;
  return {
    itemId: generateId(),
    idProducto: prod._id,
    nombre: prod.nombre || input.nombre?.trim() || "Producto",
    precioUnitario: precio,
    cantidad,
    subtotal: precio * cantidad,
    acompanantes: Array.isArray(input.acompanantes) ? input.acompanantes : [],
    notas: input.notas?.trim() || undefined,
    areaPreparacion: prod?.areaPreparacion || "cocina",
    estadoCocina: "pendiente",
    ronda,
    enviadoCocinaAt: ahora,
  };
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

    const itemsProcesados = datos.items.map((input) => crearItem(db, input, 1, ahora));

    const nuevaOrden = recalcularTotales({
      _id: generateId(),
      codigo: generateOrderCode(db.ordenes || []),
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

    const nuevosItems = itemsInput.map((input) => crearItem(db, input, nuevaRonda, ahora));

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

  /**
   * Modifica un pedido para llevar o domicilio que aún no se cobra: recibe cómo debe quedar.
   * `cambios` trae solo lo que Cocina debe saber (lo agregado, lo quitado y las notas nuevas).
   */
  editarPedido(
    ordenId: string,
    datos: {
      tipoServicio: Exclude<TipoServicio, "mesa">;
      cliente?: string;
      notas?: string;
      valorDomicilio?: number;
      items: ItemPedidoEditado[];
      /** Productos que tenía el pedido al abrirlo, para no pisar cambios de otro equipo. */
      version: string;
    },
    autor?: Autor
  ): { orden: OrdenMesa; cambios: ItemVenta[] } {
    const db = readDb();
    const idx = (db.ordenes || []).findIndex((o) => o._id === ordenId);
    if (idx === -1) throw new Error("Pedido no encontrado.");

    const orden = db.ordenes![idx];
    if (orden.tipoServicio !== "llevar" && orden.tipoServicio !== "domicilio") {
      throw new Error("Solo se pueden modificar así los pedidos para llevar o a domicilio.");
    }
    if (orden.estado === "pagada") throw new Error("Este pedido ya fue cobrado.");
    if (orden.estado === "cancelada") throw new Error("Este pedido está cancelado.");
    if (!Array.isArray(datos.items) || datos.items.length === 0) {
      throw new Error("El pedido debe tener al menos un producto.");
    }
    if (datos.version !== versionItems(orden.items)) {
      throw new Error(
        "Alguien más modificó este pedido. Cancela la edición y ábrelo de nuevo para ver los cambios."
      );
    }

    const ahora = new Date().toISOString();
    const ronda = (orden.rondaActual || 0) + 1;
    const cambios: ItemVenta[] = [];
    const anotar = (accion: string, item: ItemOrden, cantidad: number) =>
      cambios.push({
        idProducto: item.idProducto,
        nombre: `${accion}: ${item.nombre}`,
        precioUnitario: item.precioUnitario,
        cantidad,
        subtotal: item.precioUnitario * cantidad,
        acompanantes: item.acompanantes,
        notas: item.notas,
      });

    const editados = new Map(datos.items.filter((i) => i.itemId).map((i) => [i.itemId, i]));
    const nuevos: ItemOrden[] = [];
    const existentes = orden.items.map((item): ItemOrden => {
      if (item.estadoCocina === "cancelado") return item;
      const editado = editados.get(item.itemId);
      if (!editado) {
        anotar("QUITAR", item, item.cantidad);
        return { ...item, estadoCocina: "cancelado" };
      }

      const notas = editado.notas?.trim() || undefined;
      const pedida = Math.max(1, Math.floor(Number(editado.cantidad) || 1));
      const diferencia = pedida - item.cantidad;
      // Si Cocina ya lo está preparando, las unidades de más entran como producto nuevo
      const separar = diferencia > 0 && item.estadoCocina !== "pendiente";
      const cantidad = separar ? item.cantidad : pedida;
      const resultado = { ...item, notas, cantidad, subtotal: item.precioUnitario * cantidad };

      if (notas !== item.notas) anotar("CAMBIO DE NOTA", resultado, Math.min(pedida, item.cantidad));
      if (diferencia < 0) anotar("QUITAR", resultado, -diferencia);
      if (diferencia > 0) anotar("AGREGAR", resultado, diferencia);
      if (separar) {
        nuevos.push({
          ...resultado,
          itemId: generateId(),
          cantidad: diferencia,
          subtotal: item.precioUnitario * diferencia,
          estadoCocina: "pendiente",
          ronda,
          enviadoCocinaAt: ahora,
          listoAt: undefined,
        });
      }
      return resultado;
    });

    for (const input of datos.items) {
      if (input.itemId) continue;
      const item = crearItem(db, input, ronda, ahora);
      nuevos.push(item);
      anotar("AGREGAR", item, item.cantidad);
    }

    let actualizada = recalcularTotales({
      ...orden,
      tipoServicio: datos.tipoServicio,
      cliente: datos.cliente?.trim() || orden.cliente,
      notas: datos.notas?.trim() || undefined,
      valorDomicilio: datos.valorDomicilio,
      items: [...existentes, ...nuevos],
      rondaActual: nuevos.length > 0 ? ronda : orden.rondaActual,
      actualizadaAt: ahora,
    });
    if (cambios.length > 0) {
      const resumen = cambios.map((c) => `${c.cantidad} ${c.nombre}`).join(", ");
      actualizada = anotarCambio(actualizada, autor, "modificar_pedido", resumen, ahora);
    }
    db.ordenes![idx] = actualizada;
    writeDb(db);
    return { orden: actualizada, cambios };
  },

  /** Cancela un pedido para llevar o domicilio sin cobrar. No genera venta ni toca Caja. */
  cancelarPedido(ordenId: string, autor?: Autor): OrdenMesa {
    const db = readDb();
    const idx = (db.ordenes || []).findIndex((o) => o._id === ordenId);
    if (idx === -1) throw new Error("Pedido no encontrado.");

    const orden = db.ordenes![idx];
    if (orden.tipoServicio !== "llevar" && orden.tipoServicio !== "domicilio") {
      throw new Error("Solo se pueden cancelar así los pedidos para llevar o a domicilio.");
    }
    if (orden.estado === "pagada") throw new Error("Este pedido ya fue cobrado.");
    if (orden.estado === "cancelada") throw new Error("Este pedido ya estaba cancelado.");

    const ahora = new Date().toISOString();
    db.ordenes![idx] = anotarCambio(
      { ...orden, estado: "cancelada", cerradaAt: ahora, actualizadaAt: ahora },
      autor,
      "cancelar_pedido",
      `Pedido completo (${orden.total})`,
      ahora
    );
    writeDb(db);
    return db.ordenes![idx];
  },

  actualizarItem(
    ordenId: string,
    itemId: string,
    datos: { cantidad?: number; notas?: string; cancelar?: boolean },
    autor?: Autor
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

    let actualizada = recalcularTotales({
      ...orden,
      actualizadaAt: ahora,
    });
    const despues = orden.items[itemIdx];
    if (datos.cancelar && item.estadoCocina !== "cancelado") {
      actualizada = anotarCambio(
        actualizada,
        autor,
        "anular_producto",
        `${item.cantidad} ${item.nombre}`,
        ahora
      );
    } else if (despues.cantidad < item.cantidad) {
      actualizada = anotarCambio(
        actualizada,
        autor,
        "reducir_cantidad",
        `${item.nombre}: de ${item.cantidad} a ${despues.cantidad}`,
        ahora
      );
    }

    db.ordenes![idx] = actualizada;
    writeDb(db);
    return actualizada;
  },

  actualizarEstadoCocina(
    ordenId: string,
    datos: { itemId?: string; ronda?: number; estado: EstadoCocinaItem },
    autor?: Autor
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

    const anulados: string[] = [];
    orden.items = orden.items.map((item) => {
      if (item.estadoCocina === "cancelado") return item;
      const coincideItem = datos.itemId ? item.itemId === datos.itemId : true;
      const coincideRonda = datos.ronda !== undefined ? item.ronda === datos.ronda : true;
      if (coincideItem && coincideRonda) {
        if (datos.estado === "cancelado") anulados.push(`${item.cantidad} ${item.nombre}`);
        return {
          ...item,
          estadoCocina: datos.estado,
          listoAt: datos.estado === "listo" ? ahora : item.listoAt,
        };
      }
      return item;
    });

    let actualizada = recalcularTotales({
      ...orden,
      actualizadaAt: ahora,
    });
    if (anulados.length > 0) {
      actualizada = anotarCambio(actualizada, autor, "anular_producto", anulados.join(", "), ahora);
    }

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
      respetarPrecios: true,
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
