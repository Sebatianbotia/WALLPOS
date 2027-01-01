import crypto from "crypto";
import { leerConfigMotor, type ConfigMotor, type TipoMotor } from "@/lib/almacen/config";
import { conectar, type Conexion } from "@/lib/almacen/conexion";
import { aplicarMigraciones } from "@/lib/almacen/migraciones";
import { anotarSecuencia } from "@/lib/almacen/contexto";
import { cortarTexto } from "@/lib/texto";

/**
 * Núcleo del almacén sobre PostgreSQL: todos los documentos viven en memoria (las lecturas
 * no consultan la base, así Neon puede apagarse) y cada cambio se guarda enseguida en una
 * cola ordenada con reintentos.
 */

export const SEDE_GLOBAL = "_global";

interface Doc {
  id: string;
  json: string;
  pos: number;
}

interface Coleccion {
  lista: Doc[];
  porId: Map<string, Doc>;
}

interface Op {
  sede: string;
  col: string;
  id: string;
  /** null = borrar */
  json: string | null;
  pos: number;
  /**
   * Orden de llegada. Si un cambio nuevo reemplaza a otro del mismo documento conserva el
   * número menor: quien esperaba al viejo sigue esperando hasta que se guarde el nuevo.
   */
  seq?: number;
}

/** Documento que la base rechazó por su contenido: se aparta para que el resto siga. */
export interface DocumentoRechazado {
  sede: string;
  coleccion: string;
  id: string;
  mensaje: string;
  at: string;
}

interface Espera {
  /** Se cumple cuando ningún cambio con seq <= hasta queda sin guardar. */
  hasta: number;
  fn: () => void;
}

interface EstadoCola {
  pendiente: Map<string, Op>;
  enVuelo: Map<string, Op> | null;
  procesando: Promise<void> | null;
  ultimoError: string | null;
  ultimoErrorAt: string | null;
  /** Sedes con documentos en el lote que falló la última vez (para mostrar el error por sede). */
  ultimoErrorSedes: string[];
  ultimoGuardadoAt: string | null;
  fallosSeguidos: number;
  transacciones: number;
  documentosEscritos: number;
  /** Último número de orden entregado. */
  seq: number;
  esperando: Set<Espera>;
  rechazados: DocumentoRechazado[];
}

interface Estado {
  config: ConfigMotor | null;
  conexion: Conexion | null;
  cargado: boolean;
  cargando: Promise<ResultadoCarga> | null;
  datos: Map<string, Map<string, Coleccion>>;
  versionDatos: Map<string, number>;
  /** Como versionDatos, por colección (ej. usuarios sin contar las sesiones). */
  versionColecciones: Map<string, number>;
  versionLectura: Map<string, number>;
  /** Cambia en cada arranque: el hash nunca se repite entre reinicios. */
  arranque: string;
  /** Documentos con cambios que no justifican escribir (ej. último acceso de una sesión). */
  diferidos: Map<string, { sede: string; col: string; id: string }>;
  esperaBaseMs: number;
  /** Sube al cerrar: una cola de una conexión vieja deja de reintentar. */
  generacion: number;
  cola: EstadoCola;
}

declare global {
  var __wallposAlmacen: Estado | undefined;
}

function estadoNuevo(): Estado {
  return {
    config: null,
    conexion: null,
    cargado: false,
    cargando: null,
    datos: new Map(),
    versionDatos: new Map(),
    versionColecciones: new Map(),
    versionLectura: new Map(),
    arranque: crypto.randomBytes(6).toString("hex"),
    diferidos: new Map(),
    esperaBaseMs: 500,
    generacion: 0,
    cola: {
      pendiente: new Map(),
      enVuelo: null,
      procesando: null,
      ultimoError: null,
      ultimoErrorAt: null,
      ultimoErrorSedes: [],
      ultimoGuardadoAt: null,
      fallosSeguidos: 0,
      transacciones: 0,
      documentosEscritos: 0,
      seq: 0,
      esperando: new Set(),
      rechazados: [],
    },
  };
}

// En globalThis: Next carga este módulo una vez por ruta y en el arranque; todas deben ver lo mismo
const E = (): Estado => (globalThis.__wallposAlmacen ??= estadoNuevo());

/** Campos que cambian solos con el sistema abierto: no provocan una escritura por sí mismos. */
const CAMPOS_DIFERIDOS: Record<string, string[]> = {
  sesiones: ["ultimoAcceso"],
};

export class AlmacenNoListoError extends Error {
  code = "ALMACEN_NO_LISTO";
  constructor() {
    super("La base de datos todavía no está disponible. Intenta de nuevo en unos segundos.");
    this.name = "AlmacenNoListoError";
  }
}

