#!/usr/bin/env node
/**
 * Exporta una sede de PostgreSQL (Neon) o PGlite a los archivos del motor JSON de WALLPOS:
 * database.json y obsequios.json, con la misma forma que usan el archivo local de la app de
 * escritorio, la restauración desde la pantalla de respaldo y el respaldo de R2
 * (backups/database-latest.json). Sirve para volver atrás: dejar la base de datos y seguir
 * con el archivo JSON. Solo lee la base y escribe archivos locales (nunca toca R2).
 *
 * Uso:
 *   DATABASE_URL=postgres://...  node scripts/exportar-de-postgres.mjs <carpeta-salida> \
 *     [--sede principal] [--forzar]
 *
 * Ver --ayuda para el detalle.
 */
import fs from "node:fs";
import path from "node:path";

const SEDE_GLOBAL = "_global";

/**
 * Campos del database.json en el orden en que la app los guarda (el mismo del respaldo real).
 * Las listas vacías también se escriben: la base no guarda colecciones vacías.
 */
const CAMPOS_DB = [
  ["usuarios", "global"],
  ["sesiones", "global"],
  ["categorias", "lista"],
  ["productos", "lista"],
  ["ventas", "lista"],
  ["gruposAcompanantes", "lista"],
  ["configuracionComanda", "config:comanda"],
  ["configuracionRestaurante", "config:restaurante"],
  ["movimientosCaja", "lista"],
  ["zonas", "lista"],
  ["mesas", "lista"],
  ["elementosPlano", "lista"],
  ["ordenes", "lista"],
  ["historial", "lista"],
];

/** Igual que lib/obsequiosStore.ts. */
const COL_OBS_REGISTROS = "obsequios";
const COL_OBS_PRODUCTOS = "obsequiosProductos";
const COL_OBS_META = "obsequiosMeta";

const AYUDA = `Exporta una sede de la base de datos a database.json + obsequios.json (motor JSON de WALLPOS).

Uso:
  DATABASE_URL=postgres://...  node scripts/exportar-de-postgres.mjs <carpeta-salida> [--sede principal] [--forzar]

  DATABASE_URL     postgres:// o postgresql:// (Neon) o pglite:<carpeta>.
  <carpeta-salida> Donde se escriben database.json y obsequios.json (se crea si no existe).
  --sede <id>      Sede a exportar (por defecto "principal").
  --forzar         Reemplaza los archivos si ya existen (si no, se niega).

Qué incluye, en el orden en que están guardados:
  - Productos, categorías, ventas, órdenes, caja, mesas, zonas, plano, historial y acompañantes
    de la sede, y su configuración (comanda y restaurante).
  - Usuarios tal cual (con su contraseña cifrada y su rol) y sus sesiones. Con varias sedes,
    solo los usuarios de esa sede, los superadmin y los que no tienen sedes asignadas.
  - Obsequios: productos, registros y el consecutivo.
  Los usuarios conservan el campo sedeIds; el motor JSON no lo usa.

El superadmin queda como superadmin. En el motor JSON ese rol tiene todos los permisos de
un admin (y ve la página de sedes, pero no puede crear ni editar sedes: la app con archivo JSON
trabaja con una sola). Puede entrar y administrar todo normalmente.

Para volver atrás:
  1. Suspende el servicio (o detén el servidor) para que no se guarde nada más en la base.
  2. Exporta con este script.
  3. Arranca la app SIN DATABASE_URL con esos archivos en su carpeta de datos
     (WALLPOS_DB_DIR), o súbelos desde Configuración > Restaurar respaldo.
  Lo que la app tenía en memoria y aún no llegaba a la base (ej. la última conexión de cada
  sesión) no está en la base y no se exporta: por eso conviene detener el servidor antes.

Nunca escribe en la base ni en R2, y no imprime datos de clientes ni contraseñas.`;

function leerArgumentos(argv) {
  const args = { salida: null, sede: "principal", forzar: false, ayuda: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--ayuda" || a === "--help" || a === "-h") args.ayuda = true;
    else if (a === "--forzar") args.forzar = true;
    else if (a === "--sede") {
      args.sede = String(argv[++i] || "").trim();
      if (!args.sede) throw new Error("Falta el id de la sede después de --sede.");
    } else if (a.startsWith("--")) throw new Error(`Opción desconocida: ${a}`);
    else if (!args.salida) args.salida = a;
    else throw new Error(`Argumento de más: ${a}`);
  }
  return args;
}

// ---------- Conexión (solo lectura; misma configuración de SSL que lib/almacen/conexion.ts) ----------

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
    const pool = new pg.Pool({
      connectionString: limpia,
      ssl: opcionesSsl(valor),
      max: 1,
      connectionTimeoutMillis: 20_000,
      query_timeout: 120_000,
    });
    pool.on("error", (err) => console.warn("Conexión cerrada:", err.message));
    return { consultar: async (sql, params) => (await pool.query(sql, params)).rows, cerrar: () => pool.end() };
  }
  if (/^pglite:/i.test(valor)) {
    const resto = valor.slice(7).trim();
    if (!resto || resto.toLowerCase() === "memory") throw new Error("pglite:memory no tiene datos que exportar.");
    const carpeta = path.resolve(resto);
    if (!fs.existsSync(carpeta)) throw new Error("La carpeta de PGlite no existe.");
    const { PGlite } = await import("@electric-sql/pglite");
    const db = new PGlite(carpeta);
    await db.waitReady;
    return { consultar: async (sql, params) => (await db.query(sql, params)).rows, cerrar: () => db.close() };
  }
  throw new Error("DATABASE_URL debe empezar por postgres://, postgresql:// o pglite:.");
}

