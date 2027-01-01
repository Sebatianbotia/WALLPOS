import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Correcciones de multisede sobre las rutas reales (PGlite). next/headers se reemplaza por un
// doble que lee globalThis.__galletaPrueba (ver alias de las pruebas).
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-multisede-corr-"));
process.env.WALLPOS_DB_DIR = path.join(dir, "disco");
process.env.DATABASE_URL = `pglite:${path.join(dir, "pg")}`;

import { NextRequest } from "next/server";
import { decodeJwt } from "jose";
import { SEDE_GLOBAL, cerrarAlmacen, enSede, guardarCambios, leerDocumento } from "../lib/almacen";
import { prepararAlmacen, readDb, restoreDb } from "../lib/localdb";
import { avisarNuevoTrabajo } from "../lib/printEmitter";
import { usuariosService } from "../services/usuarios.service";
import { productosService } from "../services/productos.service";
import * as login from "../app/api/auth/login/route";
import * as logout from "../app/api/auth/logout/route";
import * as me from "../app/api/auth/me/route";
import * as productos from "../app/api/productos/route";
import * as ordenes from "../app/api/ordenes/route";
import * as ventas from "../app/api/ventas/route";
import * as usuario from "../app/api/usuarios/[id]/route";
import * as sesiones from "../app/api/auth/sesiones/route";
import * as syncEstado from "../app/api/sync/estado/route";
import * as respaldo from "../app/api/respaldo/route";
import * as stream from "../app/api/impresion/stream/route";
import * as suSedes from "../app/api/superadmin/sedes/route";
import type { SesionUsuario, Usuario } from "../types";

declare global {
  var __galletaPrueba: string | undefined;
}

test.after(async () => {
  await cerrarAlmacen();
  fs.rmSync(dir, { recursive: true, force: true });
});

type Manejador = (req: NextRequest, ctx?: unknown) => Promise<Response>;

interface Opciones {
  metodo?: string;
  url?: string;
  body?: unknown;
  params?: Record<string, string>;
  headers?: Record<string, string>;
}

async function llamar(fn: unknown, galleta: string | undefined, opciones: Opciones = {}) {
  globalThis.__galletaPrueba = galleta;
  const req = new NextRequest(`http://localhost${opciones.url || "/api/x"}`, {
    method: opciones.metodo || "GET",
    headers: { "content-type": "application/json", "user-agent": "prueba", ...(opciones.headers || {}) },
    body: opciones.body !== undefined ? JSON.stringify(opciones.body) : undefined,
  });
  const res = await (fn as Manejador)(req, opciones.params ? { params: Promise.resolve(opciones.params) } : undefined);
  const json = await res.clone().json().catch(() => null);
  const token = res.headers.get("set-cookie")?.match(/auth_token=([^;]*)/)?.[1];
  return { status: res.status, json, token, res };
}

const entrar = async (username: string, password = "pass1234", extra: Record<string, unknown> = {}) =>
  llamar(login.POST, undefined, { metodo: "POST", body: { username, password, ...extra } });

const A = "principal";
let B = "";
let su = "";
const ids: Record<string, string> = {};

/** Deja la sesión como las de antes de las sedes (sin sedeId), como quedan tras la migración. */
function sinSedeEnSesion(token: string) {
  const jti = decodeJwt(token).jti!;
  const s = leerDocumento<SesionUsuario>(SEDE_GLOBAL, "sesiones", jti)!;
  const vieja: Partial<SesionUsuario> = { ...s };
  delete vieja.sedeId;
  guardarCambios([{ sede: SEDE_GLOBAL, coleccion: "sesiones", id: jti, datos: vieja }]);
  return jti;
}

