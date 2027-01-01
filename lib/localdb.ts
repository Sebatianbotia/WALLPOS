import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  DbSchema,
  Venta,
  GrupoAcompanante,
  ConfiguracionComanda,
  MovimientoCaja,
  CloudSyncState,
  CategoriaProducto,
  ZonaMesa,
  Mesa,
  ElementoPlano,
  OrdenMesa,
  Usuario,
  SesionUsuario,
  ConfiguracionRestaurante,
} from "@/types";
import { escribirArchivoAtomico, leerJsonSeguro } from "@/lib/jsonStore";
import { carpetaDatos, rutasJson } from "@/lib/almacen/motorJson";
import {
  SEDE_GLOBAL,
  SEDE_POR_DEFECTO,
  estadoPersistencia,
  guardarCambios,
  huellaArranque,
  iniciarAlmacen,
  almacenListo,
  leerDocumento,
  leerDocumentos,
  listarSedes,
  motorActual,
  sedeActual,
  sedeActualSiHay,
  sedesConDatos,
  usaBaseDeDatos,
  versionColeccion,
  versionDatos,
  versionLectura,
  type Cambio,
  type OpcionesInicio,
  type SedeAlmacen,
} from "@/lib/almacen";

export const CONFIG_RESTAURANTE_DEFECTO: ConfiguracionRestaurante = {
  moduloCocinaActivo: false,
  propinaSugeridaPct: 10,
};

export const CONFIG_COMANDA_DEFECTO: ConfiguracionComanda = {
  activada: false,
  nombreImpresora: "",
  anchoPapel: "80mm",
  incluirPrecios: false,
  tamanoFuente: "normal",
  tituloComanda: "COMANDA DE COCINA",
  cortarPapel: true,
  copias: 1,
};

function getDbPaths() {
  return rutasJson();
}

const SYNC_STATE_DEFAULT: CloudSyncState = {
  lastModifiedAt: null,
  lastSyncedAt: null,
  lastSyncedHash: null,
  lastBackupKey: null,
  lastError: null,
};

const ACOMPANANTES_DEFECTO: GrupoAcompanante[] = [
  {
    _id: "acomp-termino",
    nombre: "Término de cocción",
    opciones: ["1/4 (Azul)", "Medio", "3/4", "Bien Asado"],
  },
  {
    _id: "acomp-guarnicion",
    nombre: "Guarnición",
    opciones: ["Papas a la Francesa", "Ensalada Fresca", "Patacones", "Arroz", "Sin Guarnición"],
  },
  {
    _id: "acomp-salsas",
    nombre: "Salsas",
    opciones: ["BBQ", "Ajo", "Picante", "Tártara", "Sin Salsa"],
  },
];

const DEFAULT_CATEGORY_IDS = new Set([
  "cat-entradas",
  "cat-fuertes",
  "cat-bebidas",
  "cat-postres",
  "cat-adicionales",
]);

const ZONAS_DEFECTO: ZonaMesa[] = [
  { _id: "zona-salon", nombre: "Salón Principal", orden: 1 },
  { _id: "zona-terraza", nombre: "Terraza", orden: 2 },
  { _id: "zona-barra", nombre: "Barra", orden: 3 },
];

const MESAS_DEFECTO: Mesa[] = [
  { _id: "mesa-1", nombre: "Mesa 1", zonaId: "zona-salon", posX: 20, posY: 20, estado: "libre", ordenActualId: null },
  { _id: "mesa-2", nombre: "Mesa 2", zonaId: "zona-salon", posX: 220, posY: 20, estado: "libre", ordenActualId: null },
  { _id: "mesa-3", nombre: "Mesa 3", zonaId: "zona-salon", posX: 420, posY: 20, estado: "libre", ordenActualId: null },
  { _id: "mesa-4", nombre: "Mesa 4", zonaId: "zona-salon", posX: 20, posY: 160, estado: "libre", ordenActualId: null },
  { _id: "mesa-5", nombre: "Mesa 5", zonaId: "zona-salon", posX: 220, posY: 160, estado: "libre", ordenActualId: null },
  { _id: "mesa-6", nombre: "Mesa 6", zonaId: "zona-salon", posX: 420, posY: 160, estado: "libre", ordenActualId: null },
  { _id: "mesa-t1", nombre: "Terraza 1", zonaId: "zona-terraza", posX: 20, posY: 20, estado: "libre", ordenActualId: null },
  { _id: "mesa-t2", nombre: "Terraza 2", zonaId: "zona-terraza", posX: 220, posY: 20, estado: "libre", ordenActualId: null },
  { _id: "mesa-b1", nombre: "Barra 1", zonaId: "zona-barra", posX: 20, posY: 20, estado: "libre", ordenActualId: null },
  { _id: "mesa-b2", nombre: "Barra 2", zonaId: "zona-barra", posX: 220, posY: 20, estado: "libre", ordenActualId: null },
];

