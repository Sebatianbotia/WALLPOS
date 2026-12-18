import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-cache-"));
process.env.WALLPOS_DB_DIR = dir;

import { getDbHash, getRawDbJson, leerDbCompartida, readDb, writeDb } from "../lib/localdb";
import { usuariosService } from "../services/usuarios.service";
import { ordenesService } from "../services/ordenes.service";
import { mesasService } from "../services/mesas.service";
import { productosService } from "../services/productos.service";
import { categoriasService } from "../services/categorias.service";

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

function congelar<T>(v: T): T {
  if (v && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    Object.values(v).forEach(congelar);
  }
  return v;
}

test("Solo vuelve a procesar el archivo cuando cambia, también desde fuera", () => {
  usuariosService.asegurarAdminInicial();
  const a = leerDbCompartida();
  assert.equal(leerDbCompartida(), a);
  assert.equal(getDbHash(), getRawDbJson().hash);

  const db = readDb();
  assert.notEqual(db, a);
  db.productos.push({ _id: "p1", nombre: "Pizza", precio: 1 } as never);
  assert.equal(leerDbCompartida().productos.length, 0, "lo no guardado no se filtra");
  writeDb(db);
  assert.equal(leerDbCompartida().productos.length, 1);
  assert.equal(getDbHash(), getRawDbJson().hash);

  const ruta = path.join(dir, "database.json");
  fs.writeFileSync(ruta, fs.readFileSync(ruta, "utf-8").replace("Pizza", "Pasta"));
  assert.equal(leerDbCompartida().productos[0].nombre, "Pasta");
  assert.equal(getDbHash(), getRawDbJson().hash);
});

test("Las consultas frecuentes no modifican los datos compartidos", () => {
  const admin = usuariosService.obtenerTodos()[0];
  const sesion = usuariosService.registrarSesion(admin);
  const db = readDb();
  db.sesiones![0].ultimoAcceso = new Date(Date.now() - 120_000).toISOString();
  writeDb(db);

  congelar(leerDbCompartida());
  ordenesService.obtenerActivas();
  mesasService.obtenerMapa();
  productosService.obtenerTodos();
  categoriasService.obtenerTodas();
  usuariosService.obtenerPorId(admin._id);
  // Registra el último acceso sin tocar la copia compartida
  assert.equal(usuariosService.validarYTocarSesion(sesion._id, "admin"), true);
  const acceso = new Date(leerDbCompartida().sesiones![0].ultimoAcceso).getTime();
  assert.ok(Date.now() - acceso < 60_000);
});
