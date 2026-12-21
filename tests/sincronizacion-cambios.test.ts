import test from "node:test";
import assert from "node:assert/strict";
import { mergeDbSchemas } from "../lib/dbMerge";
import { anotarCambio, Autor } from "../lib/auditoria";
import { DbSchema, Mesa, OrdenMesa } from "../types";

const autor: Autor = { por: "Kate", rol: "mesero", equipo: "Android Chrome · sesión 9f3c" };
const T0 = "2026-12-21T02:17:00.000Z";
const T1 = "2026-12-21T02:29:19.000Z";

const ordenAbierta: OrdenMesa = {
  _id: "o6",
  codigo: "ORD-0267",
  mesaId: "m6",
  mesaNombre: "Mesa 6",
  meseroId: "u",
  meseroNombre: "Kate",
  estado: "abierta",
  items: [
    { _id: "i1", idProducto: "p", nombre: "Picada x6", precioUnitario: 90000, cantidad: 1, subtotal: 90000, estadoCocina: "pendiente" },
  ],
  total: 90000,
  creadaAt: T0,
  actualizadaAt: T0,
} as unknown as OrdenMesa;

const mesa = (ocupada: boolean): Mesa =>
  ({ _id: "m6", nombre: "Mesa 6", estado: ocupada ? "ocupada" : "libre", ordenActualId: ocupada ? "o6" : undefined }) as unknown as Mesa;

const db = (ordenes: OrdenMesa[], mesas: Mesa[]): DbSchema =>
  ({ usuarios: [], sesiones: [], categorias: [], productos: [], mesas, ordenes, ventas: [], movimientosCaja: [], historial: [] }) as unknown as DbSchema;

test("Anular un producto: el historial sobrevive a una copia más vieja de otro equipo, en ambos sentidos", () => {
  const anulada = anotarCambio(
    { ...ordenAbierta, items: [{ ...ordenAbierta.items[0], estadoCocina: "cancelado" }], actualizadaAt: T1 } as OrdenMesa,
    autor, "anular_producto", "1 Picada x6", T1
  );
  for (const [local, remota] of [[anulada, ordenAbierta], [ordenAbierta, anulada]]) {
    const r = mergeDbSchemas(db([local], [mesa(true)]), db([remota], [mesa(true)])).ordenes![0];
    assert.equal(r.items[0].estadoCocina, "cancelado");
    assert.equal(r.cambios?.length, 1);
    assert.equal(r.cambios?.[0].por, "Kate");
  }
});

test("Liberar la mesa: gana la cuenta cerrada con su historial y la mesa queda libre", () => {
  const liberada = anotarCambio(
    { ...ordenAbierta, estado: "cancelada", cerradaAt: T1, actualizadaAt: T1 } as OrdenMesa,
    autor, "liberar_mesa", "Con 1 producto(s) sin cobrar por 90000", T1
  );
  for (const [l, r] of [[db([liberada], [mesa(false)]), db([ordenAbierta], [mesa(true)])], [db([ordenAbierta], [mesa(true)]), db([liberada], [mesa(false)])]]) {
    const res = mergeDbSchemas(l, r);
    assert.equal(res.ordenes![0].estado, "cancelada");
    assert.equal(res.ordenes![0].cambios?.[0].accion, "liberar_mesa");
    assert.equal(res.mesas![0].estado, "libre");
  }
});

test("Respaldos viejos sin historial se siguen uniendo sin error", () => {
  const res = mergeDbSchemas(db([ordenAbierta], [mesa(true)]), db([{ ...ordenAbierta }], [mesa(true)]));
  assert.equal(res.ordenes![0].cambios, undefined);
  assert.equal(res.mesas![0].estado, "ocupada");
});