function normalizeDbData(raw: Record<string, any>): { data: DbSchema; changed: boolean } {
  const data: DbSchema = {
    usuarios: Array.isArray(raw.usuarios) ? (raw.usuarios as Usuario[]) : [],
    sesiones: Array.isArray(raw.sesiones) ? (raw.sesiones as SesionUsuario[]) : [],
    categorias: Array.isArray(raw.categorias) ? (raw.categorias as CategoriaProducto[]) : [],
    productos: Array.isArray(raw.productos) ? raw.productos : [],
    ventas: Array.isArray(raw.ventas) ? raw.ventas : (undefined as unknown as Venta[]),
    gruposAcompanantes: Array.isArray(raw.gruposAcompanantes) ? raw.gruposAcompanantes : [],
    configuracionComanda:
      raw.configuracionComanda &&
        typeof raw.configuracionComanda === "object" &&
        !Array.isArray(raw.configuracionComanda)
        ? raw.configuracionComanda
        : undefined,
    configuracionRestaurante:
      raw.configuracionRestaurante &&
        typeof raw.configuracionRestaurante === "object" &&
        !Array.isArray(raw.configuracionRestaurante)
        ? {
          moduloCocinaActivo: Boolean(raw.configuracionRestaurante.moduloCocinaActivo),
          propinaSugeridaPct:
            typeof raw.configuracionRestaurante.propinaSugeridaPct === "number" &&
              Number.isFinite(raw.configuracionRestaurante.propinaSugeridaPct)
              ? Math.max(0, Math.min(100, raw.configuracionRestaurante.propinaSugeridaPct))
              : 10,
          descuentos: Array.isArray(raw.configuracionRestaurante.descuentos)
            ? raw.configuracionRestaurante.descuentos
            : [],
        }
        : undefined,
    movimientosCaja: Array.isArray(raw.movimientosCaja) ? raw.movimientosCaja : undefined,
    zonas: Array.isArray(raw.zonas) ? (raw.zonas as ZonaMesa[]) : [],
    mesas: Array.isArray(raw.mesas) ? raw.mesas : [],
    elementosPlano: Array.isArray(raw.elementosPlano)
      ? (raw.elementosPlano as ElementoPlano[])
      : [],
    ordenes: Array.isArray(raw.ordenes) ? (raw.ordenes as OrdenMesa[]) : [],
    historial: Array.isArray(raw.historial) ? raw.historial : [],
  };
  let needsSave = false;

  if (!Array.isArray(raw.usuarios)) needsSave = true;
  if (!Array.isArray(raw.sesiones)) needsSave = true;
  if (!Array.isArray(raw.productos)) needsSave = true;
  if (!Array.isArray(raw.ordenes)) needsSave = true;
  if (!Array.isArray(raw.elementosPlano)) needsSave = true;
  if (!Array.isArray(raw.historial)) needsSave = true;

  if (!data.configuracionComanda) {
    data.configuracionComanda = CONFIG_COMANDA_DEFECTO;
    needsSave = true;
  }

  if (!data.configuracionRestaurante) {
    data.configuracionRestaurante = { ...CONFIG_RESTAURANTE_DEFECTO };
    needsSave = true;
  }

  if (!Array.isArray(raw.gruposAcompanantes)) {
    data.gruposAcompanantes = ACOMPANANTES_DEFECTO;
    needsSave = true;
  }

  if (!Array.isArray(raw.categorias)) {
    data.categorias = [];
    needsSave = true;
  } else {
    const usedCatIds = new Set(data.productos.map((p) => p.categoriaId).filter(Boolean));
    const filteredCats = data.categorias!.filter(
      (c) => !(DEFAULT_CATEGORY_IDS.has(c._id) && !usedCatIds.has(c._id))
    );
    if (filteredCats.length !== data.categorias!.length) {
      data.categorias = filteredCats;
      needsSave = true;
    }
  }

  if (!Array.isArray(raw.zonas) || data.zonas!.length === 0) {
    data.zonas = ZONAS_DEFECTO;
    needsSave = true;
  }

  // Normalizar mesas (soporta migración desde esquema antiguo sin zonaId/capacidad)
  if (!Array.isArray(raw.mesas)) {
    data.mesas = MESAS_DEFECTO;
    needsSave = true;
  } else {
    const defaultZonaId = data.zonas![0]?._id || "zona-salon";
    data.mesas = data.mesas.map((m: any, idx: number) => {
      const hasPos = typeof m.posX === "number" && typeof m.posY === "number";
      if (!m.zonaId || !hasPos || m.estado === "abierta") {
        needsSave = true;
        const col = idx % 4;
        const row = Math.floor(idx / 4);
        return {
          _id: m._id || generateId(),
          nombre: m.nombre || "Mesa",
          zonaId: m.zonaId || defaultZonaId,
          posX: hasPos ? m.posX : 20 + col * 200,
          posY: hasPos ? m.posY : 20 + row * 140,
          estado:
            m.estado === "abierta"
              ? "ocupada"
              : m.estado || "libre",
          ordenActualId: m.ordenActualId || null,
          meseroId: m.meseroId,
          meseroNombre: m.meseroNombre,
          horaApertura: m.horaApertura || null,
        } as Mesa;
      }
      return m as Mesa;
    });
  }

  // Normalizar productos con defaults de restaurante (disponible, areaPreparacion)
  data.productos = data.productos.map((p: any) => {
    if (p.disponible === undefined || !p.areaPreparacion) {
      needsSave = true;
      return {
        ...p,
        disponible: p.disponible !== false,
        areaPreparacion: p.areaPreparacion || "cocina",
      };
    }
    return p;
  });

  if (!Array.isArray(data.ventas)) {
    data.ventas = [];
    needsSave = true;

    if (data.historial.length > 0) {
      data.ventas = data.historial.map((h: any, idx: number) => {
        const items = Array.isArray(h.productosAgregados)
          ? h.productosAgregados.map((p: any) => ({
            idProducto: p.idProducto || generateId(),
            nombre: p.nombre || "Producto",
            precioUnitario: p.precio || 0,
            cantidad: p.cantidad || 1,
            subtotal: (p.precio || 0) * (p.cantidad || 1),
          }))
          : [];

        return {
          _id: h._id || generateId(),
          codigo: `VTA-${String(idx + 1).padStart(4, "0")}`,
          fechaHora: h.horaCierre || h.horaApertura || new Date().toISOString(),
          cliente: h.nombre || "Mesa anterior",
          metodoPago: "efectivo",
          items,
          total: h.total || items.reduce((acc: number, it: any) => acc + it.subtotal, 0),
          notas: "Venta migrada de registro anterior",
        } as Venta;
      });
    }
  }

  if (!Array.isArray(data.movimientosCaja)) {
    data.movimientosCaja = data.ventas.map(
      (v): MovimientoCaja => ({
        _id: generateId(),
        fechaHora: v.fechaHora,
        tipo: "ingreso",
        origen: "venta",
        monto: v.total || 0,
        motivo: `Venta ${v.codigo || ""}${v.cliente && v.cliente !== "Consumidor Final" ? ` (${v.cliente})` : ""
          }`.trim(),
        metodoPago: v.metodoPago || "efectivo",
        ventaId: v._id,
        ventaCodigo: v.codigo,
        notas: v.notas || "",
      })
    );
    needsSave = true;
  }

  return { data, changed: needsSave };
}

