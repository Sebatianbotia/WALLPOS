import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-print-"));
process.env.WALLPOS_DB_DIR = tempDbDir;

import { LIMITE_CONFIRMACION_MS, MAX_INTENTOS, printQueue } from "../lib/printQueue";
import {
  aplicarCopiasHtml,
  CONFIG_COMANDA_DEFECTO,
  generarHtmlComanda,
  imprimirComandaOrden,
  imprimirTrabajoDeCola,
} from "../lib/impresionComanda";
import { construirTicketEscPos } from "../lib/escposSerial";
import { ConfiguracionComanda, ItemOrden, OrdenMesa, Venta } from "../types";

const venta: Venta = {
  _id: "v1",
  codigo: "ORD-0001",
  fechaHora: "2026-12-18T20:00:00.000Z",
  cliente: "Ana",
  metodoPago: "efectivo",
  total: 20000,
  items: [
    {
      idProducto: "p1",
      nombre: "Hamburguesa",
      precioUnitario: 20000,
      cantidad: 1,
      subtotal: 20000,
      notas: "Sin cebolla",
    },
  ],
};

const encolar = () => printQueue.encolar({ tipo: "comanda_venta", payload: { venta } });
const texto = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

test.beforeEach(() => {
  fs.rmSync(path.join(tempDbDir, "print-queue.json"), { force: true });
});
test.after(() => {
  fs.rmSync(tempDbDir, { recursive: true, force: true });
});

test("Cada trabajo se entrega a un solo equipo y en orden", () => {
  const a = encolar();
  const b = encolar();
  assert.equal(printQueue.reclamar("caja-1").trabajo?.id, a.id);
  assert.equal(printQueue.reclamar("caja-2").trabajo?.id, b.id);
  assert.equal(printQueue.reclamar("caja-1").trabajo, null);

  assert.equal(printQueue.registrarResultado(a.id, "caja-2", { ok: true }), null);
  assert.equal(printQueue.registrarResultado(a.id, "caja-1", { ok: true })?.estado, "impreso");
});

test("Un fallo se reintenta y al agotar los intentos queda visible hasta resolverlo", () => {
  const { id } = encolar();
  let ahora = Date.now();
  for (let i = 1; i <= MAX_INTENTOS; i++) {
    assert.equal(printQueue.reclamar("caja", ahora).trabajo?.id, id);
    const t = printQueue.registrarResultado(id, "caja", { ok: false, error: "Apagada" }, ahora);
    assert.equal(t?.estado, i < MAX_INTENTOS ? "pendiente" : "error");
    assert.equal(printQueue.reclamar("caja", ahora).trabajo, null, "Espera antes de reintentar");
    ahora += 60_000;
  }
  const { trabajo, fallidos } = printQueue.reclamar("caja", ahora);
  assert.equal(trabajo, null);
  assert.equal(fallidos[0].error, "Apagada");
  assert.equal(fallidos[0].descripcion, "ORD-0001 · Ana");

  printQueue.resolverFallido(id, "reintentar");
  assert.equal(printQueue.reclamar("caja", ahora).trabajo?.id, id);
});

test("Si no se sabe si salió el papel, avisa en vez de reimprimir solo", () => {
  const ahora = Date.now();
  const incierto = encolar();
  printQueue.reclamar("caja", ahora);
  printQueue.registrarResultado(incierto.id, "caja", { ok: false, incierto: true }, ahora);
  const sinRespuesta = encolar();
  printQueue.reclamar("caja", ahora);

  const r = printQueue.reclamar("caja", ahora + LIMITE_CONFIRMACION_MS + 1);
  assert.equal(r.trabajo, null);
  assert.deepEqual(r.fallidos.map((f) => f.id), [incierto.id, sinRespuesta.id]);

  // Una confirmación tardía del mismo equipo retira el aviso
  assert.equal(
    printQueue.registrarResultado(sinRespuesta.id, "caja", { ok: true })?.estado,
    "impreso"
  );
  assert.equal(printQueue.resolverFallido(incierto.id, "descartar")?.estado, "descartado");
  assert.equal(printQueue.reclamar("caja").fallidos.length, 0);
});

test("La cola nunca descarta pendientes al recortar el historial", () => {
  for (let i = 0; i < 70; i++) encolar();
  assert.equal(printQueue.listar("pendiente").length, 70);
  for (let i = 0; i < 60; i++) {
    const t = printQueue.reclamar("caja").trabajo!;
    printQueue.registrarResultado(t.id, "caja", { ok: true });
  }
  assert.equal(printQueue.listar("impreso").length, 50);
  assert.equal(printQueue.listar("pendiente").length, 10);
});

