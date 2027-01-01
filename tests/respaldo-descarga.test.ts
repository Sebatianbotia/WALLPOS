import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Motor JSON (escritorio): la descarga y la restauración siguen como siempre
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-descarga-"));
process.env.WALLPOS_DB_DIR = dir;
delete process.env.DATABASE_URL;

import { datosParaDescargar, readDb, restoreDb } from "../lib/localdb";
import { usuariosService } from "../services/usuarios.service";

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("Con el archivo JSON la descarga trae todo, con contraseñas cifradas y sesiones", () => {
  usuariosService.asegurarAdminInicial();
  const admin = usuariosService.obtenerTodos()[0];
  usuariosService.registrarSesion(admin, "Prueba");
  const d = datosParaDescargar();
  assert.equal(JSON.stringify(d), JSON.stringify(readDb()));
  assert.ok(d.usuarios!.every((u) => typeof u.passwordHash === "string"));
  assert.equal(d.sesiones!.length, 1);
});

test("Restaurar en JSON un respaldo con usuarios sin contraseña conserva los usuarios actuales", () => {
  const antes = readDb();
  const sinClaves = {
    ...antes,
    usuarios: antes.usuarios!.map((u) => {
      const copia: Partial<typeof u> = { ...u };
      delete copia.passwordHash;
      return copia;
    }),
    sesiones: [],
    productos: [{ _id: "r1", nombre: "Restaurado", precio: 1 }],
  };
  restoreDb(sinClaves);
  const despues = readDb();
  assert.deepEqual(despues.productos.map((p) => p.nombre), ["Restaurado"]);
  assert.deepEqual(despues.usuarios, antes.usuarios, "nadie queda sin poder entrar");
  assert.ok(usuariosService.autenticar("admin", "prueba1234"));
  // Un respaldo completo (con claves) reemplaza todo, como siempre
  restoreDb({ ...antes, usuarios: [] });
  assert.equal(readDb().usuarios!.length, 0);
});
