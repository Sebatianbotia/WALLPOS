import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Motor JSON (escritorio): un usuario eliminado o desactivado también queda fuera de inmediato,
// y el admin inicial sigue entrando normal.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-borrado-json-"));
process.env.WALLPOS_DB_DIR = dir;
delete process.env.DATABASE_URL;

import { NextRequest } from "next/server";
import { usuariosService } from "../services/usuarios.service";
import * as login from "../app/api/auth/login/route";
import * as me from "../app/api/auth/me/route";
import * as ordenes from "../app/api/ordenes/route";
import * as usuario from "../app/api/usuarios/[id]/route";

declare global {
  var __galletaPrueba: string | undefined;
}

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

type Manejador = (req: NextRequest, ctx?: unknown) => Promise<Response>;

async function llamar(fn: unknown, galleta: string | undefined, o: { metodo?: string; body?: unknown; params?: Record<string, string> } = {}) {
  globalThis.__galletaPrueba = galleta;
  const req = new NextRequest("http://localhost/api/x", {
    method: o.metodo || "GET",
    headers: { "content-type": "application/json", "user-agent": "prueba" },
    body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
  });
  const res = await (fn as Manejador)(req, o.params ? { params: Promise.resolve(o.params) } : undefined);
  const token = res.headers.get("set-cookie")?.match(/auth_token=([^;]*)/)?.[1];
  return { status: res.status, token };
}
const entrar = (username: string, password: string) =>
  llamar(login.POST, undefined, { metodo: "POST", body: { username, password } });

test("JSON: el admin inicial entra; un usuario eliminado o desactivado queda fuera con su token", async () => {
  const adm = (await entrar("admin", "prueba1234")).token!;
  assert.equal((await llamar(ordenes.GET, adm)).status, 200);
  assert.equal((await llamar(me.GET, adm)).status, 200);

  usuariosService.crear({ nombre: "Mesero", username: "mes", password: "pass1234", rol: "mesero" });
  usuariosService.crear({ nombre: "Cocina", username: "coc", password: "pass1234", rol: "cocina" });
  const id = (u: string) => usuariosService.obtenerTodos().find((x) => x.username === u)!._id;
  const tm = (await entrar("mes", "pass1234")).token!;
  const tc = (await entrar("coc", "pass1234")).token!;
  assert.equal((await llamar(ordenes.GET, tm)).status, 200);

  assert.equal((await llamar(usuario.DELETE, adm, { metodo: "DELETE", params: { id: id("mes") } })).status, 200);
  assert.equal((await llamar(ordenes.GET, tm)).status, 401);
  assert.equal((await llamar(me.GET, tm)).status, 401);

  assert.equal((await llamar(usuario.PATCH, adm, { metodo: "PATCH", params: { id: id("coc") }, body: { activo: false } })).status, 200);
  assert.equal((await llamar(ordenes.GET, tc)).status, 401);
  assert.equal((await llamar(ordenes.GET, adm)).status, 200, "el admin sigue");
});
