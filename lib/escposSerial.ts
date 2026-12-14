import { Venta, ConfiguracionComanda, RegistroObsequio } from "@/types";
import { formatearFechaHora, formatearMoneda } from "./formatters";

interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: unknown;
  writable: WritableStream<Uint8Array> | null;
}

function getSerialApi(): {
  getPorts(): Promise<SerialPortLike[]>;
  requestPort(): Promise<SerialPortLike>;
} | null {
  if (typeof navigator === "undefined") return null;
  const nav = navigator as unknown as {
    serial?: {
      getPorts(): Promise<SerialPortLike[]>;
      requestPort(): Promise<SerialPortLike>;
    };
  };
  return nav.serial ?? null;
}

export function soportaWebSerial(): boolean {
  return getSerialApi() !== null;
}

export async function obtenerPuertoSerialAutorizado(): Promise<SerialPortLike | null> {
  const api = getSerialApi();
  if (!api) return null;
  try {
    const ports = await api.getPorts();
    return ports.length > 0 ? ports[0] : null;
  } catch {
    return null;
  }
}

export async function seleccionarImpresoraSerial(): Promise<boolean> {
  const api = getSerialApi();
  if (!api) return false;
  try {
    const port = await api.requestPort();
    return Boolean(port);
  } catch {
    return false;
  }
}

/**
 * Normaliza caracteres latinos a ASCII/CP437 seguro para impresoras térmicas genéricas
 */
function normalizarTexto(texto: string): string {
  return (texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E\n]/g, " ");
}

function ajustarDosColumnas(izq: string, der: string, ancho: number): string {
  const l = normalizarTexto(izq);
  const r = normalizarTexto(der);
  if (l.length + r.length + 1 <= ancho) {
    return l + " ".repeat(ancho - l.length - r.length) + r;
  }
  const maxIzq = Math.max(4, ancho - r.length - 1);
  return l.slice(0, maxIzq) + " " + r;
}

function envolverLinea(texto: string, ancho: number): string[] {
  const limpio = normalizarTexto(texto);
  if (limpio.length <= ancho) return [limpio];
  const palabras = limpio.split(" ");
  const lineas: string[] = [];
  let actual = "";
  for (const p of palabras) {
    if (!actual) {
      actual = p.slice(0, ancho);
    } else if (actual.length + 1 + p.length <= ancho) {
      actual += " " + p;
    } else {
      lineas.push(actual);
      actual = p.slice(0, ancho);
    }
  }
  if (actual) lineas.push(actual);
  return lineas;
}

function encodeAscii(str: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    out.push(code <= 0x7f ? code : 0x3f);
  }
  return out;
}

class EscPosBuilder {
  private buf: number[] = [];

  init() {
    this.buf.push(0x1b, 0x40); // ESC @
    return this;
  }
  align(mode: "left" | "center" | "right") {
    const n = mode === "center" ? 1 : mode === "right" ? 2 : 0;
    this.buf.push(0x1b, 0x61, n); // ESC a n
    return this;
  }
  bold(on: boolean) {
    this.buf.push(0x1b, 0x45, on ? 1 : 0); // ESC E n
    return this;
  }
  size(doubleWidth: boolean, doubleHeight: boolean) {
    const n = (doubleWidth ? 0x10 : 0) | (doubleHeight ? 0x01 : 0);
    this.buf.push(0x1d, 0x21, n); // GS ! n
    return this;
  }
  line(text = "") {
    this.buf.push(...encodeAscii(normalizarTexto(text) + "\n"));
    return this;
  }
  feed(lines = 3) {
    this.buf.push(0x1b, 0x64, Math.max(1, Math.min(10, lines))); // ESC d n
    return this;
  }
  cut() {
    this.buf.push(0x1d, 0x56, 0x42, 0x00); // GS V 66 0
    return this;
  }
  bytes(): Uint8Array {
    return new Uint8Array(this.buf);
  }
}

