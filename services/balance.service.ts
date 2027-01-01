import { readDb } from "@/lib/localdb";
import { filtrarPorPeriodo } from "@/lib/dateFilters";
import { MetodoPago, MovimientoCaja, PeriodoFiltro, TipoServicio, Venta } from "@/types";

export interface FiltrosBalance {
  periodo?: PeriodoFiltro;
  fechaInicio?: string;
  fechaFin?: string;
  metodoPago?: string;
  busqueda?: string;
  /** Rango exacto (ISO con hora, o solo fecha = día completo en la hora del servidor). */
  desde?: string;
  hasta?: string;
}

function instante(valor: string | undefined, finDelDia: boolean): number | null {
  if (!valor) return null;
  const soloFecha = /^\d{4}-\d{2}-\d{2}$/.test(valor);
  const t = new Date(soloFecha ? `${valor}T${finDelDia ? "23:59:59.999" : "00:00:00"}` : valor).getTime();
  return Number.isFinite(t) ? t : null;
}

/** Registros con fechaHora entre desde y hasta (ambos incluidos). Sin límites, todos. */
export function filtrarPorInstantes<T extends { fechaHora: string }>(
  lista: T[],
  desde?: string,
  hasta?: string
): T[] {
  const ini = instante(desde, false);
  const fin = instante(hasta, true);
  if (ini === null && fin === null) return lista;
  return lista.filter((x) => {
    const t = new Date(x.fechaHora).getTime();
    return (ini === null || t >= ini) && (fin === null || t <= fin);
  });
}

export interface DesgloseMetodoPago {
  metodo: MetodoPago;
  label: string;
  ingresos: number;
  egresos: number;
  neto: number;
  cantidad: number;
}

export interface DesgloseTipoServicio {
  tipo: TipoServicio;
  label: string;
  cantidad: number;
  total: number;
}

export interface AgrupadoConcepto {
  motivo: string;
  cantidad: number;
  total: number;
  porcentaje: number;
}

export interface FlujoDiarioItem {
  fecha: string;
  ingresos: number;
  egresos: number;
  neto: number;
  ventas: number;
}

export interface TopProductoBalance {
  nombre: string;
  cantidad: number;
  total: number;
}

export interface InformeBalance {
  resumen: {
    totalIngresos: number;
    ingresosPorVentas: number;
    ingresosManuales: number;
    totalEgresos: number;
    balanceNeto: number;
    margenNetoPct: number;
    efectivoEnCaja: number;
    totalVentas: number;
    ticketPromedio: number;
    totalPropinas: number;
    totalDescuentos: number;
    cantidadIngresos: number;
    cantidadEgresos: number;
  };
  porMetodoPago: DesgloseMetodoPago[];
  porTipoServicio: DesgloseTipoServicio[];
  egresosPorMotivo: AgrupadoConcepto[];
  ingresosPorConcepto: AgrupadoConcepto[];
  flujoDiario: FlujoDiarioItem[];
  topProductos: TopProductoBalance[];
  movimientos: MovimientoCaja[];
}

const LABELS_METODO: Record<MetodoPago, string> = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  nequi_daviplata: "Nequi / Daviplata",
  mixto: "Mixto",
  otro: "Otro",
};

const LABELS_SERVICIO: Record<TipoServicio, string> = {
  mesa: "Mesas (Salón)",
  llevar: "Para Llevar",
  domicilio: "Domicilio",
};

