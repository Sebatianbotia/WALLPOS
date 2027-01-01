import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Un usuario eliminado o desactivado queda fuera de inmediato (PGlite, varias sedes).
// Basada en la reproducción de la revisión: el admin de Norte eliminado entraba a la principal.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-borrado-"));
process.env.WALLPOS_DB_DIR = path.join(dir, "disco");
process.env.DATABASE_URL = `pglite:${path.join(dir, "pg")}`;

import { NextRequest } from "next/server";
import { decodeJwt } from "jose";
import { SEDE_GLOBAL, cerrarAlmacen, leerDocumento } from "../lib/almacen";
import { guardarGlobales, leerGlobales, prepararAlmacen } from "../lib/localdb";
import { usuariosService } from "../services/usuarios.service";
import * as login from "../app/api/auth/login/route";
import * as me from "../app/api/auth/me/route";
import * as activa from "../app/api/sedes/activa/route";
import * as productos from "../app/api/productos/route";
import * as usuario from "../app/api/usuarios/[id]/route";
import * as sesiones from "../app/api/auth/sesiones/route";
import * as suSedes from "../app/api/superadmin/sedes/route";
import type { SesionUsuario } from "../types";

declare global {
  var __galletaPrueba: string | undefined;
}

test.after(async () => {
  await cerrarAlmacen();
  fs.rmSync(dir, { recursive: true, force: true });
});

type Manejador = (req: NextRequest, ctx?: unknown) => Promise<Response>;

async function llamar(
  fn: unknown,
  galleta: string | undefined,
  o: { metodo?: string; body?: unknown; params?: Record<string, string>; url?: string } = {}
) {
  globalThis.__galletaPrueba = galleta;
  const req = new NextRequest(`http://localhost${o.url || "/api/x"}`, {
    method: o.metodo || "GET",
    headers: { "content-type": "application/json", "user-agent": "prueba" },
    body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
  });
  const res = await (fn as Manejador)(req, o.params ? { params: Promise.resolve(o.params) } : undefined);
  const json = await res.clone().json().catch(() => null);
  const token = res.headers.get("set-cookie")?.match(/auth_token=([^;]*)/)?.[1];
  return { status: res.status, json, token };
}

const entrar = (username: string, password: string, extra: Record<string, unknown> = {}) =>
  llamar(login.POST, undefined, { metodo: "POST", body: { username, password, ...extra } });

const sesionActiva = (token: string) =>
  leerDocumento<SesionUsuario>(SEDE_GLOBAL, "sesiones", String(decodeJwt(token).jti))?.activa;

let su = "";
let B = "";
const idDe = (username: string) => usuariosService.obtenerTodos().find((u) => u.username === username)!._id;

test("Admin de Norte eliminado: su token ya no sirve en ninguna sede (ni en la principal)", async () => {
  await prepararAlmacen();
  usuariosService.asegurarAdminInicial();
  su = (await entrar("admin", "prueba1234")).token!;
  B = (await llamar(suSedes.POST, su, { metodo: "POST", body: { nombre: "Norte" } })).json.sede._id;
  usuariosService.crear({ nombre: "Admin B", username: "adminb", password: "pass1234", rol: "admin", sedeIds: [B] });
  const tb = (await entrar("adminb", "pass1234", { sedeId: B })).token!;
  assert.equal((await llamar(productos.GET, tb)).status, 200);

  assert.equal((await llamar(usuario.DELETE, su, { metodo: "DELETE", params: { id: idDe("adminb") } })).status, 200);
  assert.equal(sesionActiva(tb), false, "borrarlo cierra sus sesiones");
  assert.equal((await llamar(productos.GET, tb)).status, 401);
  const elegir = await llamar(activa.POST, tb, { metodo: "POST", body: { sedeId: "principal" } });
  assert.equal(elegir.status, 401, "no puede pasarse a la principal");
  assert.equal((await llamar(productos.GET, tb)).status, 401);
  assert.equal((await llamar(me.GET, tb)).status, 401);
});

