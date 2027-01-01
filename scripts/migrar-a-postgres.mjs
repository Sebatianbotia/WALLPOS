#!/usr/bin/env node
/**
 * Migra el respaldo JSON de WALLPOS (database.json + obsequios.json) a PostgreSQL como la sede
 * "principal", sin cambiar ningún dato. Lo único que agrega es `sedeIds: ["principal"]` a cada
 * usuario y el rol "superadmin" al usuario indicado.
 *
 * Uso:
 *   DATABASE_URL=postgres://...  node scripts/migrar-a-postgres.mjs <database.json> [obsequios.json] \
 *     --superadmin <usuario> [--simular] [--forzar] [--verificar]
 *
 *   DATABASE_URL  postgres:// o postgresql:// (Neon, SSL con verificación completa del
 *                 certificado) o pglite:<carpeta> para ensayar sin Neon.
 *   --simular     No escribe nada: arma los documentos y los compara con el original.
 *   --forzar      Escribe aunque la sede ya tenga datos (los reemplaza por los del respaldo).
 *                 Si la base ya tiene otras sedes, no borra usuarios ni sesiones de la base
 *                 y cada usuario conserva las sedes extra que ya tenía asignadas.
 *   --verificar   No escribe: compara lo que hay en la base con el respaldo (ej. después de
 *                 arrancar el servidor sobre la base migrada).
 *
 * CUÁNDO CORRERLO: antes de poner DATABASE_URL en Render (o con el servicio suspendido), y
 * reiniciar el servicio justo después. El servidor carga la base a memoria al arrancar y
 * escribe desde esa memoria: si está corriendo mientras se migra, no ve lo migrado y puede
 * pisarlo con lo que tenía.
 *
 * Después de escribir recarga todo desde la base y compara documento por documento con el
 * original (además de conteos, sumas de ventas y caja, y códigos máximos). Sale con código 0
 * solo si hay 0 diferencias. Nunca imprime datos de clientes ni contraseñas.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const SEDE = "principal";
const SEDE_GLOBAL = "_global";

/** Igual que lib/localdb.ts: colecciones de la sede, un documento por elemento. */
const COLECCIONES_SEDE = [
  "categorias",
  "productos",
  "ventas",
  "gruposAcompanantes",
  "movimientosCaja",
  "zonas",
  "mesas",
  "elementosPlano",
  "ordenes",
  "historial",
];
const CONFIGS_SEDE = { configuracionComanda: "comanda", configuracionRestaurante: "restaurante" };
const COLECCIONES_GLOBALES = ["usuarios", "sesiones"];
const CONOCIDOS = new Set([...COLECCIONES_SEDE, ...Object.keys(CONFIGS_SEDE), ...COLECCIONES_GLOBALES]);

/** Igual que lib/obsequiosStore.ts. */
const COL_OBS_REGISTROS = "obsequios";
const COL_OBS_PRODUCTOS = "obsequiosProductos";
const COL_OBS_META = "obsequiosMeta";

/** Igual que la migración 1 de lib/almacen/migraciones.ts (no cambiar sin cambiar aquella). */
const SQL_DOCUMENTOS = `create table if not exists documentos (
        sede_id text not null,
        coleccion text not null,
        id text not null,
        datos jsonb not null,
        posicion double precision not null default 0,
        actualizado_at timestamptz not null default now(),
        primary key (sede_id, coleccion, id)
      )`;

// ---------- Argumentos ----------

const AYUDA = `Migra el respaldo JSON de WALLPOS a PostgreSQL como la sede "principal", sin cambiar datos.

Uso:
  DATABASE_URL=postgres://...  node scripts/migrar-a-postgres.mjs <database.json> [obsequios.json] \\
    --superadmin <usuario> [--simular] [--forzar] [--verificar]

  --simular     No escribe nada: arma los documentos y los compara con el original.
  --forzar      Reemplaza los datos de la sede principal aunque ya existan. Si la base tiene
                otras sedes, no borra usuarios ni sesiones y cada usuario conserva las sedes
                extra que ya tenía.
  --verificar   No escribe: compara lo que hay en la base con el respaldo.

IMPORTANTE: córrelo ANTES de poner DATABASE_URL en Render (o con el servicio suspendido) y
reinicia el servicio justo después. El servidor carga la base a memoria al arrancar: si está
corriendo mientras se migra no ve lo migrado y puede pisarlo con lo que tenía en memoria.`;

