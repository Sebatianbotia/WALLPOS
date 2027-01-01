import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { S3Client } from "@aws-sdk/client-s3";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-almacen-r2-"));
process.env.WALLPOS_DB_DIR = dir;
process.env.DATABASE_URL = "pglite:memory";
// Valores de prueba: ninguna petición sale a la red (S3Client.send está simulado)
process.env.ACCOUNT_ID = "cuentadeprueba";
process.env.ACCESS_KEY = process.env.SECRET_ACCESS_KEY = "x";
process.env.BUCKET_NAME = "bucket-de-prueba";

import {
  getCloudBackupStatus,
  listCloudBackups,
  reconcileWithR2,
  restoreBackupFromR2,
  syncBackupToR2,
  syncObsequiosToR2,
} from "../lib/r2";
import { cerrarAlmacen, enSede, esperarPersistencia } from "../lib/almacen";
import { prepararAlmacen, readDb, sembrarSedeNueva, writeDb } from "../lib/localdb";
import { guardarObsequios, leerObsequios } from "../lib/obsequiosStore";

const nube = new Map<string, { body: Buffer | string; meta?: Record<string, string> }>();
const llamadas: string[] = [];
interface Comando {
  constructor: { name: string };
  input: { Key?: string; Body?: Buffer | string; Metadata?: Record<string, string>; Prefix?: string; Delete?: { Objects: { Key: string }[] } };
}
(S3Client.prototype as unknown as { send: (c: Comando) => Promise<unknown> }).send = async (cmd: Comando) => {
  const { Key, Body, Metadata, Prefix } = cmd.input;
  llamadas.push(`${cmd.constructor.name}:${Key ?? Prefix}`);
  switch (cmd.constructor.name) {
    case "PutObjectCommand":
      nube.set(Key!, { body: Body!, meta: Metadata });
      return {};
    case "HeadObjectCommand":
      if (!nube.has(Key!)) throw { $metadata: { httpStatusCode: 404 } };
      return { Metadata: nube.get(Key!)!.meta };
    case "GetObjectCommand": {
      const o = nube.get(Key!);
      if (!o) throw Object.assign(new Error(), { name: "NoSuchKey" });
      return { Body: { transformToByteArray: async () => new Uint8Array(Buffer.from(o.body)) } };
    }
    case "DeleteObjectsCommand":
      for (const o of cmd.input.Delete!.Objects) nube.delete(o.Key);
      return {};
    default:
      return {
        Contents: [...nube.keys()]
          .filter((k) => k.startsWith(Prefix!))
          .map((k) => ({ Key: k, LastModified: new Date(), Size: 1 })),
      };
  }
};

const hoy = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const CLAVE = () => `backups/sedes/principal/database-${hoy()}.json`;
const leerNube = (k: string) => JSON.parse(zlib.gunzipSync(nube.get(k)!.body as Buffer).toString("utf-8"));
const subidas = () => llamadas.filter((l) => l.startsWith("PutObjectCommand"));

