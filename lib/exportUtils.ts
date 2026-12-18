import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { Venta, MetricasVentas } from "@/types";
import type { InformeBalance } from "@/services/balance.service";
import { formatearMoneda, formatearFechaHora } from "@/lib/formatters";

const EXCEL_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const PDF_MIME = "application/pdf";
const CSV_MIME = "text/csv;charset=utf-8;";

/**
 * Descarga un Blob desde la memoria RAM del navegador usando URL.createObjectURL
 * y libera inmediatamente la memoria con URL.revokeObjectURL.
 */
export function descargarBlob(blob: Blob, fileName: string): void {
  if (typeof window === "undefined") return;
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/**
 * Sube un Blob generado en el navegador directamente a Cloudflare R2
 * usando una Presigned URL (PUT) sin pasar el archivo binario por el servidor.
 */
export async function subirBlobAR2(
  blob: Blob,
  fileName: string,
  contentType: string = blob.type || "application/octet-stream"
): Promise<{ ok: boolean; key?: string; error?: string }> {
  try {
    const resSign = await fetch("/api/respaldo/nube/presigned", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName, contentType }),
    });
    if (!resSign.ok) {
      const err = await resSign.json().catch(() => ({}));
      return {
        ok: false,
        error: err?.error || "No se pudo obtener la URL firmada de R2.",
      };
    }

    const { url, key } = (await resSign.json()) as { url: string; key: string };
    const putRes = await fetch(url, {
      method: "PUT",
      headers: { "Content-Type": contentType },
      body: blob,
    });

    if (!putRes.ok) {
      return { ok: false, error: `Error al subir a R2 (${putRes.status}).` };
    }
    return { ok: true, key };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Error de red al subir a R2." };
  }
}

function workbookABlob(wb: XLSX.WorkBook): Blob {
  const buffer = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  return new Blob([buffer], { type: EXCEL_MIME });
}

/**
 * Genera y descarga un archivo CSV usando Blob nativo de JavaScript (sin dependencias).
 */
export function exportarACSV(
  rows: Record<string, unknown>[],
  fileName: string
): Blob {
  if (rows.length === 0) {
    const emptyBlob = new Blob(["\uFEFF"], { type: CSV_MIME });
    descargarBlob(emptyBlob, fileName);
    return emptyBlob;
  }

  const headers = Object.keys(rows[0]);
  const escapar = (val: unknown) => {
    const s = String(val ?? "");
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const lines = [
    headers.map(escapar).join(","),
    ...rows.map((row) => headers.map((h) => escapar(row[h])).join(",")),
  ];

  // BOM UTF-8 (\uFEFF) para compatibilidad directa con Excel
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: CSV_MIME });
  descargarBlob(blob, fileName);
  return blob;
}

/**
 * Exporta el listado de ventas a CSV (Blob nativo)
 */
export function exportarVentasACSV(
  ventas: Venta[],
  periodoNombre: string = "reporte"
): Blob {
  const rows = ventas.map((v) => ({
    Codigo: v.codigo,
    FechaHora: formatearFechaHora(v.fechaHora),
    Cliente: v.cliente || "Consumidor Final",
    MetodoPago: (v.metodoPago || "").toUpperCase(),
    Items: v.items?.reduce((sum, item) => sum + (item.cantidad || 0), 0) || 0,
    Domicilio: v.valorDomicilio || 0,
    Total: v.total,
    Notas: v.notas || "",
  }));

  const cleanPeriodo = periodoNombre.toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  const fileName = `Ventas_${cleanPeriodo}_${new Date().toISOString().slice(0, 10)}.csv`;
  return exportarACSV(rows, fileName);
}

/**
 * Exporta el listado de ventas a un archivo Excel (.xlsx) ensamblado en memoria como Blob.
 */
