import test from "node:test";
import assert from "node:assert/strict";
import { imprimirEscPosSerial, seleccionarImpresoraSerial } from "../lib/escposSerial";
import { pareceAndroid } from "../lib/bluetoothDirecto";

const bytes = new Uint8Array([27, 64, 72, 105]);

function impresora(fallos: { abrir?: number; escribir?: boolean; trabada?: boolean } = {}) {
  const estado = { papel: [] as number[], aperturas: 0, vaciado: false, cerradaAntes: false, olvidada: false };
  const puerto = {
    readable: null,
    writable: null as WritableStream<Uint8Array> | null,
    async open() {
      estado.aperturas++;
      if (estado.aperturas <= (fallos.abrir || 0)) throw new Error("dormida");
      puerto.writable = new WritableStream<Uint8Array>({
        async write(b) {
          if (fallos.trabada) await new Promise(() => {});
          if (fallos.escribir) throw new Error("se apagó");
          estado.papel.push(...b);
        },
        async close() {
          await new Promise((r) => setTimeout(r, 20));
          estado.vaciado = true;
        },
      });
    },
    async close() {
      if (!estado.vaciado) estado.cerradaAntes = true;
      puerto.writable = null;
    },
    async forget() {
      estado.olvidada = true;
    },
  };
  return { puerto, estado };
}

function conNavegador(valor: object) {
  Object.defineProperty(globalThis, "navigator", { value: valor, configurable: true });
}
const conectar = (puertos: object[], elegida = puertos[0]) =>
  conNavegador({ serial: { getPorts: async () => puertos, requestPort: async () => elegida } });

test("Imprime por Bluetooth y espera a que todo salga antes de desconectar", async () => {
  const { puerto, estado } = impresora();
  conectar([puerto]);
  assert.equal((await imprimirEscPosSerial(bytes, 9600, { bluetooth: true })).ok, true);
  assert.deepEqual(estado.papel, [...bytes]);
  assert.equal(estado.cerradaAntes, false);
  // Vuelve a servir para la siguiente comanda
  assert.equal((await imprimirEscPosSerial(bytes, 9600, { bluetooth: true })).ok, true);
  assert.equal(estado.papel.length, 8);
});

test("Si la impresora estaba dormida insiste una vez; apagada, avisa sin dar por impreso", async () => {
  const dormida = impresora({ abrir: 1 });
  conectar([dormida.puerto]);
  assert.equal((await imprimirEscPosSerial(bytes, 9600, { bluetooth: true })).ok, true);
  assert.equal(dormida.estado.papel.length, bytes.length);

  const apagada = impresora({ abrir: 99 });
  conectar([apagada.puerto]);
  const res = await imprimirEscPosSerial(bytes, 9600, { bluetooth: true });
  assert.equal(res.ok, false);
  assert.ok(!res.incierto);
  assert.equal(apagada.estado.aperturas, 2);
});

test("Si se corta a mitad del envío queda incierto, para no duplicar la comanda", async () => {
  const { puerto, estado } = impresora({ escribir: true });
  conectar([puerto]);
  const res = await imprimirEscPosSerial(bytes, 9600, { bluetooth: true });
  assert.equal(res.ok, false);
  assert.equal(res.incierto, true);
  assert.equal(estado.aperturas, 1);
});

test("Al cambiar de impresora se olvida la anterior", async () => {
  const vieja = impresora();
  const nueva = impresora();
  conectar([vieja.puerto, nueva.puerto], nueva.puerto);
  assert.equal(await seleccionarImpresoraSerial(), true);
  assert.equal(vieja.estado.olvidada, true);
  assert.equal(nueva.estado.olvidada, false);
  conectar([]);
  assert.equal((await imprimirEscPosSerial(bytes)).needsPairing, true);
});

test("Reconoce la tablet aunque Chrome pida el sitio de escritorio", () => {
  conNavegador({ userAgent: "Mozilla/5.0 (Linux; Android 14)", maxTouchPoints: 5 });
  assert.equal(pareceAndroid(), true);
  conNavegador({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)", maxTouchPoints: 5 });
  assert.equal(pareceAndroid(), true);
  conNavegador({ userAgent: "Mozilla/5.0 (Windows NT 10.0)", maxTouchPoints: 0 });
  assert.equal(pareceAndroid(), false);
});