// ---------- Lectura ----------

/** Documentos de una colección en el orden guardado (posición; el id desempata, igual que la app). */
async function coleccion(con, sede, col) {
  const filas = await con.consultar(
    `select id, datos::text as datos from documentos where sede_id = $1 and coleccion = $2 order by posicion, id`,
    [sede, col]
  );
  return filas.map((f) => ({ id: f.id, datos: JSON.parse(f.datos) }));
}

async function exportar(con, sede) {
  const existe = await con.consultar("select to_regclass('public.documentos') is not null as existe");
  if (!existe[0]?.existe) throw new Error("La base no tiene la tabla de WALLPOS (documentos).");
  const sedes = (await coleccion(con, SEDE_GLOBAL, "sedes")).map((d) => d.datos);
  if (!sedes.some((s) => s._id === sede)) {
    throw new Error(`La sede "${sede}" no existe. Sedes en la base: ${sedes.map((s) => s._id).join(", ") || "ninguna"}.`);
  }
  const variasSedes = sedes.length > 1;

  const usuariosTodos = (await coleccion(con, SEDE_GLOBAL, "usuarios")).map((d) => d.datos);
  // Con varias sedes no se llevan usuarios de otras sedes: en el JSON entrarían a esta
  const usuarios = variasSedes
    ? usuariosTodos.filter(
        (u) => u.rol === "superadmin" || !Array.isArray(u.sedeIds) || u.sedeIds.includes(sede)
      )
    : usuariosTodos;
  const idsUsuarios = new Set(usuarios.map((u) => u._id));
  const sesiones = (await coleccion(con, SEDE_GLOBAL, "sesiones"))
    .map((d) => d.datos)
    .filter((s) => !variasSedes || idsUsuarios.has(s.usuarioId));
  const configs = new Map((await coleccion(con, sede, "config")).map((d) => [d.id, d.datos]));

  const db = {};
  for (const [campo, origen] of CAMPOS_DB) {
    if (origen === "global") db[campo] = campo === "usuarios" ? usuarios : sesiones;
    else if (origen.startsWith("config:")) {
      const c = configs.get(origen.slice(7));
      if (c !== undefined) db[campo] = c;
    } else db[campo] = (await coleccion(con, sede, campo)).map((d) => d.datos);
  }

  const meta = (await coleccion(con, sede, COL_OBS_META)).find((d) => d.id === "consecutivo")?.datos;
  const obsequios = {
    productosObsequio: (await coleccion(con, sede, COL_OBS_PRODUCTOS)).map((d) => d.datos),
    registros: (await coleccion(con, sede, COL_OBS_REGISTROS)).map((d) => d.datos),
    ultimoConsecutivo: typeof meta?.ultimoConsecutivo === "number" ? meta.ultimoConsecutivo : 0,
  };
  return { db, obsequios, variasSedes, usuariosFuera: usuariosTodos.length - usuarios.length };
}

/** Escribe el archivo de una vez (temporal + renombrar): nunca queda uno a medias. */
function escribirAtomico(ruta, texto) {
  const tmp = `${ruta}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, texto, "utf-8");
  fs.renameSync(tmp, ruta);
}

async function main() {
  const args = leerArgumentos(process.argv.slice(2));
  if (args.ayuda) {
    console.log(AYUDA);
    return;
  }
  if (!args.salida) throw new Error("Indica la carpeta de salida. Usa --ayuda para ver el uso.");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Falta DATABASE_URL.");

  const carpeta = path.resolve(args.salida);
  const rutaDb = path.join(carpeta, "database.json");
  const rutaObs = path.join(carpeta, "obsequios.json");
  if (!args.forzar && (fs.existsSync(rutaDb) || fs.existsSync(rutaObs))) {
    throw new Error("Ya hay database.json u obsequios.json en la carpeta de salida. Usa --forzar para reemplazarlos.");
  }

  const con = await conectar(url);
  let r;
  try {
    r = await exportar(con, args.sede);
  } finally {
    await con.cerrar();
  }
  fs.mkdirSync(carpeta, { recursive: true });
  // Mismo formato que escribe la app (JSON.stringify con 2 espacios, sin salto final)
  escribirAtomico(rutaDb, JSON.stringify(r.db, null, 2));
  escribirAtomico(rutaObs, JSON.stringify(r.obsequios, null, 2));

  console.log(`WALLPOS · EXPORTACIÓN de la sede "${args.sede}" al motor JSON`);
  for (const [campo] of CAMPOS_DB) {
    const v = r.db[campo];
    console.log(`  ${campo.padEnd(26)} ${Array.isArray(v) ? v.length : v === undefined ? "(no hay)" : "sí"}`);
  }
  console.log(`  ${"obsequios: productos".padEnd(26)} ${r.obsequios.productosObsequio.length}`);
  console.log(`  ${"obsequios: registros".padEnd(26)} ${r.obsequios.registros.length}`);
  console.log(`  ${"obsequios: consecutivo".padEnd(26)} ${r.obsequios.ultimoConsecutivo}`);
  const supers = r.db.usuarios.filter((u) => u.rol === "superadmin").length;
  console.log(`Usuarios superadmin: ${supers} (en el motor JSON tienen los permisos de admin; ver --ayuda).`);
  if (r.variasSedes) {
    console.log(`La base tiene varias sedes: se dejaron fuera ${r.usuariosFuera} usuarios de otras sedes.`);
  }
  console.log(`Escrito: ${rutaDb}`);
  console.log(`Escrito: ${rutaObs}`);
}

main().catch((err) => {
  console.error(`Error: ${err?.message || err}`);
  process.exitCode = 1;
});