export function exportarVentasAExcel(
  ventas: Venta[],
  periodoNombre: string = "reporte",
  metricas?: MetricasVentas
): Blob {
  const wb = XLSX.utils.book_new();

  const dataVentas = ventas.map((v) => ({
    "Código Venta": v.codigo,
    "Fecha y Hora": formatearFechaHora(v.fechaHora),
    Cliente: v.cliente || "Consumidor Final",
    "Método de Pago": (v.metodoPago || "").toUpperCase(),
    "Items Totales":
      v.items?.reduce((sum, item) => sum + (item.cantidad || 0), 0) || 0,
    "Domicilio ($)": v.valorDomicilio || 0,
    "Total ($)": v.total,
    Notas: v.notas || "",
  }));

  if (metricas) {
    dataVentas.push({
      "Código Venta": "TOTALES",
      "Fecha y Hora": "",
      Cliente: `Ventas: ${metricas.totalVentas}`,
      "Método de Pago": `Items: ${metricas.productosVendidos}`,
      "Items Totales": metricas.productosVendidos,
      "Domicilio ($)": ventas.reduce((s, v) => s + (v.valorDomicilio || 0), 0),
      "Total ($)": metricas.totalRecaudado,
      Notas: `Ticket Promedio: ${formatearMoneda(metricas.ticketPromedio)}`,
    });
  }

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(dataVentas),
    "Ventas"
  );

  const dataDetalle: any[] = [];
  ventas.forEach((v) => {
    (v.items || []).forEach((item) => {
      const acompanantesTexto =
        Array.isArray(item.acompanantes) && item.acompanantes.length > 0
          ? item.acompanantes.map((a) => `${a.grupo}: ${a.opcion}`).join(" | ")
          : "-";

      dataDetalle.push({
        "Código Venta": v.codigo,
        Fecha: formatearFechaHora(v.fechaHora),
        Producto: item.nombre,
        "Acompañantes / Opciones": acompanantesTexto,
        "Precio Unitario ($)": item.precioUnitario,
        Cantidad: item.cantidad,
        "Subtotal ($)": item.subtotal,
      });
    });
  });

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(dataDetalle),
    "Detalle Items"
  );

  const cleanPeriodo = periodoNombre.toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  const fileName = `Ventas_${cleanPeriodo}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  const blob = workbookABlob(wb);
  descargarBlob(blob, fileName);
  return blob;
}

/**
 * Genera y descarga un reporte en PDF de ventas usando jsPDF + jspdf-autotable en Blob.
 */
export function exportarVentasAPDF(
  ventas: Venta[],
  periodoNombre: string = "Reporte",
  metricas?: MetricasVentas
): Blob {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 18;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 28, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text("REPORTE DE VENTAS", 14, 13);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Período: ${periodoNombre} | Generado: ${new Date().toLocaleString("es-CO")}`,
    14,
    20
  );

  y = 34;

  if (metricas) {
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(14, y, pageWidth - 28, 22, 3, 3, "FD");

    doc.setTextColor(71, 85, 105);
    doc.setFontSize(8);
    doc.text("TOTAL RECAUDADO", 20, y + 7);
    doc.text("TOTAL VENTAS", 75, y + 7);
    doc.text("TICKET PROMEDIO", 125, y + 7);
    doc.text("ITEMS VENDIDOS", 168, y + 7);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text(formatearMoneda(metricas.totalRecaudado), 20, y + 15);
    doc.text(String(metricas.totalVentas), 75, y + 15);
    doc.text(formatearMoneda(metricas.ticketPromedio), 125, y + 15);
    doc.text(String(metricas.productosVendidos), 168, y + 15);

    y += 28;
  }

  autoTable(doc, {
    startY: y,
    head: [["CÓDIGO", "FECHA Y HORA", "CLIENTE", "MÉTODO", "ITEMS", "TOTAL"]],
    body: ventas.map((v) => [
      v.codigo || "-",
      formatearFechaHora(v.fechaHora),
      (v.cliente || "Consumidor Final").slice(0, 28),
      (v.metodoPago || "").toUpperCase(),
      String(v.items?.reduce((s, it) => s + (it.cantidad || 0), 0) || 0),
      formatearMoneda(v.total),
    ]),
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 14, right: 14 },
  });

  const cleanPeriodo = periodoNombre.toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  const fileName = `Ventas_${cleanPeriodo}_${new Date().toISOString().slice(0, 10)}.pdf`;
  const blob = doc.output("blob");
  descargarBlob(blob, fileName);
  return blob;
}

