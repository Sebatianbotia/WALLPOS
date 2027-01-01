import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Dos sedes en PGlite: nada de una sede se ve ni se escribe en la otra
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-multisede-"));
process.env.WALLPOS_DB_DIR = path.join(dir, "disco");
process.env.DATABASE_URL = `pglite:${path.join(dir, "pg")}`;

import { cerrarAlmacen, enSede, esperarPersistencia, listarSedes, sedeActual } from "../lib/almacen";
import { getDbHash, getSyncState, prepararAlmacen, readDb, updateSyncState, writeDb } from "../lib/localdb";
import { productosService } from "../services/productos.service";
import { ventasService } from "../services/ventas.service";
import { mesasService } from "../services/mesas.service";
import { ordenesService } from "../services/ordenes.service";
import { cajaService } from "../services/caja.service";
import { sedesService } from "../services/sedes.service";
import { usuariosService } from "../services/usuarios.service";
import { printQueue } from "../lib/printQueue";
import { guardarObsequios, leerObsequios } from "../lib/obsequiosStore";
import { getActiveCajaSession, setActiveCajaSession } from "../lib/cajaSesion";

test.after(async () => {
  await cerrarAlmacen();
  fs.rmSync(dir, { recursive: true, force: true });
});

const A = "principal";
let B = "";
const enA = <T>(fn: () => T) => enSede(A, fn);
const enB = <T>(fn: () => T) => enSede(B, fn);

test("Crear una sede siembra mesas, zonas y configuración, sin productos", async () => {
  await prepararAlmacen();
  enA(() => productosService.crear("Pizza A", 20000));
  const sede = sedesService.crear({ nombre: "Sede Norte", direccion: "Calle 1" });
  B = sede._id;
  assert.equal(B, "sede-norte");
  assert.deepEqual(listarSedes().map((s) => s._id).sort(), [A, B].sort());
  const dbB = enB(() => readDb());
  assert.equal(dbB.mesas.length, 10);
  assert.equal(dbB.zonas!.length, 3);
  assert.equal(dbB.productos.length, 0, "sin productos");
  assert.equal(dbB.configuracionComanda!.tituloComanda, "COMANDA DE COCINA");
  // Ids propios: "mesa-1" de una sede nunca se confunde con la de otra
  const dbA = enA(() => readDb());
  const idsA = new Set([...dbA.mesas, ...dbA.zonas!, ...dbA.gruposAcompanantes].map((x) => x._id));
  assert.ok([...dbB.mesas, ...dbB.zonas!, ...dbB.gruposAcompanantes].every((x) => !idsA.has(x._id)));
  assert.ok(dbB.mesas.every((m) => dbB.zonas!.some((z) => z._id === m.zonaId)), "cada mesa en una zona de su sede");
  assert.ok(dbA.mesas.some((m) => m._id === "mesa-1"), "la sede principal conserva los ids de siempre");
  assert.throws(() => sedesService.crear({ nombre: "sede norte" }), /Ya existe/);
});

test("Sin contexto y con varias sedes se niega a leer o escribir", () => {
  assert.throws(() => sedeActual(), (e: any) => e.code === "SEDE_NO_DEFINIDA");
  assert.throws(() => readDb(), (e: any) => e.code === "SEDE_NO_DEFINIDA");
  assert.throws(() => printQueue.listar(), (e: any) => e.code === "SEDE_NO_DEFINIDA");
  assert.throws(() => leerObsequios(), (e: any) => e.code === "SEDE_NO_DEFINIDA");
  // Usuarios y sesiones no dependen de la sede
  usuariosService.asegurarAdminInicial();
  assert.equal(usuariosService.autenticar("admin", "prueba1234")?.rol, "superadmin");
});