function leerArgumentos(argv) {
  if (argv.includes("--ayuda") || argv.includes("--help") || argv.includes("-h")) {
    console.log(AYUDA);
    process.exit(0);
  }
  const opciones = { archivos: [], superadmin: null, simular: false, forzar: false, verificar: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--simular") opciones.simular = true;
    else if (a === "--forzar") opciones.forzar = true;
    else if (a === "--verificar") opciones.verificar = true;
    else if (a === "--superadmin") opciones.superadmin = (argv[++i] || "").trim().toLowerCase();
    else if (a.startsWith("--superadmin=")) opciones.superadmin = a.slice(13).trim().toLowerCase();
    else if (a.startsWith("--")) throw new Error(`Opción desconocida: ${a}`);
    else opciones.archivos.push(a);
  }
  if (!opciones.archivos.length) {
    throw new Error("Falta la ruta del respaldo: node scripts/migrar-a-postgres.mjs <database.json> [obsequios.json] --superadmin <usuario>");
  }
  if (!opciones.superadmin) throw new Error("Falta --superadmin <usuario> (el dueño).");
  if (opciones.simular && opciones.verificar) throw new Error("Usa --simular o --verificar, no ambos.");
  return opciones;
}

function leerJson(ruta, nombre) {
  let texto;
  try {
    texto = fs.readFileSync(ruta, "utf-8");
  } catch (err) {
    throw new Error(`No se pudo leer ${nombre} (${ruta}): ${err.message}`);
  }
  try {
    return JSON.parse(texto.replace(/^\uFEFF/, ""));
  } catch (err) {
    throw new Error(`${nombre} no es un JSON válido: ${err.message}`);
  }
}

// ---------- Documentos (mismas reglas que la app) ----------

/** lib/localdb.ts idDocumento: _id, o un hash del contenido para registros viejos sin _id. */
function idDocumento(item) {
  const id = item?._id;
  if (id !== undefined && id !== null && id !== "") return String(id);
  return `_sin_id_${crypto.createHash("sha1").update(JSON.stringify(item ?? null)).digest("hex").slice(0, 20)}`;
}

/**
 * Igual que lib/almacen/nucleo.ts limpiarJson: PostgreSQL rechaza en jsonb el \u0000 y las
 * mitades sueltas de un emoji (JSON.stringify solo las escribe como \udXXX cuando están
 * sueltas): se quita el primero y las mitades pasan a "\ufffd".
 */
function limpiarJson(json) {
  let r = json;
  if (r.includes("\\u0000")) r = r.replace(/(?<!\\)((?:\\\\)*)\\u0000/g, "$1");
  if (/\\u[dD][89a-fA-F]/.test(r)) r = r.replace(/(?<!\\)((?:\\\\)*)\\u[dD][89a-fA-F][0-9a-fA-F]{2}/g, "$1\\ufffd");
  return r;
}

/**
 * Documentos de una lista con las posiciones que les daría la app (1..n en el orden del
 * arreglo) y el mismo sufijo #n para ids repetidos.
 */
function documentosDeLista(sede, coleccion, lista, idDe) {
  const vistos = new Map();
  return lista.map((item, i) => {
    let id = idDe(item, i);
    const n = vistos.get(id) ?? 0;
    vistos.set(id, n + 1);
    if (n > 0) id = `${id}#${n + 1}`;
    return { sede, coleccion, id, posicion: i + 1, json: limpiarJson(JSON.stringify(item)), original: item };
  });
}

function nombreSede(db) {
  const n = db?.configuracionRestaurante?.nombre;
  // Por caracteres completos: cortar en medio de un emoji dejaría una mitad suelta
  return typeof n === "string" && n.trim() ? Array.from(n.trim()).slice(0, 80).join("") : "Sede principal";
}

/**
 * Lo que se va a escribir. Devuelve también cómo debe quedar cada usuario: el original más
 * sedeIds (y el rol del superadmin), para poder comparar sin otras diferencias.
 */
