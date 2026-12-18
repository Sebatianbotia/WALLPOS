import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-store-"));
process.env.WALLPOS_DB_DIR = tempDbDir;

import { readDb, writeDb } from "../lib/localdb";
import { productosService } from "../services/productos.service";
import { usuariosService } from "../services/usuarios.service";

const dbPath = path.join(tempDbDir, "database.json");
const prevPath = path.join(tempDbDir, "database.prev.json");

test.after(() => {
  fs.rmSync(tempDbDir, { recursive: true, force: true });
});

test("Un database.json dañado se recupera de la copia previa y se conserva el dañado", () => {
  productosService.crear("Churrasco", 45000);
  productosService.crear("Limonada", 9000);
  fs.writeFileSync(dbPath, '{"productos": [{"nom');

  assert.ok(readDb().productos.some((p) => p.nombre === "Churrasco"));
  assert.doesNotThrow(() => JSON.parse(fs.readFileSync(dbPath, "utf-8")));
  assert.ok(fs.readdirSync(tempDbDir).some((f) => f.startsWith("database.danado-")));
});

test("Sin copia previa válida falla y no sobrescribe el archivo dañado", () => {
  fs.writeFileSync(dbPath, "dañado");
  fs.writeFileSync(prevPath, "");

  assert.throws(() => readDb(), /está dañado/);
  assert.throws(() => usuariosService.asegurarAdminInicial(), /está dañado/);
  assert.equal(fs.readFileSync(dbPath, "utf-8"), "dañado");
});

test("writeDb informa el error si no puede guardar y no deja temporales", () => {
  fs.rmSync(dbPath);
  const db = readDb();
  fs.rmSync(dbPath);
  fs.mkdirSync(dbPath);

  assert.throws(() => writeDb(db), /No se pudieron guardar/);
  assert.ok(!fs.readdirSync(tempDbDir).some((f) => f.endsWith(".tmp")));
});
