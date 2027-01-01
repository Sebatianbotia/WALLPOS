import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Rutas reales de app/api con PGlite. next/headers se reemplaza por un doble que lee
// globalThis.__galletaPrueba (ver alias de las pruebas).
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-multisede-rutas-"));
process.env.WALLPOS_DB_DIR = path.join(dir, "disco");
process.env.DATABASE_URL = `pglite:${path.join(dir, "pg")}`;

import { NextRequest, NextResponse } from "next/server";
import { cerrarAlmacen, enSede } from "../lib/almacen";
import { prepararAlmacen, readDb } from "../lib/localdb";
import { conSede } from "../lib/almacen/rutas";
import { usuariosService } from "../services/usuarios.service";
import { productosService } from "../services/productos.service";
import { ventasService } from "../services/ventas.service";
import * as login from "../app/api/auth/login/route";
import * as me from "../app/api/auth/me/route";
import * as sedes from "../app/api/sedes/route";
import * as sedeActiva from "../app/api/sedes/activa/route";
import * as productos from "../app/api/productos/route";
import * as usuarios from "../app/api/usuarios/route";
import * as usuario from "../app/api/usuarios/[id]/route";
import * as sesiones from "../app/api/auth/sesiones/route";
import * as cajaActiva from "../app/api/caja/sesion-activa/route";
import * as syncEstado from "../app/api/sync/estado/route";
import * as suSedes from "../app/api/superadmin/sedes/route";
import * as suUsuarios from "../app/api/superadmin/usuarios/route";
import * as suCopiar from "../app/api/superadmin/copiar-menu/route";
import * as suResumen from "../app/api/superadmin/resumen/route";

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
  opciones: { metodo?: string; url?: string; body?: unknown; params?: Record<string, string> } = {}
) {
  globalThis.__galletaPrueba = galleta;
  const req = new NextRequest(`http://localhost${opciones.url || "/api/x"}`, {
    method: opciones.metodo || "GET",
    headers: { "content-type": "application/json", "user-agent": "prueba" },
    body: opciones.body !== undefined ? JSON.stringify(opciones.body) : undefined,
  });
  const res = await (fn as Manejador)(req, opciones.params ? { params: Promise.resolve(opciones.params) } : undefined);
  const json = await res.json().catch(() => null);
  const token = res.headers.get("set-cookie")?.match(/auth_token=([^;]*)/)?.[1];
  return { status: res.status, json, token };
}

async function entrar(username: string, password = "pass1234", extra: Record<string, unknown> = {}) {
  const r = await llamar(login.POST, undefined, { metodo: "POST", body: { username, password, ...extra } });
  return r;
}

const A = "principal";
let B = "";
let su = ""; // token del superadmin
const ids: Record<string, string> = {};

test("Con una sola sede el login la fija sola y todo funciona como antes", async () => {
  await prepararAlmacen();
  usuariosService.asegurarAdminInicial();
  const r = await entrar("admin", "prueba1234");
  assert.equal(r.status, 200);
  assert.equal(r.json.user.rol, "superadmin", "el primer usuario de la base es el dueño");
  assert.deepEqual(r.json.sedeActiva, { _id: A, nombre: "Sede principal" });
  assert.equal(r.json.elegirSede, false);
  su = r.token!;
  assert.equal((await llamar(productos.GET, su)).status, 200);
  const yo = await llamar(me.GET, su);
  assert.equal(yo.status, 200);
  assert.deepEqual(yo.json.sedeActiva, { _id: A, nombre: "Sede principal" });
  assert.equal(yo.json.elegirSede, false);
  assert.equal(yo.json.configuracionRestaurante.propinaSugeridaPct, 10);
});

test("El superadmin crea una sede; con dos, la sesión debe elegir y mientras tanto 409", async () => {
  const creada = await llamar(suSedes.POST, su, { metodo: "POST", body: { nombre: "Sede Norte", telefono: "300" } });
  assert.equal(creada.status, 201);
  B = creada.json.sede._id;
  assert.equal(creada.json.sede.telefono, "300");
  // La sesión anterior ya tenía la sede principal fijada: sigue en ella
  assert.equal((await llamar(productos.GET, su)).status, 200);

  const r = await entrar("admin", "prueba1234");
  assert.equal(r.json.elegirSede, true);
  assert.equal(r.json.sedeActiva, null);
  assert.deepEqual(r.json.sedes.map((s: { _id: string }) => s._id).sort(), [A, B].sort());
  su = r.token!;

  const bloqueada = await llamar(productos.GET, su);
  assert.equal(bloqueada.status, 409);
  assert.equal(bloqueada.json.elegirSede, true);
  assert.equal(bloqueada.json.sedes.length, 2);
  assert.equal((await llamar(syncEstado.GET, su)).status, 409);
  const yo = await llamar(me.GET, su);
  assert.equal(yo.status, 200, "el usuario actual responde aunque no haya elegido");
  assert.equal(yo.json.elegirSede, true);
  assert.equal(yo.json.sedeActiva, null);
  assert.equal((await llamar(sedes.GET, su)).json.activa, null);
  // Rutas de superadmin funcionan sin elegir
  assert.equal((await llamar(suSedes.GET, su)).json.sedes.length, 2);
});