function armarDocumentos(db, obsequios, superadmin, sedesExtra = new Map()) {
  const desconocidos = Object.keys(db).filter((k) => !CONOCIDOS.has(k));
  if (desconocidos.length) {
    throw new Error(
      `El respaldo tiene campos que la migración no conoce y se perderían: ${desconocidos.join(", ")}.`
    );
  }
  if (!Array.isArray(db.productos) || !Array.isArray(db.ventas)) {
    throw new Error("El archivo no parece un respaldo de WALLPOS (faltan productos o ventas).");
  }
  for (const col of [...COLECCIONES_SEDE, ...COLECCIONES_GLOBALES]) {
    if (db[col] !== undefined && !Array.isArray(db[col])) {
      throw new Error(`El campo "${col}" del respaldo no es una lista.`);
    }
  }
  const usuarios = db.usuarios || [];
  const elegido = usuarios.filter((u) => String(u?.username || "").toLowerCase() === superadmin);
  if (elegido.length !== 1) {
    throw new Error(
      elegido.length
        ? `Hay ${elegido.length} usuarios con el nombre indicado en --superadmin.`
        : "El usuario indicado en --superadmin no existe en el respaldo."
    );
  }

  const usuariosNuevos = usuarios.map((u) => {
    const copia = structuredClone(u);
    const previas = Array.isArray(u.sedeIds) ? u.sedeIds.map(String) : [];
    const conPrincipal = previas.includes(SEDE) ? previas : [...previas, SEDE];
    // --forzar con otras sedes: se conservan las que la base ya le había asignado
    const extra = (sedesExtra.get(idDocumento(u)) || []).filter((id) => !conPrincipal.includes(id));
    copia.sedeIds = [...conPrincipal, ...extra];
    if (String(u.username || "").toLowerCase() === superadmin) copia.rol = "superadmin";
    return copia;
  });

  const docs = [];
  for (const col of COLECCIONES_SEDE) {
    if (Array.isArray(db[col])) docs.push(...documentosDeLista(SEDE, col, db[col], idDocumento));
  }
  for (const [campo, id] of Object.entries(CONFIGS_SEDE)) {
    if (db[campo] === undefined) continue;
    if (!db[campo] || typeof db[campo] !== "object" || Array.isArray(db[campo])) {
      throw new Error(`La configuración "${campo}" del respaldo no es válida.`);
    }
    docs.push({ sede: SEDE, coleccion: "config", id, posicion: 1, json: limpiarJson(JSON.stringify(db[campo])), original: db[campo] });
  }
  const docsUsuarios = documentosDeLista(SEDE_GLOBAL, "usuarios", usuariosNuevos, idDocumento);
  docsUsuarios.forEach((d, i) => {
    d.original = usuarios[i];
    d.sedeIdsEsperadas = usuariosNuevos[i].sedeIds;
  });
  docs.push(...docsUsuarios);
  docs.push(...documentosDeLista(SEDE_GLOBAL, "sesiones", db.sesiones || [], idDocumento));
  const sede = { _id: SEDE, nombre: nombreSede(db), activa: true, creadaAt: new Date().toISOString() };
  docs.push({ sede: SEDE_GLOBAL, coleccion: "sedes", id: SEDE, posicion: 1, json: JSON.stringify(sede), original: null, esSede: true });

  if (obsequios) {
    if (typeof obsequios !== "object" || Array.isArray(obsequios)) throw new Error("obsequios.json no es válido.");
    const desconocidosObs = Object.keys(obsequios).filter(
      (k) => !["productosObsequio", "registros", "ultimoConsecutivo"].includes(k)
    );
    if (desconocidosObs.length) {
      throw new Error(`obsequios.json tiene campos que no se migrarían: ${desconocidosObs.join(", ")}.`);
    }
    const idObs = (x, i) => (x?._id ? String(x._id) : `_sin_id_${i}`);
    docs.push(...documentosDeLista(SEDE, COL_OBS_PRODUCTOS, obsequios.productosObsequio || [], idObs));
    docs.push(...documentosDeLista(SEDE, COL_OBS_REGISTROS, obsequios.registros || [], idObs));
    const meta = { ultimoConsecutivo: typeof obsequios.ultimoConsecutivo === "number" ? obsequios.ultimoConsecutivo : 0 };
    docs.push({ sede: SEDE, coleccion: COL_OBS_META, id: "consecutivo", posicion: 1, json: JSON.stringify(meta), original: meta });
  }
  return { docs, sede };
}