/**
 * Genera una tirilla térmica en PDF (80mm) como Blob en memoria RAM.
 */
export function generarTirillaPDFBlob(
  venta: Venta,
  nombreNegocio: string = "WallPos"
): Blob {
  const items = venta.items || [];
  const alturaEstimada = Math.max(110, 75 + items.length * 8);
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [80, alturaEstimada],
  });

  let y = 10;
  doc.setFont("courier", "bold");
  doc.setFontSize(13);
  doc.text(nombreNegocio.toUpperCase(), 40, y, { align: "center" });

  y += 5;
  doc.setFont("courier", "normal");
  doc.setFontSize(8);
  doc.text(formatearFechaHora(venta.fechaHora), 40, y, { align: "center" });

  y += 6;
  doc.text(`# de Orden: ${venta.codigo}`, 5, y);
  y += 4;
  doc.text(`Cliente: ${venta.cliente || "Consumidor Final"}`, 5, y);

  y += 5;
  autoTable(doc, {
    startY: y,
    body: items.map((it) => [
      `${it.cantidad} ${it.nombre}`,
      formatearMoneda(it.subtotal),
    ]),
    theme: "plain",
    styles: { font: "courier", fontSize: 8, cellPadding: 1 },
    columnStyles: { 1: { halign: "right" } },
    margin: { left: 5, right: 5 },
  });

  const finalY = (doc as any).lastAutoTable?.finalY || y + 10;
  let ty = finalY + 5;
  if (venta.valorDomicilio) {
    doc.setFontSize(8);
    doc.text(`Domicilio: ${formatearMoneda(venta.valorDomicilio)}`, 75, ty, { align: "right" });
    ty += 5;
  }
  doc.setFont("courier", "bold");
  doc.setFontSize(10);
  doc.text(`TOTAL: ${formatearMoneda(venta.total)}`, 75, ty, {
    align: "right",
  });
  ty += 7;
  doc.setFont("courier", "normal");
  doc.setFontSize(8);
  doc.text(`>> # de cuenta: ${venta.codigo} <<`, 40, ty, { align: "center" });
  ty += 5;
  doc.text("¡GRACIAS!", 40, ty, { align: "center" });

  return doc.output("blob");
}

/**
 * Exporta el informe completo de Balance a Excel (.xlsx) como Blob.
 */