export function motorActual(): TipoMotor {
  const e = E();
  return (e.config ?? leerConfigMotor()).tipo;
}

export function almacenListo(): boolean {
  return E().cargado;
}

function exigirCargado(): Estado {
  const e = E();
  if (!e.cargado) throw new AlmacenNoListoError();
  return e;
}

const clave = (sede: string, col: string, id: string) => `${sede}\u0001${col}\u0001${id}`;

function obtenerColeccion(e: Estado, sede: string, col: string, crear: true): Coleccion;
function obtenerColeccion(e: Estado, sede: string, col: string, crear?: false): Coleccion | undefined;
function obtenerColeccion(e: Estado, sede: string, col: string, crear = false) {
  let s = e.datos.get(sede);
  if (!s) {
    if (!crear) return undefined;
    s = new Map();
    e.datos.set(sede, s);
  }
  let c = s.get(col);
  if (!c && crear) {
    c = { lista: [], porId: new Map() };
    s.set(col, c);
  }
  return c;
}

const NULO_ESCAPADO = /(?<!\\)((?:\\\\)*)\\u0000/g;
const MITAD_ESCAPADA = /(?<!\\)((?:\\\\)*)\\u[dD][89a-fA-F][0-9a-fA-F]{2}/g;

/**
 * PostgreSQL rechaza en jsonb el \u0000 y las mitades sueltas de un emoji (un surrogate sin
 * su pareja, ej. un texto cortado justo en un emoji): un solo documento así frenaría toda la
 * cola. JSON.stringify solo escribe como \udXXX las mitades sueltas (los pares completos
 * salen tal cual), así que cada una se cambia por "�" (U+FFFD). Los \\ (barra escrita por
 * el usuario) se respetan.
 */
export function limpiarJson(json: string): string {
  let r = json;
  if (r.includes("\\u0000")) r = r.replace(NULO_ESCAPADO, "$1");
  if (/\\u[dD][89a-fA-F]/.test(r)) r = r.replace(MITAD_ESCAPADA, "$1\\ufffd");
  return r;
}

// ---------- Lectura ----------

export function leerDocumentos<T = unknown>(sede: string, col: string): T[] {
  const c = obtenerColeccion(exigirCargado(), sede, col);
  return c ? c.lista.map((d) => JSON.parse(d.json) as T) : [];
}

export function leerDocumento<T = unknown>(sede: string, col: string, id: string): T | undefined {
  const d = obtenerColeccion(exigirCargado(), sede, col)?.porId.get(id);
  return d ? (JSON.parse(d.json) as T) : undefined;
}

export function existeDocumento(sede: string, col: string, id: string): boolean {
  return Boolean(obtenerColeccion(exigirCargado(), sede, col)?.porId.has(id));
}

export function cantidadDocumentos(sede: string, col: string): number {
  return obtenerColeccion(exigirCargado(), sede, col)?.lista.length ?? 0;
}

/** Sedes con algún documento en memoria (sin la global). */
export function sedesConDatos(): string[] {
  return [...exigirCargado().datos.keys()].filter((s) => s !== SEDE_GLOBAL);
}

/** Sube cuando cambian datos reales de la sede: sirve para avisar a las otras pantallas. */
export function versionDatos(sede: string): number {
  return E().versionDatos.get(sede) ?? 0;
}

/** Como versionDatos pero de una sola colección (ej. usuarios, sin las sesiones). */
export function versionColeccion(sede: string, col: string): number {
  return E().versionColecciones.get(clave(sede, col, "")) ?? 0;
}

/** Sube con cualquier cambio en memoria, incluso los diferidos: sirve para cachés de lectura. */
export function versionLectura(sede: string): number {
  return E().versionLectura.get(sede) ?? 0;
}

export function huellaArranque(): string {
  return E().arranque;
}

// ---------- Escritura ----------

export type Cambio =
  | { sede: string; coleccion: string; documentos: { id: string; datos: unknown }[] }
  | { sede: string; coleccion: string; id: string; datos: unknown | null };

/** Posiciones de la subsecuencia creciente más larga: esos documentos no cambian de lugar. */
function conservanLugar(posiciones: (number | null)[]): Set<number> {
  const colas: number[] = []; // índice del último elemento de cada largo
  const previo = new Array<number>(posiciones.length).fill(-1);
  for (let i = 0; i < posiciones.length; i++) {
    const p = posiciones[i];
    if (p === null) continue;
    let lo = 0;
    let hi = colas.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((posiciones[colas[mid]] as number) < p) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) previo[i] = colas[lo - 1];
    colas[lo] = i;
  }
  const res = new Set<number>();
  let k = colas.length ? colas[colas.length - 1] : -1;
  while (k !== -1) {
    res.add(k);
    k = previo[k];
  }
  return res;
}

