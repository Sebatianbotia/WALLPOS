import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-pedidos-"));
process.env.WALLPOS_DB_DIR = dir;

import { ordenesService } from "../services/ordenes.service";
import { ventasService } from "../services/ventas.service";
import { cajaService } from "../services/caja.service";
import { readDb, writeDb } from "../lib/localdb";
import { repartirPagoMixto } from "../lib/pagos";
import { versionItems } from "../lib/pedidos";
import { OrdenMesa, PagoParcial } from "../types";

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

// El precio de cada ítem sale del producto de la sede: los productos de la prueba existen
function sembrarProductos(lista: { _id: string; nombre: string; precio: number }[]) {
  const db = readDb();
  db.productos = [
    ...db.productos.filter((p) => !lista.some((x) => x._id === p._id)),
    ...lista.map((p) => ({ ...p, disponible: true, areaPreparacion: "cocina" as const, createdAt: "" })),
  ];
  writeDb(db);
}

test.before(() =>
  sembrarProductos([
    { _id: "pz", nombre: "Pizza", precio: 20000 },
    { _id: "jg", nombre: "Jugo", precio: 5000 },
    { _id: "pp", nombre: "Papas", precio: 7000 },
  ])
);

const pizza = { idProducto: "pz", nombre: "Pizza", precioUnitario: 20000, cantidad: 2 };
const jugo = { idProducto: "jg", nombre: "Jugo", precioUnitario: 5000, cantidad: 1 };
const crear = (valorDomicilio = 0) =>
  ordenesService.crearOrdenDirecta({
    tipoServicio: valorDomicilio ? "domicilio" : "llevar",
    cliente: "Ana",
    items: [pizza, jugo],
    valorDomicilio,
  });
const editar = (o: OrdenMesa, items: object[], extra: object = {}) =>
  ordenesService.editarPedido(o._id, {
    tipoServicio: o.tipoServicio as "llevar",
    valorDomicilio: o.valorDomicilio,
    version: versionItems(o.items),
    items: items as never,
    ...extra,
  });

test("El pago mixto reparte el total y Caja registra cada parte", () => {
  const antes = cajaService.obtenerMovimientos().metricas;
  const orden = crear(3000);
  assert.equal(orden.total, 48000);
  const { venta } = ordenesService.cobrarOrden(orden._id, {
    metodoPago: "mixto",
    pagos: repartirPagoMixto(48000, 18000),
  });
  assert.equal(venta.metodoPago, "mixto");
  const m = cajaService.obtenerMovimientos().metricas;
  assert.equal(m.totalIngresosEfectivo - antes.totalIngresosEfectivo, 18000);
  assert.equal(m.totalIngresosTransferencia - antes.totalIngresosTransferencia, 30000);
  for (const metodoPago of ["efectivo", "transferencia"]) {
    assert.ok(ventasService.obtenerTodas({ metodoPago }).ventas.some((v) => v._id === venta._id));
  }
});

test("Un pago mixto que no cuadra se rechaza, y el vuelto sale del efectivo", () => {
  const orden = crear();
  const cobrar = (pagos: PagoParcial[]) =>
    ordenesService.cobrarOrden(orden._id, { metodoPago: "mixto", pagos });
  assert.throws(() => cobrar([{ metodoPago: "efectivo", monto: 10000 }]), /menor al total/);
  assert.throws(() => cobrar([{ metodoPago: "transferencia", monto: 60000 }]), /superan el total/);
  assert.throws(
    () =>
      cobrar([
        { metodoPago: "efectivo", monto: -5000 },
        { metodoPago: "transferencia", monto: 50000 },
      ]),
    /no es válido/
  );
  assert.equal(ordenesService.obtenerPorId(orden._id)!.estado, "abierta");

  const { venta } = cobrar([
    { metodoPago: "efectivo", monto: 50000 },
    { metodoPago: "transferencia", monto: 20000 },
  ]);
  assert.deepEqual(venta.pagos, [
    { metodoPago: "efectivo", monto: 25000 },
    { metodoPago: "transferencia", monto: 20000 },
  ]);

  // Todo en un solo método no es mixto
  const otra = crear();
  const unica = ordenesService.cobrarOrden(otra._id, {
    metodoPago: "mixto",
    pagos: repartirPagoMixto(45000, 0),
  }).venta;
  assert.equal(unica.metodoPago, "transferencia");
  assert.equal(unica.pagos, undefined);
});

