import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Ida y vuelta: respaldo JSON → migrar-a-postgres (PGlite) → exportar-de-postgres → motor JSON.
// Datos de ejemplo (no reales). El motor JSON de este proceso lee la carpeta exportada.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-exportar-"));
const carpetaPg = path.join(dir, "pg");
const carpetaJson = path.join(dir, "json");
process.env.WALLPOS_DB_DIR = carpetaJson;
delete process.env.DATABASE_URL;

import { NextRequest } from "next/server";
import { readDb } from "../lib/localdb";
import { leerObsequios } from "../lib/obsequiosStore";
import { hashPassword } from "../lib/password";
import { usuariosService } from "../services/usuarios.service";
import * as login from "../app/api/auth/login/route";
import * as respaldo from "../app/api/respaldo/route";

declare global {
  var __galletaPrueba: string | undefined;
}

const repo = path.resolve(path.dirname(require.resolve("next/package.json")), "..", "..");
const migrar = path.join(repo, "scripts", "migrar-a-postgres.mjs");
const exportar = path.join(repo, "scripts", "exportar-de-postgres.mjs");

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const ahora = "2026-12-01T15:00:00.000Z";
const original = {
  usuarios: [
    { _id: "u1", username: "dueno", nombre: "Dueño", rol: "admin", activo: true, passwordHash: hashPassword("clave-dueno"), createdAt: ahora },
    { _id: "u2", nombre: "Caja", username: "caja", passwordHash: hashPassword("clave-caja"), rol: "cajero", activo: true, puedeEntregarObsequios: true },
  ],
  sesiones: [{ _id: "s1", usuarioId: "u1", username: "dueno", nombre: "Dueño", rol: "admin", creadaAt: ahora, ultimoAcceso: ahora, activa: false }],
  categorias: [{ _id: "c1", nombre: "Bebidas ñ", orden: 1, color: "#fff" }],
  productos: [
    { _id: "p2", precio: 12000, nombre: "Almuerzo", disponible: false, areaPreparacion: "cocina", descripcion: "Con \"comillas\" y emoji 🍲" },
    { _id: "p1", nombre: "Limonada", precio: 4500.5, categoriaId: "c1", disponible: true, areaPreparacion: "barra", gruposAcompanantes: [] },
  ],
  ventas: [
    { _id: "v2", codigo: "VTA-0012", fechaHora: ahora, metodoPago: "mixto", items: [], total: 0.1 + 0.2, pagos: [{ metodoPago: "efectivo", monto: 1 }] },
    { _id: "v1", codigo: "VTA-0007", fechaHora: ahora, metodoPago: "efectivo", items: [{ idProducto: "p1", nombre: "Limonada", precioUnitario: 4500.5, cantidad: 2, subtotal: 9001 }], total: 9001 },
  ],
  gruposAcompanantes: [],
  configuracionComanda: { activada: true, nombreImpresora: "POS-80", anchoPapel: "80mm", incluirPrecios: false, tamanoFuente: "normal", tituloComanda: "COCINA", cortarPapel: true, copias: 2 },
  configuracionRestaurante: { moduloCocinaActivo: true, propinaSugeridaPct: 8 },
  movimientosCaja: [{ _id: "m1", fechaHora: ahora, tipo: "ingreso", origen: "venta", monto: 9001, motivo: "Venta VTA-0007", metodoPago: "efectivo", ventaId: "v1" }],
  zonas: [{ _id: "z1", nombre: "Salón", orden: 1 }],
  mesas: [{ _id: "mesa-1", nombre: "Mesa 1", zonaId: "z1", posX: 20, posY: 20, estado: "libre", ordenActualId: null }],
  elementosPlano: [],
  ordenes: [{ _id: "o1", codigo: "ORD-0040", tipoServicio: "llevar", estado: "cerrada", items: [], total: 0 }],
  // Registros viejos sin _id y uno repetido: vuelven igual y en el mismo orden
  historial: [{ nombre: "viejo", total: 1 }, { nombre: "viejo", total: 1 }, { _id: "h1", total: 2 }],
};
const obsequios = {
  productosObsequio: [{ _id: "po1", nombre: "Postre", activo: true }],
  registros: [{ _id: "r1", codigo: "OBS-0003", productoId: "po1", at: ahora }],
  ultimoConsecutivo: 3,
};

const correr = (script: string, args: string[], url = `pglite:${carpetaPg}`) =>
  spawnSync(process.execPath, [script, ...args], { env: { ...process.env, DATABASE_URL: url }, encoding: "utf-8" });

/** Igual salvo el orden de las claves (jsonb no lo conserva). */
const canonico = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canonico)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonico((v as Record<string, unknown>)[k])]))
      : v;