test("Elegir y cambiar de sede", async () => {
  enSede(A, () => productosService.crear("Pizza A", 20000));
  let r = await llamar(sedeActiva.POST, su, { metodo: "POST", body: { sedeId: B } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.activa, { _id: B, nombre: "Sede Norte" });
  assert.deepEqual((await llamar(productos.GET, su)).json, [], "la sede Norte no tiene productos");
  const hashB = (await llamar(syncEstado.GET, su)).json.hash;
  assert.deepEqual(await llamar(sedes.GET, su).then((x) => x.json.activa), B);
  r = await llamar(sedeActiva.POST, su, { metodo: "POST", body: { sedeId: A } });
  assert.equal(r.status, 200);
  assert.deepEqual((await llamar(productos.GET, su)).json.map((p: { nombre: string }) => p.nombre), ["Pizza A"]);
  assert.notEqual((await llamar(syncEstado.GET, su)).json.hash, hashB, "el aviso de cambios es de cada sede");
  assert.equal((await llamar(sedeActiva.POST, su, { metodo: "POST", body: { sedeId: "no-existe" } })).status, 403);
});

test("Si una ruta atrapa el error de sede y responde 500, igual sale 409", async () => {
  const otra = await entrar("admin", "prueba1234");
  const ruta = conSede(
    async () => {
      try {
        readDb();
        return NextResponse.json({ ok: true });
      } catch {
        return NextResponse.json({ error: "Error interno" }, { status: 500 });
      }
    },
    { sinSede: true }
  );
  const r = await llamar(ruta, otra.token);
  assert.equal(r.status, 409);
  assert.equal(r.json.elegirSede, true);
});

test("Usuarios con una o varias sedes al entrar", async () => {
  usuariosService.crear({ nombre: "Mesero Norte", username: "meseronorte", password: "pass1234", rol: "mesero", sedeIds: [B] });
  usuariosService.crear({ nombre: "Admin Centro", username: "admincentro", password: "pass1234", rol: "admin", sedeIds: [A] });
  usuariosService.crear({ nombre: "Cajero Centro", username: "cajacentro", password: "pass1234", rol: "cajero", sedeIds: [A] });
  usuariosService.crear({ nombre: "Cajero Norte", username: "cajanorte", password: "pass1234", rol: "cajero", sedeIds: [B] });
  usuariosService.crear({ nombre: "Mesero Ambas", username: "meseroambas", password: "pass1234", rol: "mesero", sedeIds: [A, B] });
  usuariosService.crear({ nombre: "Sin sede", username: "sinsede", password: "pass1234", rol: "mesero", sedeIds: [] });
  for (const u of usuariosService.obtenerTodos()) ids[u.username] = u._id;

  const mn = await entrar("meseronorte");
  assert.deepEqual(mn.json.sedeActiva, { _id: B, nombre: "Sede Norte" });
  assert.equal(mn.json.elegirSede, false);
  assert.deepEqual((await llamar(productos.GET, mn.token)).json, []);
  assert.equal((await llamar(sedeActiva.POST, mn.token, { metodo: "POST", body: { sedeId: A } })).status, 403);

  const ambas = await entrar("meseroambas");
  assert.equal(ambas.json.elegirSede, true);
  assert.equal((await llamar(productos.GET, ambas.token)).status, 409);
  const directo = await entrar("meseroambas", "pass1234", { sedeId: B });
  assert.deepEqual(directo.json.sedeActiva?._id, B, "puede elegir la sede en el mismo login");
  assert.equal((await entrar("meseronorte", "pass1234", { sedeId: A })).status, 403);

  assert.equal((await entrar("sinsede")).status, 403, "sin sedes no entra");
});

test("Permisos: solo el superadmin usa las rutas de superadmin", async () => {
  for (const u of ["meseronorte", "cajacentro", "admincentro"]) {
    const t = (await entrar(u)).token;
    assert.equal((await llamar(suSedes.GET, t)).status, 403, u);
    assert.equal((await llamar(suUsuarios.GET, t)).status, 403, u);
    assert.equal((await llamar(suResumen.GET, t)).status, 403, u);
    assert.equal(
      (await llamar(suCopiar.POST, t, { metodo: "POST", body: { origen: A, destino: B } })).status,
      403,
      u
    );
  }
  const mesero = (await entrar("meseronorte")).token;
  assert.equal((await llamar(usuarios.GET, mesero)).status, 403, "mesero no gestiona usuarios");
});

test("Un admin solo gestiona usuarios de sus sedes y nunca superadmins", async () => {
  const adm = (await entrar("admincentro")).token;
  const lista = await llamar(usuarios.GET, adm);
  const nombres = lista.json.map((u: { username: string }) => u.username).sort();
  assert.deepEqual(nombres, ["admincentro", "cajacentro", "meseroambas"], "solo los de su sede, sin el superadmin");

  const p = (id: string, body: unknown) => llamar(usuario.PATCH, adm, { metodo: "PATCH", body, params: { id } });
  assert.equal((await p(ids.meseronorte, { nombre: "X" })).status, 403, "usuario de otra sede");
  assert.equal((await p(ids.admin, { nombre: "X" })).status, 403, "superadmin");
  assert.equal((await p(ids.cajacentro, { rol: "superadmin" })).status, 403, "no puede dar superadmin");
  assert.equal((await p(ids.cajacentro, { sedeIds: [A, B] })).status, 403, "no asigna sedes ajenas");
  assert.equal((await p(ids.cajacentro, { nombre: "Cajero del Centro" })).status, 200);
  // Quitarle su sede a un usuario de dos sedes conserva la ajena
  const quitado = await p(ids.meseroambas, { sedeIds: [] });
  assert.equal(quitado.status, 200);
  assert.deepEqual(quitado.json.sedeIds, [B]);
  await llamar(suUsuarios.PATCH, su, { metodo: "PATCH", body: { id: ids.meseroambas, sedeIds: [A, B] } });

  const crearSuper = await llamar(usuarios.POST, adm, {
    metodo: "POST",
    body: { nombre: "Otro dueño", username: "otrodueno", password: "pass1234", rol: "superadmin" },
  });
  assert.equal(crearSuper.status, 403);
  const nuevo = await llamar(usuarios.POST, adm, {
    metodo: "POST",
    body: { nombre: "Mesero nuevo", username: "meseronuevo", password: "pass1234", rol: "mesero" },
  });
  assert.equal(nuevo.status, 201);
  assert.deepEqual(nuevo.json.sedeIds, [A], "queda en la sede activa de quien lo crea");
  const borrar = (id: string) => llamar(usuario.DELETE, adm, { metodo: "DELETE", params: { id } });
  assert.equal((await borrar(ids.meseroambas)).status, 403, "trabaja también en otra sede");
  assert.equal((await borrar(ids.meseronorte)).status, 403);
  assert.equal((await borrar(nuevo.json._id)).status, 200);

  // Sesiones: el admin ve solo las de su sede
  const s = await llamar(sesiones.GET, adm);
  assert.ok(s.json.sesiones.length > 0);
  // ...y las que aún no eligieron sede de usuarios que también son de su sede
  assert.ok(
    s.json.sesiones.every(
      (x: { sedeId?: string | null; usuarioId: string }) =>
        x.sedeId === A || (x.sedeId === null && (usuariosService.obtenerPorId(x.usuarioId)?.sedeIds ?? []).includes(A))
    )
  );
});

test("El superadmin asigna sedes y rol, y desactivar una sede la cierra a sus usuarios", async () => {
  const r = await llamar(suUsuarios.PATCH, su, { metodo: "PATCH", body: { id: ids.admincentro, sedeIds: [A, B] } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.usuario.sedeIds, [A, B]);
  assert.equal((await entrar("admincentro")).json.elegirSede, true);
  const todos = await llamar(suUsuarios.GET, su);
  assert.equal(todos.json.usuarios.find((u: { username: string }) => u.username === "admin").rol, "superadmin");
  assert.equal(
    (await llamar(suUsuarios.PATCH, su, { metodo: "PATCH", body: { id: ids.admin, rol: "admin" } })).status,
    400,
    "no se puede quitar el único superadmin"
  );
  assert.equal(
    (await llamar(suUsuarios.PATCH, su, { metodo: "PATCH", body: { id: ids.meseronorte, sedeIds: ["nada"] } })).status,
    400
  );

  const mn = (await entrar("meseronorte")).token;
  const off = await llamar(suSedes.PATCH, su, { metodo: "PATCH", body: { id: B, activa: false } });
  assert.equal(off.status, 200);
  assert.equal(off.json.sede.activa, false);
  assert.equal((await entrar("meseronorte")).status, 403, "sin sedes activas no entra");
  assert.equal((await llamar(productos.GET, mn)).status, 409, "la sesión abierta en la sede apagada debe elegir otra");
  assert.equal(
    (await llamar(suSedes.PATCH, su, { metodo: "PATCH", body: { id: A, activa: false } })).status,
    400,
    "debe quedar una sede activa"
  );
  await llamar(suSedes.PATCH, su, { metodo: "PATCH", body: { id: B, activa: true } });
  assert.equal((await entrar("meseronorte")).status, 200);
});

test("Una Caja por sede también en el login y en la pestaña activa", async () => {
  // Ya había entrado en la prueba de permisos: reemplaza su propia Caja
  assert.equal((await entrar("cajacentro")).status, 409);
  const c1 = await entrar("cajacentro", "pass1234", { cerrarOtraCaja: true });
  assert.equal(c1.status, 200);
  const c2 = await entrar("cajanorte");
  assert.equal(c2.status, 200, "el cajero de otra sede no choca");
  usuariosService.crear({ nombre: "Cajero Centro 2", username: "cajacentro2", password: "pass1234", rol: "cajero", sedeIds: [A] });
  const choque = await entrar("cajacentro2");
  assert.equal(choque.status, 409);
  assert.ok(choque.json.cajaAbierta);
  assert.equal(choque.json.elegirSede, undefined);

  const claim = await llamar(cajaActiva.POST, c1.token, {
    metodo: "POST",
    url: "/api/caja/sesion-activa",
    body: { clientId: "pestana-centro", action: "claim" },
  });
  assert.equal(claim.json.isOwner, true);
  const enNorte = await llamar(cajaActiva.GET, c2.token, { url: "/api/caja/sesion-activa?clientId=pestana-norte" });
  assert.equal(enNorte.json.activeClientId, null, "la Caja del Centro no ocupa la del Norte");
  const claimNorte = await llamar(cajaActiva.POST, c2.token, {
    metodo: "POST",
    url: "/api/caja/sesion-activa",
    body: { clientId: "pestana-norte", action: "heartbeat" },
  });
  assert.equal(claimNorte.json.isOwner, true);
  const enCentro = await llamar(cajaActiva.GET, c1.token, { url: "/api/caja/sesion-activa?clientId=pestana-centro" });
  assert.equal(enCentro.json.activeClientId, "pestana-centro");
});

test("Copiar menú y resumen por ruta", async () => {
  const copia = await llamar(suCopiar.POST, su, { metodo: "POST", body: { origen: A, destino: B, reemplazar: true } });
  assert.equal(copia.status, 200);
  assert.deepEqual(copia.json.copiados, { categorias: 0, productos: 1, acompanantes: 3 });
  assert.equal((await llamar(suCopiar.POST, su, { metodo: "POST", body: { origen: A, destino: "x" } })).status, 404);

  // El precio sale del producto de cada sede
  const pa = enSede(A, () => productosService.crear("X", 1000));
  const pb3 = enSede(B, () => productosService.crear("X3", 3000));
  const pb2 = enSede(B, () => productosService.crear("X2", 2000));
  const item = (id: string) => ({ idProducto: id, nombre: "X", precioUnitario: 1, cantidad: 1 });
  enSede(A, () => ventasService.crear({ items: [item(pa._id)], metodoPago: "efectivo", propina: 100 }));
  enSede(B, () => ventasService.crear({ items: [item(pb3._id)], metodoPago: "tarjeta" }));
  enSede(B, () => ventasService.crear({ items: [item(pb2._id)], metodoPago: "efectivo", tipoServicio: "domicilio", valorDomicilio: 500 }));
  const r = await llamar(suResumen.GET, su, { url: "/api/superadmin/resumen" });
  assert.equal(r.status, 200);
  const [a, b] = [A, B].map((id) => r.json.sedes.find((s: { sedeId: string }) => s.sedeId === id));
  assert.equal(a.ventas.total, 1100);
  assert.equal(b.ventas.total, 5500);
  assert.equal(b.domicilios.cantidad, 1);
  assert.equal(b.domicilios.valorDomicilio, 500);
  assert.equal(r.json.consolidado.ventas.cantidad, a.ventas.cantidad + b.ventas.cantidad);
  assert.equal(r.json.consolidado.ventas.total, 6600);
  assert.equal(r.json.consolidado.propinas, 100);
  assert.equal(r.json.consolidado.porMetodoPago.tarjeta, 3000);
  const ayer = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const vacio = await llamar(suResumen.GET, su, { url: `/api/superadmin/resumen?desde=${ayer}&hasta=${ayer}` });
  assert.equal(vacio.json.consolidado.ventas.cantidad, 0);
  assert.equal((await llamar(suResumen.GET, su, { url: "/api/superadmin/resumen?desde=basura" })).status, 400);
});

test("Una sesión cerrada responde 401 en las rutas de sede", async () => {
  const t = await entrar("meseronorte");
  for (const s of usuariosService.obtenerSesionesActivas().filter((x) => x.username === "meseronorte")) {
    usuariosService.revocarSesion(s._id);
  }
  assert.equal((await llamar(productos.GET, t.token)).status, 401);
});