/** JSON con las claves ordenadas, para comparar sin importar el orden. */
function canonico(json: string): string {
  const ordenar = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(ordenar);
    if (v && typeof v === "object") {
      return Object.fromEntries(
        Object.keys(v as object)
          .sort()
          .map((k) => [k, ordenar((v as Record<string, unknown>)[k])])
      );
    }
    return v;
  };
  try {
    return JSON.stringify(ordenar(JSON.parse(json)));
  } catch {
    return json;
  }
}

function difiereSoloEn(campos: string[] | undefined, a: string, b: string): boolean {
  if (!campos) return false;
  try {
    const x = JSON.parse(a);
    const y = JSON.parse(b);
    for (const c of campos) {
      delete x[c];
      delete y[c];
    }
    return JSON.stringify(x) === JSON.stringify(y);
  } catch {
    return false;
  }
}

interface Marcas {
  reales: Set<string>;
  lectura: Set<string>;
  /** Colecciones con cambios reales (clave sede+colección). */
  colecciones: Set<string>;
}

function reemplazarColeccion(
  e: Estado,
  sede: string,
  col: string,
  documentos: { id: string; datos: unknown }[],
  ops: Op[],
  marcas: Marcas
): void {
  const c = obtenerColeccion(e, sede, col, true);
  const vistos = new Map<string, number>();
  const nuevos = documentos.map((d) => {
    let id = String(d.id);
    // Un id repetido no puede pisar al otro documento: se guarda con sufijo
    const n = vistos.get(id) ?? 0;
    vistos.set(id, n + 1);
    if (n > 0) id = `${id}#${n + 1}`;
    return { id, json: limpiarJson(JSON.stringify(d.datos)) };
  });

  const viejos = nuevos.map((d) => c.porId.get(d.id) ?? null);
  const quedan = conservanLugar(viejos.map((v) => (v ? v.pos : null)));
  const pos = new Array<number>(nuevos.length);
  let renumerar = false;
  for (let i = 0; i < nuevos.length; ) {
    if (quedan.has(i)) {
      pos[i] = viejos[i]!.pos;
      i++;
      continue;
    }
    let j = i;
    while (j < nuevos.length && !quedan.has(j)) j++;
    const a = i > 0 ? pos[i - 1] : null;
    const b = j < nuevos.length ? viejos[j]!.pos : null;
    const m = j - i;
    for (let k = 1; k <= m; k++) {
      const p =
        a === null && b === null
          ? k
          : a === null
            ? (b as number) - (m + 1 - k)
            : b === null
              ? a + k
              : a + ((b - a) * k) / (m + 1);
      const previo = k === 1 ? a : pos[i + k - 2];
      if ((previo !== null && !(p > previo)) || (b !== null && !(p < b))) renumerar = true;
      pos[i + k - 1] = p;
    }
    i = j;
  }
  // Se agotó la precisión entre dos documentos: se renumera toda la colección (muy raro)
  if (renumerar) for (let i = 0; i < pos.length; i++) pos[i] = i + 1;

  const campos = CAMPOS_DIFERIDOS[col];
  const lista: Doc[] = [];
  const porId = new Map<string, Doc>();
  for (let i = 0; i < nuevos.length; i++) {
    const { id, json } = nuevos[i];
    const viejo = viejos[i];
    const doc: Doc = { id, json, pos: pos[i] };
    lista.push(doc);
    porId.set(id, doc);
    if (viejo && viejo.json === json && viejo.pos === doc.pos) continue;
    marcas.lectura.add(sede);
    if (viejo && viejo.pos === doc.pos && difiereSoloEn(campos, viejo.json, json)) {
      e.diferidos.set(clave(sede, col, id), { sede, col, id });
      continue;
    }
    ops.push({ sede, col, id, json, pos: doc.pos });
    marcas.reales.add(sede);
    marcas.colecciones.add(clave(sede, col, ""));
  }
  for (const viejo of c.lista) {
    if (porId.has(viejo.id)) continue;
    ops.push({ sede, col, id: viejo.id, json: null, pos: 0 });
    e.diferidos.delete(clave(sede, col, viejo.id));
    marcas.lectura.add(sede);
    marcas.reales.add(sede);
    marcas.colecciones.add(clave(sede, col, ""));
  }
  c.lista = lista;
  c.porId = porId;
}