test("Sesiones sin sede (de antes, o migradas) no se bloquean al crear la segunda sede", async () => {
  await prepararAlmacen();
  usuariosService.asegurarAdminInicial();
  su = (await entrar("admin", "prueba1234")).token!;
  usuariosService.crear({ nombre: "Mesero Centro", username: "meserocentro", password: "pass1234", rol: "mesero", sedeIds: [A] });
  for (const u of usuariosService.obtenerTodos()) ids[u.username] = u._id;
  // Un usuario de antes de las sedes (sin sedeIds), con su sesión de antes
  const viejo = leerDocumento<Usuario>(SEDE_GLOBAL, "usuarios", ids.meserocentro)!;
  const sinSedes: Partial<Usuario> = { ...viejo };
  delete sinSedes.sedeIds;
  guardarCambios([{ sede: SEDE_GLOBAL, coleccion: "usuarios", id: viejo._id, datos: sinSedes }]);

  const mesero = (await entrar("meserocentro")).token!;
  const jtiMesero = sinSedeEnSesion(mesero);
  const jtiSu = sinSedeEnSesion(su);
  // Con una sola sede la sesión ya queda anotada en la primera petición
  assert.equal((await llamar(productos.GET, su)).status, 200);
  assert.equal(leerDocumento<SesionUsuario>(SEDE_GLOBAL, "sesiones", jtiSu)!.sedeId, A);

  const creada = await llamar(suSedes.POST, su, { metodo: "POST", body: { nombre: "Sede Norte" } });
  assert.equal(creada.status, 201);
  B = creada.json.sede._id;
  // El mesero (una sola sede posible: la principal) sigue trabajando y su sesión queda anotada
  assert.equal((await llamar(productos.GET, mesero)).status, 200);
  assert.equal(leerDocumento<SesionUsuario>(SEDE_GLOBAL, "sesiones", jtiMesero)!.sedeId, A);
  // El superadmin sigue en la sede que ya tenía
  assert.equal((await llamar(productos.GET, su)).status, 200);
});

test("X-Sede distinto a la sede de la sesión → 409 sedeCambiada sin ejecutar la ruta", async () => {
  enSede(A, () => productosService.crear("Pizza A", 20000));
  const h = (sede: string) => ({ "x-sede": sede });
  assert.equal((await llamar(productos.GET, su, { headers: h(A) })).status, 200);
  const r = await llamar(productos.GET, su, { headers: h(B) });
  assert.equal(r.status, 409);
  assert.equal(r.json.elegirSede, true);
  assert.equal(r.json.sedeCambiada, true);
  // Una escritura con la sede vieja no se guarda en la sede de la sesión
  const antes = enSede(A, () => readDb().productos.length);
  const w = await llamar(productos.POST, su, { metodo: "POST", headers: h(B), body: { nombre: "Cola", precio: 1 } });
  assert.equal(w.status, 409);
  assert.equal(enSede(A, () => readDb().productos.length), antes);
  // Sin encabezado (clientes viejos) todo sigue igual; las rutas sin sede no lo revisan
  assert.equal((await llamar(productos.GET, su)).status, 200);
  assert.equal((await llamar(me.GET, su, { headers: h(B) })).status, 200);
});