// ---------- Conexión (misma configuración de SSL que lib/almacen/conexion.ts) ----------

function opcionesSsl(url) {
  let host = "";
  let sslmode = "";
  try {
    const u = new URL(url);
    host = u.hostname;
    sslmode = u.searchParams.get("sslmode") || "";
  } catch {
    // URL rara: se exige SSL
  }
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (local && sslmode === "disable") return false;
  return { rejectUnauthorized: true };
}

async function conectar(url) {
  const valor = (url || "").trim();
  if (/^postgres(ql)?:\/\//i.test(valor)) {
    const { default: pg } = await import("pg");
    let limpia = valor;
    try {
      const u = new URL(valor);
      u.searchParams.delete("sslmode");
      u.searchParams.delete("channel_binding");
      limpia = u.toString();
    } catch {
      // Se usa tal cual
    }
    const pool = new pg.Pool({ connectionString: limpia, ssl: opcionesSsl(valor), max: 1, connectionTimeoutMillis: 20_000 });
    pool.on("error", (err) => console.warn("Conexión cerrada:", err.message));
    return {
      consultar: async (sql, params) => (await pool.query(sql, params)).rows,
      async transaccion(fn) {
        const c = await pool.connect();
        try {
          await c.query("begin");
          await fn({ consultar: async (sql, params) => (await c.query(sql, params)).rows });
          await c.query("commit");
        } catch (err) {
          await c.query("rollback").catch(() => {});
          throw err;
        } finally {
          c.release();
        }
      },
      cerrar: () => pool.end(),
    };
  }
  if (/^pglite:/i.test(valor)) {
    const resto = valor.slice(7).trim();
    const { PGlite } = await import("@electric-sql/pglite");
    const db = !resto || resto.toLowerCase() === "memory" ? new PGlite() : new PGlite(path.resolve(resto));
    await db.waitReady;
    return {
      consultar: async (sql, params) => (await db.query(sql, params)).rows,
      async transaccion(fn) {
        await db.transaction(async (tx) => fn({ consultar: async (sql, params) => (await tx.query(sql, params)).rows }));
      },
      cerrar: () => db.close(),
    };
  }
  throw new Error("DATABASE_URL debe empezar por postgres://, postgresql:// o pglite:.");
}

async function existeTabla(con) {
  const filas = await con.consultar("select to_regclass('public.documentos') is not null as existe");
  return Boolean(filas[0]?.existe);
}

async function datosExistentes(con) {
  if (!(await existeTabla(con))) return { sede: 0, globales: 0, otrasSedes: [], sedesExtra: new Map() };
  const filas = await con.consultar(
    `select sede_id, coleccion, count(*)::int as n from documentos group by 1, 2`
  );
  let sede = 0;
  let globales = 0;
  const otras = new Set();
  for (const f of filas) {
    if (f.sede_id === SEDE) sede += f.n;
    else if (f.sede_id === SEDE_GLOBAL) {
      if (f.coleccion === "usuarios" || f.coleccion === "sesiones") globales += f.n;
    } else otras.add(f.sede_id);
  }
  const sedesReg = await con.consultar(
    `select id from documentos where sede_id = $1 and coleccion = 'sedes'`,
    [SEDE_GLOBAL]
  );
  for (const s of sedesReg) if (s.id !== SEDE) otras.add(s.id);
  // Sedes (que no son la principal) ya asignadas a cada usuario de la base
  const sedesExtra = new Map();
  if (otras.size) {
    const us = await con.consultar(
      `select id, datos::text as datos from documentos where sede_id = $1 and coleccion = 'usuarios'`,
      [SEDE_GLOBAL]
    );
    for (const u of us) {
      const ids = JSON.parse(u.datos)?.sedeIds;
      if (Array.isArray(ids)) sedesExtra.set(u.id, ids.map(String).filter((x) => x !== SEDE && otras.has(x)));
    }
  }
  return { sede, globales, otrasSedes: [...otras], sedesExtra };
}

