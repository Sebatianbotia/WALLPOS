import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Ensayo de scripts/migrar-a-postgres.mjs con datos de ejemplo (no reales) en PGlite
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-migracion-"));
const carpetaPg = path.join(dir, "pg");
process.env.WALLPOS_DB_DIR = path.join(dir, "disco");
process.env.DATABASE_URL = `pglite:${carpetaPg}`;

import { PGlite } from "@electric-sql/pglite";
import { cerrarAlmacen, enSede, listarSedes } from "../lib/almacen";
import { prepararAlmacen, readDb } from "../lib/localdb";
import { leerObsequios } from "../lib/obsequiosStore";
import { hashPassword } from "../lib/password";
import { usuariosService } from "../services/usuarios.service";

const repo = path.resolve(path.dirname(require.resolve("next/package.json")), "..", "..");
const script = path.join(repo, "scripts", "migrar-a-postgres.mjs");

test.after(async () => {
  await cerrarAlmacen();
  fs.rmSync(dir, { recursive: true, force: true });
});

const ahora = "2026-12-01T15:00:00.000Z";
const original = {
  usuarios: [
    { _id: "u1", username: "dueno", nombre: "Dueño", rol: "admin", activo: true, passwordHash: hashPassword("clave-dueno"), createdAt: ahora },
    { _id: "u2", nombre: "Caja", username: "caja", passwordHash: hashPassword("clave-caja"), rol: "cajero", activo: true, creadoEn: ahora, puedeEntregarObsequios: true },
  ],
  sesiones: [
    { _id: "s1", usuarioId: "u1", username: "dueno", nombre: "Dueño", rol: "admin", creadaAt: ahora, ultimoAcceso: ahora, activa: false },
  ],
  categorias: [{ _id: "c1", nombre: "Bebidas ñ", orden: 1, color: "#fff" }],
  productos: [
    { _id: "p1", nombre: "Limonada", precio: 4500.5, categoriaId: "c1", disponible: true, areaPreparacion: "barra", gruposAcompanantes: [] },
    { _id: "p2", precio: 12000, nombre: "Almuerzo", disponible: false, areaPreparacion: "cocina", descripcion: "Con \"comillas\" y emoji 🍲" },
  ],
  ventas: [
    { _id: "v1", codigo: "VTA-0007", fechaHora: ahora, metodoPago: "efectivo", items: [{ idProducto: "p1", nombre: "Limonada", precioUnitario: 4500.5, cantidad: 2, subtotal: 9001 }], total: 9001, propina: 0 },
    { _id: "v2", codigo: "VTA-0012", fechaHora: ahora, metodoPago: "mixto", items: [], total: 0.1 + 0.2, pagos: [{ metodoPago: "efectivo", monto: 1 }] },
  ],
  gruposAcompanantes: [],
  configuracionComanda: { activada: true, nombreImpresora: "POS-80", anchoPapel: "80mm", incluirPrecios: false, tamanoFuente: "normal", tituloComanda: "COCINA", cortarPapel: true, copias: 2, rolImpresionComanda: "cajero" },
  configuracionRestaurante: { moduloCocinaActivo: true, propinaSugeridaPct: 8, descuentos: [{ id: "d1", nombre: "Amigos", pct: 10 }] },
  movimientosCaja: [
    { _id: "m1", fechaHora: ahora, tipo: "ingreso", origen: "venta", monto: 9001, motivo: "Venta VTA-0007", metodoPago: "efectivo", ventaId: "v1" },
    { _id: "m2", fechaHora: ahora, tipo: "egreso", origen: "manual", monto: 2000, motivo: "Hielo", metodoPago: "efectivo" },
  ],
  zonas: [{ _id: "z1", nombre: "Salón", orden: 1 }],
  mesas: [
    { _id: "mesa-1", nombre: "Mesa 1", zonaId: "z1", posX: 20, posY: 20, estado: "ocupada", ordenActualId: "o2", horaApertura: ahora },
    { _id: "m-x", nombre: "Mesa X", zonaId: "z1", posX: 220, posY: 20, estado: "libre", ordenActualId: null },
  ],
  elementosPlano: [],
  ordenes: [
    { _id: "o1", codigo: "ORD-0040", tipoServicio: "llevar", estado: "cerrada", items: [], total: 0 },
    { _id: "o2", codigo: "ORD-0041", tipoServicio: "mesa", mesaId: "mesa-1", estado: "abierta", items: [], total: 0, cambios: [{ tipo: "apertura", at: ahora }] },
  ],
  // Registros viejos sin _id y uno repetido: no se pueden perder
  historial: [{ nombre: "viejo", total: 1 }, { nombre: "viejo", total: 1 }, { _id: "h1", total: 2 }],
};
const obsequios = {
  productosObsequio: [{ _id: "po1", nombre: "Postre", activo: true }],
  registros: [{ _id: "r1", codigo: "OBS-0003", productoId: "po1", at: ahora }],
  ultimoConsecutivo: 3,
};
const rutaDb = path.join(dir, "database.json");
const rutaObs = path.join(dir, "obsequios.json");
fs.writeFileSync(rutaDb, JSON.stringify(original, null, 2));
fs.writeFileSync(rutaObs, JSON.stringify(obsequios));