test("Productos, ventas, mesas y caja no se cruzan; los códigos arrancan en 0001 por sede", () => {
  const pB = enB(() => productosService.crear("Pizza B", 30000));
  assert.deepEqual(enA(() => productosService.obtenerTodos().map((p) => p.nombre)), ["Pizza A"]);
  assert.deepEqual(enB(() => productosService.obtenerTodos().map((p) => p.nombre)), ["Pizza B"]);
  assert.equal(enA(() => productosService.obtenerPorId(pB._id)), null, "A no ve el producto de B");
  assert.equal(enA(() => productosService.actualizar(pB._id, { precio: 1 })), null, "A no edita el de B");

  const item = (p: { _id: string; nombre: string; precio: number }) => ({
    idProducto: p._id,
    nombre: p.nombre,
    precioUnitario: p.precio,
    cantidad: 1,
  });
  const pA = enA(() => productosService.obtenerTodos()[0]);
  const v1A = enA(() => ventasService.crear({ items: [item(pA)], metodoPago: "efectivo" }));
  const v2A = enA(() => ventasService.crear({ items: [item(pA)], metodoPago: "efectivo" }));
  const v1B = enB(() => ventasService.crear({ items: [item(pB)], metodoPago: "transferencia" }));
  assert.equal(v1A.codigo, "VTA-0001");
  assert.equal(v2A.codigo, "VTA-0002");
  assert.equal(v1B.codigo, "VTA-0001", "cada sede tiene su consecutivo");
  assert.equal(enA(() => ventasService.obtenerTodas().ventas.length), 2);
  assert.equal(enB(() => ventasService.obtenerTodas().ventas.length), 1);
  assert.equal(enA(() => ventasService.obtenerPorId(v1B._id)), null);

  const oA = enA(() => ordenesService.crearOrdenDirecta({ tipoServicio: "llevar", items: [{ idProducto: pA._id, cantidad: 1 }] }));
  const oB = enB(() => ordenesService.crearOrdenDirecta({ tipoServicio: "llevar", items: [{ idProducto: pB._id, cantidad: 1 }] }));
  assert.equal(oA.codigo, "ORD-0001");
  assert.equal(oB.codigo, "ORD-0001");

  const zonaB = enB(() => readDb().zonas![0]._id);
  const mesaB = enB(() => mesasService.crearMesa({ nombre: "Norte 1", zonaId: zonaB }));
  assert.equal(enA(() => mesasService.obtenerPorId(mesaB._id)), null);
  assert.equal(enA(() => mesasService.obtenerMapa().mesas.length), 10);
  assert.equal(enB(() => mesasService.obtenerMapa().mesas.length), 11);
  const mesa1B = enB(() => readDb().mesas.find((m) => m.nombre === "Mesa 1")!._id);
  enB(() => mesasService.abrirMesa(mesa1B, { comensales: 2 }));
  assert.equal(enB(() => mesasService.obtenerPorId(mesa1B))?.estado, "ocupada");
  assert.equal(enA(() => mesasService.obtenerPorId(mesa1B)), null, "A no ve la mesa de B");
  assert.equal(enA(() => mesasService.obtenerPorId("mesa-1"))?.estado, "libre", "la Mesa 1 de A sigue libre");

  enB(() => cajaService.crearMovimiento({ tipo: "egreso", monto: 5000, motivo: "Hielo" }));
  const egresos = (s: () => unknown[]) => s().filter((m: any) => m.tipo === "egreso").length;
  assert.equal(egresos(() => enA(() => readDb().movimientosCaja || [])), 0);
  assert.equal(egresos(() => enB(() => readDb().movimientosCaja || [])), 1);
});

test("Cola de impresión, obsequios y aviso de cambios son de cada sede", async () => {
  const t = enA(() => printQueue.encolar({ tipo: "comanda_venta", payload: { x: 1 } }));
  assert.equal(enA(() => printQueue.listar().length), 1);
  assert.equal(enB(() => printQueue.listar().length), 0);
  assert.equal(enB(() => printQueue.reclamar("equipo-b").trabajo), null, "B no reclama trabajos de A");
  assert.equal(enA(() => printQueue.reclamar("equipo-a").trabajo?.id), t.id);

  enA(() =>
    guardarObsequios({
      productosObsequio: [{ _id: "po1", nombre: "Postre" } as never],
      registros: [{ _id: "r1", codigo: "OBS-0001" } as never],
      ultimoConsecutivo: 1,
    })
  );
  assert.equal(enA(() => leerObsequios().registros.length), 1);
  assert.deepEqual(enB(() => leerObsequios()), { productosObsequio: [], registros: [], ultimoConsecutivo: 0 });

  const hashA = enA(() => getDbHash());
  const hashB = enB(() => getDbHash());
  enB(() => productosService.crear("Jugo B", 5000));
  assert.equal(enA(() => getDbHash()), hashA, "un cambio en B no avisa a las pantallas de A");
  assert.notEqual(enB(() => getDbHash()), hashB);
  enB(() => updateSyncState({ lastModifiedAt: "2026-01-01T00:00:00.000Z" }));
  assert.notEqual(enA(() => getSyncState().lastModifiedAt), "2026-01-01T00:00:00.000Z");
  assert.equal(await esperarPersistencia(), true);
});