const LOTE = 500;

async function escribir(con, docs, { forzar, reemplazarGlobales }) {
  await con.transaccion(async (tx) => {
    await tx.consultar(
      `create table if not exists esquema_version (
      version integer primary key,
      nombre text not null,
      aplicada_at timestamptz not null default now()
    )`
    );
    await tx.consultar(SQL_DOCUMENTOS);
    await tx.consultar(
      `insert into esquema_version (version, nombre) values (1, 'documentos') on conflict (version) do nothing`
    );
    if (forzar) {
      await tx.consultar("delete from documentos where sede_id = $1", [SEDE]);
      if (reemplazarGlobales) {
        await tx.consultar(
          "delete from documentos where sede_id = $1 and coleccion in ('usuarios', 'sesiones')",
          [SEDE_GLOBAL]
        );
      }
    }
    for (let i = 0; i < docs.length; i += LOTE) {
      const filas = docs
        .slice(i, i + LOTE)
        .map(
          (d) =>
            `{"s":${JSON.stringify(d.sede)},"c":${JSON.stringify(d.coleccion)},"i":${JSON.stringify(d.id)},"p":${d.posicion},"d":${d.json}}`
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
  });
}

/**
 * Lo que quedó en la base para la sede y lo global (usuarios, sesiones y el registro de la
 * sede principal; las otras sedes no son de este respaldo), agrupado por colección y en orden.
 */
async function leerDestino(con) {
  const filas = await con.consultar(
    `select sede_id, coleccion, id, datos::text as datos, posicion from documentos
     where sede_id = $1
        or (sede_id = $2 and (coleccion in ('usuarios', 'sesiones') or (coleccion = 'sedes' and id = $1)))
     order by sede_id, coleccion, posicion, id`,
    [SEDE, SEDE_GLOBAL]
  );
  const porColeccion = new Map();
  for (const f of filas) {
    const k = `${f.sede_id}/${f.coleccion}`;
    if (!porColeccion.has(k)) porColeccion.set(k, []);
    porColeccion.get(k).push({ id: f.id, datos: JSON.parse(f.datos) });
  }
  return porColeccion;
}

// ---------- Comparación ----------

function canonico(v) {
  if (Array.isArray(v)) return v.map(canonico);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonico(v[k])]));
  }
  return v;
}
const iguales = (a, b) => JSON.stringify(canonico(a)) === JSON.stringify(canonico(b));

/**
 * Compara lo leído de la base con el original, documento por documento y en el mismo orden.
 * En usuarios solo se permite sedeIds (que debe incluir "principal") y el rol del superadmin.
 */
