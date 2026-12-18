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

import { syncBackupToR2 } from "../lib/r2";
import { readDb, writeDb } from "../lib/localdb";
import { usuariosService } from "../services/usuarios.service";

// Nube simulada: ninguna petición sale a la red
let remoto: { body: string; meta: Record<string, string> } | null = null;
let caida = false;
(S3Client.prototype as any).send = async (cmd: any) => {
  if (caida) throw Object.assign(new Error("network"), { code: "ETIMEDOUT" });
  const { Key, Body, Metadata } = cmd.input;
  const esPrincipal = Key === "backups/database-latest.json";
  switch (cmd.constructor.name) {
    case "PutObjectCommand":
      if (esPrincipal) remoto = { body: Body, meta: Metadata };
      return {};
    case "HeadObjectCommand":
      if (!remoto) throw { $metadata: { httpStatusCode: 404 } };
      return { Metadata: remoto.meta };
    case "GetObjectCommand":
      return { Body: { transformToString: async () => remoto!.body } };
    default:
      return { Contents: [] };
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
