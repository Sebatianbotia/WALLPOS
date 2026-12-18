import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-cajero-"));
process.env.WALLPOS_DB_DIR = dir;

import { usuariosService as u } from "../services/usuarios.service";
import { readDb, writeDb } from "../lib/localdb";

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const crear = (username: string, rol: "cajero" | "mesero") =>
  u.crear({ nombre: username, username, password: "pass1234", rol });

test("Solo queda una sesión de cajero, aunque sean usuarios distintos", () => {
  const [c1, c2, m] = [crear("caja1", "cajero"), crear("caja2", "cajero"), crear("mesero1", "mesero")];
  const sm = u.registrarSesion(m);
  const s1 = u.registrarSesion(c1);
  const s2 = u.registrarSesion(c2);
  assert.equal(u.validarYTocarSesion(s1._id, "cajero"), false);
  assert.equal(u.validarYTocarSesion(s2._id, "cajero"), true);
  assert.equal(u.validarYTocarSesion(sm._id, "mesero"), true);
  assert.equal(u.obtenerSesionesActivas().filter((s) => s.rol === "cajero").length, 1);

  // Otros inicios de sesión no reviven la sesión cerrada ni tocan la de Caja
  u.registrarSesion(m);
  u.cerrarSesion(s2._id);
  u.registrarSesion(m);
  assert.equal(u.obtenerSesionCajero(), null);
  assert.equal(u.validarYTocarSesion(s1._id, "cajero"), false);
  assert.equal(u.validarYTocarSesion(s2._id, "cajero"), false);
});

test("Si ya había varias abiertas solo vale la más reciente, y una vencida no estorba", () => {
  const db = readDb();
  const hace = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  const sesion = (_id: string, h: number) => ({
    _id, usuarioId: "x", username: "x", nombre: "x", rol: "cajero" as const,
    creadaAt: hace(h), ultimoAcceso: hace(0), activa: true,
  });
  db.sesiones = [sesion("vieja", 3), sesion("nueva", 1)];
  writeDb(db);
  assert.equal(u.validarYTocarSesion("vieja", "cajero"), false);
  assert.equal(u.validarYTocarSesion("nueva", "cajero"), true);
  assert.equal(u.validarYTocarSesion(undefined, "cajero"), false);

  const otra = readDb();
  otra.sesiones = [sesion("vencida", 25)];
  writeDb(otra);
  assert.equal(u.obtenerSesionCajero(), null);
});