function migrar(...extra: string[]) {
  const r = spawnSync(process.execPath, [script, rutaDb, rutaObs, "--superadmin", "dueno", ...extra], {
    env: { ...process.env, DATABASE_URL: `pglite:${carpetaPg}` },
    encoding: "utf-8",
  });
  return { codigo: r.status, salida: `${r.stdout}\n${r.stderr}` };
}

async function sql(consulta: string, params: unknown[] = []) {
  const db = new PGlite(carpetaPg);
  try {
    return (await db.query(consulta, params)).rows as Record<string, unknown>[];
  } finally {
    await db.close();
  }
}

test("--simular no escribe y no encuentra diferencias", async () => {
  const r = migrar("--simular");
  assert.equal(r.codigo, 0, r.salida);
  assert.match(r.salida, /0 diferencias/);
  const filas = await sql("select to_regclass('public.documentos') is not null as existe");
  assert.equal(filas[0].existe, false, "no creó nada");
});

test("La migración deja la sede intacta: 0 diferencias documento por documento", () => {
  const r = migrar();
  assert.equal(r.codigo, 0, r.salida);
  assert.match(r.salida, /Documentos comparados uno a uno: (\d+) de \1/);
  assert.match(r.salida, /Contraseñas cifradas idénticas: 2 de 2/);
  assert.match(r.salida, /ORD-0041 · VTA-0012 · OBS-0003 \(consecutivo 3\)/);
  assert.match(r.salida, /0 diferencias/);
  assert.doesNotMatch(r.salida, /clave-dueno|\$scrypt|pbkdf2/i, "no imprime contraseñas");
});

test("Correrla otra vez no duplica: se niega sin --forzar", async () => {
  const antes = await sql("select count(*)::int as n from documentos");
  const r = migrar();
  assert.equal(r.codigo, 2, r.salida);
  assert.match(r.salida, /ya tiene datos/);
  assert.deepEqual(await sql("select count(*)::int as n from documentos"), antes);
});

test("La app carga la sede migrada igual que el JSON original", async () => {
  await prepararAlmacen();
  assert.deepEqual(listarSedes().map((s) => s._id), ["principal"]);
  const db = enSede("principal", () => readDb());
  for (const col of ["categorias", "productos", "ventas", "movimientosCaja", "zonas", "mesas", "ordenes", "historial", "sesiones"] as const) {
    assert.deepEqual(db[col], original[col], col);
  }
  assert.deepEqual(db.configuracionComanda, original.configuracionComanda);
  assert.deepEqual(db.configuracionRestaurante, original.configuracionRestaurante);
  assert.deepEqual(
    db.usuarios!.map(({ sedeIds, rol, ...u }) => ({ u, sedeIds, rol })),
    original.usuarios.map(({ rol, ...u }) => ({ u, sedeIds: ["principal"], rol: u.username === "dueno" ? "superadmin" : rol }))
  );
  assert.equal(usuariosService.autenticar("dueno", "clave-dueno")?.rol, "superadmin", "la contraseña cifrada sirve igual");
  assert.equal(usuariosService.autenticar("caja", "clave-caja")?.rol, "cajero");
  assert.deepEqual(enSede("principal", () => leerObsequios()), obsequios);
  // Los consecutivos siguen desde el más alto de la sede
  const { generateSaleCode, generateOrderCode } = await import("../lib/localdb");
  assert.equal(generateSaleCode(db.ventas), "VTA-0013");
  assert.equal(generateOrderCode(db.ordenes!), "ORD-0042");
  assert.equal(await cerrarAlmacen(), true);
});

test("--verificar tras arrancar la app: sigue en 0 diferencias", () => {
  const r = migrar("--verificar");
  assert.equal(r.codigo, 0, r.salida);
  assert.match(r.salida, /0 diferencias/);
});

