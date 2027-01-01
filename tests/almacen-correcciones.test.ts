import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Correcciones del almacén: mitades de emoji, documentos que la base rechaza, esperar solo lo
// propio, guardado de lo diferido y conexiones rotas del pool.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-almacen-corr-"));
process.env.WALLPOS_DB_DIR = dir;
process.env.DATABASE_URL = "pglite:memory";

import {
  cerrarAlmacen,
  conectar,
  enPeticion,
  esperarPersistencia,
  esperarSecuencia,
  estadoPersistencia,
  guardarAntesDeApagar,
  iniciarGuardadoPeriodico,
  instalarCierreOrdenado,
  limpiarJson,
  type Conexion,
} from "../lib/almacen";
import net from "node:net";
import {
  AJUSTES_POOL,
  conectarPg,
  esFallaDeConexion,
  opcionesPool,
  transaccionPg,
  type PoolTransaccion,
} from "../lib/almacen/conexion";
import { enSede, guardarCambios } from "../lib/almacen";
import { getCloudBackupStatus } from "../lib/r2";
import { conSede } from "../lib/almacen/rutas";
import { anotarUltimoAcceso, prepararAlmacen, readDb, writeDb } from "../lib/localdb";
import { usuariosService } from "../services/usuarios.service";
import { cortarTexto } from "../lib/texto";

// Una base PGlite real detrás de una conexión que puede frenarse o rechazar a propósito
let base: Conexion;
let frenar: Promise<void> | null = null;
let alEntrar: (() => void) | null = null;
let caida = false;
/** Error que simula la conexión caída (por defecto ECONNREFUSED). */
let errorCaida: unknown = null;
/** Transacciones que se intentaron (también las que fallaron). */
let intentos = 0;
const sqls: string[] = [];
const conexion: Conexion = {
  consultar: (sql, params) => base.consultar(sql, params),
  transaccion: async (fn) => {
    intentos++;
    if (caida) throw errorCaida ?? Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
    alEntrar?.();
    alEntrar = null;
    if (frenar) await frenar;
    await base.transaccion(async (tx) =>
      fn({
        consultar: async (sql, params) => {
          const texto = JSON.stringify(params ?? []);
          sqls.push(texto);
          // Contenido que PostgreSQL no acepta y que limpiarJson no puede arreglar
          if (texto.includes("VENENO")) {
            throw Object.assign(new Error('invalid input syntax for type json'), { code: "22P02" });
          }
          return tx.consultar(sql, params);
        },
      })
    );
  },
  cerrar: async () => {},
};

const enBase = async (col: string, id: string) =>
  (await base.consultar<{ datos: Record<string, unknown> }>(
    "select datos from documentos where coleccion = $1 and id = $2",
    [col, id]
  ))[0]?.datos;