function fijarDocumento(
  e: Estado,
  sede: string,
  col: string,
  id: string,
  datos: unknown | null,
  ops: Op[],
  marcas: Marcas
): void {
  const c = obtenerColeccion(e, sede, col, true);
  const viejo = c.porId.get(id);
  if (datos === null || datos === undefined) {
    if (!viejo) return;
    c.lista = c.lista.filter((d) => d.id !== id);
    c.porId.delete(id);
    ops.push({ sede, col, id, json: null, pos: 0 });
  } else {
    const json = limpiarJson(JSON.stringify(datos));
    // Documentos únicos (ej. configuración): el orden de las claves no cuenta como cambio.
    // Tras un reinicio PostgreSQL las devuelve ordenadas y cada guardado lo reescribiría.
    if (viejo && (viejo.json === json || canonico(viejo.json) === canonico(json))) return;
    if (viejo && difiereSoloEn(CAMPOS_DIFERIDOS[col], viejo.json, json)) {
      const doc: Doc = { ...viejo, json };
      c.lista = c.lista.map((d) => (d.id === id ? doc : d));
      c.porId.set(id, doc);
      e.diferidos.set(clave(sede, col, id), { sede, col, id });
      marcas.lectura.add(sede);
      return;
    }
    const doc: Doc = {
      id,
      json,
      pos: viejo?.pos ?? (c.lista.length ? c.lista[c.lista.length - 1].pos + 1 : 1),
    };
    if (viejo) c.lista = c.lista.map((d) => (d.id === id ? doc : d));
    else c.lista = [...c.lista, doc];
    c.porId.set(id, doc);
    ops.push({ sede, col, id, json, pos: doc.pos });
  }
  marcas.lectura.add(sede);
  marcas.reales.add(sede);
  marcas.colecciones.add(clave(sede, col, ""));
}

/**
 * Aplica los cambios en memoria al instante y encola, como una sola transacción, solo los
 * documentos que cambiaron o se borraron. Devuelve cuántos documentos se van a escribir.
 */
export function guardarCambios(cambios: Cambio[]): number {
  const e = exigirCargado();
  const ops: Op[] = [];
  const marcas: Marcas = { reales: new Set(), lectura: new Set(), colecciones: new Set() };
  for (const cambio of cambios) {
    if ("documentos" in cambio) {
      reemplazarColeccion(e, cambio.sede, cambio.coleccion, cambio.documentos, ops, marcas);
    } else {
      fijarDocumento(e, cambio.sede, cambio.coleccion, cambio.id, cambio.datos, ops, marcas);
    }
  }
  for (const s of marcas.lectura) e.versionLectura.set(s, versionLectura(s) + 1);
  for (const s of marcas.reales) e.versionDatos.set(s, versionDatos(s) + 1);
  for (const k of marcas.colecciones) e.versionColecciones.set(k, (e.versionColecciones.get(k) ?? 0) + 1);
  if (ops.length) anotarSecuencia(encolar(e, ops));
  return ops.length;
}

// ---------- Cola de persistencia ----------

/** Devuelve el número de orden más alto que recibió este lote de cambios. */
function encolar(e: Estado, ops: Op[]): number {
  const cola = e.cola;
  const poner = (k: string, op: Op) => {
    const previo = cola.pendiente.get(k);
    op.seq = ++cola.seq;
    if (previo?.seq !== undefined) op.seq = Math.min(op.seq, previo.seq);
    // Se reinserta al final para respetar el orden en que llegaron los cambios
    cola.pendiente.delete(k);
    cola.pendiente.set(k, op);
  };
  // Lo diferido viaja junto al cambio real
  for (const [k, d] of e.diferidos) {
    const doc = obtenerColeccion(e, d.sede, d.col)?.porId.get(d.id);
    if (doc) poner(k, { ...d, json: doc.json, pos: doc.pos });
  }
  e.diferidos.clear();
  for (const op of ops) poner(clave(op.sede, op.col, op.id), op);
  programar(e);
  return cola.seq;
}

/** Fuerza a guardar lo diferido (ej. antes de apagar). Devuelve cuántos documentos encoló. */
export function guardarDiferidos(): number {
  const e = E();
  if (!e.cargado || !e.diferidos.size) return 0;
  const n = e.diferidos.size;
  encolar(e, []);
  return n;
}

function programar(e: Estado): void {
  if (e.cola.procesando || !e.conexion) return;
  const generacion = e.generacion;
  e.cola.procesando = procesar(e, generacion).finally(() => {
    e.cola.procesando = null;
    // Pudo llegar algo justo al terminar
    if (e.generacion === generacion && e.cola.pendiente.size) programar(e);
    else avisarEsperas(e);
  });
}

/** Número de orden más bajo que todavía no llega a la base (Infinity si no queda nada). */
function menorSinGuardar(e: Estado): number {
  let menor = Infinity;
  for (const m of [e.cola.pendiente, e.cola.enVuelo]) {
    if (!m) continue;
    for (const op of m.values()) if (op.seq !== undefined && op.seq < menor) menor = op.seq;
  }
  return menor;
}

