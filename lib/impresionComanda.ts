import { Venta, ConfiguracionComanda, OrdenMesa, ItemOrden, RegistroObsequio } from "@/types";
import { formatearFechaHora, formatearMoneda } from "./formatters";
import {
  construirTicketEscPos,
  esDocumentoCliente,
  construirObsequioEscPos,
  imprimirEscPosSerial,
  soportaWebSerial,
} from "./escposSerial";
import { equipoUsaBluetooth, EVENTO_DIALOGO_IMPRESION } from "./bluetoothDirecto";

export const CONFIG_COMANDA_DEFECTO: ConfiguracionComanda = {
  activada: false,
  nombreImpresora: "",
  anchoPapel: "80mm",
  incluirPrecios: false,
  tamanoFuente: "normal",
  tituloComanda: "COMANDA DE PREPARACIÓN",
  cortarPapel: true,
  copias: 1,
  anchoImpresionMm: undefined,
  margenIzquierdoMm: 0,
  modoImpresion: "navegador",
  baudRateSerial: 9600,
};

const STORAGE_KEY = "nasty_config_comanda";

/**
 * Carga la configuración de comandas (primero de la API, con fallback a localStorage)
 */
export async function obtenerConfiguracionComanda(): Promise<ConfiguracionComanda> {
  if (typeof window === "undefined") return CONFIG_COMANDA_DEFECTO;

  try {
    const res = await fetch("/api/configuracion/comanda");
    if (res.ok) {
      const data = await res.json();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return data;
    }
  } catch {
    // Si la API falla, usamos localStorage
  }

  const guardado = localStorage.getItem(STORAGE_KEY);
  if (guardado) {
    try {
      return { ...CONFIG_COMANDA_DEFECTO, ...JSON.parse(guardado) };
    } catch {
      // Ignorar error de parseo
    }
  }

  return CONFIG_COMANDA_DEFECTO;
}

/**
 * Guarda la configuración de comanda en la API y en localStorage
 */
