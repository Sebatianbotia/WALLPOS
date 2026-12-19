import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { S3Client } from "@aws-sdk/client-s3";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-nube-"));
process.env.WALLPOS_DB_DIR = dir;
process.env.ACCOUNT_ID = "cuentadeprueba";
process.env.ACCESS_KEY = process.env.SECRET_ACCESS_KEY = "x";
process.env.BUCKET_NAME = "bucket-de-prueba";

import { getCloudBackupStatus, syncBackupToR2, syncObsequiosToR2 } from "../lib/r2";
import { guardarObsequios, leerObsequios } from "../lib/obsequiosStore";
import { readDb, writeDb } from "../lib/localdb";
import { ventasService } from "../services/ventas.service";
import { usuariosService } from "../services/usuarios.service";

// Nube simulada: ninguna petición sale a la red
let remoto: { body: string; meta: Record<string, string> } | null = null;
let caida = false;
const otros = new Map<string, string>();
let alSubir: (() => void) | null = null;
(S3Client.prototype as any).send = async (cmd: any) => {
  if (caida) throw Object.assign(new Error("network"), { code: "ETIMEDOUT" });
  const { Key, Body, Metadata } = cmd.input;
  const esPrincipal = Key === "backups/database-latest.json";
  switch (cmd.constructor.name) {
    case "PutObjectCommand":
      if (esPrincipal) remoto = { body: Body, meta: Metadata };
      else otros.set(Key, Body);
      alSubir?.();
      return {};
    case "HeadObjectCommand":
      if (!remoto) throw { $metadata: { httpStatusCode: 404 } };
      return { Metadata: remoto.meta };
    case "GetObjectCommand":
      if (!esPrincipal) {
        if (!otros.has(Key)) throw Object.assign(new Error(), { name: "NoSuchKey" });
        return { Body: { transformToString: async () => otros.get(Key) } };
      }
      return { Body: { transformToString: async () => remoto!.body } };
    case "DeleteObjectsCommand":
      for (const o of cmd.input.Delete.Objects) otros.delete(o.Key);
      return {};
    default:
      return {
        Contents: [...otros.keys()]
          .filter((k) => k.startsWith(cmd.input.Prefix))
          .map((k) => ({ Key: k, LastModified: new Date(k.match(/\d{4}-\d{2}-\d{2}/)![0]) })),
      };
  }
};
const borrarDisco = () => {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
};
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("Tras perder el disco con la nube caída, no se pisa el respaldo y se recuperan los datos", async () => {
  usuariosService.asegurarAdminInicial();
  const db = readDb();
  db.ventas.push({ _id: "v1", codigo: "VTA-0001", total: 100, items: [] } as any);
  db.mesas[0].nombre = "Mesa VIP";
  db.configuracionComanda!.tituloComanda = "MI COCINA";
  writeDb(db);
  assert.equal((await syncBackupToR2()).synced, true);
  assert.ok(remoto!.body.includes("VTA-0001"));

  borrarDisco();
  caida = true;
  usuariosService.asegurarAdminInicial(); // alguien intenta entrar con el sistema vacío
  assert.equal((await syncBackupToR2()).synced, false);
  caida = false;

  assert.equal((await syncBackupToR2({ force: true })).synced, true);
  for (const datos of [readDb(), JSON.parse(remoto!.body)]) {
    assert.equal(datos.ventas.length, 1);
    assert.equal(datos.mesas[0].nombre, "Mesa VIP");
    assert.equal(datos.configuracionComanda.tituloComanda, "MI COCINA");
  }

  // Ya sincronizado, los cambios siguientes se suben normalmente
  const otra = readDb();
  otra.ventas.push({ _id: "v2", codigo: "VTA-0002", total: 50, items: [] } as any);
  writeDb(otra);
  assert.equal((await syncBackupToR2()).synced, true);
  assert.equal(JSON.parse(remoto!.body).ventas.length, 2);
});

