import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// PGlite en una carpeta temporal: permite cerrar y volver a abrir para simular un reinicio
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-almacen-"));
process.env.WALLPOS_DB_DIR = path.join(dir, "disco");
process.env.DATABASE_URL = `pglite:${path.join(dir, "pg")}`;

import { PGlite } from "@electric-sql/pglite";
import {
  cerrarAlmacen,
  enSede,
  esperarPersistencia,
  estadoPersistencia,
  listarSedes,
  sedeActual,
} from "../lib/almacen";
import { getDbHash, leerDbCompartida, prepararAlmacen, readDb, restoreDb, sembrarSedeNueva, writeDb } from "../lib/localdb";
import { usuariosService } from "../services/usuarios.service";
import { ventasService } from "../services/ventas.service";
import { guardarObsequios, leerObsequios } from "../lib/obsequiosStore";

test.after(async () => {
  await cerrarAlmacen();
  fs.rmSync(dir, { recursive: true, force: true });
});

const escritos = () => estadoPersistencia().documentosEscritos;

async function reiniciar() {
  assert.equal(await cerrarAlmacen(), true, "todo quedó guardado antes de cerrar");
  await prepararAlmacen();
}

/** Lee la base directamente, sin pasar por el almacén. */
async function filas(sql: string, params: unknown[] = []) {
  assert.equal(await cerrarAlmacen(), true);
  const db = new PGlite(path.join(dir, "pg"));
  try {
    return (await db.query(sql, params)).rows as Record<string, unknown>[];
  } finally {
    await db.close();
    await prepararAlmacen();
  }
}

test("Base nueva: crea la sede principal con datos de ejemplo y los guarda", async () => {
  await prepararAlmacen();
  assert.deepEqual(listarSedes().map((s) => s._id), ["principal"]);
  assert.equal(sedeActual(), "principal", "con una sola sede no hace falta contexto");
  const db = readDb();
  assert.equal(db.mesas.length, 10);
  assert.equal(db.zonas!.length, 3);
  assert.equal(db.configuracionComanda!.tituloComanda, "COMANDA DE COCINA");
  usuariosService.asegurarAdminInicial();
  assert.equal(await esperarPersistencia(), true);

  const porColeccion = await filas(
    "select sede_id, coleccion, count(*)::int as n from documentos group by 1, 2 order by 1, 2"
  );
  const n = (s: string, c: string) => porColeccion.find((f) => f.sede_id === s && f.coleccion === c)?.n;
  assert.equal(n("_global", "usuarios"), 1, "usuarios es global");
  assert.equal(n("_global", "sedes"), 1);
  assert.equal(n("principal", "mesas"), 10);
  assert.equal(n("principal", "config"), 2, "comanda y restaurante");
  assert.equal(n("principal", "usuarios"), undefined);
});

test("Solo se escriben los documentos que cambiaron, y lo borrado se borra", async () => {
  const db = readDb();
  db.productos.push(
    { _id: "p1", nombre: "Pizza", precio: 10, disponible: true, areaPreparacion: "cocina" } as never,
    { _id: "p2", nombre: "Pasta", precio: 12, disponible: true, areaPreparacion: "cocina" } as never
  );
  writeDb(db);
  await esperarPersistencia();

  const antes = escritos();
  const otra = readDb();
  otra.mesas[3].nombre = "Mesa VIP";
  writeDb(otra);
  await esperarPersistencia();
  assert.equal(escritos() - antes, 1, "solo la mesa editada");

  const sinCambios = escritos();
  writeDb(readDb());
  await esperarPersistencia();
  assert.equal(escritos(), sinCambios, "guardar lo mismo no escribe");

  const borrar = readDb();
  borrar.productos = borrar.productos.filter((p) => p._id !== "p1");
  writeDb(borrar);
  await esperarPersistencia();
  assert.equal(escritos() - sinCambios, 1, "un borrado");

  await reiniciar();
  const tras = readDb();
  assert.deepEqual(tras.productos.map((p) => p._id), ["p2"]);
  assert.equal(tras.mesas[3].nombre, "Mesa VIP");
});

