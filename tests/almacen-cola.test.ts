import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-cola-"));
process.env.WALLPOS_DB_DIR = dir;
process.env.DATABASE_URL = "pglite:memory";

import {
  aplicarMigraciones,
  almacenListo,
  cerrarAlmacen,
  conectar,
  esperarPersistencia,
  estadoPersistencia,
  type Conexion,
} from "../lib/almacen";
import { prepararAlmacen, readDb, writeDb } from "../lib/localdb";
import { usuariosService } from "../services/usuarios.service";

// Una base PGlite que sobrevive a los "reinicios" y una conexión que puede fallar a propósito
let base: Conexion;
let caida = false;
let fallosPendientes = 0;
let antesDeEscribir: (() => Promise<void>) | null = null;
const conexion: Conexion = {
  consultar: async (sql, params) => {
    if (caida) throw Object.assign(new Error("connect ETIMEDOUT"), { code: "ETIMEDOUT" });
    return base.consultar(sql, params);
  },
  transaccion: async (fn) => {
    if (caida) throw Object.assign(new Error("connect ETIMEDOUT"), { code: "ETIMEDOUT" });
    const espera = antesDeEscribir;
    antesDeEscribir = null;
    if (espera) await espera();
    await base.transaccion(async (tx) => {
      await fn(tx);
      // Falla después de escribir: la transacción debe deshacer todo el lote
      if (fallosPendientes > 0) {
        fallosPendientes--;
        throw Object.assign(new Error("terminating connection"), { code: "57P01" });
      }
    });
  },
  cerrar: async () => {},
};

const filas = (sql: string, params: unknown[] = []) => base.consultar<{ datos: { nombre?: string } }>(sql, params);
const mesaEnBase = async (id: string) =>
  (await filas("select datos from documentos where coleccion = 'mesas' and id = $1", [id]))[0]?.datos;

test.before(async () => {
  base = await conectar({ tipo: "pglite", carpeta: null });
});
test.after(async () => {
  await cerrarAlmacen(100);
  await base.cerrar();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("Con la base caída al arrancar no se siembra nada; al volver se cargan los datos reales", async () => {
  caida = true;
  await assert.rejects(prepararAlmacen({ conexion, esperaBaseMs: 5 }), /ETIMEDOUT/);
  assert.equal(almacenListo(), false);
  assert.throws(() => readDb(), /no está disponible/);
  assert.throws(() => usuariosService.asegurarAdminInicial(), /no está disponible/, "no crea el admin");

  // La base real ya tenía una sede con una sola mesa y un usuario
  await aplicarMigraciones(base);
  await filas(
    `insert into documentos (sede_id, coleccion, id, datos) values
     ('_global', 'sedes', 'principal', '{"_id":"principal","nombre":"Centro","activa":true,"creadaAt":"2026-01-01"}'),
     ('_global', 'usuarios', 'u1', '{"_id":"u1","username":"dueno","nombre":"Dueño","rol":"admin","activo":true,"passwordHash":"x"}'),
     ('principal', 'zonas', 'z1', '{"_id":"z1","nombre":"Única","orden":1}'),
     ('principal', 'mesas', 'm1', '{"_id":"m1","nombre":"Mesa real","zonaId":"z1","posX":0,"posY":0,"estado":"libre","ordenActualId":null}')`
  );
  caida = false;
  await prepararAlmacen({ conexion, esperaBaseMs: 5 });
  const db = readDb();
  assert.deepEqual(db.mesas.map((m) => m.nombre), ["Mesa real"], "no aparecen las 10 mesas de ejemplo");
  assert.deepEqual(db.zonas!.map((z) => z._id), ["z1"]);
  assert.deepEqual(db.usuarios!.map((u) => u.username), ["dueno"]);
  usuariosService.asegurarAdminInicial();
  assert.equal(readDb().usuarios!.length, 1, "ya hay usuarios: no se crea otro admin");
  assert.equal(await esperarPersistencia(2000), true);
});

test("Si la base falla, la cola reintenta sin perder el orden y cada lote es todo o nada", async () => {
  fallosPendientes = 3;
  const db = readDb();
  db.mesas[0].nombre = "A";
  db.mesas.push({ _id: "m2", nombre: "Nueva", zonaId: "z1", posX: 1, posY: 1, estado: "libre", ordenActualId: null } as never);
  writeDb(db);

  assert.equal(await esperarPersistencia(30), false, "todavía no se pudo guardar");
  assert.equal((await mesaEnBase("m1")).nombre, "Mesa real", "el lote fallido no dejó nada a medias");
  assert.equal(await mesaEnBase("m2"), undefined);
  const estado = estadoPersistencia();
  assert.ok(estado.pendientes >= 2);
  assert.match(estado.ultimoError!, /57P01/);
  assert.equal(readDb().mesas[0].nombre, "A", "la memoria ya tiene el cambio");

  // Más cambios mientras falla: el más nuevo de cada documento gana
  const otra = readDb();
  otra.mesas[0].nombre = "B";
  otra.mesas = otra.mesas.filter((m) => m._id !== "m2");
  writeDb(otra);

  assert.equal(await esperarPersistencia(5000), true);
  assert.equal((await mesaEnBase("m1")).nombre, "B");
  assert.equal(await mesaEnBase("m2"), undefined, "lo borrado después no revive");
  assert.equal(estadoPersistencia().ultimoError, null);
  assert.equal(estadoPersistencia().fallosSeguidos, 0);
});

test("Un cambio que llega mientras otro lote se guarda no lo pisa el reintento del viejo", async () => {
  let soltar!: () => void;
  const enVuelo = new Promise<void>((r) => (soltar = r));
  let empezo!: () => void;
  const empezado = new Promise<void>((r) => (empezo = r));
  antesDeEscribir = async () => {
    empezo();
    await enVuelo;
  };
  fallosPendientes = 1;

  const db = readDb();
  db.mesas[0].nombre = "Vieja";
  writeDb(db);
  await empezado; // el lote con "Vieja" ya está en camino

  const nueva = readDb();
  nueva.mesas[0].nombre = "Nueva";
  writeDb(nueva);
  soltar(); // el lote viejo falla y se reintenta junto al nuevo

  assert.equal(await esperarPersistencia(5000), true);
  assert.equal((await mesaEnBase("m1")).nombre, "Nueva");

  // Tras un reinicio se ve lo último
  await cerrarAlmacen();
  await prepararAlmacen({ conexion });
  assert.equal(readDb().mesas[0].nombre, "Nueva");
});
