import { readDb, writeDb, generateId, generateSaleCode } from "@/lib/localdb";
import { cuadrarPagoMixto } from "@/lib/pagos";
import { normalizarValorDomicilio } from "@/lib/domicilio";
import { filtrarPorPeriodo } from "@/lib/dateFilters";
import {
  Venta,
  ItemVenta,
  FiltrosVentas,
  MetricasVentas,
  MetodoPago,
  AcompananteSeleccionado,
  MovimientoCaja,
  PagoParcial,
  TipoServicio,
} from "@/types";

const METODOS_VALIDOS: MetodoPago[] = [
  "efectivo",
  "tarjeta",
  "transferencia",
  "nequi_daviplata",
  "mixto",
  "otro",
];

/** Error de datos de la venta que el cliente debe corregir (la ruta responde 400). */
export class ErrorVenta extends Error {
  status = 400;
}

export const ventasService = {
  obtenerTodas(filtros?: FiltrosVentas): { ventas: Venta[]; metricas: MetricasVentas } {
    const db = readDb();
    let lista = [...(db.ventas || [])];

    lista.sort((a, b) => new Date(b.fechaHora).getTime() - new Date(a.fechaHora).getTime());

    if (filtros) {
      const { periodo, fechaInicio, fechaFin, busqueda, metodoPago } = filtros;
      lista = filtrarPorPeriodo(lista, periodo, fechaInicio, fechaFin);

      if (metodoPago && metodoPago !== "todos") {
        lista = lista.filter(
          (v) => v.metodoPago === metodoPago || v.pagos?.some((p) => p.metodoPago === metodoPago)
        );
      }

      if (busqueda && busqueda.trim()) {
        const q = busqueda.toLowerCase().trim();
        lista = lista.filter((v) => {
          const matchCodigo = v.codigo?.toLowerCase().includes(q);
          const matchCliente = v.cliente?.toLowerCase().includes(q);
          const matchMesa = v.mesaNombre?.toLowerCase().includes(q);
          const matchMesero = v.meseroNombre?.toLowerCase().includes(q);
          const matchItems = v.items?.some(
            (i) =>
              i.nombre.toLowerCase().includes(q) ||
              i.acompanantes?.some(
                (a) =>
                  a.opcion.toLowerCase().includes(q) ||
                  a.grupo.toLowerCase().includes(q)
              )
          );
          return matchCodigo || matchCliente || matchMesa || matchMesero || matchItems;
        });
      }
    }

    const metricas = this.calcularMetricas(lista);
    return { ventas: lista, metricas };
  },

  obtenerPorId(id: string): Venta | null {
    const db = readDb();
    return db.ventas.find((v) => v._id === id) || null;
  },

  crear(datos: {
    cliente?: string;
    metodoPago?: MetodoPago;
    items: {
      idProducto: string;
      nombre: string;
      precioUnitario: number;
      cantidad: number;
      acompanantes?: AcompananteSeleccionado[];
      notas?: string;
    }[];
    notas?: string;
    ordenId?: string;
    tipoServicio?: TipoServicio;
    mesaId?: string;
    mesaNombre?: string;
    meseroNombre?: string;
    cajeroNombre?: string;
    comensales?: number;
    descuento?: number;
    propina?: number;
    valorDomicilio?: number;
    pagos?: PagoParcial[];
    /** Cobrar lo acordado en la orden aunque el menú haya cambiado después. */
    respetarPrecios?: boolean;
  }): Venta {
    if (!datos.items || datos.items.length === 0) {
      throw new Error("La venta debe incluir al menos un producto.");
    }

    const metodoPagoSeguro: MetodoPago = METODOS_VALIDOS.includes(datos.metodoPago as MetodoPago)
      ? (datos.metodoPago as MetodoPago)
      : "efectivo";

    const db = readDb();
    const itemsProcesados: ItemVenta[] = datos.items.map((item) => {
      const cantidadRaw = Number(item.cantidad);
      if (!Number.isFinite(cantidadRaw) || cantidadRaw < 1 || cantidadRaw > 10000) {
        throw new Error("La cantidad de cada producto debe ser válida (1 a 10000).");
      }
      const cantidad = Math.floor(cantidadRaw);

      // Venta directa: el precio sale SIEMPRE del producto de la sede activa. Al cobrar una
      // orden (respetarPrecios) se cobra lo que quedó en la orden, aunque el menú cambiara.
      const productoCatalogo = !datos.respetarPrecios
        ? db.productos.find((p) => p._id === item.idProducto)
        : undefined;
      if (!datos.respetarPrecios && !productoCatalogo) {
        throw new ErrorVenta("Ese producto no existe en esta sede; recarga el menú.");
      }

      const precioRaw = productoCatalogo ? Number(productoCatalogo.precio) : Number(item.precioUnitario);
      if (!Number.isFinite(precioRaw) || precioRaw < 0) {
        throw new Error("El precio unitario del producto no es válido.");
      }

      const nombreItem = productoCatalogo?.nombre || String(item.nombre || "Producto").trim();
      if (!nombreItem) {
        throw new Error("Cada ítem debe tener un nombre válido.");
      }

      return {
        idProducto: item.idProducto,
        nombre: nombreItem,
        precioUnitario: precioRaw,
        cantidad,
        subtotal: precioRaw * cantidad,
        acompanantes: Array.isArray(item.acompanantes) ? item.acompanantes : [],
        notas: item.notas?.trim() || undefined,
      };
    });

    const subtotal = itemsProcesados.reduce((acc, curr) => acc + curr.subtotal, 0);
    const descuento = Math.max(0, Math.min(subtotal, Number(datos.descuento) || 0));
    const propina = Math.max(0, Number(datos.propina) || 0);
    const tipoServicio = datos.tipoServicio || "llevar";
    const valorDomicilio = normalizarValorDomicilio(tipoServicio, datos.valorDomicilio);
    const total = Math.max(0, subtotal - descuento + propina + valorDomicilio);

    const pago =
      metodoPagoSeguro === "mixto"
        ? cuadrarPagoMixto(datos.pagos, total)
        : { metodoPago: metodoPagoSeguro };

    const nuevaVenta: Venta = {
      _id: generateId(),
      codigo: generateSaleCode(db.ventas),
      fechaHora: new Date().toISOString(),
      cliente: datos.cliente?.trim() || "Consumidor Final",
      metodoPago: pago.metodoPago,
      items: itemsProcesados,
      subtotal,
      descuento,
      propina,
      valorDomicilio: valorDomicilio || undefined,
      total,
      notas: datos.notas?.trim() || "",
      ordenId: datos.ordenId,
      tipoServicio,
      mesaId: datos.mesaId,
      mesaNombre: datos.mesaNombre,
      meseroNombre: datos.meseroNombre,
      cajeroNombre: datos.cajeroNombre,
      comensales: datos.comensales,
      pagos: pago.pagos,
    };

    db.ventas.push(nuevaVenta);

    if (!Array.isArray(db.movimientosCaja)) {
      db.movimientosCaja = [];
    }

    const etiquetaMesa = nuevaVenta.mesaNombre ? ` · ${nuevaVenta.mesaNombre}` : "";
    const etiquetaCliente =
      nuevaVenta.cliente && nuevaVenta.cliente !== "Consumidor Final"
        ? ` (${nuevaVenta.cliente})`
        : "";
    const motivoBase = `Venta ${nuevaVenta.codigo}${etiquetaMesa}${etiquetaCliente}`;

    if (nuevaVenta.metodoPago === "mixto" && nuevaVenta.pagos && nuevaVenta.pagos.length > 0) {
      for (const pago of nuevaVenta.pagos) {
        if (pago.monto > 0) {
          const mov: MovimientoCaja = {
            _id: generateId(),
            fechaHora: nuevaVenta.fechaHora,
            tipo: "ingreso",
            origen: "venta",
            monto: pago.monto,
            motivo: `${motivoBase} [${pago.metodoPago}]`,
            metodoPago: pago.metodoPago,
            ventaId: nuevaVenta._id,
            ventaCodigo: nuevaVenta.codigo,
            usuarioNombre: nuevaVenta.cajeroNombre,
            notas: nuevaVenta.notas || "",
          };
          db.movimientosCaja.push(mov);
        }
      }
    } else {
      const movimientoIngreso: MovimientoCaja = {
        _id: generateId(),
        fechaHora: nuevaVenta.fechaHora,
        tipo: "ingreso",
        origen: "venta",
        monto: nuevaVenta.total,
        motivo: motivoBase,
        metodoPago: nuevaVenta.metodoPago,
        ventaId: nuevaVenta._id,
        ventaCodigo: nuevaVenta.codigo,
        usuarioNombre: nuevaVenta.cajeroNombre,
        notas: nuevaVenta.notas || "",
      };
      db.movimientosCaja.push(movimientoIngreso);
    }

    writeDb(db);
    return nuevaVenta;
  },

  eliminar(id: string): boolean {
    const db = readDb();
    const inicial = db.ventas.length;
    db.ventas = db.ventas.filter((v) => v._id !== id);
    if (db.ventas.length !== inicial) {
      if (Array.isArray(db.movimientosCaja)) {
        db.movimientosCaja = db.movimientosCaja.filter((m) => m.ventaId !== id);
      }
      writeDb(db);
      return true;
    }
    return false;
  },

  calcularMetricas(ventas: Venta[]): MetricasVentas {
    const totalVentas = ventas.length;
    const totalRecaudado = ventas.reduce((acc, v) => acc + (v.total || 0), 0);
    const ticketPromedio = totalVentas > 0 ? totalRecaudado / totalVentas : 0;
    const productosVendidos = ventas.reduce(
      (acc, v) =>
        acc + (v.items?.reduce((sumItems, item) => sumItems + (item.cantidad || 0), 0) || 0),
      0
    );

    return {
      totalRecaudado,
      totalVentas,
      ticketPromedio,
      productosVendidos,
    };
  },
};
