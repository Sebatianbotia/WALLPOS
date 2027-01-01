import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallpos-latidos-"));
process.env.WALLPOS_DB_DIR = path.join(dir, "disco");
process.env.DATABASE_URL = `pglite:${path.join(dir, "pg")}`;

import { cerrarAlmacen, esperarPersistencia, estadoPersistencia, leerDocumento, SEDE_GLOBAL } from "../lib/almacen";
import { getDbHash, getSyncState, leerDbCompartida, prepararAlmacen } from "../lib/localdb";
import { usuariosService as u } from "../services/usuarios.service";
import { productosService } from "../services/productos.service";
import { mesasService } from "../services/mesas.service";
import { ordenesService } from "../services/ordenes.service";
import { printQueue } from "../lib/printQueue";
import { getActiveCajaSession, setActiveCajaSession } from "../lib/cajaSesion";
import { SesionUsuario } from "../types";

test.after(async () => {
  await cerrarAlmacen();
  fs.rmSync(dir, { recursive: true, force: true });
});

const transacciones = () => estadoPersistencia().transacciones;
const crear = (username: string, rol: "cajero" | "mesero") =>
  u.crear({ nombre: username, username, password: "pass1234", rol });

async function reiniciar() {
  assert.equal(await cerrarAlmacen(), true);
  await prepararAlmacen();
}

let admin: SesionUsuario;
let caja: SesionUsuario;

test("Con el sistema abierto y sin uso no se escribe nada en la base", async () => {
  await prepararAlmacen();
  u.asegurarAdminInicial();
  const adminUser = u.obtenerTodos()[0];
  crear("caja1", "cajero");
  admin = u.registrarSesion(adminUser);
  caja = u.registrarSesion(u.autenticar("caja1", "pass1234")!);
  await esperarPersistencia();

  const inicio = transacciones();
  const hash = getDbHash();
  const realNow = Date.now;
  let ahora = realNow();
  Date.now = () => ahora;
  try {
    // Dos horas con pantallas abiertas: cada 4 s consultan cambios, la caja late y la
    // impresora pregunta por trabajos; cada minuto se anota el último acceso
    for (let i = 0; i < 120; i++) {
      ahora += 61_000;
      for (let j = 0; j < 3; j++) {
        assert.equal(u.validarYTocarSesion(admin._id, "admin"), true);
        assert.equal(u.validarYTocarSesion(caja._id, "cajero"), true);
        setActiveCajaSession({ clientId: "pestana-caja", userId: "c", userName: "caja1", lastSeen: ahora });
        assert.equal(getActiveCajaSession()?.clientId, "pestana-caja");
        assert.equal(getDbHash(), hash, "el último acceso no avisa cambios a las pantallas");
        getSyncState();
        assert.equal(printQueue.reclamar("caja-1", ahora).trabajo, null);
        printQueue.listar();
        mesasService.obtenerMapa();
        ordenesService.obtenerActivas();
        productosService.obtenerTodos();
        u.obtenerSesionCajero();
      }
    }
  } finally {
    Date.now = realNow;
  }
  await esperarPersistencia();
  assert.equal(transacciones(), inicio, "cero escrituras");
  assert.ok(estadoPersistencia().diferidos >= 2, "el último acceso queda en memoria");
  const acceso = leerDbCompartida().sesiones!.find((s) => s._id === admin._id)!.ultimoAcceso;
  assert.notEqual(acceso, admin.ultimoAcceso, "las lecturas ya ven el último acceso");
});

test("El último acceso viaja con el siguiente cambio real y sobrevive al reinicio", async () => {
  const acceso = leerDbCompartida().sesiones!.find((s) => s._id === admin._id)!.ultimoAcceso;
  const inicio = transacciones();
  productosService.crear("Pizza", 10);
  await esperarPersistencia();
  assert.equal(transacciones(), inicio + 1, "una sola transacción");
  assert.equal(estadoPersistencia().diferidos, 0);

  await reiniciar();
  const sesion = leerDocumento<SesionUsuario>(SEDE_GLOBAL, "sesiones", admin._id)!;
  assert.equal(sesion.ultimoAcceso, acceso);
});

test("Sigue habiendo una sola sesión de Caja, también tras reiniciar", async () => {
  crear("caja2", "cajero");
  const nueva = u.registrarSesion(u.autenticar("caja2", "pass1234")!);
  assert.equal(u.validarYTocarSesion(caja._id, "cajero"), false);
  assert.equal(u.validarYTocarSesion(nueva._id, "cajero"), true);
  await reiniciar();
  assert.equal(u.obtenerSesionCajero()?._id, nueva._id);
  assert.equal(u.validarYTocarSesion(caja._id, "cajero"), false);
  assert.equal(u.validarYTocarSesion(admin._id, "admin"), true);
});

test("La cola de impresión entrega cada trabajo a un solo equipo y lo recuerda tras reiniciar", async () => {
  const venta = { _id: "v1", codigo: "VTA-0001", cliente: "Ana", items: [], total: 1 };
  const trabajos = Array.from({ length: 6 }, () =>
    printQueue.encolar({ tipo: "comanda_venta", payload: { venta } })
  );
  // Seis equipos preguntando a la vez, intercalados
  const reclamados: string[] = [];
  await Promise.all(
    Array.from({ length: 6 }, async (_, i) => {
      for (let k = 0; k < 4; k++) {
        await new Promise((r) => setImmediate(r));
        const t = printQueue.reclamar(`equipo-${i}`).trabajo;
        if (t) reclamados.push(t.id);
      }
    })
  );
  assert.equal(reclamados.length, 6);
  assert.equal(new Set(reclamados).size, 6, "ningún trabajo repetido");
  assert.deepEqual([...reclamados].sort(), trabajos.map((t) => t.id).sort());

  await reiniciar();
  assert.equal(printQueue.reclamar("equipo-nuevo").trabajo, null, "tras reiniciar no se reimprime");
  assert.equal(printQueue.listar("imprimiendo").length, 6);
});
