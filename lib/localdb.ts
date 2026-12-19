import fs from "fs";
import os from "os";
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
  const customDir = process.env.WALLPOS_DB_DIR?.trim();
  const appDataPath = process.env.APPDATA || process.env.LOCALAPPDATA || os.tmpdir();
  const dbDir = customDir || path.join(appDataPath, "gestion-mesas-db");

  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  return {
    dbDir,
    dbPath: path.join(dbDir, "database.json"),
    syncStatePath: path.join(dbDir, "sync-state.json"),
  };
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

export function readDb(): DbSchema {
  const { dbPath } = getDbPaths();
  if (!fs.existsSync(dbPath)) {
    const initialData: DbSchema = {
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
}

function obtenerCacheLectura(): CacheLectura {
  const { dbPath } = getDbPaths();
  const s = fs.statSync(dbPath, { bigint: true, throwIfNoEntry: false });
  // Se toma antes de leer: si el archivo cambia en medio, la próxima consulta vuelve a leerlo
  const version = s ? `${dbPath}|${s.ino}|${s.size}|${s.mtimeNs}` : "";
  const previa = globalThis.__wallposCacheLectura;
  if (version && previa?.version === version) return previa;

  const nueva: CacheLectura = { version, data: readDb() };
  globalThis.__wallposCacheLectura = nueva;
  return nueva;
}

/**
 * Datos compartidos para consultas frecuentes: el archivo solo se procesa cuando cambió.
 * NO modificar lo que devuelve; para guardar cambios usar readDb() y writeDb().
 */
export function leerDbCompartida(): Readonly<DbSchema> {
  return obtenerCacheLectura().data;
}

/** Hash del archivo de datos, igual al de getRawDbJson() pero sin releerlo si no cambió. */
export function getDbHash(): string {
  const cache = obtenerCacheLectura();
  cache.hash ??= getRawDbJson().hash;
  return cache.hash;
}

export function getDbMetadata() {
  const { dbPath } = getDbPaths();
  const db = readDb();
  let sizeBytes = 0;
  let updatedAt: string | null = null;

  try {
    if (fs.existsSync(dbPath)) {
      const stats = fs.statSync(dbPath);
      sizeBytes = stats.size;
      updatedAt = stats.mtime.toISOString();
    }
  } catch {
    // Ignorar error de lectura de metadata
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
  const { dbDir, dbPath } = getDbPaths();

  if (fs.existsSync(dbPath)) {
    const safetyBackupPath = path.join(dbDir, "database.bak.json");
    fs.copyFileSync(dbPath, safetyBackupPath);
  }

  escribirArchivoAtomico(dbPath, JSON.stringify(data, null, 2));
  updateSyncState({ lastModifiedAt: new Date().toISOString() });
  return data;
}

export function writeDb(data: DbSchema) {
  try {
    const { dbPath } = getDbPaths();
    escribirArchivoAtomico(dbPath, JSON.stringify(data, null, 2), { conservarPrevio: true });
    updateSyncState({ lastModifiedAt: new Date().toISOString() });
  } catch (err) {
    console.error("Error writing to database:", err);
    throw new Error("No se pudieron guardar los datos en el disco. Intenta de nuevo.");
  }
}

export function getSyncState(): CloudSyncState {
  try {
    const { syncStatePath } = getDbPaths();
    if (!fs.existsSync(syncStatePath)) {
      return { ...SYNC_STATE_DEFAULT };
    }
    const raw = fs.readFileSync(syncStatePath, "utf-8");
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
  const { syncStatePath } = getDbPaths();
  const current = getSyncState();
  const next: CloudSyncState = {
    ...current,
    ...partial,
  };
  try {
    fs.writeFileSync(syncStatePath, JSON.stringify(next, null, 2), "utf-8");
  } catch (err) {
    console.error("Error writing sync state:", err);
  }
  return next;
}

export function getRawDbJson(): { json: string; hash: string; sizeBytes: number } {
  const { dbPath } = getDbPaths();
  const normalized = readDb();
  const json = fs.existsSync(dbPath)
    ? fs.readFileSync(dbPath, "utf-8")
    : JSON.stringify(normalized, null, 2);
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