export const balanceService = {
  generarInforme(filtros?: FiltrosBalance): InformeBalance {
    const db = readDb();
    const todosMovs = [...(db.movimientosCaja || [])].sort(
      (a, b) => new Date(b.fechaHora).getTime() - new Date(a.fechaHora).getTime()
    );
    const todasVentas = [...(db.ventas || [])].sort(
      (a, b) => new Date(b.fechaHora).getTime() - new Date(a.fechaHora).getTime()
    );

    const efectivoEnCaja = todosMovs.reduce((acc, m) => {
      if ((m.metodoPago || "efectivo") !== "efectivo") return acc;
      return m.tipo === "ingreso" ? acc + (m.monto || 0) : acc - (m.monto || 0);
    }, 0);

    const periodo = filtros?.periodo || "mes";
    const fechaInicio = filtros?.fechaInicio;
    const fechaFin = filtros?.fechaFin;
    const metodoFiltro = filtros?.metodoPago;
    const busqueda = filtros?.busqueda?.trim().toLowerCase();

    let movs: MovimientoCaja[] = filtrarPorPeriodo(todosMovs, periodo, fechaInicio, fechaFin);
    let ventas: Venta[] = filtrarPorPeriodo(todasVentas, periodo, fechaInicio, fechaFin);
    movs = filtrarPorInstantes(movs, filtros?.desde, filtros?.hasta);
    ventas = filtrarPorInstantes(ventas, filtros?.desde, filtros?.hasta);

    if (metodoFiltro && metodoFiltro !== "todos") {
      movs = movs.filter((m) => (m.metodoPago || "efectivo") === metodoFiltro);
      ventas = ventas.filter(
        (v) =>
          v.metodoPago === metodoFiltro ||
          v.pagos?.some((p) => p.metodoPago === metodoFiltro)
      );
    }

    if (busqueda) {
      movs = movs.filter(
        (m) =>
          m.motivo?.toLowerCase().includes(busqueda) ||
          m.ventaCodigo?.toLowerCase().includes(busqueda) ||
          m.notas?.toLowerCase().includes(busqueda) ||
          m.usuarioNombre?.toLowerCase().includes(busqueda)
      );
      ventas = ventas.filter(
        (v) =>
          v.codigo?.toLowerCase().includes(busqueda) ||
          v.cliente?.toLowerCase().includes(busqueda) ||
          v.mesaNombre?.toLowerCase().includes(busqueda)
      );
    }

    const ingresosMovs = movs.filter((m) => m.tipo === "ingreso");
    const egresosMovs = movs.filter((m) => m.tipo === "egreso");

    const totalIngresos = ingresosMovs.reduce((s, m) => s + (m.monto || 0), 0);
    const ingresosPorVentas = ingresosMovs
      .filter((m) => m.origen === "venta")
      .reduce((s, m) => s + (m.monto || 0), 0);
    const ingresosManuales = ingresosMovs
      .filter((m) => m.origen === "manual")
      .reduce((s, m) => s + (m.monto || 0), 0);
    const totalEgresos = egresosMovs.reduce((s, m) => s + (m.monto || 0), 0);
    const balanceNeto = totalIngresos - totalEgresos;
    const margenNetoPct = totalIngresos > 0 ? (balanceNeto / totalIngresos) * 100 : 0;

    const totalVentas = ventas.length;
    const totalVentasMonto = ventas.reduce((s, v) => s + (v.total || 0), 0);
    const ticketPromedio = totalVentas > 0 ? totalVentasMonto / totalVentas : 0;
    const totalPropinas = ventas.reduce((s, v) => s + (v.propina || 0), 0);
    const totalDescuentos = ventas.reduce((s, v) => s + (v.descuento || 0), 0);

    // Desglose por método de pago
    const metodosMap = new Map<MetodoPago, DesgloseMetodoPago>();
    const metodosOrden: MetodoPago[] = [
      "efectivo",
      "transferencia",
      "tarjeta",
      "nequi_daviplata",
      "otro",
    ];
    for (const m of metodosOrden) {
      metodosMap.set(m, {
        metodo: m,
        label: LABELS_METODO[m],
        ingresos: 0,
        egresos: 0,
        neto: 0,
        cantidad: 0,
      });
    }

    for (const m of movs) {
      const key: MetodoPago =
        m.metodoPago && metodosMap.has(m.metodoPago) ? m.metodoPago : "efectivo";
      const entry = metodosMap.get(key)!;
      if (m.tipo === "ingreso") {
        entry.ingresos += m.monto || 0;
      } else {
        entry.egresos += m.monto || 0;
      }
      entry.neto = entry.ingresos - entry.egresos;
      entry.cantidad += 1;
    }

    const porMetodoPago = Array.from(metodosMap.values()).filter(
      (x) => x.cantidad > 0 || x.metodo === "efectivo" || x.metodo === "transferencia"
    );

    // Desglose por tipo de servicio
    const servicioMap = new Map<TipoServicio, DesgloseTipoServicio>([
      ["mesa", { tipo: "mesa", label: LABELS_SERVICIO.mesa, cantidad: 0, total: 0 }],
      ["llevar", { tipo: "llevar", label: LABELS_SERVICIO.llevar, cantidad: 0, total: 0 }],
      ["domicilio", { tipo: "domicilio", label: LABELS_SERVICIO.domicilio, cantidad: 0, total: 0 }],
    ]);
    for (const v of ventas) {
      const ts: TipoServicio =
        v.tipoServicio && servicioMap.has(v.tipoServicio) ? v.tipoServicio : "llevar";
      const sEntry = servicioMap.get(ts)!;
      sEntry.cantidad += 1;
      sEntry.total += v.total || 0;
    }
    const porTipoServicio = Array.from(servicioMap.values());

    // Egresos agrupados por motivo
    const egresosGroup = new Map<string, { motivo: string; cantidad: number; total: number }>();
    for (const e of egresosMovs) {
      const rawMotivo = (e.motivo || "Egreso general").trim();
      const key = rawMotivo.toLowerCase();
      const curr = egresosGroup.get(key) || { motivo: rawMotivo, cantidad: 0, total: 0 };
      curr.cantidad += 1;
      curr.total += e.monto || 0;
      egresosGroup.set(key, curr);
    }
    const egresosPorMotivo: AgrupadoConcepto[] = Array.from(egresosGroup.values())
      .map((x) => ({
        ...x,
        porcentaje: totalEgresos > 0 ? (x.total / totalEgresos) * 100 : 0,
      }))
      .sort((a, b) => b.total - a.total);

    // Ingresos agrupados por concepto (Ventas POS + cada motivo manual)
    const ingresosGroup = new Map<string, { motivo: string; cantidad: number; total: number }>();
    for (const ing of ingresosMovs) {
      const rawMotivo =
        ing.origen === "venta" ? "Ventas POS" : (ing.motivo || "Ingreso manual").trim();
      const key = ing.origen === "venta" ? "__ventas_pos__" : rawMotivo.toLowerCase();
      const curr = ingresosGroup.get(key) || { motivo: rawMotivo, cantidad: 0, total: 0 };
      curr.cantidad += 1;
      curr.total += ing.monto || 0;
      ingresosGroup.set(key, curr);
    }
    const ingresosPorConcepto: AgrupadoConcepto[] = Array.from(ingresosGroup.values())
      .map((x) => ({
        ...x,
        porcentaje: totalIngresos > 0 ? (x.total / totalIngresos) * 100 : 0,
      }))
      .sort((a, b) => b.total - a.total);

    // Flujo diario
    const diarioMap = new Map<string, FlujoDiarioItem>();
    for (const m of movs) {
      const fecha = new Date(m.fechaHora).toISOString().slice(0, 10);
      const curr = diarioMap.get(fecha) || {
        fecha,
        ingresos: 0,
        egresos: 0,
        neto: 0,
        ventas: 0,
      };
      if (m.tipo === "ingreso") {
        curr.ingresos += m.monto || 0;
        if (m.origen === "venta") curr.ventas += 1;
      } else {
        curr.egresos += m.monto || 0;
      }
      curr.neto = curr.ingresos - curr.egresos;
      diarioMap.set(fecha, curr);
    }
    const flujoDiario = Array.from(diarioMap.values()).sort((a, b) =>
      b.fecha.localeCompare(a.fecha)
    );

    // Top productos vendidos
    const prodMap = new Map<string, TopProductoBalance>();
    for (const v of ventas) {
      for (const item of v.items || []) {
        const key = (item.nombre || "Producto").trim();
        const curr = prodMap.get(key) || { nombre: key, cantidad: 0, total: 0 };
        curr.cantidad += item.cantidad || 0;
        curr.total += item.subtotal || 0;
        prodMap.set(key, curr);
      }
    }
    const topProductos = Array.from(prodMap.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);

    return {
      resumen: {
        totalIngresos,
        ingresosPorVentas,
        ingresosManuales,
        totalEgresos,
        balanceNeto,
        margenNetoPct,
        efectivoEnCaja,
        totalVentas,
        ticketPromedio,
        totalPropinas,
        totalDescuentos,
        cantidadIngresos: ingresosMovs.length,
        cantidadEgresos: egresosMovs.length,
      },
      porMetodoPago,
      porTipoServicio,
      egresosPorMotivo,
      ingresosPorConcepto,
      flujoDiario,
      topProductos,
      movimientos: movs,
    };
  },
};
