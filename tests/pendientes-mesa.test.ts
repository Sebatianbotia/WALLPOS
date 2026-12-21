import test from "node:test";
import assert from "node:assert/strict";
import { guardarPendientes, leerPendientes } from "../lib/pendientesMesa";

const datos = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => void datos.set(k, v),
    removeItem: (k: string) => void datos.delete(k),
  },
});

const item = { itemKey: "a", cantidad: 2 };

test("Lo que no se envió a cocina vuelve a aparecer al abrir de nuevo la mesa", () => {
  guardarPendientes("m1", "o1", [item]);
  assert.deepEqual(leerPendientes("m1", "o1"), [item]);
  assert.deepEqual(leerPendientes("m2", "o1"), [], "Cada mesa tiene lo suyo");
  guardarPendientes("m1", "o1", []);
  assert.deepEqual(leerPendientes("m1", "o1"), [], "Al enviarlo se borra");
});

test("No se recupera en otra cuenta de la misma mesa ni pasado medio día", () => {
  guardarPendientes("m1", "o1", [item], 0);
  assert.deepEqual(leerPendientes("m1", "o2", 1), []);
  assert.equal(datos.size, 0, "Lo que ya no sirve se descarta");
  guardarPendientes("m1", "o1", [item], 0);
  assert.deepEqual(leerPendientes("m1", "o1", 13 * 3600 * 1000), []);
  datos.set("wallpos_pendientes_mesa_m1", "{dañado");
  assert.deepEqual(leerPendientes("m1", "o1"), []);
});