test("Tras reiniciar se conserva todo, en el mismo orden, sin reescribir nada", async () => {
  const admin = usuariosService.obtenerTodos()[0];
  const s1 = usuariosService.registrarSesion(admin);
  const s2 = usuariosService.registrarSesion(admin); // queda primera en la lista
  ventasService.crear({ items: [{ idProducto: "p2", nombre: "Pasta", precioUnitario: 12, cantidad: 1 }] });
  await esperarPersistencia();
  const db = readDb();
  // Mover la última mesa al principio: solo esa cambia de lugar
  db.mesas = [db.mesas[db.mesas.length - 1], ...db.mesas.slice(0, -1)];
  const antesMover = escritos();
  writeDb(db);
  await esperarPersistencia();
  assert.equal(escritos() - antesMover, 1);
  const foto = JSON.stringify(readDb());
  const hashAntes = getDbHash();

  await reiniciar();
  const despues = escritos();
  // PostgreSQL devuelve las claves de cada objeto ordenadas: se comparan valores y orden de listas
  assert.deepEqual(readDb(), JSON.parse(foto), "mismos datos y mismo orden");
  assert.deepEqual(readDb().sesiones!.slice(0, 2).map((s) => s._id), [s2._id, s1._id]);
  assert.equal(despues, 0, "cargar no escribe nada");
  assert.notEqual(getDbHash(), hashAntes, "las pantallas abiertas se refrescan tras un reinicio");
  assert.equal(usuariosService.autenticar("admin", "prueba1234")?.username, "admin");
});

test("Colecciones globales y de sede: cada sede tiene su menú, sus mesas y sus códigos", async () => {
  sembrarSedeNueva({ _id: "norte", nombre: "Sede Norte", activa: true, creadaAt: new Date().toISOString() });
  assert.throws(() => readDb(), /varias sedes/, "con dos sedes y sin contexto no se adivina");
  assert.throws(() => writeDb({} as never), /varias sedes/);

  const norte = enSede("norte", () => {
    const db = readDb();
    assert.equal(db.productos.length, 0, "sede nueva sin productos");
    assert.equal(db.usuarios!.length, 1, "los usuarios se comparten");
    db.productos.push({ _id: "pn", nombre: "Arepa", precio: 5, disponible: true, areaPreparacion: "cocina" } as never);
    db.mesas[0].nombre = "Norte 1";
    writeDb(db);
    return ventasService.crear({ items: [{ idProducto: "pn", nombre: "Arepa", precioUnitario: 5, cantidad: 1 }] });
  });
  assert.equal(norte.codigo, "VTA-0001", "los códigos empiezan en 0001 en cada sede");

  const principal = enSede("principal", () => readDb());
  assert.deepEqual(principal.productos.map((p) => p._id), ["p2"]);
  assert.notEqual(principal.mesas[0].nombre, "Norte 1");
  assert.equal(principal.ventas.length, 1);

  // Un usuario creado en una sede existe en todas
  enSede("norte", () => usuariosService.crear({ nombre: "Ana", username: "ana", password: "pass1234", rol: "mesero" }));
  assert.ok(enSede("principal", () => readDb().usuarios!.some((u) => u.username === "ana")));
  assert.throws(() => enSede("no-existe", () => readDb()), /no existe/);

  // Obsequios por sede
  enSede("norte", () => guardarObsequios({ productosObsequio: [], registros: [{ _id: "o1", codigo: "OBS-0001" } as never], ultimoConsecutivo: 1 }));
  assert.equal(enSede("principal", () => leerObsequios()).registros.length, 0);

  await reiniciar();
  assert.equal(enSede("norte", () => readDb()).productos[0].nombre, "Arepa");
  assert.equal(enSede("norte", () => leerObsequios()).ultimoConsecutivo, 1);
  assert.equal(enSede("principal", () => readDb()).productos[0].nombre, "Pasta");
});

test("Restaurar un respaldo reemplaza solo la sede indicada cuando hay varias", async () => {
  const respaldo = enSede("principal", () => readDb());
  respaldo.productos = [{ _id: "r1", nombre: "Restaurado", precio: 1, disponible: true, areaPreparacion: "cocina" } as never];
  respaldo.usuarios = [];
  enSede("principal", () => restoreDb(respaldo));
  assert.deepEqual(enSede("principal", () => readDb()).productos.map((p) => p.nombre), ["Restaurado"]);
  assert.equal(enSede("norte", () => readDb()).productos[0].nombre, "Arepa");
  assert.ok(enSede("principal", () => readDb()).usuarios!.length >= 2, "no borra los usuarios de otras sedes");
  assert.equal(enSede("principal", () => leerDbCompartida()).productos[0].nombre, "Restaurado");
  await esperarPersistencia();
});