function comparar(destino, esperados, superadmin) {
  const diferencias = [];
  const porColeccion = new Map();
  for (const d of esperados) {
    const k = `${d.sede}/${d.coleccion}`;
    if (!porColeccion.has(k)) porColeccion.set(k, []);
    porColeccion.get(k).push(d);
  }
  const extras = { usuarios: 0, sesiones: 0 };
  let docsComparados = 0;
  let contrasenas = 0;
  for (const [k, lista] of porColeccion) {
    const leidos = destino.get(k) || [];
    const porId = new Map(leidos.map((x, i) => [x.id, { ...x, i }]));
    lista.forEach((esp, i) => {
      const leido = porId.get(esp.id);
      if (!leido) {
        diferencias.push(`${k}: falta el documento #${i + 1}`);
        return;
      }
      docsComparados++;
      if (leido.i !== i && !(k.startsWith(SEDE_GLOBAL) && k !== `${SEDE_GLOBAL}/sedes`)) {
        diferencias.push(`${k}: el documento #${i + 1} quedó en otra posición (#${leido.i + 1})`);
      }
      if (esp.esSede) {
        const s = leido.datos;
        if (s?._id !== SEDE || s?.activa !== true) diferencias.push(`${k}: la sede principal no quedó registrada bien`);
        return;
      }
      let obtenido = leido.datos;
      if (esp.coleccion === "usuarios") {
        const { sedeIds, ...resto } = obtenido;
        const esperadas = new Set(esp.sedeIdsEsperadas || [SEDE]);
        if (
          !Array.isArray(sedeIds) ||
          !sedeIds.includes(SEDE) ||
          sedeIds.length !== esperadas.size ||
          sedeIds.some((x) => !esperadas.has(x))
        ) {
          diferencias.push(`${k}: el usuario #${i + 1} no quedó con sedeIds ["${SEDE}"] (más las que ya tenía)`);
        }
        const esSuper = String(esp.original.username || "").toLowerCase() === superadmin;
        if (esSuper) {
          if (resto.rol !== "superadmin") diferencias.push(`${k}: el superadmin no quedó con rol superadmin`);
          resto.rol = esp.original.rol;
        }
        const originalSinSedes = { ...esp.original };
        delete originalSinSedes.sedeIds;
        obtenido = resto;
        if (!iguales(obtenido, originalSinSedes)) diferencias.push(`${k}: el usuario #${i + 1} cambió`);
        else if (esp.original.passwordHash && obtenido.passwordHash === esp.original.passwordHash) contrasenas++;
        return;
      }
      if (!iguales(obtenido, esp.original)) diferencias.push(`${k}: el documento #${i + 1} cambió`);
    });
    const esperadosIds = new Set(lista.map((d) => d.id));
    const sobrantes = leidos.filter((x) => !esperadosIds.has(x.id)).length;
    if (sobrantes) {
      // Usuarios o sesiones que ya estaban en la base: no vienen del respaldo
      if (k === `${SEDE_GLOBAL}/usuarios`) extras.usuarios += sobrantes;
      else if (k === `${SEDE_GLOBAL}/sesiones`) extras.sesiones += sobrantes;
      else diferencias.push(`${k}: hay ${sobrantes} documentos que no vienen del respaldo`);
    }
  }
  for (const k of destino.keys()) {
    if (!porColeccion.has(k)) diferencias.push(`${k}: colección que no viene del respaldo (${destino.get(k).length} documentos)`);
  }
  return { diferencias, extras, docsComparados, contrasenas };
}

const maxCodigo = (lista, prefijo) =>
  lista.reduce((m, r) => {
    const n = Number(String(r?.codigo || "").match(new RegExp(`^${prefijo}-(\\d+)$`))?.[1]) || 0;
    return Math.max(m, n);
  }, 0);
const suma = (lista, campo) => lista.reduce((s, x) => s + (Number(x?.[campo]) || 0), 0);
const redondear = (n) => Math.round(n * 100) / 100;

function cifras(db, obsequios) {
  const movs = db.movimientosCaja || [];
  const conteos = {};
  for (const col of [...COLECCIONES_SEDE, ...COLECCIONES_GLOBALES]) conteos[col] = (db[col] || []).length;
  conteos.configuracion = Object.keys(CONFIGS_SEDE).filter((c) => db[c] !== undefined).length;
  if (obsequios) {
    conteos.obsequiosProductos = (obsequios.productosObsequio || []).length;
    conteos.obsequiosRegistros = (obsequios.registros || []).length;
  }
  return {
    conteos,
    totalVentas: redondear(suma(db.ventas || [], "total")),
    cajaIngresos: redondear(suma(movs.filter((m) => m.tipo === "ingreso"), "monto")),
    cajaEgresos: redondear(suma(movs.filter((m) => m.tipo === "egreso"), "monto")),
    maxORD: maxCodigo(db.ordenes || [], "ORD"),
    maxVTA: maxCodigo(db.ventas || [], "VTA"),
    maxOBS: obsequios ? maxCodigo(obsequios.registros || [], "OBS") : null,
    consecutivoOBS: obsequios ? obsequios.ultimoConsecutivo ?? 0 : null,
  };
}

