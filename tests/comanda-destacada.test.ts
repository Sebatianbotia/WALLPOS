import test from "node:test";
import assert from "node:assert/strict";
import { construirTicketEscPos } from "../lib/escposSerial";
import { CONFIG_COMANDA_DEFECTO, generarHtmlComanda } from "../lib/impresionComanda";
import { Venta } from "../types";

const venta = {
  _id: "v",
  codigo: "ORD-9",
  fechaHora: "2026-12-21T20:00:00.000Z",
  cliente: "Juliana",
  metodoPago: "efectivo",
  total: 20000,
  notas: "Sin servilletas",
  items: [
    { idProducto: "p", nombre: "Picada", precioUnitario: 20000, cantidad: 1, subtotal: 20000, notas: "Sin cebolla" },
  ],
} as Venta;

// ESC E 1 (negrita) y GS ! 1 (doble alto) justo antes del texto
const DESTACADO = [0x1b, 0x45, 1, 0x1d, 0x21, 1];
const destacado = (bytes: Uint8Array, texto: string) => {
  const s = Buffer.from(bytes).toString("latin1");
  const i = s.indexOf(texto);
  return i >= 0 && [...Buffer.from(s.slice(i - 6, i), "latin1")].join() === DESTACADO.join();
};

for (const tituloComanda of ["COMANDA DE COCINA", "FACTURA DE VENTA"]) {
  test(`${tituloComanda}: el cliente se imprime grande y en negrita`, () => {
    const config = { ...CONFIG_COMANDA_DEFECTO, tituloComanda, incluirPrecios: tituloComanda !== "COMANDA DE COCINA" };
    assert.match(generarHtmlComanda(venta, config), /class="cliente-destacado"[^>]*>\s*(CLIENTE|Cliente \/ Mesa): Juliana/);
    assert.ok(destacado(construirTicketEscPos(venta, config), tituloComanda.startsWith("COMANDA") ? "CLIENTE: Juliana" : "Cliente / Mesa: Juliana"));
  });
}

test("Las notas del pedido y de cada producto salen grandes y en negrita en la comanda", () => {
  const config = { ...CONFIG_COMANDA_DEFECTO, incluirPrecios: false };
  const html = generarHtmlComanda(venta, config);
  assert.match(html, /class="notas-box"/);
  assert.match(html, /\.notas-box \{[^}]*font-weight: 900/);
  assert.match(html, /\.item-nota \{[^}]*font-size: 1\.15em/);
  const bytes = construirTicketEscPos(venta, config);
  assert.ok(destacado(bytes, "NOTAS: Sin servilletas"));
  assert.ok(destacado(bytes, ">> Sin cebolla"));
});