export function construirTicketEscPos(
  venta: Venta,
  config: ConfiguracionComanda
): Uint8Array {
  const ancho = config.anchoPapel === "58mm" ? 32 : 48;
  const esFactura =
    config.incluirPrecios &&
    config.tituloComanda !== "COMANDA DE COCINA" &&
    config.tituloComanda !== "COMANDA DE PREPARACIÓN" &&
    config.tituloComanda !== "CUENTA DE MESA";
  const nombreNegocio = (config.nombreNegocio || "WallPos").trim() || "WallPos";

  const b = new EscPosBuilder().init();

  b.align("center").bold(true).size(false, true);
  b.line(esFactura ? nombreNegocio.toUpperCase() : (config.tituloComanda || "COMANDA"));
  b.size(false, false).bold(false);
  b.line(formatearFechaHora(venta.fechaHora));
  b.align("left");
  b.line("-".repeat(ancho));

  if (esFactura) {
    b.line(`# de Orden: ${venta.codigo}`);
    b.line(`Cliente / Mesa: ${venta.cliente || "Consumidor Final"}`);
  } else {
    b.bold(true).line(`ORDEN: ${venta.codigo}`).bold(false);
    b.line(`CLIENTE: ${venta.cliente || "Consumidor Final"}`);
  }
  b.line("-".repeat(ancho));

  for (const item of venta.items || []) {
    const prefix = `${item.cantidad}${esFactura ? " " : "x "}`;
    const precio = config.incluirPrecios ? formatearMoneda(item.subtotal) : "";
    if (precio) {
      const primeraLineaMax = Math.max(8, ancho - precio.length - 1);
      const nombreLineas = envolverLinea(`${prefix}${item.nombre.toUpperCase()}`, primeraLineaMax);
      b.line(ajustarDosColumnas(nombreLineas[0], precio, ancho));
      for (let i = 1; i < nombreLineas.length; i++) {
        b.line("  " + nombreLineas[i]);
      }
    } else {
      for (const l of envolverLinea(`${prefix}${item.nombre.toUpperCase()}`, ancho)) {
        b.bold(true).line(l).bold(false);
      }
    }
    if (Array.isArray(item.acompanantes)) {
      for (const a of item.acompanantes) {
        for (const l of envolverLinea(`  * ${a.grupo}: ${a.opcion}`, ancho)) {
          b.line(l);
        }
      }
    }
  }

  if (config.incluirPrecios) {
    b.line("-".repeat(ancho));
    const subtotalBase =
      typeof venta.subtotal === "number"
        ? venta.subtotal
        : (venta.items || []).reduce((s, i) => s + (i.subtotal || 0), 0);
    const tieneExtras =
      Boolean(venta.descuento && venta.descuento > 0) ||
      Boolean(venta.propina && venta.propina > 0);

    if (esFactura || tieneExtras) {
      b.bold(true).line(
        ajustarDosColumnas(
          esFactura ? "TOTAL DE LA ORDEN:" : "Subtotal:",
          formatearMoneda(subtotalBase),
          ancho
        )
      ).bold(false);
    }
    if (venta.descuento && venta.descuento > 0) {
      b.line(ajustarDosColumnas("Descuento:", `-${formatearMoneda(venta.descuento)}`, ancho));
    }
    if (venta.propina && venta.propina > 0) {
      const etiq =
        (venta as unknown as { etiquetaPropina?: string }).etiquetaPropina ||
        (esFactura ? "Servicio Sugerido:" : "Propina:");
      b.line(ajustarDosColumnas(etiq, formatearMoneda(venta.propina), ancho));
    }
    if (esFactura) {
      b.align("right").line("============").align("left");
    }
    b.bold(true).line(
      ajustarDosColumnas(
        esFactura ? "CANTIDAD DEBIDA:" : "TOTAL:",
        formatearMoneda(venta.total),
        ancho
      )
    ).bold(false);

    const extra = venta as unknown as { montoRecibido?: number; vuelto?: number };
    if (typeof extra.montoRecibido === "number" && extra.montoRecibido > 0) {
      const vuelto =
        typeof extra.vuelto === "number"
          ? extra.vuelto
          : Math.max(0, extra.montoRecibido - venta.total);
      b.line(ajustarDosColumnas("Recibido:", formatearMoneda(extra.montoRecibido), ancho));
      b.line(ajustarDosColumnas("Vuelto:", formatearMoneda(vuelto), ancho));
    }
  }

  if (venta.notas && venta.notas.trim()) {
    b.line("-".repeat(ancho));
    for (const l of envolverLinea(`NOTAS: ${venta.notas}`, ancho)) {
      b.line(l);
    }
  }

  b.line("");
  b.align("center");
  if (esFactura) {
    b.bold(true).line(`>> # de cuenta: ${venta.codigo} <<`).bold(false);
    b.line("¡GRACIAS!");
  } else {
    b.line("WallPos - Comanda");
  }

  b.feed(4);
  if (config.cortarPapel) b.cut();
  return b.bytes();
}

export function construirObsequioEscPos(
  registro: RegistroObsequio,
  config: ConfiguracionComanda
): Uint8Array {
  const ancho = config.anchoPapel === "58mm" ? 32 : 48;
  const b = new EscPosBuilder().init();

  b.align("center").bold(true).size(false, true);
  b.line("*** OBSEQUIO ***");
  b.size(false, false).bold(false);
  b.line(formatearFechaHora(registro.fechaHora));
  b.align("left");
  b.line("-".repeat(ancho));
  b.bold(true).line(`CODIGO: ${registro.codigo}`).bold(false);
  if (registro.beneficiario) b.line(`PARA: ${registro.beneficiario}`);
  if (registro.creadoPor) b.line(`AUTORIZA: ${registro.creadoPor}`);
  b.line("-".repeat(ancho));

  for (const item of registro.items || []) {
    const precio =
      item.precioEspecial === 0 ? "GRATIS" : formatearMoneda(item.subtotal);
    b.line(ajustarDosColumnas(`${item.cantidad}x ${item.nombre.toUpperCase()}`, precio, ancho));
  }
  b.line("-".repeat(ancho));
  b.bold(true).line(
    ajustarDosColumnas(
      "VALOR:",
      registro.total === 0 ? "GRATUITO ($0)" : formatearMoneda(registro.total),
      ancho
    )
  ).bold(false);

  if (registro.motivo && registro.motivo.trim()) {
    for (const l of envolverLinea(`MOTIVO: ${registro.motivo}`, ancho)) {
      b.line(l);
    }
  }

  b.feed(4);
  if (config.cortarPapel) b.cut();
  return b.bytes();
}

export async function imprimirEscPosSerial(
  bytes: Uint8Array,
  baudRate = 9600
): Promise<{ ok: boolean; needsPairing?: boolean }> {
  const port = await obtenerPuertoSerialAutorizado();
  if (!port) {
    return { ok: false, needsPairing: true };
  }

  let openedHere = false;
  try {
    if (!port.writable) {
      await port.open({ baudRate });
      openedHere = true;
    }
    if (!port.writable) return { ok: false };
    const writer = port.writable.getWriter();
    try {
      await writer.write(bytes);
    } finally {
      writer.releaseLock();
    }
    return { ok: true };
  } catch (err) {
    console.warn("Error al imprimir vía Web Serial ESC/POS:", err);
    return { ok: false };
  } finally {
    if (openedHere) {
      try {
        await port.close();
      } catch {
        // Ignorar cierre si ya estaba cerrado
      }
    }
  }
}
