import test from "node:test";
import assert from "node:assert/strict";
import { enviarARawBt, pareceAndroid } from "../lib/rawbt";

const g = globalThis as any;
const original = g.WebSocket;
test.after(() => {
  g.WebSocket = original;
});

type Guion = (s: any) => void;
const enviados: Uint8Array[] = [];
function simular(alAbrir: Guion, alCerrar: Guion = (s) => s.onclose({ wasClean: true, code: 1000 })) {
  enviados.length = 0;
  g.WebSocket = class {
    bufferedAmount = 0;
    constructor(public url: string) {
      setTimeout(() => alAbrir(this), 1);
    }
    send(b: Uint8Array) {
      enviados.push(b);
    }
    close() {
      setTimeout(() => alCerrar(this), 1);
    }
  };
}
const bytes = new Uint8Array([0x1b, 0x40, 0xff]);

test("Entrega los bytes intactos y confirma con el cierre limpio", async () => {
  simular((s) => s.onopen());
  assert.deepEqual(await enviarARawBt(bytes), { ok: true });
  assert.deepEqual([...enviados[0]], [0x1b, 0x40, 0xff]);
});

test("Comprobar la conexión no imprime nada", async () => {
  simular((s) => s.onopen());
  assert.equal((await enviarARawBt(null)).ok, true);
  assert.equal(enviados.length, 0);
});

test("Sin servidor es un fallo seguro de reintentar", async () => {
  simular((s) => s.onclose({ wasClean: false, code: 1006 }));
  const rechazado = await enviarARawBt(bytes);
  assert.equal(rechazado.ok, false);
  assert.equal(rechazado.incierto, undefined);

  simular(() => {});
  const mudo = await enviarARawBt(bytes, { conexionMs: 10 });
  assert.equal(mudo.ok, false);
  assert.equal(mudo.incierto, undefined);
});

test("Un corte después de enviar es incierto: no se reimprime solo", async () => {
  simular((s) => s.onopen(), (s) => s.onclose({ wasClean: false, code: 1006 }));
  assert.equal((await enviarARawBt(bytes)).incierto, true);

  simular((s) => s.onopen(), () => {});
  assert.equal((await enviarARawBt(bytes, { envioMs: 60 })).incierto, true);
});

test("Reconoce la tablet aunque Chrome pida el sitio de escritorio", (t) => {
  const nav = Object.getOwnPropertyDescriptor(globalThis, "navigator")!;
  t.after(() => Object.defineProperty(globalThis, "navigator", nav));
  const con = (userAgent: string, maxTouchPoints: number) => {
    Object.defineProperty(globalThis, "navigator", {
      value: { userAgent, maxTouchPoints },
      configurable: true,
    });
    return pareceAndroid();
  };
  assert.equal(con("Mozilla/5.0 (Linux; Android 14; Xiaomi Pad 6) Chrome/140", 10), true);
  assert.equal(con("Mozilla/5.0 (X11; Linux x86_64) Chrome/140", 10), true);
  assert.equal(con("Mozilla/5.0 (X11; Linux x86_64) Chrome/140", 0), false);
  assert.equal(con("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140", 10), false);
});