/** Rearma database.json y obsequios.json desde lo leído de la base (para las cifras). */
function rearmar(destino) {
  const db = {};
  const lista = (k) => (destino.get(k) || []).map((x) => x.datos);
  for (const col of COLECCIONES_SEDE) if (destino.has(`${SEDE}/${col}`)) db[col] = lista(`${SEDE}/${col}`);
  for (const col of COLECCIONES_GLOBALES) if (destino.has(`${SEDE_GLOBAL}/${col}`)) db[col] = lista(`${SEDE_GLOBAL}/${col}`);
  for (const [campo, id] of Object.entries(CONFIGS_SEDE)) {
    const d = (destino.get(`${SEDE}/config`) || []).find((x) => x.id === id);
    if (d) db[campo] = d.datos;
  }
  const meta = (destino.get(`${SEDE}/${COL_OBS_META}`) || []).find((x) => x.id === "consecutivo");
  const obsequios =
    destino.has(`${SEDE}/${COL_OBS_REGISTROS}`) || destino.has(`${SEDE}/${COL_OBS_PRODUCTOS}`) || meta
      ? {
          productosObsequio: lista(`${SEDE}/${COL_OBS_PRODUCTOS}`),
          registros: lista(`${SEDE}/${COL_OBS_REGISTROS}`),
          ultimoConsecutivo: meta?.datos?.ultimoConsecutivo ?? 0,
        }
      : null;
  return { db, obsequios };
}

function compararCifras(a, b, conObsequios) {
  const diferencias = [];
  for (const k of Object.keys(a.conteos)) {
    // Usuarios y sesiones de más ya se informan aparte
    if ((k === "usuarios" || k === "sesiones") && b.conteos[k] >= a.conteos[k]) continue;
    if (a.conteos[k] !== b.conteos[k]) diferencias.push(`conteo de ${k}: ${a.conteos[k]} → ${b.conteos[k]}`);
  }
  for (const k of ["totalVentas", "cajaIngresos", "cajaEgresos", "maxORD", "maxVTA"]) {
    if (a[k] !== b[k]) diferencias.push(`${k}: ${a[k]} → ${b[k]}`);
  }
  if (conObsequios) {
    for (const k of ["maxOBS", "consecutivoOBS"]) if (a[k] !== b[k]) diferencias.push(`${k}: ${a[k]} → ${b[k]}`);
  }
  return diferencias;
}

function imprimirCifras(c) {
  console.log("  Conteos por colección:");
  for (const [k, v] of Object.entries(c.conteos)) console.log(`    ${k.padEnd(20)} ${v}`);
  console.log(`  Suma de totales de ventas:     ${c.totalVentas}`);
  console.log(`  Caja: ingresos ${c.cajaIngresos} · egresos ${c.cajaEgresos}`);
  console.log(`  Códigos máximos: ORD-${String(c.maxORD).padStart(4, "0")} · VTA-${String(c.maxVTA).padStart(4, "0")}` +
    (c.maxOBS !== null ? ` · OBS-${String(c.maxOBS).padStart(4, "0")} (consecutivo ${c.consecutivoOBS})` : ""));
}

// ---------- Principal ----------