const OBS = "backups/obsequios-latest.json";
const registrar = (id: string) => {
  const db = leerObsequios();
  const codigo = `OBS-${String(++db.ultimoConsecutivo).padStart(4, "0")}`;
  db.registros.push({ _id: id, codigo } as any);
  guardarObsequios(db);
};
const enNube = () => JSON.parse(otros.get(OBS)!).registros.map((r: any) => `${r._id}:${r.codigo}`);

test("Los obsequios sobreviven a un reinicio con la nube caída, sin códigos repetidos", async () => {
  borrarDisco();
  assert.equal(await syncObsequiosToR2(), true, "sin datos en ningún lado no es un error");
  registrar("a");
  registrar("b");
  assert.equal(await syncObsequiosToR2(), true);

  borrarDisco();
  caida = true;
  registrar("c"); // con el sistema vacío vuelve a empezar en OBS-0001
  assert.equal(await syncObsequiosToR2(), false);
  assert.equal(getCloudBackupStatus().pendingSync, true);
  assert.match(getCloudBackupStatus().lastError!, /Obsequios/);
  caida = false;

  assert.equal(await syncObsequiosToR2(), true);
  assert.deepEqual(enNube(), ["a:OBS-0001", "b:OBS-0002", "c:OBS-0003"]);
  assert.equal(leerObsequios().ultimoConsecutivo, 3);
  assert.equal(await syncObsequiosToR2(), true);
  assert.equal(enNube().length, 3);
});

test("Un obsequio registrado durante la subida también se respalda, y lo eliminado no vuelve", async () => {
  registrar("d");
  alSubir = () => {
    alSubir = null;
    registrar("e");
  };
  assert.equal(await syncObsequiosToR2(), true);
  assert.equal(enNube().length, 5);

  const db = leerObsequios();
  db.registros = db.registros.filter((r) => r._id !== "a");
  guardarObsequios(db);
  await syncObsequiosToR2();
  assert.equal(enNube().length, 4);
});

test("Un respaldo remoto ilegible no se sobrescribe", async () => {
  borrarDisco();
  const bueno = otros.get(OBS)!;
  otros.set(OBS, "{dañado");
  registrar("z");
  assert.equal(await syncObsequiosToR2(), false);
  assert.equal(otros.get(OBS), "{dañado");
  otros.set(OBS, bueno);
});

test("Se conservan 30 copias diarias de obsequios", async () => {
  for (let i = 1; i <= 40; i++) {
    const dia = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    otros.set(`backups/obsequios-historial/obsequios-${dia}.json`, "{}");
  }
  registrar("f");
  assert.equal(await syncObsequiosToR2(), true);
  const copias = [...otros.keys()].filter((k) => k.includes("obsequios-historial"));
  assert.equal(copias.length, 30);
  assert.ok(copias.includes(`backups/obsequios-historial/obsequios-${new Date().toISOString().slice(0, 10)}.json`));
  assert.ok(otros.has(OBS));
});

test("Las zonas y mesas eliminadas no reaparecen al reiniciar, y los códigos no se repiten", async () => {
  borrarDisco();
  remoto = null;
  const db = readDb();
  db.zonas = db.zonas!.filter((z) => z._id === "zona-salon");
  db.mesas = db.mesas.filter((m) => m.zonaId === "zona-salon");
  db.gruposAcompanantes = [];
  db.ventas = [{ _id: "v100", codigo: "VTA-0100", total: 1, items: [] } as any];
  writeDb(db);
  await syncBackupToR2();

  borrarDisco();
  await syncBackupToR2();
  const tras = readDb();
  assert.deepEqual(tras.zonas!.map((z) => z._id), ["zona-salon"]);
  assert.equal(tras.mesas.length, 6);
  assert.equal(tras.gruposAcompanantes.length, 0);

  const items = [{ idProducto: "x", nombre: "Pizza", precioUnitario: 1, cantidad: 1 }];
  assert.equal(ventasService.crear({ items }).codigo, "VTA-0101");
});