function avisarEsperas(e: Estado): void {
  if (!e.cola.esperando.size) return;
  const menor = menorSinGuardar(e);
  for (const espera of e.cola.esperando) {
    if (espera.hasta < menor) {
      e.cola.esperando.delete(espera);
      espera.fn();
    }
  }
}

const LOTE_SQL = 500;

type Transaccion = Parameters<Parameters<Conexion["transaccion"]>[0]>[0];

async function escribirLote(con: Conexion, ops: Op[]): Promise<void> {
  await con.transaccion((tx) => escribirEnTransaccion(tx, ops));
}

async function escribirEnTransaccion(tx: Transaccion, ops: Op[]): Promise<void> {
  const subir = ops.filter((o) => o.json !== null);
  const borrar = ops.filter((o) => o.json === null);
  {
    for (let i = 0; i < subir.length; i += LOTE_SQL) {
      // Se arma el JSON a mano para no volver a convertir cada documento
      const filas = subir
        .slice(i, i + LOTE_SQL)
        .map(
          (o) =>
            `{"s":${JSON.stringify(o.sede)},"c":${JSON.stringify(o.col)},"i":${JSON.stringify(o.id)},"p":${o.pos},"d":${o.json}}`
        );
      await tx.consultar(
        `insert into documentos (sede_id, coleccion, id, datos, posicion, actualizado_at)
         select x.s, x.c, x.i, x.d, x.p, now()
         from jsonb_to_recordset($1::jsonb) as x(s text, c text, i text, d jsonb, p double precision)
         on conflict (sede_id, coleccion, id) do update
         set datos = excluded.datos, posicion = excluded.posicion, actualizado_at = excluded.actualizado_at`,
        [`[${filas.join(",")}]`]
      );
    }
    for (let i = 0; i < borrar.length; i += LOTE_SQL) {
      const filas = borrar.slice(i, i + LOTE_SQL).map((o) => ({ s: o.sede, c: o.col, i: o.id }));
      await tx.consultar(
        `delete from documentos d
         using jsonb_to_recordset($1::jsonb) as x(s text, c text, i text)
         where d.sede_id = x.s and d.coleccion = x.c and d.id = x.i`,
        [JSON.stringify(filas)]
      );
    }
  }
}

const dormir = (ms: number) =>
  new Promise<void>((r) => {
    const t = setTimeout(r, ms);
    t.unref?.();
  });

function mensajeError(err: unknown): string {
  const e = err as { code?: string; message?: string };
  const texto = String(e?.message || err || "Error desconocido");
  // Sin la URL ni datos: el mensaje se muestra en el panel de respaldo
  return (e?.code ? `${e.code}: ` : "") + cortarTexto(texto.replace(/postgres(ql)?:\/\/\S+/gi, "[url]"), 200);
}

/**
 * Errores por el CONTENIDO de un documento (texto o JSON que PostgreSQL no acepta): reintentar
 * no sirve, fallaría para siempre. Clase 22 de PostgreSQL ("data exception"), ej. 22P02 json
 * inválido, 22P05 carácter que no se puede convertir, 22021 secuencia de bytes inválida.
 * Los errores de conexión (08xxx, 57P01, ETIMEDOUT…) no entran aquí: esos se reintentan.
 */
function esErrorDeDatos(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^22[0-9A-Z]{3}$/.test(code);
}

const MAX_RECHAZADOS = 50;

function apartar(e: Estado, op: Op, err: unknown): void {
  const mensaje = mensajeError(err);
  const lista = e.cola.rechazados.filter((r) => !(r.sede === op.sede && r.coleccion === op.col && r.id === op.id));
  lista.push({ sede: op.sede, coleccion: op.col, id: op.id, mensaje, at: new Date().toISOString() });
  if (lista.length > MAX_RECHAZADOS) lista.splice(0, lista.length - MAX_RECHAZADOS);
  e.cola.rechazados = lista;
  console.error(
    `[almacen] La base rechazó el documento ${op.sede}/${op.col}/${op.id} y se apartó para que el resto se siga guardando: ${mensaje}`
  );
}

/** Un documento apartado deja de contar como problema cuando una versión nueva sí se guarda. */
function resolverRechazados(e: Estado, guardados: Iterable<Op>): void {
  if (!e.cola.rechazados.length) return;
  const claves = new Set<string>();
  for (const op of guardados) claves.add(clave(op.sede, op.col, op.id));
  e.cola.rechazados = e.cola.rechazados.filter((r) => !claves.has(clave(r.sede, r.coleccion, r.id)));
}

/**
 * La base rechazó el lote por el contenido de algún documento. Se vuelve a escribir en UNA
 * transacción, partiendo en mitades con puntos de guardado (savepoint) hasta aislar a los
 * culpables: el resto del lote se confirma junto, como estaba previsto, y solo los culpables
 * quedan fuera. Si en medio se cae la conexión, la transacción no se confirma y el lote
 * entero vuelve a la cola (los culpables se buscan otra vez en el próximo intento).
 */
