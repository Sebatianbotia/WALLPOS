import { PeriodoFiltro } from "@/types";

export function parseStartOfDay(d: Date): Date {
  const res = new Date(d);
  res.setHours(0, 0, 0, 0);
  return res;
}

export function parseEndOfDay(d: Date): Date {
  const res = new Date(d);
  res.setHours(23, 59, 59, 999);
  return res;
}

/**
 * Filtra una lista de registros con `fechaHora` ISO según el período o rango de fechas indicado.
 */
export function filtrarPorPeriodo<T extends { fechaHora: string }>(
  lista: T[],
  periodo?: PeriodoFiltro,
  fechaInicio?: string,
  fechaFin?: string
): T[] {
  const ahora = new Date();

  if (periodo === "hoy") {
    const start = parseStartOfDay(ahora).getTime();
    const end = parseEndOfDay(ahora).getTime();
    return lista.filter((item) => {
      const t = new Date(item.fechaHora).getTime();
      return t >= start && t <= end;
    });
  }

  if (periodo === "ayer") {
    const ayer = new Date(ahora);
    ayer.setDate(ayer.getDate() - 1);
    const start = parseStartOfDay(ayer).getTime();
    const end = parseEndOfDay(ayer).getTime();
    return lista.filter((item) => {
      const t = new Date(item.fechaHora).getTime();
      return t >= start && t <= end;
    });
  }

  if (periodo === "semana") {
    // Semana actual (lunes a domingo)
    const diaSemana = ahora.getDay();
    const diffAlLunes = diaSemana === 0 ? -6 : 1 - diaSemana;
    const lunes = new Date(ahora);
    lunes.setDate(ahora.getDate() + diffAlLunes);
    const start = parseStartOfDay(lunes).getTime();
    const domingo = new Date(lunes);
    domingo.setDate(lunes.getDate() + 6);
    const end = parseEndOfDay(domingo).getTime();

    return lista.filter((item) => {
      const t = new Date(item.fechaHora).getTime();
      return t >= start && t <= end;
    });
  }

  if (periodo === "mes") {
    const primerDia = new Date(ahora.getFullYear(), ahora.getMonth(), 1);
    const ultimoDia = new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0);
    const start = parseStartOfDay(primerDia).getTime();
    const end = parseEndOfDay(ultimoDia).getTime();

    return lista.filter((item) => {
      const t = new Date(item.fechaHora).getTime();
      return t >= start && t <= end;
    });
  }

  if (fechaInicio || fechaFin) {
    const start = fechaInicio
      ? parseStartOfDay(new Date(fechaInicio + "T00:00:00")).getTime()
      : 0;
    const end = fechaFin
      ? parseEndOfDay(new Date(fechaFin + "T23:59:59")).getTime()
      : Infinity;

    return lista.filter((item) => {
      const t = new Date(item.fechaHora).getTime();
      return t >= start && t <= end;
    });
  }

  return lista;
}
