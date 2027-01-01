import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-domicilios-"));
process.env.WALLPOS_DB_DIR = dir;

import { ordenesService } from "../services/ordenes.service";
import { ventasService } from "../services/ventas.service";
import { cajaService } from "../services/caja.service";
import { domiciliosService } from "../services/domicilios.service";
import { CONFIG_COMANDA_DEFECTO, readDb, writeDb } from "../lib/localdb";
import { generarHtmlComanda } from "../lib/impresionComanda";
import { construirTicketEscPos } from "../lib/escposSerial";
import { canAccessPage } from "../lib/roles";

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

test.before(() => sembrarProductos([{ _id: "x", nombre: "Pizza", precio: 20000 }]));

const items = [{ idProducto: "x", nombre: "Pizza", precioUnitario: 20000, cantidad: 1 }];
const factura = {
  ...CONFIG_COMANDA_DEFECTO,
  tituloComanda: "FACTURA DE VENTA",
  incluirPrecios: true,
};

test("El domicilio suma al total, a Caja y a la factura, y el descuento no lo toca", () => {
  const orden = ordenesService.crearOrdenDirecta({
    tipoServicio: "domicilio",
    items,
    valorDomicilio: 5000,
  });
  assert.equal(orden.total, 25000);

  const { venta, orden: pagada } = ordenesService.cobrarOrden(orden._id, {
    metodoPago: "efectivo",
    descuento: 2000,
  });
  assert.equal(venta.valorDomicilio, 5000);
  assert.equal(venta.subtotal, 20000);
  assert.equal(venta.total, 23000);
  assert.equal(pagada.total, 23000);
  assert.equal(cajaService.obtenerMovimientos().metricas.efectivoEnCaja, 23000);

  const compacto = (s: string) => s.replace(/<[^>]+>|[^\w$:.]/g, "");
  assert.match(compacto(generarHtmlComanda(venta, factura)), /Domicilio:\$5\.000/);
  const papel = (cfg: typeof factura) =>
    compacto(Buffer.from(construirTicketEscPos(venta, cfg)).toString("latin1"));
  for (const anchoPapel of ["58mm", "80mm"] as const) {
    assert.match(
      papel({ ...factura, anchoPapel }),
      /Domicilio:\$?5\.000.*CANTIDADDEBIDA:\$?23\.000/
    );
  }
  assert.doesNotMatch(
    papel({ ...factura, tituloComanda: "COMANDA DE COCINA", incluirPrecios: false }),
    /Domicilio:/
  );
});

test("Caja puede corregir el valor al cobrar, incluso a cero", () => {
  const cobrar = (valorDomicilio: number) => {
    const o = ordenesService.crearOrdenDirecta({
      tipoServicio: "domicilio",
      items,
      valorDomicilio: 4000,
    });
    return ordenesService.cobrarOrden(o._id, { metodoPago: "transferencia", valorDomicilio }).venta;
  };
  assert.equal(cobrar(7000).total, 27000);
  assert.equal(cobrar(0).total, 20000);
});

test("Solo aplica a domicilios y descarta valores inválidos", () => {
  const llevar = ordenesService.crearOrdenDirecta({
    tipoServicio: "llevar",
    items,
    valorDomicilio: 5000,
  });
  assert.equal(llevar.total, 20000);
  for (const valorDomicilio of [-5, NaN, "abc" as unknown as number]) {
    const venta = ventasService.crear({ items, tipoServicio: "domicilio", valorDomicilio });
    assert.equal(venta.total, 20000);
  }
});

test("El informe separa por día y método, y descuenta las ventas anuladas", () => {
  const hoy = new Date();
  hoy.setHours(12, 0, 0, 0);
  const ayer = new Date(hoy);
  ayer.setDate(ayer.getDate() - 1);
  ayer.setHours(23, 30);
  const venta = (
    id: string,
    fecha: Date,
    valorDomicilio: number,
    metodoPago: string,
    tipoServicio = "domicilio"
  ) => ({
    _id: id,
    codigo: id,
    fechaHora: fecha.toISOString(),
    items: [],
    total: 1,
    metodoPago,
    tipoServicio,
    valorDomicilio,
  });
  const db = readDb();
  db.ventas = [
    venta("a", hoy, 5000, "efectivo"),
    venta("b", hoy, 3000, "transferencia"),
    venta("c", ayer, 4000, "efectivo"),
    venta("d", hoy, 9999, "efectivo", "llevar"),
  ] as never;
  writeDb(db);

  assert.deepEqual(domiciliosService.generarInforme({ periodo: "hoy" }).resumen, {
    cantidad: 2,
    total: 8000,
    efectivo: 5000,
    transferencia: 3000,
    mixto: 0,
  });
  assert.equal(domiciliosService.generarInforme({ periodo: "ayer" }).resumen.total, 4000);

  const todos = domiciliosService.generarInforme({});
  assert.deepEqual(
    todos.porDia.map((d) => d.total),
    [8000, 4000]
  );
  const dia = todos.porDia[1].fecha;
  const deUnDia = domiciliosService.generarInforme({ fechaInicio: dia, fechaFin: dia });
  assert.equal(deUnDia.resumen.total, 4000);

  ventasService.eliminar("a");
  assert.equal(domiciliosService.generarInforme({ periodo: "hoy" }).resumen.total, 3000);
});

test("Entran el cajero y el administrador, no el mesero", () => {
  assert.equal(canAccessPage("cajero", "/domicilios"), true);
  assert.equal(canAccessPage("admin", "/domicilios"), true);
  assert.equal(canAccessPage("mesero", "/domicilios"), false);
});