/** Datos de una instalación nueva: mesas, zonas, acompañantes y configuración de ejemplo. */
function datosIniciales(): DbSchema {
  return {
    usuarios: [],
    sesiones: [],
    categorias: [],
    productos: [],
    ventas: [],
    gruposAcompanantes: ACOMPANANTES_DEFECTO,
    configuracionComanda: CONFIG_COMANDA_DEFECTO,
    configuracionRestaurante: { ...CONFIG_RESTAURANTE_DEFECTO },
    movimientosCaja: [],
    zonas: ZONAS_DEFECTO,
    mesas: MESAS_DEFECTO,
    elementosPlano: [],
    ordenes: [],
    historial: [],
  };
}

// ---------- Motor PostgreSQL: DbSchema <-> documentos ----------

/** Colecciones de cada sede guardadas como un documento por elemento. */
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
] as const;

/** Configuraciones únicas por sede: colección "config" con un documento cada una. */
const CONFIGS_SEDE = {
  configuracionComanda: "comanda",
  configuracionRestaurante: "restaurante",
} as const;

/** Usuarios y sesiones se comparten entre sedes. */
const COLECCIONES_GLOBALES_DB = ["usuarios", "sesiones"] as const;

function idDocumento(item: unknown): string {
  const id = (item as { _id?: unknown } | null)?._id;
  if (id !== undefined && id !== null && id !== "") return String(id);
  // Registros viejos sin _id (ej. historial): el contenido hace de identificador
  return `_sin_id_${crypto.createHash("sha1").update(JSON.stringify(item ?? null)).digest("hex").slice(0, 20)}`;
}

/** Arma el DbSchema de la sede con lo que hay en memoria, más usuarios y sesiones. */
function armarDb(sede: string): DbSchema {
  const db = {} as Record<string, unknown>;
  for (const col of COLECCIONES_GLOBALES_DB) db[col] = leerDocumentos(SEDE_GLOBAL, col);
  for (const col of COLECCIONES_SEDE) db[col] = leerDocumentos(sede, col);
  for (const [campo, id] of Object.entries(CONFIGS_SEDE)) {
    db[campo] = leerDocumento(sede, "config", id);
  }
  return db as unknown as DbSchema;
}