async function escribirApartando(con: Conexion, ops: Op[]): Promise<{ op: Op; err: unknown }[]> {
  let culpables: { op: Op; err: unknown }[] = [];
  await con.transaccion(async (tx) => {
    culpables = [];
    let n = 0;
    const probar = async (parte: Op[]): Promise<void> => {
      const punto = `parte_${++n}`;
      await tx.consultar(`savepoint ${punto}`);
      try {
        await escribirEnTransaccion(tx, parte);
        await tx.consultar(`release savepoint ${punto}`);
      } catch (err) {
        if (!esErrorDeDatos(err)) throw err;
        await tx.consultar(`rollback to savepoint ${punto}`);
        if (parte.length === 1) {
          culpables.push({ op: parte[0], err });
          return;
        }
        const mitad = Math.ceil(parte.length / 2);
        await probar(parte.slice(0, mitad));
        await probar(parte.slice(mitad));
      }
    };
    await probar(ops);
  });
  return culpables;
}

async function procesar(e: Estado, generacion: number): Promise<void> {
  const cola = e.cola;
  while (cola.pendiente.size && e.generacion === generacion && e.conexion) {
    const con = e.conexion;
    const lote = cola.pendiente;
    cola.pendiente = new Map();
    cola.enVuelo = lote;
    let sinGuardar: Map<string, Op> = lote;
    let error: unknown;
    try {
      await escribirLote(con, [...lote.values()]);
      cola.transacciones++;
      cola.documentosEscritos += lote.size;
      resolverRechazados(e, lote.values());
      sinGuardar = new Map();
    } catch (err) {
      error = err;
      if (esErrorDeDatos(err)) {
        try {
          const culpables = await escribirApartando(con, [...lote.values()]);
          cola.transacciones++;
          cola.documentosEscritos += lote.size - culpables.length;
          const fuera = new Set(culpables.map((c) => c.op));
          resolverRechazados(e, [...lote.values()].filter((op) => !fuera.has(op)));
          for (const c of culpables) apartar(e, c.op, c.err);
          sinGuardar = new Map();
        } catch (err2) {
          // Se cayó la conexión mientras se aislaban: todo el lote se reintenta
          error = err2;
        }
      }
    }
    if (!sinGuardar.size) {
      cola.ultimoGuardadoAt = new Date().toISOString();
      cola.ultimoError = null;
      cola.ultimoErrorSedes = [];
      cola.fallosSeguidos = 0;
      cola.enVuelo = null;
      avisarEsperas(e);
      continue;
    }
    // Se devuelve al frente sin perder el orden: lo más nuevo de cada documento gana y se
    // queda con el número de orden más bajo (quien esperaba al viejo espera al nuevo)
    const juntos = new Map(sinGuardar);
    for (const [k, op] of cola.pendiente) {
      const viejo = juntos.get(k);
      if (viejo?.seq !== undefined && op.seq !== undefined) op.seq = Math.min(op.seq, viejo.seq);
      juntos.delete(k);
      juntos.set(k, op);
    }
    cola.pendiente = juntos;
    cola.enVuelo = null;
    cola.fallosSeguidos++;
    cola.ultimoError = mensajeError(error);
    cola.ultimoErrorAt = new Date().toISOString();
    cola.ultimoErrorSedes = [...new Set([...sinGuardar.values()].map((op) => op.sede))];
    const espera = Math.min(30_000, e.esperaBaseMs * 2 ** Math.min(cola.fallosSeguidos - 1, 10));
    console.warn(
      `[almacen] No se pudo guardar (${cola.fallosSeguidos}), se reintenta en ${espera} ms: ${cola.ultimoError}`
    );
    await dormir(espera);
  }
}

function esperarHasta(e: Estado, hasta: number, maxMs: number): Promise<boolean> {
  if (hasta < menorSinGuardar(e)) return Promise.resolve(true);
  return new Promise((resolve) => {
    let listo = false;
    const espera: Espera = {
      hasta,
      fn: () => {
        if (listo) return;
        listo = true;
        clearTimeout(t);
        resolve(true);
      },
    };
    const t = setTimeout(() => {
      if (listo) return;
      listo = true;
      e.cola.esperando.delete(espera);
      resolve(false);
    }, maxMs);
    t.unref?.();
    e.cola.esperando.add(espera);
  });
}

/**
 * Espera a que se guarde todo lo encolado hasta ahora. Devuelve false si se cumplió el
 * tiempo antes.
 */
export function esperarPersistencia(maxMs = 8_000): Promise<boolean> {
  const e = E();
  return esperarHasta(e, e.cola.seq, maxMs);
}