test("Ida y vuelta: lo exportado es el respaldo original (solo cambian sedeIds y el rol del dueño)", () => {
  const rutaDb = path.join(dir, "database.json");
  const rutaObs = path.join(dir, "obsequios.json");
  fs.writeFileSync(rutaDb, JSON.stringify(original, null, 2));
  fs.writeFileSync(rutaObs, JSON.stringify(obsequios, null, 2));
  const m = correr(migrar, [rutaDb, rutaObs, "--superadmin", "dueno"]);
  assert.equal(m.status, 0, m.stdout + m.stderr);

  const e = correr(exportar, [carpetaJson]);
  assert.equal(e.status, 0, e.stdout + e.stderr);
  assert.match(e.stdout, /Usuarios superadmin: 1/);
  const db = JSON.parse(fs.readFileSync(path.join(carpetaJson, "database.json"), "utf-8"));
  const obs = JSON.parse(fs.readFileSync(path.join(carpetaJson, "obsequios.json"), "utf-8"));

  assert.deepEqual(Object.keys(db), Object.keys(original), "mismos campos y en el mismo orden");
  const diferencias: string[] = [];
  for (const campo of Object.keys(original) as (keyof typeof original)[]) {
    const a = original[campo];
    let b = db[campo];
    if (campo === "usuarios") {
      b = (b as Record<string, unknown>[]).map((u) => {
        const copia = { ...u };
        assert.deepEqual(copia.sedeIds, ["principal"]);
        delete copia.sedeIds;
        if (copia.username === "dueno") {
          assert.equal(copia.rol, "superadmin");
          copia.rol = "admin";
        }
        return copia;
      });
    }
    if (JSON.stringify(canonico(a)) !== JSON.stringify(canonico(b))) diferencias.push(campo);
  }
  assert.deepEqual(diferencias, []);
  assert.deepEqual(canonico(obs), canonico(obsequios));
  assert.deepEqual(Object.keys(obs), ["productosObsequio", "registros", "ultimoConsecutivo"]);

  // Se niega a pisar archivos sin --forzar
  const otra = correr(exportar, [carpetaJson]);
  assert.equal(otra.status, 1);
  assert.match(otra.stderr, /--forzar/);
});

test("El motor JSON arranca con lo exportado: datos, contraseñas y obsequios", () => {
  const db = readDb();
  assert.equal(db.productos.length, 2);
  assert.equal(db.ventas[0].codigo, "VTA-0012", "mismo orden");
  assert.equal(db.historial?.length ?? 0, 3);
  assert.ok(usuariosService.autenticar("dueno", "clave-dueno"), "el dueño entra con su clave");
  assert.ok(usuariosService.autenticar("caja", "clave-caja"));
  assert.equal(usuariosService.obtenerTodos().find((u) => u.username === "dueno")?.rol, "superadmin");
  const o = leerObsequios();
  assert.equal(o.ultimoConsecutivo, 3);
  assert.equal(o.registros.length, 1);
});

test("La restauración de la pantalla de respaldo acepta el database.json exportado", async () => {
  const contenido = JSON.parse(fs.readFileSync(path.join(carpetaJson, "database.json"), "utf-8"));
  // Lo mismo que revisa la pantalla antes de mandarlo
  assert.ok(Array.isArray(contenido.productos) && Array.isArray(contenido.ventas));
  globalThis.__galletaPrueba = undefined;
  const req = (url: string, body: unknown) =>
    new NextRequest(`http://localhost${url}`, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "prueba" },
      body: JSON.stringify(body),
    });
  const l = await login.POST(req("/api/auth/login", { username: "dueno", password: "clave-dueno" }));
  assert.equal(l.status, 200, "el superadmin entra en el motor JSON");
  globalThis.__galletaPrueba = l.headers.get("set-cookie")!.match(/auth_token=([^;]*)/)![1];
  const r = await (respaldo.POST as unknown as (r: NextRequest) => Promise<Response>)(req("/api/respaldo", contenido));
  const json = await r.json();
  assert.equal(r.status, 200, JSON.stringify(json));
  assert.deepEqual(json.resumen, { productos: 2, ventas: 2, gruposAcompanantes: 0, mesas: 1 });
  assert.ok(usuariosService.autenticar("dueno", "clave-dueno"));
});

test("Sede que no existe: se niega sin escribir nada", () => {
  const vacia = path.join(dir, "otra");
  const r = correr(exportar, [vacia, "--sede", "norte"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /La sede "norte" no existe/);
  assert.equal(fs.existsSync(path.join(vacia, "database.json")), false);
  const ayuda = correr(exportar, ["--ayuda"]);
  assert.equal(ayuda.status, 0);
  assert.match(ayuda.stdout, /El superadmin queda como superadmin/);
});