test("Un admin no cambia rol, clave ni activo de alguien que también está en sedes ajenas; sí sus sedes", async () => {
  usuariosService.crear({ nombre: "Admin Norte", username: "adminnorte", password: "pass1234", rol: "admin", sedeIds: [B] });
  usuariosService.crear({ nombre: "Ambas", username: "meseroambas", password: "pass1234", rol: "mesero", sedeIds: [A, B] });
  usuariosService.crear({ nombre: "Solo Norte", username: "meseronorte", password: "pass1234", rol: "mesero", sedeIds: [B] });
  for (const u of usuariosService.obtenerTodos()) ids[u.username] = u._id;
  const adm = (await entrar("adminnorte")).token!;
  const p = (id: string, body: unknown) => llamar(usuario.PATCH, adm, { metodo: "PATCH", body, params: { id } });

  assert.equal((await p(ids.meseroambas, { rol: "admin" })).status, 403, "subirle el rol");
  assert.equal((await p(ids.meseroambas, { password: "otraClave9" })).status, 403, "cambiarle la clave");
  assert.equal((await p(ids.meseroambas, { activo: false })).status, 403, "desactivarlo");
  assert.equal(usuariosService.obtenerPorId(ids.meseroambas)!.rol, "mesero");
  assert.ok(usuariosService.autenticar("meseroambas", "pass1234"), "la clave no cambió");
  assert.equal((await p(ids.meseroambas, { nombre: "Otro nombre" })).status, 403, "cambiarle el nombre");
  assert.equal((await p(ids.meseroambas, { puedeEntregarObsequios: true })).status, 403, "darle obsequios");
  assert.equal(usuariosService.obtenerPorId(ids.meseroambas)!.nombre, "Ambas");
  assert.ok(!usuariosService.obtenerPorId(ids.meseroambas)!.puedeEntregarObsequios);
  // Mandar lo mismo que ya tiene no cuenta como cambio (la pantalla a veces manda todo)
  assert.equal(
    (await p(ids.meseroambas, { rol: "mesero", activo: true, nombre: "Ambas", puedeEntregarObsequios: false })).status,
    200
  );

  // Sus sedes: la pantalla manda la lista completa que ve (con la ajena): no falla y la conserva
  let r = await p(ids.meseroambas, { sedeIds: [A, B] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([...r.json.sedeIds].sort(), [A, B].sort());
  r = await p(ids.meseroambas, { sedeIds: [] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.sedeIds, [A], "quitar mi sede conserva la ajena");
  // Ya no comparte sede con él: no lo puede volver a tomar (eso lo hace el superadmin)
  assert.equal((await p(ids.meseroambas, { sedeIds: [A, B] })).status, 403);
  // Una sede ajena que no tenía sigue prohibida
  assert.equal((await p(ids.meseronorte, { sedeIds: [A, B] })).status, 403);
  // Alguien solo de mis sedes: todo permitido
  assert.equal((await p(ids.meseronorte, { rol: "cajero" })).status, 200);
  assert.equal((await p(ids.meseronorte, { rol: "mesero", password: "nueva1234" })).status, 200);
});

test("El precio sale del producto de la sede; un producto de otra sede se rechaza con 400", async () => {
  const pizzaA = enSede(A, () => productosService.obtenerTodos().find((x) => x.nombre === "Pizza A")!);
  const arepaB = enSede(B, () => productosService.crear("Arepa B", 8000));
  const mesero = (await entrar("meseronorte", "nueva1234")).token!;
  const item = (idProducto: string) => ({ idProducto, nombre: "Lo que sea", precioUnitario: 1, cantidad: 2 });

  const bien = await llamar(ordenes.POST, mesero, { metodo: "POST", body: { tipoServicio: "llevar", items: [item(arepaB._id)] } });
  assert.equal(bien.status, 201);
  assert.equal(bien.json.total, 16000, "el precio del cliente no cuenta");
  assert.equal(bien.json.items[0].nombre, "Arepa B");

  const ajena = await llamar(ordenes.POST, mesero, { metodo: "POST", body: { tipoServicio: "llevar", items: [item(pizzaA._id)] } });
  assert.equal(ajena.status, 400);
  assert.equal(ajena.json.error, "Ese producto no existe en esta sede; recarga el menú.");
  const inventado = await llamar(ordenes.POST, mesero, { metodo: "POST", body: { tipoServicio: "llevar", items: [item("no-existe")] } });
  assert.equal(inventado.status, 400);

  const cajero = (await entrar("adminnorte")).token!;
  const venta = await llamar(ventas.POST, cajero, { metodo: "POST", body: { items: [item(pizzaA._id)] } });
  assert.equal(venta.status, 400);
  assert.match(venta.json.error, /no existe en esta sede/);
  const ventaBien = await llamar(ventas.POST, cajero, { metodo: "POST", body: { items: [item(arepaB._id)] } });
  assert.equal(ventaBien.status, 201);
  assert.equal(ventaBien.json.total, 16000);
});

test("El aviso de impresión en vivo llega solo a las conexiones de la misma sede", async () => {
  const mesero = (await entrar("meseronorte", "nueva1234")).token!;
  globalThis.__galletaPrueba = mesero;
  const ctl = new AbortController();
  const req = new NextRequest("http://localhost/api/impresion/stream", { signal: ctl.signal });
  const res = await (stream.GET as unknown as Manejador)(req);
  assert.equal(res.status, 200);
  const lector = res.body!.getReader();
  avisarNuevoTrabajo("trabajo-de-A", A);
  avisarNuevoTrabajo("trabajo-de-B", B);
  const { value } = await lector.read();
  ctl.abort();
  const texto = new TextDecoder().decode(value);
  assert.match(texto, /trabajo-de-B/);
  assert.doesNotMatch(texto, /trabajo-de-A/);
});

test("Un admin no ve ni cierra sesiones de superadmins (según su rol de hoy)", async () => {
  usuariosService.crear({ nombre: "Admin Centro", username: "admincentro", password: "pass1234", rol: "admin", sedeIds: [A] });
  usuariosService.crear({ nombre: "Socio", username: "socio", password: "pass1234", rol: "admin", sedeIds: [A] });
  const adm = (await entrar("admincentro")).token!;
  const socio = (await entrar("socio")).token!;
  const jtiSocio = decodeJwt(socio).jti as string;
  // Después de entrar lo hacen superadmin: la sesión guardada dice "admin"
  const guardado = leerDocumento<Usuario>(SEDE_GLOBAL, "usuarios", usuariosService.obtenerTodos().find((u) => u.username === "socio")!._id)!;
  guardarCambios([{ sede: SEDE_GLOBAL, coleccion: "usuarios", id: guardado._id, datos: { ...guardado, rol: "superadmin" } }]);

  const lista = await llamar(sesiones.GET, adm);
  assert.equal(lista.status, 200);
  const visibles = lista.json.sesiones.map((s: { _id: string }) => s._id);
  assert.ok(!visibles.includes(jtiSocio), "no ve la sesión del socio");
  assert.ok(!visibles.includes(decodeJwt(su).jti), "ni la del dueño");
  const cerrar = await llamar(sesiones.DELETE, adm, { metodo: "DELETE", url: `/api/auth/sesiones?id=${jtiSocio}` });
  assert.equal(cerrar.status, 403);
  assert.equal(leerDocumento<SesionUsuario>(SEDE_GLOBAL, "sesiones", jtiSocio)!.activa, true);
  // El superadmin sí las ve
  const todas = (await llamar(sesiones.GET, su)).json.sesiones.map((s: { _id: string }) => s._id);
  assert.ok(todas.includes(jtiSocio));
});

test("Entrar o salir en una sede no cambia el aviso de cambios de las demás; los usuarios sí", async () => {
  const mesero = (await entrar("meserocentro")).token!;
  const hash = async () => (await llamar(syncEstado.GET, mesero)).json.hash;
  usuariosService.crear({ nombre: "Cocina Norte", username: "cocinanorte", password: "pass1234", rol: "cocina", sedeIds: [B] });
  const h0 = await hash();
  const otro = await entrar("cocinanorte");
  assert.equal(otro.status, 200);
  assert.equal((await llamar(logout.POST, otro.token, { metodo: "POST" })).status, 200);
  assert.equal(await hash(), h0, "login/logout de otra sede");
  usuariosService.crear({ nombre: "Nuevo", username: "nuevo", password: "pass1234", rol: "mesero", sedeIds: [A] });
  assert.notEqual(await hash(), h0, "un usuario nuevo sí cuenta");
});

test("Sede desactivada: el 409 explica el motivo y la barra sabe que hay varias sedes", async () => {
  const mesero = (await entrar("meseronorte", "nueva1234")).token!;
  const yo = await llamar(me.GET, mesero);
  assert.equal(yo.json.hayVariasSedes, true, "con dos sedes se muestra el nombre aunque tenga una");
  assert.deepEqual(yo.json.sedeActiva, { _id: B, nombre: "Sede Norte" });
  assert.equal((await llamar(suSedes.PATCH, su, { metodo: "PATCH", body: { id: B, activa: false } })).status, 200);
  const r = await llamar(productos.GET, mesero);
  assert.equal(r.status, 409);
  assert.equal(r.json.motivo, "sedeDesactivada");
  assert.equal(r.json.error, "Tu sede fue desactivada. Pide a un administrador que te asigne otra.");
  assert.deepEqual(r.json.sedes, []);
  const yo2 = await llamar(me.GET, mesero);
  assert.equal(yo2.json.elegirSede, true);
  assert.equal(yo2.json.motivo, "sedeDesactivada");
  await llamar(suSedes.PATCH, su, { metodo: "PATCH", body: { id: B, activa: true } });
});

test("Si el rol guardado cambió, /api/auth/me renueva la cookie con el rol actual (mismo jti y vencimiento)", async () => {
  const t = (await entrar("admincentro")).token!;
  const antes = decodeJwt(t);
  assert.equal(antes.rol, "admin");
  const u = leerDocumento<Usuario>(SEDE_GLOBAL, "usuarios", usuariosService.obtenerTodos().find((x) => x.username === "admincentro")!._id)!;
  guardarCambios([{ sede: SEDE_GLOBAL, coleccion: "usuarios", id: u._id, datos: { ...u, rol: "superadmin" } }]);
  const r = await llamar(me.GET, t);
  assert.equal(r.status, 200);
  assert.ok(r.token, "manda una cookie nueva");
  const nuevo = decodeJwt(r.token!);
  assert.equal(nuevo.rol, "superadmin");
  assert.equal(nuevo.jti, antes.jti);
  assert.equal(nuevo.exp, antes.exp);
  assert.equal(nuevo.sub, antes.sub);
  assert.match(r.res.headers.get("set-cookie")!, /HttpOnly/i);
  // Con el rol al día ya no la renueva
  assert.equal((await llamar(me.GET, r.token)).token, undefined);
});

test("Respaldos con PostgreSQL: restaurar no toca usuarios ni sesiones; la descarga no lleva claves ni sesiones", async () => {
  const usuariosAntes = JSON.stringify(enSede(A, () => readDb().usuarios));
  const sesionesAntes = enSede(A, () => readDb().sesiones!.length);
  // Un respaldo viejo con otros usuarios (sin el superadmin ni los nuevos)
  const respaldoViejo = { ...enSede(A, () => readDb()), usuarios: [], sesiones: [] };
  enSede(A, () => restoreDb(respaldoViejo));
  assert.equal(JSON.stringify(enSede(A, () => readDb().usuarios)), usuariosAntes);
  assert.equal(enSede(A, () => readDb().sesiones!.length), sesionesAntes);
  assert.ok(usuariosService.autenticar("admin", "prueba1234"), "el superadmin sigue");

  const d = await llamar(respaldo.GET, su, { url: "/api/respaldo?download=1" });
  assert.equal(d.status, 200);
  const db = JSON.parse(await d.res.text());
  assert.deepEqual(db.sesiones, []);
  assert.ok(db.usuarios.length > 0);
  assert.ok(db.usuarios.every((x: Record<string, unknown>) => !("passwordHash" in x)), "sin contraseñas cifradas");
  const nombres = db.usuarios.map((x: { username: string }) => x.username);
  assert.ok(nombres.includes("admincentro"));
  assert.ok(!nombres.includes("meseronorte"), "sin usuarios de otras sedes");
  assert.ok(!nombres.includes("adminnorte"));
});