export function exportarBalanceAExcel(
  informe: InformeBalance,
  periodoNombre: string = "reporte"
): Blob {
  const wb = XLSX.utils.book_new();
  const r = informe.resumen;

  const resumenRows = [
    { Concepto: "Total Ingresos", Valor: r.totalIngresos },
    { Concepto: "  - Ingresos por Ventas POS", Valor: r.ingresosPorVentas },
    { Concepto: "  - Ingresos Manuales / Base", Valor: r.ingresosManuales },
    { Concepto: "Total Egresos / Gastos", Valor: r.totalEgresos },
    { Concepto: "Balance Neto (Utilidad)", Valor: r.balanceNeto },
    { Concepto: "Margen Neto (%)", Valor: Number(r.margenNetoPct.toFixed(2)) },
    { Concepto: "Efectivo Acumulado en Caja", Valor: r.efectivoEnCaja },
    { Concepto: "Ventas Totales (Cantidad)", Valor: r.totalVentas },
    { Concepto: "Ticket Promedio", Valor: r.ticketPromedio },
    { Concepto: "Propinas Recaudadas", Valor: r.totalPropinas },
    { Concepto: "Descuentos Otorgados", Valor: r.totalDescuentos },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(resumenRows),
    "Resumen"
  );

  const metodosRows = informe.porMetodoPago.map((m) => ({
    "Método de Pago": m.label,
    "Ingresos ($)": m.ingresos,
    "Egresos ($)": m.egresos,
    "Neto ($)": m.neto,
    Movimientos: m.cantidad,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(metodosRows),
    "Metodos de Pago"
  );

  const diarioRows = informe.flujoDiario.map((d) => ({
    Fecha: d.fecha,
    "Ingresos ($)": d.ingresos,
    "Egresos ($)": d.egresos,
    "Balance Neto ($)": d.neto,
    "Ventas POS": d.ventas,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(diarioRows),
    "Flujo Diario"
  );

  const egresosRows = informe.egresosPorMotivo.map((e) => ({
    Motivo: e.motivo,
    Cantidad: e.cantidad,
    "Total ($)": e.total,
    "% del Gasto": Number(e.porcentaje.toFixed(2)),
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(egresosRows),
    "Egresos por Concepto"
  );

  const movsRows = informe.movimientos.map((m) => ({
    "Fecha y Hora": formatearFechaHora(m.fechaHora),
    Tipo: m.tipo.toUpperCase(),
    Origen: m.origen === "venta" ? "Venta POS" : "Manual",
    Motivo: m.motivo,
    "Método de Pago": m.metodoPago || "efectivo",
    "Monto ($)": m.tipo === "ingreso" ? m.monto : -m.monto,
    Usuario: m.usuarioNombre || "-",
    Notas: m.notas || "",
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(movsRows),
    "Movimientos"
  );

  const cleanPeriodo = periodoNombre.toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  const fileName = `Balance_${cleanPeriodo}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  const blob = workbookABlob(wb);
  descargarBlob(blob, fileName);
  return blob;
}

/**
 * Genera y descarga el informe de Balance en PDF usando jsPDF + jspdf-autotable en Blob.
 */
export function exportarBalanceAPDF(
  informe: InformeBalance,
  periodoNombre: string = "Reporte"
): Blob {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const r = informe.resumen;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 28, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text("INFORME DE BALANCE (INGRESOS Y EGRESOS)", 14, 13);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Período: ${periodoNombre} | Generado: ${new Date().toLocaleString("es-CO")}`,
    14,
    20
  );

  const y = 34;
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, y, pageWidth - 28, 24, 3, 3, "FD");

  doc.setTextColor(71, 85, 105);
  doc.setFontSize(8);
  doc.text("TOTAL INGRESOS", 20, y + 7);
  doc.text("TOTAL EGRESOS", 70, y + 7);
  doc.text("BALANCE NETO", 120, y + 7);
  doc.text("EFECTIVO CAJA", 165, y + 7);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text(formatearMoneda(r.totalIngresos), 20, y + 16);
  doc.text(formatearMoneda(r.totalEgresos), 70, y + 16);
  doc.text(formatearMoneda(r.balanceNeto), 120, y + 16);
  doc.text(formatearMoneda(r.efectivoEnCaja), 165, y + 16);

  autoTable(doc, {
    startY: y + 30,
    head: [["MÉTODO", "INGRESOS", "EGRESOS", "NETO"]],
    body: informe.porMetodoPago.map((m) => [
      m.label,
      formatearMoneda(m.ingresos),
      formatearMoneda(m.egresos),
      formatearMoneda(m.neto),
    ]),
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: "bold" },
    margin: { left: 14, right: 14 },
  });

  const movStartY = ((doc as any).lastAutoTable?.finalY || y + 55) + 8;

  autoTable(doc, {
    startY: movStartY,
    head: [["FECHA", "TIPO", "MOTIVO", "MÉTODO", "MONTO"]],
    body: informe.movimientos.map((m) => [
      formatearFechaHora(m.fechaHora),
      m.tipo === "ingreso" ? "INGRESO" : "EGRESO",
      (m.motivo || "-").slice(0, 40),
      m.metodoPago || "efectivo",
      `${m.tipo === "ingreso" ? "+" : "-"}${formatearMoneda(m.monto)}`,
    ]),
    styles: { fontSize: 8, cellPadding: 2.2 },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 14, right: 14 },
  });

  const cleanPeriodo = periodoNombre.toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  const fileName = `Balance_${cleanPeriodo}_${new Date().toISOString().slice(0, 10)}.pdf`;
  const blob = doc.output("blob");
  descargarBlob(blob, fileName);
  return blob;
}