test.before(async () => {
  base = await conectar({ tipo: "pglite", carpeta: null });
  await prepararAlmacen({ conexion, esperaBaseMs: 5 });
  usuariosService.asegurarAdminInicial();
  assert.equal(await esperarPersistencia(5000), true);
});
test.after(async () => {
  await cerrarAlmacen(500);
  await base.cerrar();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("limpiarJson cambia las mitades sueltas de un emoji por � y respeta lo demás", () => {
  assert.equal(limpiarJson(JSON.stringify({ c: "Ana \ud83c" })), '{"c":"Ana \\ufffd"}');
  assert.equal(limpiarJson(JSON.stringify({ c: "x\udf54y" })), '{"c":"x\\ufffdy"}');
  // El emoji completo sale tal cual, y un "\ud83c" escrito por el usuario (con su barra) no se toca
  assert.equal(limpiarJson(JSON.stringify({ c: "🍔" })), '{"c":"🍔"}');
  assert.equal(limpiarJson(JSON.stringify({ c: "\\ud83c" })), JSON.stringify({ c: "\\ud83c" }));
  assert.equal(limpiarJson(JSON.stringify({ c: "a\u0000b" })), '{"c":"ab"}');
  // Cortar por caracteres completos nunca deja una mitad
  assert.equal(cortarTexto("ab🍔cd", 3), "ab🍔");
  assert.equal(cortarTexto("hola", 10), "hola");
});

test("Un texto con medio emoji se guarda (con �) y no atasca la cola", async () => {
  const db = readDb();
  db.ventas.push({ _id: "v-emoji", codigo: "VTA-0001", total: 1, cliente: "Ana \ud83c 🍔", items: [] } as never);
  writeDb(db);
  assert.equal(await esperarPersistencia(5000), true);
  const e = estadoPersistencia();
  assert.equal(e.pendientes, 0);
  assert.equal(e.ultimoError, null);
  assert.equal((await enBase("ventas", "v-emoji"))?.cliente, "Ana \ufffd 🍔");
  assert.equal(readDb().ventas.find((v) => v._id === "v-emoji")?.cliente, "Ana \ufffd 🍔", "la memoria igual");
});

test("Un documento que la base rechaza se aparta y el resto del lote se guarda JUNTO, en una transacción", async () => {
  const antes = estadoPersistencia().rechazados.length;
  const intentosAntes = intentos;
  const db = readDb();
  db.ventas.push({ _id: "v-bien-1", codigo: "VTA-0002", total: 1, items: [] } as never);
  db.ventas.push({ _id: "v-mal", codigo: "VTA-0003", total: 1, cliente: "VENENO", items: [] } as never);
  db.ventas.push({ _id: "v-bien-2", codigo: "VTA-0004", total: 1, items: [] } as never);
  writeDb(db);
  assert.equal(await esperarPersistencia(5000), true, "la cola no queda atascada");
  assert.ok(await enBase("ventas", "v-bien-1"));
  assert.ok(await enBase("ventas", "v-bien-2"));
  assert.equal(await enBase("ventas", "v-mal"), undefined);
  const e = estadoPersistencia();
  assert.equal(e.pendientes, 0);
  assert.equal(e.rechazados.length, antes + 1);
  const r = e.rechazados[e.rechazados.length - 1];
  assert.deepEqual([r.sede, r.coleccion, r.id], ["principal", "ventas", "v-mal"]);
  assert.match(r.mensaje, /22P02/);
  // El lote falló una vez y después se escribió entero (sin el culpable) en UNA transacción,
  // no documento por documento
  assert.equal(intentos - intentosAntes, 2);
  // Mientras siga apartado, el estado lo avisa (la pantalla tiene algo que la base no)
  assert.equal(e.ultimoError, "1 documento no se pudo guardar en la base (se perdería al reiniciar). Revisa el panel de respaldo.");
  assert.deepEqual(e.ultimoErrorSedes, ["principal"]);

  // Lo siguiente se sigue guardando normalmente
  const otra = readDb();
  otra.ventas.push({ _id: "v-despues", codigo: "VTA-0005", total: 1, items: [] } as never);
  writeDb(otra);
  assert.equal(await esperarPersistencia(5000), true);
  assert.ok(await enBase("ventas", "v-despues"));
  assert.equal(estadoPersistencia().rechazados.length, antes + 1, "sigue apartado hasta que se arregle");

  // Si lo corrigen y se guarda, deja de figurar y el aviso se va
  const arreglo = readDb();
  arreglo.ventas = arreglo.ventas.map((v) => (v._id === "v-mal" ? { ...v, cliente: "Ana" } : v));
  writeDb(arreglo);
  assert.equal(await esperarPersistencia(5000), true);
  assert.equal((await enBase("ventas", "v-mal"))?.cliente, "Ana");
  assert.equal(estadoPersistencia().rechazados.length, antes);
  assert.equal(estadoPersistencia().ultimoError, null);
});

test("Varios culpables en un lote grande: se aíslan partiendo y lo demás entra en una sola transacción", async () => {
  const intentosAntes = intentos;
  const db = readDb();
  for (let i = 0; i < 20; i++) {
    db.ventas.push({ _id: `v-lote-${i}`, codigo: `VTA-1${i}`, total: 1, cliente: i === 3 || i === 17 ? "VENENO" : "ok", items: [] } as never);
  }
  writeDb(db);
  assert.equal(await esperarPersistencia(5000), true);
  assert.equal(intentos - intentosAntes, 2);
  const rech = estadoPersistencia().rechazados.map((r) => r.id).sort();
  assert.deepEqual(rech, ["v-lote-17", "v-lote-3"]);
  for (let i = 0; i < 20; i++) {
    assert.equal(Boolean(await enBase("ventas", `v-lote-${i}`)), i !== 3 && i !== 17, `v-lote-${i}`);
  }
});

test("Pool de pg con límites: query_timeout ~20 s, keepAlive y tiempo para conectar", () => {
  const o = opcionesPool("postgres://u:p@ejemplo.neon.tech/db?sslmode=require");
  assert.equal(o.query_timeout, 20_000);
  assert.equal(o.keepAlive, true);
  assert.equal(o.connectionTimeoutMillis, 10_000);
  assert.deepEqual(AJUSTES_POOL, { connectionTimeoutMillis: 10_000, query_timeout: 20_000 });
  assert.doesNotMatch(o.connectionString, /sslmode/);
});

/** Servidor TCP falso. saludar=false: acepta y nunca responde. true: saluda como PostgreSQL y no contesta consultas. */
async function servidorMudo(saludar: boolean): Promise<{ url: string; cerrar: () => Promise<void> }> {
  const sockets = new Set<net.Socket>();
  const srv = net.createServer((s) => {
    sockets.add(s);
    s.on("error", () => {});
    let saludado = false;
    s.on("data", () => {
      if (!saludar || saludado) return;
      saludado = true;
      // AuthenticationOk + ReadyForQuery: la conexión queda abierta
      s.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49]));
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const puerto = (srv.address() as net.AddressInfo).port;
  return {
    url: `postgres://u:p@127.0.0.1:${puerto}/x?sslmode=disable`,
    cerrar: () =>
      new Promise<void>((r) => {
        for (const s of sockets) s.destroy();
        srv.close(() => r());
      }),
  };
}

test("Un servidor que acepta y no responde: el intento termina por tiempo y cuenta como falla de conexión", async () => {
  const mudo = await servidorMudo(false);
  const con = await conectarPg(mudo.url, { connectionTimeoutMillis: 300 });
  try {
    const t0 = Date.now();
    const err = await con.consultar("select 1").then(() => null, (e: unknown) => e);
    assert.ok(err, "debía fallar");
    assert.ok(Date.now() - t0 < 3000, `tardó ${Date.now() - t0} ms`);
    assert.equal(esFallaDeConexion(err), true, String(err));
  } finally {
    await con.cerrar().catch(() => {});
    await mudo.cerrar();
  }
});

test("Una consulta sin respuesta termina por query_timeout, se descarta la conexión y la cola reintenta", async () => {
  const mudo = await servidorMudo(true);
  const con = await conectarPg(mudo.url, { query_timeout: 300 });
  let errTimeout: unknown;
  try {
    const t0 = Date.now();
    errTimeout = await con.transaccion(async (tx) => void (await tx.consultar("select 1"))).then(() => null, (e: unknown) => e);
    assert.ok(errTimeout, "debía fallar");
    assert.match(String((errTimeout as Error).message), /timeout/i);
    assert.ok(Date.now() - t0 < 3000, `tardó ${Date.now() - t0} ms (no debe esperar otro timeout en el rollback)`);
    assert.equal(esFallaDeConexion(errTimeout), true);
  } finally {
    await con.cerrar().catch(() => {});
    await mudo.cerrar();
  }
  // Ese mismo error en la cola: se reintenta (no se aparta) y al volver la base se guarda
  errorCaida = errTimeout;
  caida = true;
  const apartados = estadoPersistencia().rechazados.length;
  try {
    const db = readDb();
    db.ventas.push({ _id: "v-timeout", codigo: "VTA-0099", total: 1, items: [] } as never);
    writeDb(db);
    assert.equal(await esperarPersistencia(80), false);
    assert.match(estadoPersistencia().ultimoError!, /timeout/i);
    assert.equal(estadoPersistencia().rechazados.length, apartados, "no se aparta");
  } finally {
    caida = false;
    errorCaida = null;
  }
  assert.equal(await esperarPersistencia(5000), true);
  assert.ok(await enBase("ventas", "v-timeout"));
});

test("Los errores de conexión se siguen reintentando (no se apartan)", async () => {
  caida = true;
  const db = readDb();
  db.ventas.push({ _id: "v-reintento", codigo: "VTA-0006", total: 1, items: [] } as never);
  writeDb(db);
  assert.equal(await esperarPersistencia(60), false);
  assert.match(estadoPersistencia().ultimoError!, /ECONNREFUSED/);
  const rechazados = estadoPersistencia().rechazados.length;
  caida = false;
  assert.equal(await esperarPersistencia(5000), true);
  assert.ok(await enBase("ventas", "v-reintento"));
  assert.equal(estadoPersistencia().rechazados.length, rechazados, "no se apartó nada");
});

test("Cada petición espera solo lo que ella encoló; una que no escribe no espera nada", async () => {
  let soltar!: () => void;
  frenar = new Promise<void>((r) => (soltar = r));
  let entro!: () => void;
  const entrando = new Promise<void>((r) => (entro = r));
  alEntrar = entro;

  // Petición A: escribe y su lote queda frenado en la base
  const a = enPeticion("principal", () => {
    const db = readDb();
    db.ventas.push({ _id: "v-a", codigo: "VTA-0007", total: 1, items: [] } as never);
    writeDb(db);
  }).contexto;
  await entrando;
  assert.ok(a.seq! > 0, "anotó lo que encoló");

  // Una lectura en plena espera no encola nada y responde sin esperar
  const lectura = enPeticion("principal", () => readDb().ventas.length).contexto;
  assert.equal(lectura.seq ?? 0, 0);
  const soloLee = conSede(async () => new Response("ok"), { sinSede: true });
  const t0 = Date.now();
  assert.equal((await soloLee()).status, 200);
  assert.ok(Date.now() - t0 < 300, `la lectura esperó ${Date.now() - t0} ms`);

  // Petición B escribe después: A no debe esperar por B
  const b = enPeticion("principal", () => {
    const db = readDb();
    db.ventas.push({ _id: "v-b", codigo: "VTA-0008", total: 1, items: [] } as never);
    writeDb(db);
  }).contexto;
  assert.ok(b.seq! > a.seq!);
  // El lote de B también se frena
  let soltarB!: () => void;
  const frenoB = new Promise<void>((r) => (soltarB = r));
  const esperaA = esperarSecuencia(a.seq!, 5000);
  frenar = frenoB;
  soltar();
  assert.equal(await esperaA, true, "A ya está guardado");
  assert.ok(await enBase("ventas", "v-a"));
  assert.equal(await esperarSecuencia(b.seq!, 50), false, "B todavía no");
  assert.equal(await esperarPersistencia(50), false, "la cola global tampoco");
  frenar = null;
  soltarB();
  assert.equal(await esperarSecuencia(b.seq!, 5000), true);
  assert.ok(await enBase("ventas", "v-b"));
});

test("Si un cambio reemplaza a otro pendiente, quien esperaba al viejo espera al nuevo", async () => {
  let soltar!: () => void;
  frenar = new Promise<void>((r) => (soltar = r));
  let entro!: () => void;
  const entrando = new Promise<void>((r) => (entro = r));
  alEntrar = entro;
  // Un lote cualquiera en vuelo para que lo siguiente quede en cola
  const x = readDb();
  x.ventas.push({ _id: "v-x", codigo: "VTA-0009", total: 1, items: [] } as never);
  writeDb(x);
  await entrando;
  const escribirNota = (nota: string) =>
    enPeticion("principal", () => {
      const db = readDb();
      db.ventas = db.ventas.map((v) => (v._id === "v-x" ? { ...v, notas: nota } : v));
      writeDb(db);
    }).contexto;
  const c1 = escribirNota("uno");
  const c2 = escribirNota("dos");
  const espera1 = esperarSecuencia(c1.seq!, 5000);
  frenar = null;
  soltar();
  assert.equal(await espera1, true);
  assert.equal((await enBase("ventas", "v-x"))?.notas, "dos", "al terminar la espera ya está lo último");
  assert.equal(await esperarSecuencia(c2.seq!, 5000), true);
});

test("Lo diferido se guarda cada tanto, solo si hay algo, y al apagar", async () => {
  const sesion = usuariosService.registrarSesion(usuariosService.obtenerTodos()[0], "Prueba", "principal");
  assert.equal(await esperarPersistencia(5000), true);
  const detener = iniciarGuardadoPeriodico(40);
  try {
    const t0 = estadoPersistencia().transacciones;
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(estadoPersistencia().transacciones, t0, "sin nada diferido no escribe");

    anotarUltimoAcceso(sesion._id, "2030-01-01T00:00:00.000Z");
    assert.equal(estadoPersistencia().diferidos, 1);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(estadoPersistencia().transacciones, t0 + 1, "una sola transacción");
    assert.equal(estadoPersistencia().diferidos, 0);
    assert.equal((await enBase("sesiones", sesion._id))?.ultimoAcceso, "2030-01-01T00:00:00.000Z");
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(estadoPersistencia().transacciones, t0 + 1, "y nada más después");
  } finally {
    detener();
  }

  anotarUltimoAcceso(sesion._id, "2031-01-01T00:00:00.000Z");
  assert.equal(await guardarAntesDeApagar(5000), true);
  assert.equal((await enBase("sesiones", sesion._id))?.ultimoAcceso, "2031-01-01T00:00:00.000Z");
});

test("Al recibir SIGTERM se guarda lo diferido antes de que Next salga", async () => {
  const sesion = usuariosService.registrarSesion(usuariosService.obtenerTodos()[0], "Prueba 2", "principal");
  assert.equal(await esperarPersistencia(5000), true);
  anotarUltimoAcceso(sesion._id, "2032-01-01T00:00:00.000Z");

  const exitReal = process.exit;
  let salioCon: number | undefined;
  let guardadoAlSalir: unknown;
  const salido = new Promise<void>((resolve) => {
    process.exit = ((code?: number) => {
      salioCon = code;
      void enBase("sesiones", sesion._id).then((d) => {
        guardadoAlSalir = d?.ultimoAcceso;
        resolve();
      });
    }) as typeof process.exit;
  });
  // Lo que hace Next: al recibir la señal cierra y llama a process.exit enseguida
  const next = () => process.exit(143);
  // El lote del guardado queda frenado un momento: Next debe esperar
  let soltar!: () => void;
  frenar = new Promise<void>((r) => (soltar = r));
  try {
    instalarCierreOrdenado(5000);
    process.on("SIGTERM", next);
    process.emit("SIGTERM", "SIGTERM");
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(salioCon, undefined, "no salió mientras se guardaba");
    frenar = null;
    soltar();
    await salido;
    assert.equal(salioCon, 143);
    assert.equal(guardadoAlSalir, "2032-01-01T00:00:00.000Z");
  } finally {
    process.off("SIGTERM", next);
    process.exit = exitReal;
    frenar = null;
  }
});

test("Una conexión rota se devuelve al pool con release(err); una consulta fallida no", async () => {
  const liberados: unknown[] = [];
  const pool = (falla: "conexion" | "datos"): PoolTransaccion => ({
    async connect() {
      let rota = false;
      return {
        async query(sql: string) {
          if (sql === "rollback" && rota) throw new Error("Connection terminated");
          if (sql.startsWith("insert")) {
            if (falla === "conexion") {
              rota = true;
              throw Object.assign(new Error("Connection terminated unexpectedly"), { code: undefined });
            }
            throw Object.assign(new Error("invalid input syntax"), { code: "22P02" });
          }
          return { rows: [] };
        },
        release(err?: Error | boolean) {
          liberados.push(err);
        },
      };
    },
  });
  await assert.rejects(transaccionPg(pool("conexion"), (c) => c.consultar("insert 1").then(() => {})));
  assert.ok(liberados[0] instanceof Error, "se descarta el cliente roto");
  await assert.rejects(transaccionPg(pool("datos"), (c) => c.consultar("insert 1").then(() => {})), /invalid input/);
  assert.equal(liberados[1], undefined, "la conexión sana vuelve al pool");
});

// Va al final: crea una segunda sede (desde ahí readDb necesita sede)
test("Un admin ve solo los apartados y errores de su sede; el superadmin, todos", async () => {
  // Un documento de otra sede también rechazado
  guardarCambios([
    { sede: "_global", coleccion: "sedes", id: "norte", datos: { _id: "norte", nombre: "Norte", activa: true } },
    { sede: "norte", coleccion: "productos", id: "p-mal", datos: { _id: "p-mal", nombre: "VENENO" } },
  ]);
  assert.equal(await esperarPersistencia(5000), true);
  const ver = (rol: string, sede = "principal") =>
    enPeticion(sede, () => getCloudBackupStatus(), { rolUsuario: rol }).resultado.almacen!;
  const admin = ver("admin");
  assert.ok(admin.rechazados.every((r) => r.sede === "principal"));
  assert.equal(admin.rechazados.length, 2);
  assert.match(admin.ultimoError!, /^2 documentos no se pudieron guardar/);
  const su = ver("superadmin");
  assert.equal(su.rechazados.length, 3);
  assert.match(su.ultimoError!, /^3 documentos/);
  // Un admin de Norte solo ve el suyo
  const norte = ver("admin", "norte");
  assert.deepEqual(norte.rechazados.map((r) => r.id), ["p-mal"]);
  assert.match(norte.ultimoError!, /^1 documento no se pudo guardar/);
  // Limpieza: se corrigen los tres
  guardarCambios([{ sede: "norte", coleccion: "productos", id: "p-mal", datos: { _id: "p-mal", nombre: "Arepa" } }]);
  enSede("principal", () => {
    const db = readDb();
    db.ventas = db.ventas.map((v) => (v.cliente === "VENENO" ? { ...v, cliente: "ok" } : v));
    writeDb(db);
  });
  assert.equal(await esperarPersistencia(5000), true);
  assert.equal(estadoPersistencia().rechazados.length, 0);
});