test("Una Caja por sede: la pestaña activa y la sesión de cajero", () => {
  const ahora = Date.now();
  enA(() => setActiveCajaSession({ clientId: "pestana-a", userId: "c1", userName: "Caja A", lastSeen: ahora }));
  enB(() => setActiveCajaSession({ clientId: "pestana-b", userId: "c2", userName: "Caja B", lastSeen: ahora }));
  assert.equal(enA(() => getActiveCajaSession()?.clientId), "pestana-a");
  assert.equal(enB(() => getActiveCajaSession()?.clientId), "pestana-b");
  enA(() => setActiveCajaSession(null));
  assert.equal(enA(() => getActiveCajaSession()), null);
  assert.equal(enB(() => getActiveCajaSession()?.clientId), "pestana-b", "cerrar la de A no toca la de B");

  const c1 = usuariosService.crear({ nombre: "Caja uno", username: "caja1", password: "pass1234", rol: "cajero", sedeIds: [A, B] });
  const c2 = usuariosService.crear({ nombre: "Caja dos", username: "caja2", password: "pass1234", rol: "cajero", sedeIds: [B] });
  const s1 = usuariosService.registrarSesion(c1, "x", A);
  const s2 = usuariosService.registrarSesion(c2, "x", B);
  assert.equal(usuariosService.validarYTocarSesion(s1._id, "cajero"), true, "cajero de A sigue");
  assert.equal(usuariosService.validarYTocarSesion(s2._id, "cajero"), true, "cajero de B también");
  assert.equal(usuariosService.obtenerSesionCajero(A)?._id, s1._id);
  assert.equal(usuariosService.obtenerSesionCajero(B)?._id, s2._id);
  // Un segundo cajero en B reemplaza al de B, no al de A
  const s3 = usuariosService.registrarSesion(c1, "y", B);
  assert.equal(usuariosService.validarYTocarSesion(s2._id, "cajero"), false);
  assert.equal(usuariosService.validarYTocarSesion(s3._id, "cajero"), true);
  assert.equal(usuariosService.validarYTocarSesion(s1._id, "cajero"), true);
});

test("Copiar menú: ids nuevos, referencias bien y sin tocar el origen", () => {
  enA(() => {
    const db = readDb();
    db.categorias = [{ _id: "cat-a", nombre: "Pizzas", orden: 1 }];
    db.gruposAcompanantes = [{ _id: "g-a", nombre: "Salsas", opciones: ["Ajo"] }];
    db.productos = db.productos.map((p) => ({ ...p, categoriaId: "cat-a", gruposAcompanantes: ["g-a"] }));
    writeDb(db);
  });
  const antesA = JSON.stringify(enA(() => readDb().productos));
  const r = sedesService.copiarMenu(A, B, true);
  assert.deepEqual(r, { categorias: 1, productos: 1, acompanantes: 1, reemplazados: true });
  const dbB = enB(() => readDb());
  assert.deepEqual(dbB.productos.map((p) => p.nombre), ["Pizza A"]);
  assert.notEqual(dbB.productos[0]._id, enA(() => readDb().productos[0]._id));
  assert.equal(dbB.productos[0].categoriaId, dbB.categorias![0]._id);
  assert.deepEqual(dbB.productos[0].gruposAcompanantes, [dbB.gruposAcompanantes[0]._id]);
  // El precio en B se edita sin cambiar A
  enB(() => productosService.actualizar(dbB.productos[0]._id, { precio: 99 }));
  assert.equal(JSON.stringify(enA(() => readDb().productos)), antesA);
  // Sin reemplazar, se agrega
  assert.equal(sedesService.copiarMenu(A, B).productos, 1);
  assert.equal(enB(() => readDb().productos.length), 2);
  assert.throws(() => sedesService.copiarMenu(A, A), /distintas/);
});

test("Resumen: el consolidado es la suma de las sedes", () => {
  const r = sedesService.resumen({});
  const a = r.sedes.find((s) => s.sedeId === A)!;
  const b = r.sedes.find((s) => s.sedeId === B)!;
  assert.equal(a.ventas.cantidad, 2);
  assert.equal(a.ventas.total, 40000);
  assert.equal(b.ventas.cantidad, 1);
  assert.equal(b.ventas.total, 30000);
  assert.equal(b.egresos, 5000);
  assert.equal(r.consolidado.ventas.cantidad, 3);
  assert.equal(r.consolidado.ventas.total, 70000);
  assert.equal(r.consolidado.egresos, 5000);
  assert.equal(r.consolidado.porMetodoPago.efectivo, a.porMetodoPago.efectivo + (b.porMetodoPago.efectivo || 0));
  assert.equal(r.consolidado.porMetodoPago.transferencia, 30000);
  // Un rango sin ventas da cero
  const vacio = sedesService.resumen({ desde: "2001-01-01", hasta: "2001-01-02" });
  assert.equal(vacio.consolidado.ventas.cantidad, 0);
});

test("Tras reiniciar, cada sede conserva lo suyo", async () => {
  assert.equal(await cerrarAlmacen(), true);
  await prepararAlmacen();
  assert.equal(enA(() => ventasService.obtenerTodas().ventas.length), 2);
  assert.equal(enB(() => ventasService.obtenerTodas().ventas.length), 1);
  assert.equal(enB(() => readDb().productos.length), 2);
  assert.equal(enA(() => leerObsequios().registros.length), 1);
  assert.equal(enB(() => leerObsequios().registros.length), 0);
});