/**
 * Espera solo a los cambios con número de orden <= seq (los de una petición): lo que otras
 * peticiones encolen después no la demora. Devuelve false si se cumplió el tiempo antes.
 */
export function esperarSecuencia(seq: number, maxMs = 8_000): Promise<boolean> {
  return esperarHasta(E(), seq, maxMs);
}

/** Último número de orden entregado (para pruebas y diagnóstico). */
export function ultimaSecuencia(): number {
  return E().cola.seq;
}

export interface EstadoPersistencia {
  motor: TipoMotor;
  cargado: boolean;
  /** Documentos que aún no llegan a la base. */
  pendientes: number;
  /** Documentos con cambios menores que esperan a un cambio real. */
  diferidos: number;
  /**
   * Error visible: el de la conexión si la cola no logra guardar, o, si guarda bien pero hay
   * documentos apartados sin resolver, "N documentos no se pudieron guardar". En ese caso la
   * memoria (lo que muestra la app) tiene datos que la base no: se pierden al reiniciar.
   */
  ultimoError: string | null;
  ultimoErrorAt: string | null;
  /** Sedes afectadas por ultimoError ("_global" = usuarios, sesiones y sedes). */
  ultimoErrorSedes: string[];
  ultimoGuardadoAt: string | null;
  fallosSeguidos: number;
  transacciones: number;
  documentosEscritos: number;
  /** Documentos que la base rechazó por su contenido (apartados para no frenar la cola). */
  rechazados: DocumentoRechazado[];
}

/** "N documentos no se pudieron guardar…" (null si no hay). */
export function mensajeRechazados(rechazados: DocumentoRechazado[]): string | null {
  const n = rechazados.length;
  if (!n) return null;
  return n === 1
    ? "1 documento no se pudo guardar en la base (se perdería al reiniciar). Revisa el panel de respaldo."
    : `${n} documentos no se pudieron guardar en la base (se perderían al reiniciar). Revisa el panel de respaldo.`;
}

export function estadoPersistencia(): EstadoPersistencia {
  const e = E();
  const c = e.cola;
  return {
    motor: motorActual(),
    cargado: e.cargado,
    pendientes: c.pendiente.size + (c.enVuelo?.size ?? 0),
    diferidos: e.diferidos.size,
    ultimoError: c.ultimoError ?? mensajeRechazados(c.rechazados),
    ultimoErrorAt: c.ultimoError ? c.ultimoErrorAt : (c.rechazados.at(-1)?.at ?? null),
    ultimoErrorSedes: c.ultimoError ? [...c.ultimoErrorSedes] : [...new Set(c.rechazados.map((r) => r.sede))],
    ultimoGuardadoAt: c.ultimoGuardadoAt,
    fallosSeguidos: c.fallosSeguidos,
    transacciones: c.transacciones,
    documentosEscritos: c.documentosEscritos,
    rechazados: c.rechazados.map((r) => ({ ...r })),
  };
}

// ---------- Arranque y cierre ----------

export interface ResultadoCarga {
  motor: TipoMotor;
  /** Documentos leídos de la base. 0 = base nueva (solo entonces se siembran datos). */
  documentos: number;
  versionEsquema: number;
}

export interface OpcionesInicio {
  /** Para pruebas: una conexión ya creada (ej. una que falla a propósito). */
  conexion?: Conexion;
  /** Espera inicial entre reintentos de la cola (crece al doble, máx. 30 s). */
  esperaBaseMs?: number;
}

/**
 * Carga TODAS las sedes de la base a memoria. Si la base no responde lanza el error y no
 * deja nada cargado: así nadie siembra datos por defecto sobre una base que no se pudo leer.
 */