export async function guardarConfiguracionComanda(
  config: ConfiguracionComanda
): Promise<ConfiguracionComanda> {
  if (typeof window !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  }

  try {
    const res = await fetch("/api/configuracion/comanda", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config),
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (err) {
    console.warn("No se pudo sincronizar la configuración con el servidor:", err);
  }

  return config;
}

/**
 * Genera el documento HTML optimizado para impresora térmica de tickets (80mm o 58mm)
 */
export function generarHtmlComanda(venta: Venta, config: ConfiguracionComanda): string {
  const esFactura = esDocumentoCliente(config);
  const nombreNegocio = (config.nombreNegocio || "WallPos").trim() || "WallPos";
  const is58 = config.anchoPapel === "58mm";
  const anchoUtilMm =
    typeof config.anchoImpresionMm === "number" &&
      config.anchoImpresionMm >= 30 &&
      config.anchoImpresionMm <= 85
      ? config.anchoImpresionMm
      : is58
        ? 40
        : 72;
  const margenIzqMm =
    typeof config.margenIzquierdoMm === "number" &&
      config.margenIzquierdoMm >= 0 &&
      config.margenIzquierdoMm <= 15
      ? config.margenIzquierdoMm
      : 0;
  const bodyWidth = `${anchoUtilMm}mm`;
  const bodyPadding = is58
    ? `2mm 1mm 6mm ${margenIzqMm + 1}mm`
    : `3mm 2mm 8mm ${margenIzqMm + 2}mm`;
  const fontSize = is58
    ? config.tamanoFuente === "grande"
      ? "11.5px"
      : config.tamanoFuente === "compacto"
        ? "9.5px"
        : "10.5px"
    : config.tamanoFuente === "grande"
      ? "14px"
      : config.tamanoFuente === "compacto"
        ? "11px"
        : "12px";
  const titleSize = is58
    ? config.tamanoFuente === "grande"
      ? "14px"
      : "13px"
    : config.tamanoFuente === "grande"
      ? "17px"
      : "15px";

  const itemsHtml = (venta.items || [])
    .map((item) => {
      const acompList =
        Array.isArray(item.acompanantes) && item.acompanantes.length > 0
          ? `<div class="item-acomp">
               ${item.acompanantes
            .map(
              (a) =>
                `<div>• <b>${escapeHtml(a.grupo)}:</b> ${escapeHtml(a.opcion)}</div>`
            )
            .join("")}
             </div>`
          : "";

      const notaHtml =
        !esFactura && item.notas?.trim()
          ? `<div class="item-nota">&gt;&gt; ${escapeHtml(item.notas.trim())}</div>`
          : "";

      const precioHtml = config.incluirPrecios
        ? `<span class="item-precio">${formatearMoneda(item.subtotal)}</span>`
        : "";

      return `
        <div class="item-fila ${esFactura ? "item-fila-factura" : ""}">
          <div class="item-cabecera">
            <span class="item-cant ${esFactura ? "item-cant-factura" : ""}">${item.cantidad}${esFactura ? "" : "x"}</span>
            <span class="item-nombre ${esFactura ? "item-nombre-factura" : ""}">${escapeHtml(item.nombre)}</span>
            ${precioHtml}
          </div>
          ${acompList}
          ${notaHtml}
        </div>
      `;
    })
    .join("");

  const tieneExtras =
    Boolean(venta.descuento && venta.descuento > 0) ||
    Boolean(venta.propina && venta.propina > 0) ||
    Boolean(venta.valorDomicilio);
  const subtotalBase =
    typeof venta.subtotal === "number"
      ? venta.subtotal
      : (venta.items || []).reduce((s, i) => s + (i.subtotal || 0), 0);

  const totalHtml = config.incluirPrecios
    ? `
      <div class="${esFactura ? "espacio-totales" : "linea"}"></div>
      ${esFactura || tieneExtras
      ? `<div class="subtotal-fila"><span>${esFactura ? "TOTAL DE LA ORDEN:" : "Subtotal:"}</span><span>${formatearMoneda(subtotalBase)}</span></div>`
      : ""
    }
      ${venta.descuento && venta.descuento > 0
      ? `<div class="meta-fila"><span>Descuento:</span><span>-${formatearMoneda(venta.descuento)}</span></div>`
      : ""
    }
      ${venta.valorDomicilio
      ? `<div class="meta-fila"><span>Domicilio:</span><span>${formatearMoneda(venta.valorDomicilio)}</span></div>`
      : ""
    }
      ${venta.propina && venta.propina > 0
      ? `<div class="meta-fila"><span>${escapeHtml(
        (venta as any).etiquetaPropina || (esFactura ? "Servicio Sugerido:" : "Propina:")
      )}</span><span>${formatearMoneda(venta.propina)}</span></div>`
      : ""
    }
      ${esFactura ? `<div class="igual-derecha">============</div>` : ""}
      <div class="total-fila ${esFactura ? "total-fila-factura" : ""}">
        <span>${esFactura ? "CANTIDAD DEBIDA:" : "TOTAL:"}</span>
        <span>${formatearMoneda(venta.total)}</span>
      </div>
      ${typeof (venta as any).montoRecibido === "number" && (venta as any).montoRecibido > 0
      ? `<div class="meta-fila"><span>Recibido:</span><span>${formatearMoneda(
        (venta as any).montoRecibido
      )}</span></div>
             <div class="meta-fila"><span>Vuelto:</span><span>${formatearMoneda(
        Math.max(
          0,
          typeof (venta as any).vuelto === "number"
            ? (venta as any).vuelto
            : (venta as any).montoRecibido - venta.total
        )
      )}</span></div>`
      : ""
    }
    `
    : "";

  const notasHtml =
    venta.notas && venta.notas.trim()
      ? `
      <div class="notas-box">
        <b>NOTAS:</b> ${escapeHtml(venta.notas)}
      </div>
    `
      : "";

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
  <title>Comanda ${escapeHtml(venta.codigo)}</title>
  <style>
    @page {
      margin: 0;
      size: ${is58 ? "58mm" : "80mm"} auto;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: 'Courier New', Courier, monospace, -apple-system, sans-serif;
      font-size: ${fontSize};
      line-height: 1.3;
      color: #000;
      background: #fff;
      width: ${bodyWidth};
      max-width: ${bodyWidth};
      margin: 0;
      padding: ${bodyPadding};
    }
    .titulo {
      text-align: center;
      font-size: ${titleSize};
      font-weight: 900;
      letter-spacing: 1.5px;
      margin-bottom: 2px;
      text-transform: uppercase;
    }
    .subtitulo-fecha {
      text-align: center;
      font-size: 0.92em;
      margin-bottom: 6px;
    }
    .item-fila-factura {
      border-bottom: none;
      margin: 2px 0;
      padding-bottom: 1px;
    }
    .item-cant-factura {
      font-size: 1em;
      font-weight: normal;
      min-width: 18px;
    }
    .item-nombre-factura {
      font-weight: normal;
      text-transform: none;
    }
    .espacio-totales {
      margin-top: 8px;
    }
    .igual-derecha {
      text-align: right;
      font-size: 0.92em;
      letter-spacing: 0.5px;
      margin: 2px 0;
    }
    .total-fila-factura {
      border-top: none;
      margin-top: 3px;
      padding-top: 0;
    }
    .pie-cuenta {
      text-align: center;
      font-size: 1.05em;
      font-weight: bold;
      margin-top: 10px;
      letter-spacing: 0.5px;
    }
    .pie-gracias {
      text-align: center;
      font-size: 1em;
      margin-top: 8px;
      letter-spacing: 1px;
    }
    .linea {
      border-top: 1px dashed #000;
      margin: 4px 0;
    }
    .doble-linea {
      border-top: 2px solid #000;
      margin: 5px 0;
    }
    .meta-fila {
      display: flex;
      justify-content: space-between;
      gap: 4px;
      font-size: 0.92em;
      margin-bottom: 2px;
    }
    .item-fila {
      margin: 4px 0;
      padding-bottom: 3px;
      border-bottom: 1px dotted #ccc;
    }
    .item-fila:last-child {
      border-bottom: none;
    }
    .item-cabecera {
      display: flex;
      align-items: baseline;
      gap: 6px;
    }
    .item-cant {
      font-weight: 900;
      font-size: 1.15em;
      min-width: 24px;
    }
    .item-nombre {
      font-weight: bold;
      flex: 1;
      min-width: 0;
      word-break: break-word;
      text-transform: uppercase;
    }
    .item-precio {
      font-weight: bold;
      font-size: 0.95em;
      flex-shrink: 0;
      white-space: nowrap;
    }
    .item-acomp {
      font-size: 0.92em;
      padding-left: 20px;
      margin-top: 2px;
      color: #111;
    }
    .cliente-destacado {
      font-size: 1.35em;
      font-weight: 900;
      margin: 3px 0;
      word-break: break-word;
    }
    .item-nota {
      font-size: 1.15em;
      font-weight: 900;
      padding-left: 20px;
      margin-top: 2px;
      word-break: break-word;
    }
    .subtotal-fila {
      display: flex;
      justify-content: space-between;
      font-size: 1.05em;
      font-weight: 700;
      margin: 3px 0;
    }
    .total-fila {
      display: flex;
      justify-content: space-between;
      font-size: 1.25em;
      font-weight: 900;
      margin-top: 6px;
      padding-top: 4px;
      border-top: 1px dashed #000;
    }
    .notas-box {
      border: 1px solid #000;
      padding: 4px 6px;
      margin-top: 6px;
      font-size: 1.15em;
      font-weight: 900;
      word-break: break-word;
      border-radius: 2px;
    }
    .pie-comanda {
      text-align: center;
      font-size: 10px;
      margin-top: 8px;
      color: #333;
    }
    @media print {
      body {
        width: ${bodyWidth};
        max-width: ${bodyWidth};
        margin: 0;
        padding: ${bodyPadding};
      }
    }
  </style>
</head>
<body>
  ${esFactura
      ? `<div class="titulo">${escapeHtml(nombreNegocio)}</div>
         <div class="subtitulo-fecha">${escapeHtml(formatearFechaHora(venta.fechaHora))}</div>
         <div class="meta-fila">
           <span># de Orden: ${escapeHtml(venta.codigo)}</span>
         </div>
         <div class="cliente-destacado" style="margin-bottom: 6px;">
           Cliente / Mesa: ${escapeHtml(venta.cliente || "Consumidor Final")}
         </div>`
      : `<div class="titulo">${escapeHtml(config.tituloComanda || "COMANDA")}</div>
         <div class="doble-linea"></div>
         <div class="meta-fila">
           <span><b>ORDEN:</b> ${escapeHtml(venta.codigo)}</span>
           <span>${escapeHtml(formatearFechaHora(venta.fechaHora))}</span>
         </div>
         <div class="cliente-destacado">
           CLIENTE: ${escapeHtml(venta.cliente || "Consumidor Final")}
         </div>
         <div class="linea"></div>`
    }

  <div class="items-contenedor">
    ${itemsHtml}
  </div>

  ${notasHtml}
  ${totalHtml}

  ${esFactura
      ? `<div class="pie-cuenta">&gt;&gt; # de cuenta: ${escapeHtml(venta.codigo)} &lt;&lt;</div>
         <div class="pie-gracias">¡GRACIAS!</div>`
      : `<div class="doble-linea"></div>
         <div class="pie-comanda">*** FIN DE COMANDA ***</div>`
    }
</body>
</html>`;
}

function escapeHtml(str: string): string {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export interface ResultadoImpresion {
  ok: boolean;
  /** No se sabe si el papel salió: reimprimir solo podría duplicar la comanda. */
  incierto?: boolean;
  error?: string;
}

interface OpcionesImpresion {
  /** Si falla la impresora directa, devuelve el error en vez de abrir el diálogo del navegador. */
  sinDialogoTrasFallo?: boolean;
}

const LIMITE_IMPRESION_MS = 45_000;

/** Repite el contenido en el mismo trabajo, para que todas las copias salgan o fallen juntas. */
export function aplicarCopiasHtml(html: string, copias: number): string {
  if (copias <= 1) return html;
  return html.replace(/<body>([\s\S]*)<\/body>/, (_todo, cuerpo: string) => {
    const hojas = Array.from(
      { length: copias },
      (_, i) =>
        `<div style="break-after: ${i < copias - 1 ? "page" : "auto"};">${cuerpo}</div>`
    );
    return `<body>${hojas.join("")}</body>`;
  });
}

function repetirBytes(bytes: Uint8Array, copias: number): Uint8Array {
  const out = new Uint8Array(bytes.length * copias);
  for (let i = 0; i < copias; i++) out.set(bytes, i * bytes.length);
  return out;
}

async function imprimirEnElectron(
  html: string,
  config: ConfiguracionComanda
): Promise<ResultadoImpresion> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (window as any).electronAPI
        .printSilent({
          html,
          deviceName: config.nombreImpresora || "",
          width: config.anchoPapel,
        })
        .then((ok: boolean) =>
          ok ? { ok: true } : { ok: false, error: "La impresora rechazó la impresión." }
        ),
      new Promise<ResultadoImpresion>((resolve) => {
        temporizador = setTimeout(
          () =>
            resolve({
              ok: false,
              incierto: true,
              error: "La impresora no respondió. Revisa si salió el papel.",
            }),
          LIMITE_IMPRESION_MS
        );
      }),
    ]);
  } catch (err) {
    console.warn("Impresión silenciosa en Electron no completada:", err);
    return { ok: false, error: "No se pudo contactar la impresora." };
  } finally {
    clearTimeout(temporizador);
  }
}

function imprimirConDialogo(
  html: string,
  config: ConfiguracionComanda
): Promise<ResultadoImpresion> {
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.top = "0";
  iframe.style.left = "0";
  iframe.style.width = config.anchoPapel === "58mm" ? "58mm" : "80mm";
  iframe.style.height = "100%";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";
  iframe.style.border = "none";
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document || iframe.contentDocument;
  if (!doc) {
    iframe.remove();
    return Promise.resolve({ ok: false, error: "El navegador no pudo preparar la impresión." });
  }

  doc.open();
  doc.write(html);
  doc.close();

  return new Promise((resolve) => {
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        window.dispatchEvent(new CustomEvent(EVENTO_DIALOGO_IMPRESION));
        resolve({ ok: true });
      } catch (e) {
        console.error("Error al imprimir comanda:", e);
        resolve({ ok: false, error: "El navegador no pudo abrir la impresión." });
      } finally {
        setTimeout(() => iframe.remove(), 3000);
      }
    }, 300);
  });
}

async function despachar(
  html: string,
  construirBytes: () => Uint8Array,
  config: ConfiguracionComanda,
  opciones: OpcionesImpresion
): Promise<ResultadoImpresion> {
  if (typeof window === "undefined") return { ok: false };

  // 1. App de escritorio (Electron): impresión silenciosa
  if ((window as any).electronAPI?.printSilent) {
    const res = await imprimirEnElectron(html, config);
    if (res.ok || res.incierto || opciones.sinDialogoTrasFallo) return res;
  }

  // 2. ESC/POS directo: Bluetooth en la tablet que lo activó, o puerto serial en PC
  if (equipoUsaBluetooth() && soportaWebSerial()) {
    const res = await imprimirEscPosSerial(construirBytes(), undefined, { bluetooth: true });
    if (res.needsPairing) {
      window.dispatchEvent(new CustomEvent("wallpos:serial-printer-needed"));
      res.error = "Vuelve a elegir la impresora Bluetooth en este equipo.";
    }
    if (res.ok || res.incierto || opciones.sinDialogoTrasFallo) {
      return { ok: res.ok, incierto: res.incierto, error: res.error };
    }
  } else if (config.modoImpresion === "escpos_serial" && soportaWebSerial()) {
    const res = await imprimirEscPosSerial(construirBytes(), config.baudRateSerial || 9600);
    if (res.ok) return { ok: true };
    if (res.needsPairing) {
      window.dispatchEvent(new CustomEvent("wallpos:serial-printer-needed"));
    } else if (res.incierto || opciones.sinDialogoTrasFallo) {
      return { ok: false, incierto: res.incierto, error: res.error };
    }
  }

  // 3. Diálogo del navegador
  return imprimirConDialogo(html, config);
}

let turnoImpresion: Promise<unknown> = Promise.resolve();

/** Imprime de a un documento por vez: dos trabajos a la vez chocan en el puerto de la impresora. */
function imprimirEnTurno(
  html: string,
  construirBytes: () => Uint8Array,
  config: ConfiguracionComanda,
  opciones: OpcionesImpresion = {}
): Promise<ResultadoImpresion> {
  const copias = esDocumentoCliente(config)
    ? 1
    : Math.max(1, Math.min(5, Math.floor(Number(config.copias) || 1)));
  const turno = turnoImpresion.then(() =>
    despachar(
      aplicarCopiasHtml(html, copias),
      () => repetirBytes(construirBytes(), copias),
      config,
      opciones
    )
  );
  turnoImpresion = turno.catch(() => undefined);
  return turno;
}

/**
 * Dispara la impresión de la comanda hacia la impresora configurada
 */
export async function imprimirComanda(
  venta: Venta,
  config: ConfiguracionComanda
): Promise<boolean> {
  const res = await imprimirEnTurno(
    generarHtmlComanda(venta, config),
    () => construirTicketEscPos(venta, config),
    config
  );
  return res.ok;
}

/**
 * Imprime un trabajo de la cola con la configuración vigente de este equipo. Del equipo que lo
 * envió solo se respeta el contenido elegido (título y si lleva precios).
 */
export async function imprimirTrabajoDeCola(trabajo: {
  tipo: string;
  payload: any;
}): Promise<ResultadoImpresion> {
  const actual = await obtenerConfiguracionComanda();
  const { orden, items, ronda, venta, registro, config: enviada } = trabajo.payload || {};
  const opciones: OpcionesImpresion = { sinDialogoTrasFallo: true };

  if (trabajo.tipo === "comanda_obsequio" && registro) {
    return imprimirEnTurno(
      generarHtmlComandaObsequio(registro, actual),
      () => construirObsequioEscPos(registro, actual),
      actual,
      opciones
    );
  }

  let documento: Venta;
  let config: ConfiguracionComanda;
  if (trabajo.tipo === "comanda_orden" && orden && Array.isArray(items) && items.length > 0) {
    documento = comandaDesdeOrden(orden, items, ronda);
    config = configParaComandaOrden(actual);
  } else if (trabajo.tipo === "comanda_venta" && venta) {
    documento = venta;
    config = {
      ...actual,
      tituloComanda: enviada?.tituloComanda || actual.tituloComanda,
      incluirPrecios: enviada?.incluirPrecios ?? actual.incluirPrecios,
    };
  } else {
    return { ok: false, incierto: true, error: "La comanda llegó incompleta." };
  }

  return imprimirEnTurno(
    generarHtmlComanda(documento, config),
    () => construirTicketEscPos(documento, config),
    config,
    opciones
  );
}

/**
 * Venta ficticia para pruebas de alineación e impresión
 */
export function generarVentaPrueba(): Venta {
  return {
    _id: "test",
    codigo: "VTA-PRUEBA",
    fechaHora: new Date().toISOString(),
    cliente: "Mostrador / Prueba",
    metodoPago: "efectivo",
    items: [
      {
        idProducto: "p1",
        nombre: "Soda 14oz Especial",
        precioUnitario: 7000,
        cantidad: 1,
        subtotal: 7000,
        acompanantes: [
          { grupo: "Siropes", opcion: "Fresa" },
          { grupo: "Perlas Explosivas", opcion: "Mango" },
          { grupo: "Bordes", opcion: "Sal / Tajín" },
        ],
      },
      {
        idProducto: "p2",
        nombre: "Soda 16oz Sencilla",
        precioUnitario: 8000,
        cantidad: 2,
        subtotal: 16000,
      },
    ],
    total: 23000,
    notas: "Comanda de prueba de impresión térmica",
  };
}

/**
 * Imprime una comanda de cocina/bar para una orden de restaurante (o ronda específica)
 */
export async function imprimirComandaOrden(
  orden: OrdenMesa,
  itemsAImprimir: ItemOrden[],
  config: ConfiguracionComanda,
  ronda?: number
): Promise<boolean> {
  if (!itemsAImprimir || itemsAImprimir.length === 0) return false;
  return imprimirComanda(
    comandaDesdeOrden(orden, itemsAImprimir, ronda),
    configParaComandaOrden(config)
  );
}

function configParaComandaOrden(config: ConfiguracionComanda): ConfiguracionComanda {
  return {
    ...config,
    tituloComanda: config.tituloComanda || "COMANDA DE COCINA",
    incluirPrecios: false,
  };
}

function comandaDesdeOrden(
  orden: OrdenMesa,
  itemsAImprimir: ItemOrden[],
  ronda?: number
): Venta {
  const tituloMesa = orden.mesaNombre
    ? `${orden.mesaNombre}${orden.zonaNombre ? ` (${orden.zonaNombre})` : ""}`
    : orden.tipoServicio === "domicilio"
      ? "DOMICILIO"
      : "PARA LLEVAR";

  return {
    _id: orden._id,
    codigo: ronda ? `${orden.codigo} · R${ronda}` : orden.codigo,
    fechaHora: new Date().toISOString(),
    cliente: `${tituloMesa}${orden.meseroNombre ? ` · Mesero: ${orden.meseroNombre}` : ""}`,
    metodoPago: "efectivo",
    items: itemsAImprimir.map((i) => ({
      idProducto: i.idProducto,
      nombre: i.nombre,
      precioUnitario: i.precioUnitario,
      cantidad: i.cantidad,
      subtotal: i.subtotal,
      acompanantes: i.acompanantes,
      notas: i.notas,
    })),
    total: itemsAImprimir.reduce((s, i) => s + i.subtotal, 0),
    notas: orden.notas,
  };
}

/**
 * Imprime la cuenta normal de una mesa con precios y propina sugerida configurable
 */
export async function imprimirCuenta(
  orden: OrdenMesa,
  config: ConfiguracionComanda,
  propinaSugeridaPct: number = 0
): Promise<boolean> {
  const itemsActivos = orden.items.filter((i) => i.estadoCocina !== "cancelado");
  const subtotal = itemsActivos.reduce((s, i) => s + i.subtotal, 0);
  const pct = Math.max(0, Math.min(100, Number(propinaSugeridaPct) || 0));
  const propinaSugerida = Math.round((subtotal * pct) / 100);
  const totalConPropina = subtotal + propinaSugerida;

  const ventaVirtual: Venta & { etiquetaPropina?: string } = {
    _id: orden._id,
    codigo: orden.codigo,
    fechaHora: new Date().toISOString(),
    cliente: orden.mesaNombre
      ? `${orden.mesaNombre}${orden.cliente ? ` · ${orden.cliente}` : ""}`
      : orden.cliente || "Consumidor Final",
    metodoPago: "efectivo",
    items: itemsActivos.map((i) => ({
      idProducto: i.idProducto,
      nombre: i.nombre,
      precioUnitario: i.precioUnitario,
      cantidad: i.cantidad,
      subtotal: i.subtotal,
      acompanantes: i.acompanantes,
    })),
    subtotal,
    propina: propinaSugerida,
    etiquetaPropina: pct > 0 ? `Propina sugerida (${pct}%):` : undefined,
    total: totalConPropina,
    notas: orden.notas,
  };

  return imprimirComanda(ventaVirtual, {
    ...config,
    tituloComanda: "CUENTA DE MESA",
    incluirPrecios: true,
  });
}

/**
 * Imprime la factura/comprobante final de una venta ya cobrada
 */
export async function imprimirFacturaVenta(
  venta: Venta,
  config: ConfiguracionComanda
): Promise<boolean> {
  const incluirPropina = Boolean(config.incluirPropinaEnFactura);
  const propinaFinal = incluirPropina ? venta.propina || 0 : 0;
  const totalFinal = incluirPropina
    ? venta.total
    : Math.max(0, venta.total - (venta.propina || 0));

  const ventaConNota: Venta = {
    ...venta,
    propina: propinaFinal,
    total: totalFinal,
    notas: venta.notas
      ? `${venta.notas} · Pago: ${venta.metodoPago}`
      : `Método de pago: ${venta.metodoPago}`,
  };

  return imprimirComanda(ventaConNota, {
    ...config,
    tituloComanda: "FACTURA DE VENTA",
    incluirPrecios: true,
  });
}

/**
 * Genera el HTML especial de comanda para Obsequios / Cortesías
 */
export function generarHtmlComandaObsequio(
  registro: RegistroObsequio,
  config: ConfiguracionComanda
): string {
  const is58 = config.anchoPapel === "58mm";
  const anchoUtilMm =
    typeof config.anchoImpresionMm === "number" &&
      config.anchoImpresionMm >= 30 &&
      config.anchoImpresionMm <= 85
      ? config.anchoImpresionMm
      : is58
        ? 40
        : 72;
  const margenIzqMm =
    typeof config.margenIzquierdoMm === "number" &&
      config.margenIzquierdoMm >= 0 &&
      config.margenIzquierdoMm <= 15
      ? config.margenIzquierdoMm
      : 0;
  const bodyWidth = `${anchoUtilMm}mm`;
  const bodyPadding = is58
    ? `2mm 1mm 6mm ${margenIzqMm + 1}mm`
    : `3mm 2mm 8mm ${margenIzqMm + 2}mm`;
  const nombreNegocio = (config.nombreNegocio || "WallPos").trim() || "WallPos";
  const fontSize = is58
    ? config.tamanoFuente === "grande"
      ? "11.5px"
      : config.tamanoFuente === "compacto"
        ? "9.5px"
        : "10.5px"
    : config.tamanoFuente === "grande"
      ? "14px"
      : config.tamanoFuente === "compacto"
        ? "11px"
        : "12px";

  const itemsHtml = (registro.items || [])
    .map((item) => {
      return `
        <div class="obs-item">
          <div class="obs-item-top">
            <span class="obs-cant">${item.cantidad}x</span>
            <span class="obs-nombre">${escapeHtml(item.nombre)}</span>
          </div>
        </div>
      `;
    })
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
  <title>Obsequio ${escapeHtml(registro.codigo)}</title>
  <style>
    @page { margin: 0; size: ${is58 ? "58mm" : "80mm"} auto; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Courier New', Courier, monospace, sans-serif;
      font-size: ${fontSize};
      line-height: 1.3;
      color: #000;
      background: #fff;
      width: ${bodyWidth};
      max-width: ${bodyWidth};
      margin: 0;
      padding: ${bodyPadding};
    }
    .banner-obsequio {
      background: #000;
      color: #fff;
      text-align: center;
      font-weight: 900;
      font-size: 14px;
      letter-spacing: 1.5px;
      padding: 5px 4px;
      margin-bottom: 5px;
      text-transform: uppercase;
    }
    .negocio {
      text-align: center;
      font-weight: bold;
      font-size: 13px;
      margin-bottom: 2px;
    }
    .fecha {
      text-align: center;
      font-size: 11px;
      margin-bottom: 6px;
    }
    .linea {
      border-top: 1px dashed #000;
      margin: 5px 0;
    }
    .meta {
      font-size: 11px;
      margin-bottom: 2px;
    }
    .obs-item {
      margin: 5px 0;
      padding-bottom: 4px;
      border-bottom: 1px dotted #999;
    }
    .obs-item:last-child { border-bottom: none; }
    .obs-item-top {
      display: flex;
      gap: 6px;
      font-weight: 900;
    }
    .obs-cant { min-width: 24px; }
    .obs-nombre { flex: 1; text-transform: uppercase; }
    .obs-badge-row {
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      padding-left: 24px;
      margin-top: 2px;
    }
    .obs-badge {
      font-weight: bold;
      border: 1px solid #000;
      padding: 0 3px;
    }
    .obs-normal { color: #333; }
    .totales {
      margin-top: 6px;
      font-size: 12px;
    }
    .totales-fila {
      display: flex;
      justify-content: space-between;
      margin-bottom: 2px;
    }
    .totales-final {
      display: flex;
      justify-content: space-between;
      font-weight: 900;
      font-size: 13px;
      border-top: 1px dashed #000;
      padding-top: 4px;
      margin-top: 4px;
    }
    .pie {
      text-align: center;
      font-size: 10px;
      font-weight: bold;
      margin-top: 8px;
      letter-spacing: 0.5px;
    }
  </style>
</head>
<body>
  <div class="banner-obsequio">★ OBSEQUIO / CORTESÍA ★</div>
  <div class="negocio">${escapeHtml(nombreNegocio)}</div>
  <div class="fecha">${escapeHtml(formatearFechaHora(registro.fechaHora))}</div>
  <div class="linea"></div>
  <div class="meta"><b>CÓDIGO:</b> ${escapeHtml(registro.codigo)}</div>
  <div class="meta"><b>BENEFICIARIO:</b> ${escapeHtml(registro.beneficiario)}</div>
  ${registro.motivo ? `<div class="meta"><b>MOTIVO:</b> ${escapeHtml(registro.motivo)}</div>` : ""}
  ${registro.creadoPor ? `<div class="meta"><b>AUTORIZÓ:</b> ${escapeHtml(registro.creadoPor)}</div>` : ""}
  <div class="linea"></div>
  <div>${itemsHtml}</div>
  <div class="linea"></div>
  <div class="pie">*** NO CONTABILIZA EN VENTAS ***</div>
</body>
</html>`;
}

/**
 * Imprime la comanda especial de un obsequio / cortesía
 */
export async function imprimirComandaObsequio(
  registro: RegistroObsequio,
  config: ConfiguracionComanda
): Promise<boolean> {
  const res = await imprimirEnTurno(
    generarHtmlComandaObsequio(registro, config),
    () => construirObsequioEscPos(registro, config),
    config
  );
  return res.ok;
}

/**
 * Envía una comanda de obsequio a la cola de impresión del rol configurado
 */
export async function encolarImpresionComandaObsequio(
  registro: RegistroObsequio,
  config: ConfiguracionComanda,
  creadoPor?: string
): Promise<boolean> {
  try {
    const res = await fetch("/api/impresion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tipo: "comanda_obsequio",
        creadoPor: creadoPor || "Admin",
        payload: { registro, config },
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Envía una comanda de orden de mesa a la cola de impresión de Caja.
 */
export async function encolarImpresionComandaOrden(
  orden: OrdenMesa,
  items: ItemOrden[],
  config: ConfiguracionComanda,
  ronda?: number,
  creadoPor?: string
): Promise<boolean> {
  try {
    const res = await fetch("/api/impresion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tipo: "comanda_orden",
        creadoPor: creadoPor || "Mesero",
        payload: { orden, items, config, ronda },
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Envía una comanda de venta (Para Llevar / Domicilio) a la cola de impresión de Caja.
 */
export async function encolarImpresionComandaVenta(
  venta: Venta,
  config: ConfiguracionComanda,
  creadoPor?: string
): Promise<boolean> {
  try {
    const res = await fetch("/api/impresion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tipo: "comanda_venta",
        creadoPor: creadoPor || "Mesero",
        payload: { venta, config },
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