test.after(async () => {
  await cerrarAlmacen();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("Con PostgreSQL no se sube la base completa: solo la copia del día comprimida por sede", async () => {
  await prepararAlmacen();
  const db = readDb();
  db.ventas.push({ _id: "v1", codigo: "VTA-0001", total: 100, items: [] } as never);
  writeDb(db);
  guardarObsequios({ productosObsequio: [], registros: [{ _id: "o1", codigo: "OBS-0001" } as never], ultimoConsecutivo: 1 });

  assert.equal(await syncObsequiosToR2(), true);
  const r = await reconcileWithR2();
  assert.equal(r.synced, true);
  assert.equal(llamadas.length, 0, "ni obsequios ni combinar tocan la nube");

  assert.equal((await syncBackupToR2()).synced, true);
  assert.deepEqual(subidas(), [`PutObjectCommand:${CLAVE()}`]);
  const copia = nube.get(CLAVE())!;
  assert.ok(Buffer.isBuffer(copia.body) && copia.body[0] === 0x1f, "va en gzip");
  const datos = leerNube(CLAVE());
  assert.equal(datos.ventas[0].codigo, "VTA-0001");
  assert.equal(datos.obsequios.registros[0].codigo, "OBS-0001");
  assert.equal(datos.sede._id, "principal");
  assert.equal(nube.has("backups/database-latest.json"), false);
  assert.equal(getCloudBackupStatus().almacen?.motor, "pglite");
});

test("La copia se repite como mucho cada 6 horas y solo si algo cambió", async () => {
  llamadas.length = 0;
  assert.equal((await syncBackupToR2()).skipped, true, "sin cambios");
  const db = readDb();
  db.ventas.push({ _id: "v2", codigo: "VTA-0002", total: 5, items: [] } as never);
  writeDb(db);
  assert.equal((await syncBackupToR2()).skipped, true, "cambió, pero no han pasado 6 h");
  assert.equal(llamadas.length, 0);

  const realNow = Date.now;
  Date.now = () => realNow() + 6 * 60 * 60_000 + 1000;
  try {
    assert.equal((await syncBackupToR2()).synced, true);
  } finally {
    Date.now = realNow;
  }
  assert.equal(leerNube(CLAVE()).ventas.length, 2);
  // Forzar desde el panel sube aunque no hayan pasado 6 h
  assert.equal((await syncBackupToR2({ force: true })).synced, true);
});

test("Tras reiniciar no vuelve a subir una copia idéntica", async () => {
  // Al reiniciar se pierde la memoria de la última copia subida
  globalThis.__wallposCopiasSede!.clear();
  llamadas.length = 0;
  const r = await syncBackupToR2();
  assert.equal(r.synced, true);
  assert.deepEqual(llamadas, [`HeadObjectCommand:${CLAVE()}`], "solo consulta, no sube");
});

test("Se restaura desde R2 a la sede activa, con sus obsequios; nunca la copia de otra sede", async () => {
  const db = readDb();
  db.ventas = [];
  writeDb(db);
  guardarObsequios({ productosObsequio: [], registros: [], ultimoConsecutivo: 0 });

  const r = await restoreBackupFromR2(CLAVE());
  assert.equal(r.resumen.ventas, 2);
  assert.equal(readDb().ventas.length, 2);
  assert.equal(leerObsequios().registros[0].codigo, "OBS-0001");

  // Respaldo de antes de PostgreSQL (archivo completo): solo el superadmin, y solo hacia la
  // sede principal (es la base entera de antes)
  nube.set("backups/database-latest.json", {
    body: zlib.gzipSync(JSON.stringify({ ...readDb(), ventas: [{ _id: "vieja", codigo: "VTA-0900", total: 1, items: [] }] })),
  });
  await assert.rejects(restoreBackupFromR2("backups/database-latest.json"), /inválido/, "un admin no lo restaura");
  assert.ok(!(await listCloudBackups()).some((b) => b.key === "backups/database-latest.json"), "ni lo ve");
  assert.ok((await listCloudBackups({ esSuperadmin: true })).some((b) => b.key === "backups/database-latest.json"));
  await restoreBackupFromR2("backups/database-latest.json", { esSuperadmin: true });
  assert.deepEqual(readDb().ventas.map((v) => v._id), ["vieja"]);
  assert.equal(leerObsequios().registros.length, 1, "un respaldo sin obsequios no los borra");

  sembrarSedeNueva({ _id: "norte", nombre: "Norte", activa: true, creadaAt: "" });
  await assert.rejects(
    enSede("norte", () => restoreBackupFromR2("backups/database-latest.json", { esSuperadmin: true })),
    /inválido/,
    "el respaldo viejo nunca va a otra sede que no sea la principal"
  );
  assert.ok(
    !(await enSede("norte", () => listCloudBackups({ esSuperadmin: true }))).some((b) => b.key === "backups/database-latest.json")
  );
  nube.set("backups/sedes/norte/database-2026-01-01.json", nube.get(CLAVE())!);
  await assert.rejects(
    enSede("principal", () => restoreBackupFromR2("backups/sedes/norte/database-2026-01-01.json")),
    /inválido/
  );
  await assert.rejects(enSede("principal", () => restoreBackupFromR2("../otra/cosa.json")), /inválido/);
  await assert.rejects(restoreBackupFromR2(CLAVE()), /varias sedes/, "sin sede elegida no restaura nada");
  await esperarPersistencia();
});