/** Cambios para guardar un DbSchema. Lo que no viene (undefined) no se toca. */
function cambiosDeDb(sede: string, data: DbSchema, incluirGlobales: boolean): Cambio[] {
  const cambios: Cambio[] = [];
  const lista = (s: string, col: string, arr: unknown) => {
    if (!Array.isArray(arr)) return;
    cambios.push({
      sede: s,
      coleccion: col,
      documentos: arr.map((item) => ({ id: idDocumento(item), datos: item })),
    });
  };
  if (incluirGlobales) {
    for (const col of COLECCIONES_GLOBALES_DB) lista(SEDE_GLOBAL, col, data[col]);
  }
  for (const col of COLECCIONES_SEDE) lista(sede, col, data[col]);
  for (const [campo, id] of Object.entries(CONFIGS_SEDE)) {
    const valor = data[campo as keyof typeof CONFIGS_SEDE];
    if (valor !== undefined) cambios.push({ sede, coleccion: "config", id, datos: valor });
  }
  return cambios;
}

/**
 * Datos de la sede normalizados como en el motor JSON (defaults, migraciones de esquema
 * viejo). Si la normalización cambió algo se guarda, igual que hace el archivo JSON.
 */
function leerSedeNormalizada(sede: string): DbSchema {
  const { data, changed } = normalizeDbData(armarDb(sede) as unknown as Parameters<typeof normalizeDbData>[0]);
  if (!changed) return data;
  try {
    guardarCambios(cambiosDeDb(sede, data, false));
  } catch {
    return data; // Se reintentará en la próxima lectura
  }
  // Copia nueva: lo normalizado puede traer los objetos de ejemplo compartidos (ZONAS_DEFECTO…)
  return armarDb(sede);
}

/**
 * Datos de ejemplo con ids nuevos para mesas, zonas y acompañantes. Con los mismos ids en
 * todas las sedes, "mesa-1" de una sede se confundiría con la de otra (una pestaña que quedó
 * en la otra sede abriría la mesa equivocada).
 */
function datosInicialesConIdsNuevos(): DbSchema {
  const base = datosIniciales();
  const zonas = new Map((base.zonas || []).map((z) => [z._id, generateId()]));
  return {
    ...base,
    zonas: (base.zonas || []).map((z) => ({ ...z, _id: zonas.get(z._id)! })),
    mesas: base.mesas.map((m) => ({ ...m, _id: generateId(), zonaId: zonas.get(m.zonaId) ?? m.zonaId })),
    gruposAcompanantes: base.gruposAcompanantes.map((g) => ({ ...g, opciones: [...g.opciones], _id: generateId() })),
  };
}

/**
 * Registra una sede nueva con mesas, zonas, acompañantes y configuración de ejemplo, sin
 * productos. Solo motor PostgreSQL. La sede principal de una base vacía conserva los ids de
 * siempre (mesa-1…); las que se crean después reciben ids nuevos (idsNuevos).
 */
export function sembrarSedeNueva(sede: SedeAlmacen, opciones: { idsNuevos?: boolean } = {}): void {
  if (!usaBaseDeDatos()) throw new Error("El motor JSON tiene una sola sede.");
  if (listarSedes().some((s) => s._id === sede._id)) {
    throw new Error(`La sede "${sede._id}" ya existe.`);
  }
  const datos = opciones.idsNuevos ? datosInicialesConIdsNuevos() : datosIniciales();
  guardarCambios([
    { sede: SEDE_GLOBAL, coleccion: "sedes", id: sede._id, datos: sede },
    ...cambiosDeDb(sede._id, datos, false),
  ]);
}

declare global {
  var __wallposPreparando: Promise<void> | undefined;
}

/**
 * Carga la base a memoria antes de atender (motor PostgreSQL; con JSON no hace nada).
 * Solo si la base respondió y está vacía se crea la sede "principal" con datos de ejemplo.
 * Si la base no responde lanza, y la próxima llamada vuelve a intentar.
 */
export function prepararAlmacen(opciones?: OpcionesInicio): Promise<void> {
  if ((!opciones?.conexion && !usaBaseDeDatos()) || almacenListo()) return Promise.resolve();
  globalThis.__wallposPreparando ??= (async () => {
    const carga = await iniciarAlmacen(opciones);
    if (carga.documentos === -1) return; // Ya lo había cargado otra llamada
    const registradas = new Set(listarSedes().map((s) => s._id));
    const ahora = new Date().toISOString();
    // Datos de una sede sin su registro (ej. migración a medias): se registra, no se pierde
    for (const id of sedesConDatos()) {
      if (registradas.has(id)) continue;
      guardarCambios([
        {
          sede: SEDE_GLOBAL,
          coleccion: "sedes",
          id,
          datos: {
            _id: id,
            nombre: id === SEDE_POR_DEFECTO ? "Sede principal" : id,
            activa: true,
            creadaAt: ahora,
          } satisfies SedeAlmacen,
        },
      ]);
      registradas.add(id);
    }
    if (registradas.size === 0) {
      sembrarSedeNueva({ _id: SEDE_POR_DEFECTO, nombre: "Sede principal", activa: true, creadaAt: ahora });
    }
    // Deja guardado lo que la normalización complete (ej. configuración que faltaba)
    for (const s of listarSedes()) leerSedeNormalizada(s._id);
  })().finally(() => {
    globalThis.__wallposPreparando = undefined;
  });
  return globalThis.__wallposPreparando;
}

