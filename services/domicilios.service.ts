import { filtrarPorPeriodo } from "@/lib/dateFilters";
import { leerDbCompartida } from "@/lib/localdb";
import { InformeDomicilios, PeriodoFiltro } from "@/types";

function claveDia(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const domiciliosService = {
  /** Domicilios ya cobrados del período, con lo recaudado solo por el envío. */
  generarInforme(filtros: {
    periodo?: PeriodoFiltro;
    fechaInicio?: string;
    fechaFin?: string;
  }): InformeDomicilios {
    const domicilios = filtrarPorPeriodo(
      leerDbCompartida().ventas.filter((v) => v.tipoServicio === "domicilio"),
      filtros.periodo,
      filtros.fechaInicio,
      filtros.fechaFin
    )
      .map((v) => ({
        _id: v._id,
        codigo: v.codigo,
        fechaHora: v.fechaHora,
        cliente: v.cliente || "Domicilio",
        metodoPago: v.metodoPago,
        valorDomicilio: v.valorDomicilio || 0,
        total: v.total,
      }))
      .sort((a, b) => new Date(b.fechaHora).getTime() - new Date(a.fechaHora).getTime());

    const sumar = (lista: typeof domicilios) =>
      lista.reduce((s, d) => s + d.valorDomicilio, 0);

    const dias = new Map<string, { fecha: string; cantidad: number; total: number }>();
    for (const d of domicilios) {
      const fecha = claveDia(d.fechaHora);
      const dia = dias.get(fecha) || { fecha, cantidad: 0, total: 0 };
      dia.cantidad += 1;
      dia.total += d.valorDomicilio;
      dias.set(fecha, dia);
    }

    return {
      resumen: {
        cantidad: domicilios.length,
        total: sumar(domicilios),
        efectivo: sumar(domicilios.filter((d) => d.metodoPago === "efectivo")),
        transferencia: sumar(domicilios.filter((d) => d.metodoPago === "transferencia")),
        mixto: sumar(domicilios.filter((d) => d.metodoPago === "mixto")),
      },
      porDia: [...dias.values()],
      domicilios,
    };
  },
};
