import { readDb, writeDb, generateId } from "@/lib/localdb";
import { filtrarPorPeriodo } from "@/lib/dateFilters";
import {
  MovimientoCaja,
  FiltrosCaja,
  MetricasCaja,
  TipoMovimientoCaja,
  MetodoPago,
} from "@/types";

export const cajaService = {
  obtenerMovimientos(filtros?: FiltrosCaja): {
    movimientos: MovimientoCaja[];
    metricas: MetricasCaja;
  } {
    const db = readDb();
    const todos = [...(db.movimientosCaja || [])];

    // Ordenar descendente por fechaHora
    todos.sort((a, b) => new Date(b.fechaHora).getTime() - new Date(a.fechaHora).getTime());

    // Efectivo acumulado en caja (ingresos en efectivo menos egresos en efectivo, independiente de filtros)
    const efectivoEnCaja = todos.reduce((acc, m) => {
      if ((m.metodoPago || "efectivo") !== "efectivo") return acc;
      return m.tipo === "ingreso" ? acc + (m.monto || 0) : acc - (m.monto || 0);
    }, 0);

    let lista = [...todos];

    if (filtros) {
      const { periodo, fechaInicio, fechaFin, tipo, origen, metodoPago, busqueda } = filtros;

      lista = filtrarPorPeriodo(lista, periodo, fechaInicio, fechaFin);

      if (tipo && tipo !== "todos") {
        lista = lista.filter((m) => m.tipo === tipo);
      }

      if (origen && origen !== "todos") {
        lista = lista.filter((m) => m.origen === origen);
      }

      if (metodoPago && metodoPago !== "todos") {
        lista = lista.filter((m) => (m.metodoPago || "efectivo") === metodoPago);
      }

      if (busqueda && busqueda.trim()) {
        const q = busqueda.toLowerCase().trim();
        lista = lista.filter(
          (m) =>
            m.motivo?.toLowerCase().includes(q) ||
            m.ventaCodigo?.toLowerCase().includes(q) ||
            m.notas?.toLowerCase().includes(q)
        );
      }
    }

    let ventasPeriodo = filtrarPorPeriodo(
      db.ventas || [],
      filtros?.periodo,
      filtros?.fechaInicio,
      filtros?.fechaFin
    );
    if (filtros?.metodoPago && filtros.metodoPago !== "todos") {
      ventasPeriodo = ventasPeriodo.filter(
        (v) =>
          v.metodoPago === filtros.metodoPago ||
          v.pagos?.some((p) => p.metodoPago === filtros.metodoPago)
      );
    }
    const totalPropinas = ventasPeriodo.reduce(
      (acc, v) => acc + (Number(v.propina) || 0),
      0
    );

    const metricas = this.calcularMetricas(lista, efectivoEnCaja, totalPropinas);
    return { movimientos: lista, metricas };
  },

  crearMovimiento(datos: {
    tipo: TipoMovimientoCaja;
    monto: number;
    motivo: string;
    metodoPago?: MetodoPago;
    notas?: string;
  }): MovimientoCaja {
    if (datos.tipo !== "ingreso" && datos.tipo !== "egreso") {
      throw new Error("El tipo de movimiento debe ser ingreso o egreso.");
    }

    const monto = Number(datos.monto);
    if (!Number.isFinite(monto) || monto <= 0) {
      throw new Error("El monto debe ser mayor a cero.");
    }

    const motivo = datos.motivo?.trim();
    if (!motivo) {
      throw new Error("Debes especificar un motivo para el movimiento.");
    }

    const db = readDb();
    if (!Array.isArray(db.movimientosCaja)) {
      db.movimientosCaja = [];
    }

    const nuevo: MovimientoCaja = {
      _id: generateId(),
      fechaHora: new Date().toISOString(),
      tipo: datos.tipo,
      origen: "manual",
      monto,
      motivo,
      metodoPago: datos.metodoPago || "efectivo",
      notas: datos.notas?.trim() || "",
    };

    db.movimientosCaja.push(nuevo);
    writeDb(db);
    return nuevo;
  },

  eliminarMovimiento(id: string): boolean {
    const db = readDb();
    const lista = db.movimientosCaja || [];
    const target = lista.find((m) => m._id === id);

    if (!target) {
      return false;
    }

    if (target.origen === "venta") {
      throw new Error(
        "Los ingresos registrados automáticamente por ventas deben anularse desde el Registro de Ventas."
      );
    }

    db.movimientosCaja = lista.filter((m) => m._id !== id);
    writeDb(db);
    return true;
  },

  calcularMetricas(
    movimientos: MovimientoCaja[],
    efectivoEnCaja: number,
    totalPropinas: number = 0
  ): MetricasCaja {
    let totalIngresos = 0;
    let totalIngresosEfectivo = 0;
    let totalIngresosTransferencia = 0;
    let totalEgresos = 0;

    for (const m of movimientos) {
      const val = Number(m.monto) || 0;
      if (m.tipo === "ingreso") {
        totalIngresos += val;
        if ((m.metodoPago || "efectivo") === "efectivo") {
          totalIngresosEfectivo += val;
        } else if (m.metodoPago === "transferencia") {
          totalIngresosTransferencia += val;
        }
      } else {
        totalEgresos += val;
      }
    }

    return {
      totalIngresos,
      totalIngresosEfectivo,
      totalIngresosTransferencia,
      totalEgresos,
      gananciaNeta: totalIngresos - totalEgresos,
      efectivoEnCaja,
      totalPropinas,
      totalMovimientos: movimientos.length,
    };
  },
};