test("Las notas por producto salen en la comanda y no en la factura", () => {
  const factura = { ...CONFIG_COMANDA_DEFECTO, tituloComanda: "FACTURA DE VENTA", incluirPrecios: true };
  assert.match(generarHtmlComanda(venta, CONFIG_COMANDA_DEFECTO), /Sin cebolla/);
  assert.match(texto(construirTicketEscPos(venta, CONFIG_COMANDA_DEFECTO)), /Sin cebolla/);
  assert.doesNotMatch(generarHtmlComanda(venta, factura), /Sin cebolla/);
  assert.doesNotMatch(texto(construirTicketEscPos(venta, factura)), /Sin cebolla/);
});

test("Impresión desde la cola: configuración vigente, copias, de a uno y errores reales", async (t) => {
  const g = globalThis as any;
  const navOriginal = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  t.after(() => {
    delete g.window;
    delete g.localStorage;
    delete g.fetch;
    if (navOriginal) Object.defineProperty(globalThis, "navigator", navOriginal);
  });

  const actual: ConfiguracionComanda = {
    ...CONFIG_COMANDA_DEFECTO,
    nombreImpresora: "NUEVA",
    copias: 2,
  };
  g.localStorage = { setItem() {}, getItem: () => null };
  g.fetch = async () => ({ ok: true, json: async () => actual });

  const llamadas: any[] = [];
  let enCurso = 0;
  let maximo = 0;
  let responde = true;
  g.window = {
    dispatchEvent() {},
    electronAPI: {
      printSilent: async (args: any) => {
        maximo = Math.max(maximo, ++enCurso);
        await new Promise((r) => setTimeout(r, 10));
        enCurso--;
        llamadas.push(args);
        return responde;
      },
    },
  };

  const trabajo = {
    tipo: "comanda_venta",
    payload: {
      venta,
      config: { ...CONFIG_COMANDA_DEFECTO, nombreImpresora: "VIEJA", tituloComanda: "BAR" },
    },
  };
  const res = await Promise.all([imprimirTrabajoDeCola(trabajo), imprimirTrabajoDeCola(trabajo)]);
  assert.ok(res.every((r) => r.ok));
  assert.equal(maximo, 1, "Dos trabajos no deben imprimirse a la vez");
  assert.equal(llamadas[0].deviceName, "NUEVA");
  assert.equal(llamadas[0].html.match(/BAR<\/div>/g)?.length, 2, "Dos copias con el título enviado");

  responde = false;
  assert.equal((await imprimirTrabajoDeCola(trabajo)).ok, false);
  responde = true;

  // Comanda de mesa con su nota, una sola vez
  const item = { ...venta.items[0], itemId: "i1" } as unknown as ItemOrden;
  const orden = { _id: "o1", codigo: "ORD-2", mesaNombre: "Mesa 1", items: [item] } as unknown as OrdenMesa;
  assert.equal(await imprimirComandaOrden(orden, [item], { ...actual, copias: 1 }, 1), true);
  assert.equal(llamadas.at(-1).html.match(/Sin cebolla/g)?.length, 1);

  // ESC/POS: puerto que falla al abrir no debe abrir el diálogo ni darse por impreso
  delete g.window.electronAPI;
  actual.modoImpresion = "escpos_serial";
  const recibido: Uint8Array[] = [];
  let abre = false;
  const puerto: any = {
    writable: null,
    open: async () => {
      if (!abre) throw new Error("apagada");
      puerto.writable = {
        getWriter: () => ({ write: async (b: Uint8Array) => recibido.push(b), close: async () => {}, releaseLock() {} }),
      };
    },
    close: async () => {
      puerto.writable = null;
    },
  };
  Object.defineProperty(globalThis, "navigator", {
    value: { serial: { getPorts: async () => [puerto] } },
    configurable: true,
  });
  const fallo = await imprimirTrabajoDeCola(trabajo);
  assert.equal(fallo.ok, false);
  assert.match(fallo.error || "", /impresora/);

  abre = true;
  assert.equal((await imprimirTrabajoDeCola(trabajo)).ok, true);
  assert.equal(recibido.length, 1);
  assert.equal(texto(recibido[0]).match(/Sin cebolla/g)?.length, 2);
});

test("aplicarCopiasHtml conserva el documento con una sola copia", () => {
  assert.equal(aplicarCopiasHtml("<body>x</body>", 1), "<body>x</body>");
});