// ---------- API pública (misma firma para ambos motores) ----------

/** Copia mutable de los datos de la sede actual (con usuarios y sesiones). Guardar con writeDb(). */
export function readDb(): DbSchema {
  if (usaBaseDeDatos()) return leerSedeNormalizada(sedeActual());
  return readDbJson();
}

function readDbJson(): DbSchema {
  const { dbPath } = getDbPaths();
  if (!fs.existsSync(/*turbopackIgnore: true*/ dbPath)) {
    const initialData = datosIniciales();
    escribirArchivoAtomico(dbPath, JSON.stringify(initialData, null, 2));
    return initialData;
  }
  const { data, changed } = leerJsonSeguro(dbPath, (raw) =>
    normalizeDbData(raw as Record<string, any>)
  );

  if (changed) {
    try {
      writeDb(data);
    } catch {
      // La normalización se reintentará en la próxima lectura
    }
  }

  return data;
}

interface CacheLectura {
  version: string;
  data: DbSchema;
  hash?: string;
}

// En globalThis: Next carga este módulo una vez por ruta y cada una tendría su propia copia
declare global {
  var __wallposCacheLectura: CacheLectura | undefined;
  var __wallposCacheSedes: Map<string, CacheLectura> | undefined;
}

function obtenerCacheLectura(): CacheLectura {
  if (usaBaseDeDatos()) {
    const sede = sedeActual();
    const cache = (globalThis.__wallposCacheSedes ??= new Map());
    const version = `${versionLectura(sede)}|${versionLectura(SEDE_GLOBAL)}`;
    const previa = cache.get(sede);
    if (previa?.version === version) return previa;
    const data = leerSedeNormalizada(sede);
    // La normalización pudo guardar algo: se anota la versión resultante
    const nueva: CacheLectura = {
      version: `${versionLectura(sede)}|${versionLectura(SEDE_GLOBAL)}`,
      data,
    };
    cache.set(sede, nueva);
    return nueva;
  }
  const { dbPath } = getDbPaths();
  const s = fs.statSync(/*turbopackIgnore: true*/ dbPath, { bigint: true, throwIfNoEntry: false });
  // Se toma antes de leer: si el archivo cambia en medio, la próxima consulta vuelve a leerlo
  const version = s ? `${dbPath}|${s.ino}|${s.size}|${s.mtimeNs}` : "";
  const previa = globalThis.__wallposCacheLectura;
  if (version && previa?.version === version) return previa;

  const nueva: CacheLectura = { version, data: readDb() };
  globalThis.__wallposCacheLectura = nueva;
  return nueva;
}

/**
 * Datos compartidos para consultas frecuentes: solo se vuelven a armar cuando cambiaron.
 * NO modificar lo que devuelve; para guardar cambios usar readDb() y writeDb().
 */
export function leerDbCompartida(): Readonly<DbSchema> {
  return obtenerCacheLectura().data;
}

/**
 * Huella de los datos de la sede: cambia cuando hay algo nuevo que mostrar. Con JSON es el
 * hash del archivo (igual al de getRawDbJson()); con PostgreSQL sale de la versión en
 * memoria, sin recorrer los datos. Las sesiones (entrar, salir, último acceso) no la
 * cambian: un login en otra sede no debe hacer recargar las pantallas de todas; los cambios
 * de usuarios y de sedes sí cuentan.
 */
export function getDbHash(): string {
  if (usaBaseDeDatos()) {
    const sede = sedeActual();
    const globales = `${versionColeccion(SEDE_GLOBAL, "usuarios")}.${versionColeccion(SEDE_GLOBAL, "sedes")}`;
    return crypto
      .createHash("sha256")
      .update(`${huellaArranque()}|${sede}|${versionDatos(sede)}|${globales}`)
      .digest("hex");
  }
  const cache = obtenerCacheLectura();
  cache.hash ??= getRawDbJson().hash;
  return cache.hash;
}

function descripcionMotor(sede: string): string {
  return motorActual() === "pglite" ? `PGlite (sede ${sede})` : `PostgreSQL (sede ${sede})`;
}

