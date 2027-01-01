import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-auditoria-"));
process.env.WALLPOS_DB_DIR = dir;

import { mesasService } from "../services/mesas.service";
import { ordenesService } from "../services/ordenes.service";
import { readDb, writeDb } from "../lib/localdb";
import { Autor, describirEquipo } from "../lib/auditoria";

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
    { _id: "p6", nombre: "Picada x6", precio: 90000 },
    { _id: "cc", nombre: "CocaCola", precio: 15000 },
  ])
);

const kate: Autor = { por: "Kate", rol: "mesero", equipo: "Android Chrome · sesión ab12" };
const anuar: Autor = { por: "Anuar", rol: "cajero", equipo: "Android Chrome · sesión cd34" };

function mesaConPedido() {
  const mesa = readDb().mesas.find((m) => m.estado === "libre")!;
  const { orden } = mesasService.abrirMesa(mesa._id, { meseroNombre: "Kate" });
  ordenesService.agregarItems(orden._id, [
    { idProducto: "p6", nombre: "Picada x6", precioUnitario: 90000, cantidad: 1 },
    { idProducto: "cc", nombre: "CocaCola", precioUnitario: 15000, cantidad: 2 },
  ]);
  return { mesa, orden: ordenesService.obtenerPorId(orden._id)! };
}

test("Queda quién anuló productos, bajó cantidades y liberó la mesa, y desde qué equipo", () => {
  const { mesa, orden } = mesaConPedido();
  const [picada, coca] = orden.items;
  ordenesService.actualizarItem(orden._id, coca.itemId, { cantidad: 1 }, kate);
  ordenesService.actualizarItem(orden._id, coca.itemId, { notas: "fría" }, kate);
  ordenesService.actualizarItem(orden._id, picada.itemId, { cancelar: true }, kate);
  ordenesService.actualizarItem(orden._id, picada.itemId, { cancelar: true }, kate);
  mesasService.liberarMesa(mesa._id, true, anuar);

  const cerrada = readDb().ordenes!.find((o) => o._id === orden._id)!;
  assert.equal(cerrada.estado, "cancelada");
  assert.deepEqual(
    cerrada.cambios!.map((c) => [c.por, c.rol, c.accion, c.detalle]),
    [
      ["Kate", "mesero", "reducir_cantidad", "CocaCola: de 2 a 1"],
      ["Kate", "mesero", "anular_producto", "1 Picada x6"],
      ["Anuar", "cajero", "liberar_mesa", "Con 1 producto(s) sin cobrar por 15000"],
    ],
    "Cambiar una nota o anular dos veces lo mismo no se anota"
  );
  assert.equal(cerrada.cambios![2].equipo, "Android Chrome · sesión cd34");
});

test("Cocina y la edición de pedidos para llevar también dejan registro", () => {
  const { orden } = mesaConPedido();
  ordenesService.actualizarEstadoCocina(orden._id, { estado: "cancelado" }, anuar);
  const c = ordenesService.obtenerPorId(orden._id)!.cambios!;
  assert.deepEqual([c[0].accion, c[0].detalle], ["anular_producto", "1 Picada x6, 2 CocaCola"]);

  const llevar = ordenesService.crearOrdenDirecta({
    tipoServicio: "llevar",
    items: [{ idProducto: "p6", nombre: "Picada x6", precioUnitario: 90000, cantidad: 1 }],
  });
  assert.equal(ordenesService.cancelarPedido(llevar._id, anuar).cambios![0].accion, "cancelar_pedido");
});

test("Describe el equipo en pocas palabras", () => {
  const android =
    "Mozilla/5.0 (Linux; Android 14; 23108RN04Y Build/UP1A) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";
  assert.equal(describirEquipo(android, "x".repeat(20) + "9f3c"), "Android 23108RN04Y Chrome · sesión 9f3c");
  assert.equal(
    describirEquipo("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36"),
    "Android Chrome"
  );
  assert.equal(
    describirEquipo("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1"),
    "iPhone Safari"
  );
  assert.equal(describirEquipo(null), "Equipo");
});