test("Un pedido sin cobrar se puede modificar y Cocina recibe solo los cambios", () => {
  const orden = crear();
  const [p, j] = orden.items;
  const { orden: nueva, cambios } = editar(
    orden,
    [
      { ...p, cantidad: 3, notas: "sin cebolla" },
      { idProducto: "pp", nombre: "Papas", precioUnitario: 7000, cantidad: 1 },
    ],
    { tipoServicio: "domicilio", valorDomicilio: 4000, cliente: "Ana María" }
  );
  assert.equal(nueva.total, 60000 + 7000 + 4000);
  assert.equal(nueva.cliente, "Ana María");
  assert.equal(nueva.items.find((i) => i.itemId === j.itemId)!.estadoCocina, "cancelado");
  assert.deepEqual(
    cambios.map((c) => `${c.cantidad} ${c.nombre}`),
    ["2 CAMBIO DE NOTA: Pizza", "1 AGREGAR: Pizza", "1 QUITAR: Jugo", "1 AGREGAR: Papas"]
  );

  // Sin cambios no hay nada que imprimir
  const activos = nueva.items.filter((i) => i.estadoCocina !== "cancelado");
  assert.deepEqual(editar(nueva, activos, { valorDomicilio: 4000 }).cambios, []);

  const { venta } = ordenesService.cobrarOrden(orden._id, { metodoPago: "efectivo" });
  assert.equal(venta.total, 71000);
  assert.deepEqual(venta.items.map((i) => i.nombre), ["Pizza", "Papas"]);
  assert.throws(() => editar(nueva, activos), /ya fue cobrado/);
});

test("Si Cocina ya lo preparó, lo que se suma entra como producto nuevo", () => {
  const orden = crear();
  const [p, j] = orden.items;
  ordenesService.actualizarEstadoCocina(orden._id, { itemId: p.itemId, estado: "listo" });
  const { orden: nueva } = editar(orden, [{ ...p, cantidad: 5 }, j]);
  const pizzas = nueva.items.filter((i) => i.nombre === "Pizza");
  assert.deepEqual(
    pizzas.map((i) => [i.cantidad, i.estadoCocina]),
    [
      [2, "listo"],
      [3, "pendiente"],
    ]
  );
  assert.equal(nueva.total, 105000);
});

test("No se pisa el cambio de otro equipo ni se deja un pedido vacío", () => {
  const orden = crear();
  editar(orden, [orden.items[0]]);
  assert.throws(() => editar(orden, orden.items), /Alguien más/);
  assert.throws(() => editar(orden, []), /al menos un producto/);
});

test("Se cobra el precio acordado aunque el menú cambie después", () => {
  const db = readDb();
  db.productos.push({ _id: "pz", nombre: "Pizza", precio: 20000 } as never);
  writeDb(db);
  const orden = crear();
  const despues = readDb();
  despues.productos.find((p) => p._id === "pz")!.precio = 99000;
  writeDb(despues);
  const { venta } = ordenesService.cobrarOrden(orden._id, {
    metodoPago: "mixto",
    pagos: repartirPagoMixto(orden.total, 20000),
  });
  assert.equal(venta.total, 45000);
});

test("Cancelar un pedido no crea venta ni toca Caja, y uno cobrado no se puede cancelar", () => {
  const orden = crear(3000);
  const ventas = readDb().ventas.length;
  const caja = cajaService.obtenerMovimientos().metricas.totalIngresos;
  assert.equal(ordenesService.cancelarPedido(orden._id).estado, "cancelada");
  assert.equal(readDb().ventas.length, ventas);
  assert.equal(cajaService.obtenerMovimientos().metricas.totalIngresos, caja);
  assert.ok(!ordenesService.obtenerActivas().some((o) => o._id === orden._id));
  assert.throws(() => ordenesService.cancelarPedido(orden._id), /ya estaba cancelado/);
  assert.throws(() => ordenesService.cobrarOrden(orden._id, { metodoPago: "efectivo" }), /cancelada/);
  assert.throws(() => editar(orden, orden.items), /está cancelado/);

  const cobrada = crear();
  ordenesService.cobrarOrden(cobrada._id, { metodoPago: "efectivo" });
  assert.throws(() => ordenesService.cancelarPedido(cobrada._id), /ya fue cobrado/);
});