async function main() {
  const opciones = leerArgumentos(process.argv.slice(2));
  const [rutaDb, rutaObs] = opciones.archivos;
  const db = leerJson(rutaDb, "database.json");
  const obsequios = rutaObs ? leerJson(rutaObs, "obsequios.json") : null;
  if (!rutaObs) console.warn("Aviso: no se indicó obsequios.json; los obsequios no se migran.");

  // Copia intacta para comparar: nada de lo que sigue puede modificarla
  const original = structuredClone(db);
  const originalObs = obsequios ? structuredClone(obsequios) : null;
  let { docs, sede } = armarDocumentos(db, obsequios, opciones.superadmin);
  const cifrasOriginal = cifras(original, originalObs);

  const modo = opciones.simular ? "SIMULACIÓN (no escribe)" : opciones.verificar ? "VERIFICACIÓN (no escribe)" : "MIGRACIÓN";
  console.log(`WALLPOS · ${modo} hacia la sede "${SEDE}" (${sede.nombre})`);
  console.log(`Documentos a cargar: ${docs.length}`);
  console.log("Respaldo original:");
  imprimirCifras(cifrasOriginal);

  const url = process.env.DATABASE_URL;
  let destino;
  if (opciones.simular && !url) {
    console.log("Sin DATABASE_URL: se compara lo que se escribiría, sin revisar la base.");
    destino = new Map();
    for (const d of docs) {
      const k = `${d.sede}/${d.coleccion}`;
      if (!destino.has(k)) destino.set(k, []);
      destino.get(k).push({ id: d.id, datos: JSON.parse(d.json) });
    }
  } else {
    if (!url) throw new Error("Falta DATABASE_URL (postgres://… o pglite:<carpeta>).");
    let con = await conectar(url);
    try {
      const existentes = await datosExistentes(con);
      if (existentes.sedesExtra.size && (opciones.forzar || opciones.verificar)) {
        // Con otras sedes en la base, cada usuario conserva las que ya tenía
        ({ docs, sede } = armarDocumentos(db, obsequios, opciones.superadmin, existentes.sedesExtra));
      }
      if (opciones.verificar) {
        if (!existentes.sede) throw new Error(`La sede "${SEDE}" no tiene datos en la base: nada que verificar.`);
      } else {
        if ((existentes.sede || existentes.globales) && !opciones.forzar) {
          console.error(
            `\nLa base ya tiene datos (sede "${SEDE}": ${existentes.sede} documentos; usuarios y sesiones: ${existentes.globales}).` +
              "\nNo se escribe nada. Si de verdad quieres reemplazarlos por el respaldo, usa --forzar."
          );
          process.exitCode = 2;
          return;
        }
        if (opciones.simular) {
          console.log(`La base está lista para migrar (otras sedes: ${existentes.otrasSedes.length}).`);
          destino = new Map();
          for (const d of docs) {
            const k = `${d.sede}/${d.coleccion}`;
            if (!destino.has(k)) destino.set(k, []);
            destino.get(k).push({ id: d.id, datos: JSON.parse(d.json) });
          }
        } else {
          // Con otras sedes no se borran sus usuarios: solo se reemplazan los de este respaldo
          const reemplazarGlobales = existentes.otrasSedes.length === 0;
          await escribir(con, docs, { forzar: opciones.forzar, reemplazarGlobales });
          console.log(`Escritos ${docs.length} documentos en una sola transacción.`);
          // Se vuelve a abrir la conexión: lo que se compara sale de la base, no de la memoria
          await con.cerrar();
          con = await conectar(url);
        }
      }
      destino ??= await leerDestino(con);
    } finally {
      await con.cerrar().catch(() => {});
    }
  }

  const { diferencias, extras, docsComparados, contrasenas } = comparar(destino, docs, opciones.superadmin);
  const rearmado = rearmar(destino);
  const cifrasDestino = cifras(rearmado.db, rearmado.obsequios);
  diferencias.push(...compararCifras(cifrasOriginal, cifrasDestino, Boolean(originalObs)));
  // El original no debe haberse tocado durante la migración
  if (!iguales(original, db) || (originalObs && !iguales(originalObs, obsequios))) {
    diferencias.push("el respaldo en memoria cambió durante la migración");
  }

  console.log("\nLeído de la base:");
  imprimirCifras(cifrasDestino);
  const totalUsuarios = (original.usuarios || []).length;
  console.log(`\nDocumentos comparados uno a uno: ${docsComparados} de ${docs.length}`);
  console.log(`Contraseñas cifradas idénticas: ${contrasenas} de ${(original.usuarios || []).filter((u) => u.passwordHash).length}`);
  console.log(`Usuarios con sedeIds ["${SEDE}"]: ${totalUsuarios} · superadmin: 1`);
  if (extras.usuarios || extras.sesiones) {
    console.log(
      `AVISO: la base tiene ${extras.usuarios} usuarios y ${extras.sesiones} sesiones que no vienen del respaldo (creados antes en la base). Revísalos.`
    );
  }
  if (diferencias.length) {
    console.log(`\n${diferencias.length} DIFERENCIAS:`);
    for (const d of diferencias.slice(0, 50)) console.log(`  - ${d}`);
    process.exitCode = 1;
  } else {
    console.log("\nResultado: 0 diferencias. La sede quedó intacta (solo se agregó sedeIds y el rol del superadmin).");
  }
}

main().catch((err) => {
  // Sin la URL de la base en el mensaje
  console.error("Error:", String(err?.message || err).replace(/postgres(ql)?:\/\/\S+/gi, "[url]"));
  process.exitCode = 1;
});