export function getDbMetadata() {
  const db = readDb();
  let dbPath = "";
  let sizeBytes = 0;
  let updatedAt: string | null = null;

  if (usaBaseDeDatos()) {
    dbPath = descripcionMotor(sedeActual());
    sizeBytes = Buffer.byteLength(JSON.stringify(db), "utf-8");
    updatedAt = estadoPersistencia().ultimoGuardadoAt;
  } else {
    dbPath = getDbPaths().dbPath;
    try {
      if (fs.existsSync(/*turbopackIgnore: true*/ dbPath)) {
        const stats = fs.statSync(/*turbopackIgnore: true*/ dbPath);
        sizeBytes = stats.size;
        updatedAt = stats.mtime.toISOString();
      }
    } catch {
      // Ignorar error de lectura de metadata
    }
  }

  return {
    dbPath,
    sizeBytes,
    updatedAt,
    resumen: {
      productos: db.productos.length,
      ventas: db.ventas.length,
      gruposAcompanantes: db.gruposAcompanantes.length,
      movimientosCaja: db.movimientosCaja?.length || 0,
      mesas: db.mesas.length,
      ordenes: db.ordenes?.length || 0,
      usuarios: db.usuarios?.length || 0,
      categorias: db.categorias?.length || 0,
    },
  };
}

/**
 * Reemplaza los datos de la sede actual por un respaldo validado. Con PostgreSQL solo la
 * sede: usuarios y sesiones son de todas las sedes y un respaldo viejo borraría al
 * superadmin o a los usuarios creados después. Con el archivo JSON se reemplaza todo, como
 * siempre (salvo usuarios sin contraseña cifrada: vienen de una descarga de la base de datos
 * y se conservan los actuales para no dejar a nadie sin poder entrar).
 */
export function restoreDb(raw: unknown): DbSchema {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("El archivo no contiene un objeto JSON válido.");
  }

  const candidate = raw as Record<string, unknown>;
  if (!Array.isArray(candidate.productos) || !Array.isArray(candidate.ventas)) {
    throw new Error(
      "El archivo no corresponde a un respaldo válido del sistema (faltan 'productos' o 'ventas')."
    );
  }

  const arrayFields = [
    "usuarios",
    "sesiones",
    "categorias",
    "gruposAcompanantes",
    "movimientosCaja",
    "zonas",
    "mesas",
    "elementosPlano",
    "ordenes",
    "historial",
  ] as const;
  for (const field of arrayFields) {
    if (candidate[field] !== undefined && !Array.isArray(candidate[field])) {
      throw new Error(`El campo '${field}' del respaldo tiene un formato inválido.`);
    }
  }

  if (
    candidate.configuracionComanda !== undefined &&
    (candidate.configuracionComanda === null ||
      typeof candidate.configuracionComanda !== "object" ||
      Array.isArray(candidate.configuracionComanda))
  ) {
    throw new Error("La configuración de comanda en el respaldo es inválida.");
  }

  const invalidProducto = candidate.productos.some(
    (p: any) =>
      !p ||
      typeof p !== "object" ||
      typeof p.nombre !== "string" ||
      !Number.isFinite(Number(p.precio)) ||
      Number(p.precio) < 0
  );
  if (invalidProducto) {
    throw new Error("Uno o más productos en el respaldo tienen un formato inválido.");
  }

  const invalidVenta = candidate.ventas.some(
    (v: any) =>
      !v ||
      typeof v !== "object" ||
      !Number.isFinite(Number(v.total)) ||
      Number(v.total) < 0
  );
  if (invalidVenta) {
    throw new Error("Una o más ventas en el respaldo tienen un formato inválido.");
  }

  if (Array.isArray(candidate.movimientosCaja)) {
    const invalidMov = candidate.movimientosCaja.some(
      (m: any) =>
        !m ||
        typeof m !== "object" ||
        (m.tipo !== "ingreso" && m.tipo !== "egreso") ||
        !Number.isFinite(Number(m.monto)) ||
        Number(m.monto) < 0
    );
    if (invalidMov) {
      throw new Error("Uno o más movimientos de caja en el respaldo son inválidos.");
    }
  }

  const { data } = normalizeDbData(candidate);

  if (usaBaseDeDatos()) {
    const sede = sedeActual();
    try {
      // Copia de lo anterior en el disco del servidor, por si el respaldo era el equivocado
      fs.writeFileSync(/*turbopackIgnore: true*/ 
        // turbopackIgnore: la carpeta se decide al ejecutar; sin esto Next empaqueta todo el proyecto
        path.join(/*turbopackIgnore: true*/ carpetaDatos(), `database.bak-${sede.replace(/[^a-zA-Z0-9_-]/g, "_")}.json`),
        JSON.stringify(readDb())
      );
    } catch {
      // No crítico: la restauración sigue
    }
    if (guardarCambios(cambiosDeDb(sede, data, false)) > 0) {
      updateSyncState({ lastModifiedAt: new Date().toISOString() });
    }
    return data;
  }

  const { dbDir, dbPath } = getDbPaths();

  const usuariosSinClave =
    Array.isArray(candidate.usuarios) &&
    candidate.usuarios.some((u) => !u || typeof (u as { passwordHash?: unknown }).passwordHash !== "string");
  if (usuariosSinClave) {
    const actuales = readDbJson();
    data.usuarios = actuales.usuarios;
    data.sesiones = actuales.sesiones;
  }

  if (fs.existsSync(/*turbopackIgnore: true*/ dbPath)) {
    const safetyBackupPath = path.join(/*turbopackIgnore: true*/ dbDir, "database.bak.json");
    fs.copyFileSync(/*turbopackIgnore: true*/ dbPath, safetyBackupPath);
  }

  escribirArchivoAtomico(dbPath, JSON.stringify(data, null, 2));
  updateSyncState({ lastModifiedAt: new Date().toISOString() });
  return data;
}