test("Aunque la sesión siguiera abierta, un usuario que ya no está en la base no entra", async () => {
  usuariosService.crear({ nombre: "Admin C", username: "adminc", password: "pass1234", rol: "admin", sedeIds: [B] });
  const tc = (await entrar("adminc", "pass1234", { sedeId: B })).token!;
  // Se borra sin pasar por la ruta (ej. restauración de un respaldo con otros usuarios)
  guardarGlobales({ usuarios: leerGlobales().usuarios.filter((u) => u.username !== "adminc") });
  assert.equal(sesionActiva(tc), true, "la sesión quedó abierta");
  assert.equal((await llamar(productos.GET, tc)).status, 401);
  assert.equal((await llamar(activa.POST, tc, { metodo: "POST", body: { sedeId: "principal" } })).status, 401);
});

test("Desactivar a un usuario cierra sus sesiones y lo deja fuera; reactivarlo no revive el token viejo", async () => {
  usuariosService.crear({ nombre: "Mesero", username: "mes", password: "pass1234", rol: "mesero", sedeIds: ["principal"] });
  const tm = (await entrar("mes", "pass1234", { sedeId: "principal" })).token!;
  const otro = (await entrar("mes", "pass1234", { sedeId: "principal" })).token!;
  assert.equal((await llamar(productos.GET, tm)).status, 200);
  const pd = await llamar(usuario.PATCH, su, { metodo: "PATCH", params: { id: idDe("mes") }, body: { activo: false } });
  assert.equal(pd.status, 200);
  assert.equal(sesionActiva(tm), false);
  assert.equal(sesionActiva(otro), false, "todas sus sesiones, en todos los dispositivos");
  assert.equal((await llamar(productos.GET, tm)).status, 401);
  assert.equal((await entrar("mes", "pass1234")).status, 401, "tampoco puede volver a entrar");

  await llamar(usuario.PATCH, su, { metodo: "PATCH", params: { id: idDe("mes") }, body: { activo: true } });
  assert.equal((await llamar(productos.GET, tm)).status, 401, "el token de antes sigue cerrado");
  assert.equal((await entrar("mes", "pass1234", { sedeId: "principal" })).status, 200);
});

test("Un admin ve y cierra las sesiones sin sede de los usuarios de su sede, no las de otras", async () => {
  usuariosService.crear({ nombre: "Admin Norte", username: "adminnorte", password: "pass1234", rol: "admin", sedeIds: [B] });
  usuariosService.crear({ nombre: "Ambas", username: "ambas", password: "pass1234", rol: "mesero", sedeIds: ["principal", B] });
  usuariosService.crear({ nombre: "Solo P", username: "solop", password: "pass1234", rol: "mesero", sedeIds: ["principal"] });
  const adm = (await entrar("adminnorte", "pass1234")).token!;
  // Con dos sedes y sin elegir: la sesión queda con sedeId null
  const ambas = await entrar("ambas", "pass1234");
  assert.equal(ambas.json.elegirSede, true);
  const jtiAmbas = String(decodeJwt(ambas.token!).jti);
  assert.equal(leerDocumento<SesionUsuario>(SEDE_GLOBAL, "sesiones", jtiAmbas)!.sedeId, null);
  const ajena = usuariosService.registrarSesion(usuariosService.obtenerPorId(idDe("solop"))!, "Otro", null);

  const lista = (await llamar(sesiones.GET, adm)).json.sesiones.map((s: { _id: string }) => s._id);
  assert.ok(lista.includes(jtiAmbas), "ve la sesión sin sede de alguien de su sede");
  assert.ok(!lista.includes(ajena._id), "no la de un usuario solo de otra sede");
  const cerrarAjena = await llamar(sesiones.DELETE, adm, { metodo: "DELETE", url: `/api/auth/sesiones?id=${ajena._id}` });
  assert.equal(cerrarAjena.status, 403);
  const cerrar = await llamar(sesiones.DELETE, adm, { metodo: "DELETE", url: `/api/auth/sesiones?id=${jtiAmbas}` });
  assert.equal(cerrar.status, 200);
  assert.equal(sesionActiva(ambas.token!), false);
});