test("Si un dato cambió en la base, la verificación lo detecta; --forzar lo repone", async () => {
  await sql(
    `update documentos set datos = jsonb_set(datos, '{total}', '9002') where sede_id = 'principal' and coleccion = 'ventas' and id = 'v1'`
  );
  let r = migrar("--verificar");
  assert.equal(r.codigo, 1, r.salida);
  assert.match(r.salida, /principal\/ventas: el documento #1 cambió/);
  assert.match(r.salida, /totalVentas/);
  await sql(`delete from documentos where sede_id = '_global' and coleccion = 'usuarios' and id = 'u2'`);
  r = migrar("--verificar");
  assert.match(r.salida, /_global\/usuarios: falta el documento #2/);

  r = migrar("--forzar");
  assert.equal(r.codigo, 0, r.salida);
  assert.match(r.salida, /0 diferencias/);
});

test("Se niega con un superadmin que no existe o campos desconocidos", () => {
  const r = spawnSync(process.execPath, [script, rutaDb, "--superadmin", "nadie", "--simular"], {
    env: { ...process.env, DATABASE_URL: "" },
    encoding: "utf-8",
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no existe en el respaldo/);
  const raro = path.join(dir, "raro.json");
  fs.writeFileSync(raro, JSON.stringify({ ...original, inventario: [1] }));
  const r2 = spawnSync(process.execPath, [script, raro, "--superadmin", "dueno", "--simular"], {
    env: { ...process.env, DATABASE_URL: "" },
    encoding: "utf-8",
  });
  assert.equal(r2.status, 1);
  assert.match(r2.stderr, /se perderían: inventario/);
});

test("--forzar con otras sedes en la base: conserva sus usuarios, sesiones y las sedes extra", async () => {
  // Después de migrar se creó la sede Norte, un usuario solo de Norte, y la Caja también
  // trabaja en Norte
  await sql(
    `insert into documentos (sede_id, coleccion, id, datos) values
     ('_global', 'sedes', 'norte', '{"_id":"norte","nombre":"Norte","activa":true,"creadaAt":"2026-12-02"}'),
     ('_global', 'usuarios', 'u3', '{"_id":"u3","username":"meseronorte","nombre":"Norte","rol":"mesero","activo":true,"passwordHash":"x","sedeIds":["norte"]}'),
     ('_global', 'sesiones', 's9', '{"_id":"s9","usuarioId":"u3","username":"meseronorte","nombre":"Norte","rol":"mesero","creadaAt":"2026-12-02","ultimoAcceso":"2026-12-02","activa":true,"sedeId":"norte"}'),
     ('norte', 'productos', 'pn', '{"_id":"pn","nombre":"Arepa","precio":1}')`
  );
  await sql(
    `update documentos set datos = jsonb_set(datos, '{sedeIds}', '["principal","norte"]') where sede_id = '_global' and coleccion = 'usuarios' and id = 'u2'`
  );
  const r = migrar("--forzar");
  assert.equal(r.codigo, 0, r.salida);
  assert.match(r.salida, /0 diferencias/);
  const usuarios = await sql(`select id, datos from documentos where sede_id = '_global' and coleccion = 'usuarios' order by id`);
  const porId = Object.fromEntries(usuarios.map((u) => [u.id, u.datos as { sedeIds: string[] }]));
  assert.deepEqual(porId.u2.sedeIds, ["principal", "norte"], "la Caja sigue también en Norte");
  assert.deepEqual(porId.u3.sedeIds, ["norte"], "el usuario de Norte no se borró");
  assert.equal((await sql(`select id from documentos where coleccion = 'sesiones' and id = 's9'`)).length, 1);
  assert.equal((await sql(`select id from documentos where sede_id = 'norte'`)).length, 1, "Norte intacta");
  // --verificar tampoco lo cuenta como diferencia
  assert.match(migrar("--verificar").salida, /0 diferencias/);
});

test("Un texto con medio emoji (surrogate suelto) no rompe la migración: se informa y el resto entra", async () => {
  const otraPg = path.join(dir, "pg-emoji");
  const conEmoji = path.join(dir, "emoji.json");
  // JSON.stringify escribe la mitad suelta como \ud83c (así viene en un respaldo real)
  fs.writeFileSync(
    conEmoji,
    JSON.stringify({ ...original, ventas: [...original.ventas, { _id: "v3", codigo: "VTA-0013", total: 1, cliente: "Ana \ud83c", items: [] }] })
  );
  const r = spawnSync(process.execPath, [script, conEmoji, "--superadmin", "dueno"], {
    env: { ...process.env, DATABASE_URL: `pglite:${otraPg}` },
    encoding: "utf-8",
  });
  const salida = `${r.stdout}\n${r.stderr}`;
  assert.doesNotMatch(salida, /Error:/, "la base no rechazó el lote");
  assert.match(salida, /Escritos \d+ documentos/);
  assert.match(salida, /1 DIFERENCIAS/);
  assert.match(salida, /principal\/ventas: el documento #3 cambió/, "la única diferencia es ese texto");
  const db = new PGlite(otraPg);
  try {
    const fila = (await db.query<{ c: string }>(`select datos->>'cliente' as c from documentos where id = 'v3'`)).rows[0];
    assert.equal(fila.c, "Ana \ufffd");
  } finally {
    await db.close();
  }
});

test("La ayuda explica cuándo correrla (antes de DATABASE_URL en Render, reiniciar después)", () => {
  const r = spawnSync(process.execPath, [script, "--ayuda"], { encoding: "utf-8" });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /ANTES de poner DATABASE_URL en Render/);
  assert.match(r.stdout, /reinicia el servicio justo después/);
});