/**
 * Guarda los datos de la sede actual. Con PostgreSQL actualiza la memoria al instante y
 * encola solo los documentos que cambiaron o se borraron (usuarios y sesiones van aparte,
 * como colecciones globales).
 */
export function writeDb(data: DbSchema) {
  if (usaBaseDeDatos()) {
    if (guardarCambios(cambiosDeDb(sedeActual(), data, true)) > 0) {
      updateSyncState({ lastModifiedAt: new Date().toISOString() });
    }
    return;
  }
  try {
    const { dbPath } = getDbPaths();
    escribirArchivoAtomico(dbPath, JSON.stringify(data, null, 2), { conservarPrevio: true });
    updateSyncState({ lastModifiedAt: new Date().toISOString() });
  } catch (err) {
    console.error("Error writing to database:", err);
    throw new Error("No se pudieron guardar los datos en el disco. Intenta de nuevo.");
  }
}

// ---------- Usuarios y sesiones (compartidos entre sedes) ----------

export interface DatosGlobales {
  usuarios: Usuario[];
  sesiones: SesionUsuario[];
}

declare global {
  var __wallposCacheGlobales: { version: number; data: DatosGlobales } | undefined;
}

/**
 * Copia mutable de usuarios y sesiones. No depende de la sede: el login y la validación de
 * la sesión funcionan aunque haya varias sedes y todavía no se haya elegido una.
 */
export function leerGlobales(): DatosGlobales {
  if (usaBaseDeDatos()) {
    return {
      usuarios: leerDocumentos<Usuario>(SEDE_GLOBAL, "usuarios"),
      sesiones: leerDocumentos<SesionUsuario>(SEDE_GLOBAL, "sesiones"),
    };
  }
  const db = readDb();
  return { usuarios: db.usuarios || [], sesiones: db.sesiones || [] };
}

/** Igual que leerGlobales() pero compartido (no modificar): para consultas de cada petición. */
export function leerGlobalesCompartidos(): Readonly<DatosGlobales> {
  if (usaBaseDeDatos()) {
    const version = versionLectura(SEDE_GLOBAL);
    const previa = globalThis.__wallposCacheGlobales;
    if (previa && previa.version === version) return previa.data;
    const data = leerGlobales();
    globalThis.__wallposCacheGlobales = { version, data };
    return data;
  }
  const db = leerDbCompartida();
  return { usuarios: db.usuarios || [], sesiones: db.sesiones || [] };
}

/** Guarda usuarios y/o sesiones. Lo que no viene no se toca. */
export function guardarGlobales(data: Partial<DatosGlobales>): void {
  if (usaBaseDeDatos()) {
    const cambios: Cambio[] = [];
    for (const col of COLECCIONES_GLOBALES_DB) {
      const arr = data[col];
      if (!Array.isArray(arr)) continue;
      cambios.push({
        sede: SEDE_GLOBAL,
        coleccion: col,
        documentos: arr.map((item) => ({ id: idDocumento(item), datos: item })),
      });
    }
    guardarCambios(cambios);
    return;
  }
  const db = readDb();
  if (data.usuarios) db.usuarios = data.usuarios;
  if (data.sesiones) db.sesiones = data.sesiones;
  writeDb(db);
}

declare global {
  // Con PostgreSQL el estado de sincronización vive en memoria (uno por sede): no vale la
  // pena escribirlo
  var __wallposSyncMemoria: Map<string, CloudSyncState> | undefined;
}

const claveSyncMemoria = () => sedeActualSiHay() ?? SEDE_GLOBAL;

/**
 * Anota el último acceso de una sesión. Con PostgreSQL solo cambia la memoria: se guarda
 * junto al próximo cambio real, así una pantalla abierta sin uso no escribe en la base.
 */
export function anotarUltimoAcceso(sessionId: string, cuando: string): void {
  if (usaBaseDeDatos()) {
    const sesion = leerDocumento<SesionUsuario>(SEDE_GLOBAL, "sesiones", sessionId);
    if (!sesion) return;
    guardarCambios([
      { sede: SEDE_GLOBAL, coleccion: "sesiones", id: sessionId, datos: { ...sesion, ultimoAcceso: cuando } },
    ]);
    return;
  }
  const db = readDb();
  db.sesiones = (db.sesiones || []).map((s) =>
    s._id === sessionId ? { ...s, ultimoAcceso: cuando } : s
  );
  writeDb(db);
}