export function iniciarAlmacen(opciones: OpcionesInicio = {}): Promise<ResultadoCarga> {
  const e = E();
  if (e.cargado) {
    return Promise.resolve({ motor: motorActual(), documentos: -1, versionEsquema: -1 });
  }
  if (e.cargando) return e.cargando;
  e.cargando = (async (): Promise<ResultadoCarga> => {
    const config = opciones.conexion ? { tipo: "pglite" as const, carpeta: null } : leerConfigMotor();
    if (config.tipo === "json") {
      e.config = config;
      return { motor: "json", documentos: 0, versionEsquema: 0 };
    }
    const con = opciones.conexion ?? (await conectar(config));
    try {
      const versionEsquema = await aplicarMigraciones(con);
      const filas = await con.consultar<{
        sede_id: string;
        coleccion: string;
        id: string;
        datos: string;
        posicion: number;
      }>(
        `select sede_id, coleccion, id, datos::text as datos, posicion
         from documentos order by sede_id, coleccion, posicion, id`
      );
      const datos = new Map<string, Map<string, Coleccion>>();
      for (const f of filas) {
        let s = datos.get(f.sede_id);
        if (!s) datos.set(f.sede_id, (s = new Map()));
        let c = s.get(f.coleccion);
        if (!c) s.set(f.coleccion, (c = { lista: [], porId: new Map() }));
        // Se vuelve a convertir para que coincida con lo que genera JSON.stringify al comparar
        const doc: Doc = { id: f.id, json: JSON.stringify(JSON.parse(f.datos)), pos: Number(f.posicion) };
        c.lista.push(doc);
        c.porId.set(doc.id, doc);
      }
      e.config = opciones.conexion ? { tipo: "pglite", carpeta: null } : config;
      e.conexion = con;
      e.datos = datos;
      e.esperaBaseMs = opciones.esperaBaseMs ?? 500;
      e.cargado = true;
      return { motor: e.config.tipo, documentos: filas.length, versionEsquema };
    } catch (err) {
      if (!opciones.conexion) await con.cerrar().catch(() => {});
      throw err;
    }
  })().finally(() => {
    e.cargando = null;
  });
  return e.cargando;
}

/**
 * Espera la cola (máx. maxMs), cierra la conexión y borra la memoria. Lo usan las pruebas
 * para simular un reinicio.
 */
export async function cerrarAlmacen(maxMs = 8_000): Promise<boolean> {
  const e = E();
  if (e.cargando) await e.cargando.catch(() => {});
  guardarDiferidos();
  const todoGuardado = await esperarPersistencia(maxMs);
  e.generacion++;
  const con = e.conexion;
  globalThis.__wallposAlmacen = undefined;
  await con?.cerrar().catch(() => {});
  return todoGuardado;
}

// ---------- Guardado periódico de lo diferido y cierre ordenado ----------

/** Lo diferido (ej. último acceso de las sesiones) se guarda como mucho cada 15 minutos. */
export const GUARDAR_DIFERIDOS_CADA_MS = 15 * 60_000;

declare global {
  var __wallposGuardadoPeriodico: ReturnType<typeof setInterval> | undefined;
  var __wallposCierreInstalado: boolean | undefined;
}

/**
 * Cada `cadaMs` guarda lo diferido, solo si hay algo: con el sistema abierto y sin uso es a
 * lo sumo una transacción cada 15 minutos (y ninguna si nadie tocó nada). Devuelve cómo
 * detenerlo.
 */
export function iniciarGuardadoPeriodico(cadaMs = GUARDAR_DIFERIDOS_CADA_MS): () => void {
  if (globalThis.__wallposGuardadoPeriodico) clearInterval(globalThis.__wallposGuardadoPeriodico);
  const t = setInterval(() => {
    try {
      guardarDiferidos();
    } catch (err) {
      console.warn("[almacen] No se pudo guardar lo diferido:", (err as Error)?.message);
    }
  }, cadaMs);
  // No mantiene vivo el proceso
  t.unref?.();
  globalThis.__wallposGuardadoPeriodico = t;
  return () => {
    clearInterval(t);
    if (globalThis.__wallposGuardadoPeriodico === t) globalThis.__wallposGuardadoPeriodico = undefined;
  };
}

/** Guarda lo diferido y espera la cola (máx. maxMs). Devuelve false si no alcanzó. */
export async function guardarAntesDeApagar(maxMs = 20_000): Promise<boolean> {
  guardarDiferidos();
  return esperarPersistencia(maxMs);
}

/**
 * Al recibir SIGTERM o SIGINT guarda lo diferido y espera la cola (máx. maxMs) antes de que
 * el proceso salga. Next tiene su propio cierre (termina las peticiones en curso y llama a
 * process.exit): se deja correr y solo se demora su process.exit hasta terminar de guardar.
 */
export function instalarCierreOrdenado(maxMs = 20_000): void {
  if (globalThis.__wallposCierreInstalado) return;
  globalThis.__wallposCierreInstalado = true;
  let guardando: Promise<void> | null = null;
  const alRecibir = (senal: NodeJS.Signals) => {
    const salir = process.exit.bind(process);
    guardando ??= guardarAntesDeApagar(maxMs)
      .then((ok) => {
        if (!ok) console.warn("[almacen] Se apagó sin confirmar todo lo guardado.");
      })
      .catch(() => {});
    process.exit = ((code?: number | string | null) => {
      void guardando!.finally(() => salir(code ?? undefined));
    }) as typeof process.exit;
    // Nadie más atiende la señal (ej. un script suelto): se sale al terminar de guardar
    if (process.listenerCount(senal) === 0) void guardando.finally(() => salir(senal === "SIGINT" ? 130 : 143));
  };
  process.once("SIGTERM", alRecibir);
  process.once("SIGINT", alRecibir);
}