export function getSyncState(): CloudSyncState {
  if (usaBaseDeDatos()) {
    return { ...(globalThis.__wallposSyncMemoria?.get(claveSyncMemoria()) ?? SYNC_STATE_DEFAULT) };
  }
  try {
    const { syncStatePath } = getDbPaths();
    if (!fs.existsSync(/*turbopackIgnore: true*/ syncStatePath)) {
      return { ...SYNC_STATE_DEFAULT };
    }
    const raw = fs.readFileSync(/*turbopackIgnore: true*/ syncStatePath, "utf-8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...SYNC_STATE_DEFAULT };
    }
    return {
      lastModifiedAt: typeof parsed.lastModifiedAt === "string" ? parsed.lastModifiedAt : null,
      lastSyncedAt: typeof parsed.lastSyncedAt === "string" ? parsed.lastSyncedAt : null,
      lastSyncedHash: typeof parsed.lastSyncedHash === "string" ? parsed.lastSyncedHash : null,
      lastBackupKey: typeof parsed.lastBackupKey === "string" ? parsed.lastBackupKey : null,
      lastError: typeof parsed.lastError === "string" ? parsed.lastError : null,
    };
  } catch {
    return { ...SYNC_STATE_DEFAULT };
  }
}

export function updateSyncState(partial: Partial<CloudSyncState>): CloudSyncState {
  const current = getSyncState();
  const next: CloudSyncState = {
    ...current,
    ...partial,
  };
  if (usaBaseDeDatos()) {
    (globalThis.__wallposSyncMemoria ??= new Map()).set(claveSyncMemoria(), next);
    return next;
  }
  const { syncStatePath } = getDbPaths();
  try {
    fs.writeFileSync(/*turbopackIgnore: true*/ syncStatePath, JSON.stringify(next, null, 2), "utf-8");
  } catch (err) {
    console.error("Error writing sync state:", err);
  }
  return next;
}

/**
 * Datos para descargar como respaldo. Con PostgreSQL la sede activa con solo SUS usuarios,
 * sin contraseñas cifradas y sin sesiones (los tokens de sesión y los usuarios de otras
 * sedes no salen del servidor). Con el archivo JSON, todo como siempre.
 */
export function datosParaDescargar(): DbSchema {
  const db = readDb();
  if (!usaBaseDeDatos()) return db;
  const sede = sedeActual();
  const usuarios = (db.usuarios || [])
    .filter((u) => (Array.isArray(u.sedeIds) ? u.sedeIds.includes(sede) : u.rol !== "superadmin" && sede === SEDE_POR_DEFECTO))
    .map((u) => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { passwordHash, ...publico } = u;
      return publico as Usuario;
    });
  return { ...db, usuarios, sesiones: [] };
}

export function getRawDbJson(): { json: string; hash: string; sizeBytes: number } {
  let json: string;
  if (usaBaseDeDatos()) {
    json = JSON.stringify(readDb(), null, 2);
  } else {
    const { dbPath } = getDbPaths();
    const normalized = readDb();
    json = fs.existsSync(/*turbopackIgnore: true*/ dbPath)
      ? fs.readFileSync(/*turbopackIgnore: true*/ dbPath, "utf-8")
      : JSON.stringify(normalized, null, 2);
  }
  const hash = crypto.createHash("sha256").update(json, "utf-8").digest("hex");
  const sizeBytes = Buffer.byteLength(json, "utf-8");
  return { json, hash, sizeBytes };
}

export function generateId(): string {
  return crypto.randomBytes(12).toString("hex");
}

/** Sigue al código más alto, no a la cantidad: así borrar registros no repite códigos. */
function siguienteCodigo(prefijo: string, existentes: { codigo?: string }[]): string {
  const mayor = existentes.reduce(
    (max, r) => Math.max(max, Number(r.codigo?.match(/^[A-Z]+-(\d+)$/)?.[1]) || 0),
    0
  );
  return `${prefijo}-${String(mayor + 1).padStart(4, "0")}`;
}

export function generateSaleCode(ventas: { codigo?: string }[]): string {
  return siguienteCodigo("VTA", ventas);
}

export function generateOrderCode(ordenes: { codigo?: string }[]): string {
  return siguienteCodigo("ORD", ordenes);
}

/**
 * Quita las zonas, mesas y acompañantes que trae una instalación nueva. Al combinar un disco
 * recién borrado con la nube, reaparecerían los que el restaurante ya eliminó.
 */
export function quitarDatosDeFabrica(db: DbSchema): DbSchema {
  const ajeno = (defecto: { _id: string }[]) => {
    const ids = new Set(defecto.map((x) => x._id));
    return (x: { _id: string }) => !ids.has(x._id);
  };
  const mesaAjena = ajeno(MESAS_DEFECTO);
  return {
    ...db,
    zonas: db.zonas?.filter(ajeno(ZONAS_DEFECTO)),
    mesas: db.mesas.filter((m) => m.estado !== "libre" || mesaAjena(m)),
    gruposAcompanantes: db.gruposAcompanantes.filter(ajeno(ACOMPANANTES_DEFECTO)),
  };
}
