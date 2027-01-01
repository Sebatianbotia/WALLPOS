import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  DeleteObjectsCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import crypto from "crypto";
import zlib from "zlib";
import {
  readDb,
  getDbHash,
  getRawDbJson,
  getSyncState,
  updateSyncState,
  restoreDb,
  quitarDatosDeFabrica,
} from "@/lib/localdb";
import { mergeDbSchemas } from "@/lib/dbMerge";
import {
  combinarObsequios,
  guardarEstadoNube,
  guardarObsequios,
  leerEstadoNube,
  leerObsequios,
  leerObsequiosCrudo,
} from "@/lib/obsequiosStore";
import { CloudBackupFile, CloudBackupStatus, DbSchema } from "@/types";
import {
  SEDE_GLOBAL,
  SEDE_POR_DEFECTO,
  enSede,
  estadoPersistencia,
  listarSedes,
  mensajeRechazados,
  rolDelContexto,
  sedeActual,
  usaBaseDeDatos,
  versionDatos,
  type EstadoPersistencia,
} from "@/lib/almacen";

const LATEST_KEY = "backups/database-latest.json";
const HISTORY_PREFIX = "backups/historial/";
const MAX_HISTORY_FILES = 30;
const MAX_BACKUP_BYTES = 50 * 1024 * 1024; // 50 MB límite de seguridad
const R2_TIMEOUT_MS = 12000;

// Solo se permiten claves generadas bajo este esquema estricto
const ALLOWED_BACKUP_KEY_REGEX =
  /^backups\/(database-latest\.json|historial\/database-\d{4}-\d{2}-\d{2}\.json)$/;

// En globalThis: Next carga este módulo por separado en cada ruta y en el arranque
declare global {
  var __wallposSyncEnCurso: { db: boolean; obsequios: boolean } | undefined;
}
const enCurso = (globalThis.__wallposSyncEnCurso ??= { db: false, obsequios: false });

/**
 * La copia del día pesa lo mismo que la base: con los cambios ya a salvo en el respaldo
 * principal, basta con actualizarla cada tanto. Render cobra cada byte que sale.
 */
const COPIA_DIARIA_CADA_MS = 10 * 60_000;

declare global {
  var __wallposRespaldo:
    | {
        crudo?: string;
        huella?: string;
        diaria?: { clave: string; huella: string; at: number };
      }
    | undefined;
}
const memoria = (globalThis.__wallposRespaldo ??= {});

/**
 * Huella de lo que vale la pena respaldar. Cada sesión abierta anota su último acceso una vez
 * por minuto: ese dato solo no justifica subir la base entera a la nube.
 */
export function huellaRespaldo(json: string, hashCrudo: string): string {
  if (memoria.crudo === hashCrudo && memoria.huella) return memoria.huella;
  let base = json;
  try {
    const db = JSON.parse(json);
    if (Array.isArray(db?.sesiones)) {
      db.sesiones = db.sesiones.map((s: Record<string, unknown>) => {
        const copia = { ...s };
        delete copia.ultimoAcceso;
        return copia;
      });
    }
    base = JSON.stringify(db);
  } catch {
    // Si no se puede leer, cualquier cambio en el archivo cuenta
  }
  const huella = crypto.createHash("sha256").update(base, "utf-8").digest("hex");
  memoria.crudo = hashCrudo;
  memoria.huella = huella;
  return huella;
}

function baseParaRespaldo(): { json: string; hash: string; sizeBytes: number } {
  const crudo = getRawDbJson();
  return { ...crudo, hash: huellaRespaldo(crudo.json, crudo.hash) };
}

function huellaActual(): string {
  const crudo = getDbHash();
  if (memoria.crudo === crudo && memoria.huella) return memoria.huella;
  return baseParaRespaldo().hash;
}

/** Se sube comprimido: la base es texto y queda unas diez veces más liviana. */
function contenidoComprimido(json: string) {
  return {
    Body: zlib.gzipSync(Buffer.from(json, "utf-8")),
    ContentType: "application/json; charset=utf-8",
    ContentEncoding: "gzip",
  };
}

/** Lee un respaldo comprimido o uno de antes, sin comprimir. */
async function leerRespaldo(body: { transformToByteArray(): Promise<Uint8Array> }): Promise<string> {
  const excede = () => new Error("El respaldo remoto excede el tamaño máximo permitido.");
  const bytes = Buffer.from(await body.transformToByteArray());
  if (bytes.length > MAX_BACKUP_BYTES) throw excede();
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes.toString("utf-8");
  try {
    return zlib.gunzipSync(bytes, { maxOutputLength: MAX_BACKUP_BYTES }).toString("utf-8");
  } catch (err) {
    if (err instanceof RangeError) throw excede();
    throw new Error("El respaldo remoto no es un respaldo válido.");
  }
}

interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
}

function getR2Config(): R2Config | null {
  const accountId = (process.env.ACCOUNT_ID || process.env.R2_ACCOUNT_ID || "").trim();
  const accessKeyId = (process.env.ACCESS_KEY || process.env.R2_ACCESS_KEY || "").trim();
  const secretAccessKey = (
    process.env.SECRET_ACCESS_KEY ||
    process.env.R2_SECRET_ACCESS_KEY ||
    ""
  ).trim();
  const bucketName = (process.env.BUCKET_NAME || process.env.R2_BUCKET_NAME || "").trim();

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName) {
    return null;
  }

  // Validación estricta para prevenir inyección de URL/host (SSRF)
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(accountId)) {
    return null;
  }

  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucketName)) {
    return null;
  }

  return { accountId, accessKeyId, secretAccessKey, bucketName };
}

export function isR2Configured(): boolean {
  return getR2Config() !== null;
}

function createR2Client(cfg: R2Config): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
    maxAttempts: 2,
  });
}

function sanitizeR2Error(err: unknown): string {
  const anyErr = err as {
    name?: string;
    code?: string;
    message?: string;
    $metadata?: { httpStatusCode?: number };
  };

  const code = String(anyErr?.code || anyErr?.name || "");
  const msg = String(anyErr?.message || "");
  const status = anyErr?.$metadata?.httpStatusCode;

  if (
    code === "ENOTFOUND" ||
    code === "EAI_AGAIN" ||
    code === "ETIMEDOUT" ||
    code === "ECONNREFUSED" ||
    code === "ECONNRESET" ||
    code === "TimeoutError" ||
    code === "AbortError" ||
    msg.includes("fetch failed") ||
    msg.includes("network") ||
    msg.includes("ENOTFOUND") ||
    msg.includes("ETIMEDOUT")
  ) {
    return "Sin conexión a internet o no se pudo contactar con la nube. Los datos siguen seguros en local.";
  }

  if (
    status === 401 ||
    status === 403 ||
    code === "AccessDenied" ||
    code === "InvalidAccessKeyId" ||
    code === "SignatureDoesNotMatch"
  ) {
    return "Error de autenticación con Cloudflare R2. Verifica las credenciales en el servidor.";
  }

  if (status === 404 || code === "NoSuchBucket" || code === "NoSuchKey") {
    return "El bucket o archivo solicitado no existe en Cloudflare R2.";
  }

  return "No se pudo completar la operación con el respaldo en la nube.";
}

function getDailySnapshotKey(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${HISTORY_PREFIX}database-${stamp}.json`;
}

export function getCloudBackupStatus(): CloudBackupStatus & { almacen?: EstadoPersistencia } {
  const configured = isR2Configured();
  if (usaBaseDeDatos()) return estadoConBaseDeDatos(configured);
  const syncState = getSyncState();
  const hash = huellaActual();
  const estadoObsequios = leerEstadoNube();
  let obsequiosPendientes = true;
  try {
    const obsequios = leerObsequiosCrudo();
    obsequiosPendientes = Boolean(obsequios && obsequios.hash !== estadoObsequios.hash);
  } catch {
    // Archivo ilegible: se informa como pendiente sin frenar el respaldo principal
  }

  return {
    configured,
    pendingSync:
      !syncState.lastSyncedHash ||
      syncState.lastSyncedHash !== hash ||
      obsequiosPendientes,
    lastModifiedAt: syncState.lastModifiedAt,
    lastSyncedAt: syncState.lastSyncedAt,
    lastBackupKey: syncState.lastBackupKey,
    lastError: syncState.lastError || estadoObsequios.error,
  };
}

async function cleanupOldSnapshots(
  client: S3Client,
  bucketName: string,
  prefijo = HISTORY_PREFIX,
  claveValida = ALLOWED_BACKUP_KEY_REGEX
): Promise<void> {
  try {
    const listed = await client.send(
      new ListObjectsV2Command({
        Bucket: bucketName,
        Prefix: prefijo,
        MaxKeys: 200,
      }),
      { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) }
    );

    const items = (listed.Contents || [])
      .filter((o) => o.Key && claveValida.test(o.Key))
      .sort((a, b) => {
        const ta = a.LastModified ? a.LastModified.getTime() : 0;
        const tb = b.LastModified ? b.LastModified.getTime() : 0;
        return tb - ta;
      });

    if (items.length <= MAX_HISTORY_FILES) return;

    const toDelete = items
      .slice(MAX_HISTORY_FILES)
      .map((o) => ({ Key: o.Key as string }));

    if (toDelete.length > 0) {
      await client.send(
        new DeleteObjectsCommand({
          Bucket: bucketName,
          Delete: { Objects: toDelete, Quiet: true },
        }),
        { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) }
      );
    }
  } catch {
    // Limpieza no crítica: si falla no invalida el respaldo recién subido
  }
}

export async function syncBackupToR2(options?: {
  force?: boolean;
}): Promise<{
  synced: boolean;
  skipped?: boolean;
  offline?: boolean;
  status: CloudBackupStatus;
  message: string;
}> {
  const cfg = getR2Config();
  if (!cfg) {
    return {
      synced: false,
      status: getCloudBackupStatus(),
      message: "El respaldo en la nube (R2) no está configurado.",
    };
  }

  // Con PostgreSQL los datos ya están a salvo en la base: solo se deja la copia del día
  if (usaBaseDeDatos()) return exportarCopiaSede(cfg, sedeActual(), Boolean(options?.force));

  // Un equipo que nunca leyó la nube (ej. disco recién borrado) no puede subir a ciegas:
  // reemplazaría el respaldo real por una base vacía. Primero se combina con lo remoto.
  if (!getSyncState().lastSyncedHash) {
    return reconcileWithR2();
  }

  if (enCurso.db) {
    return {
      synced: false,
      skipped: true,
      status: getCloudBackupStatus(),
      message: "Ya hay una sincronización en curso.",
    };
  }

  enCurso.db = true;

  try {
    const { json, hash, sizeBytes } = baseParaRespaldo();
    if (sizeBytes > MAX_BACKUP_BYTES) {
      throw new Error("El tamaño de la base de datos excede el límite permitido.");
    }

    const currentState = getSyncState();
    const dailyKey = getDailySnapshotKey();
    const ahoraMs = Date.now();
    const diaria = memoria.diaria;
    const subirPrincipal = Boolean(options?.force) || currentState.lastSyncedHash !== hash;
    const subirDiaria =
      Boolean(options?.force) ||
      !diaria ||
      diaria.clave !== dailyKey ||
      (diaria.huella !== hash && ahoraMs - diaria.at >= COPIA_DIARIA_CADA_MS);
    if (!subirPrincipal && !subirDiaria) {
      return {
        synced: false,
        skipped: true,
        status: getCloudBackupStatus(),
        message: "La nube ya cuenta con la versión más reciente.",
      };
    }

    const client = createR2Client(cfg);
    const nowIso = new Date().toISOString();
    const contenido = contenidoComprimido(json);

    // 1. Subir última versión (para restauración rápida con 1 clic)
    if (subirPrincipal) {
      await client.send(
        new PutObjectCommand({
          Bucket: cfg.bucketName,
          Key: LATEST_KEY,
          ...contenido,
          Metadata: {
            sha256: hash,
            syncedat: nowIso,
          },
        }),
        { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) }
      );
    }

    // 2. Actualizar la copia del día y mantener solo los últimos 30 días
    if (subirDiaria) {
      await client.send(
        new PutObjectCommand({
          Bucket: cfg.bucketName,
          Key: dailyKey,
          ...contenido,
          Metadata: {
            sha256: hash,
            syncedat: nowIso,
          },
        }),
        { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) }
      );
      memoria.diaria = { clave: dailyKey, huella: hash, at: ahoraMs };
      await cleanupOldSnapshots(client, cfg.bucketName);
    }

    updateSyncState({
      lastSyncedAt: nowIso,
      lastSyncedHash: hash,
      lastBackupKey: LATEST_KEY,
      lastError: null,
    });

    return {
      synced: true,
      status: getCloudBackupStatus(),
      message: "Respaldo sincronizado correctamente en Cloudflare R2.",
    };
  } catch (err) {
    const safeMsg = sanitizeR2Error(err);
    updateSyncState({ lastError: safeMsg });
    const isOffline =
      safeMsg.includes("Sin conexión") || safeMsg.includes("contactar con la nube");
    return {
      synced: false,
      offline: isOffline,
      status: getCloudBackupStatus(),
      message: safeMsg,
    };
  } finally {
    enCurso.db = false;
  }
}

/** Quién pide el respaldo: de eso depende si ve los respaldos de antes de la base de datos. */
export interface OpcionesRespaldoNube {
  esSuperadmin?: boolean;
}

/**
 * Los respaldos de antes de la base de datos (backups/database-latest.json y el historial
 * viejo) son la base completa de la sede principal: con PostgreSQL solo el superadmin los ve
 * y solo se pueden restaurar sobre la sede principal. Con el archivo JSON son los de siempre.
 */
function puedeUsarRespaldosViejos(opciones: OpcionesRespaldoNube): boolean {
  if (!usaBaseDeDatos()) return true;
  return Boolean(opciones.esSuperadmin) && sedeActual() === SEDE_POR_DEFECTO;
}

export async function listCloudBackups(opciones: OpcionesRespaldoNube = {}): Promise<CloudBackupFile[]> {
  const cfg = getR2Config();
  if (!cfg) {
    throw new Error("El respaldo en la nube (R2) no está configurado.");
  }

  const client = createR2Client(cfg);
  try {
    const listed = await client.send(
      new ListObjectsV2Command({
        Bucket: cfg.bucketName,
        Prefix: "backups/",
        MaxKeys: 50,
      }),
      { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) }
    );

    const files: CloudBackupFile[] = usaBaseDeDatos() ? await listarCopiasSede(client, cfg) : [];
    const viejos = puedeUsarRespaldosViejos(opciones);
    for (const item of viejos ? listed.Contents || [] : []) {
      const key = item.Key || "";
      if (!ALLOWED_BACKUP_KEY_REGEX.test(key)) continue;

      const isLatest = key === LATEST_KEY;
      const dateMatch = key.match(/database-(\d{4}-\d{2}-\d{2})\.json$/);
      const label = usaBaseDeDatos()
        ? `Respaldo anterior a la base de datos${dateMatch ? ` (${dateMatch[1]})` : " (último)"}`
        : isLatest
          ? "Último respaldo automático (más reciente)"
          : dateMatch
            ? `Copia del día ${dateMatch[1]}`
            : key;

      files.push({
        key,
        label,
        lastModified: item.LastModified ? item.LastModified.toISOString() : "",
        sizeBytes: item.Size || 0,
        esReciente: isLatest && !usaBaseDeDatos(),
      });
    }

    files.sort((a, b) => {
      if (a.esReciente && !b.esReciente) return -1;
      if (!a.esReciente && b.esReciente) return 1;
      return (
        new Date(b.lastModified || 0).getTime() - new Date(a.lastModified || 0).getTime()
      );
    });

    return files;
  } catch (err) {
    throw new Error(sanitizeR2Error(err));
  }
}

export async function restoreBackupFromR2(key: string, opciones: OpcionesRespaldoNube = {}): Promise<{
  restored: DbSchema;
  resumen: {
    productos: number;
    ventas: number;
    gruposAcompanantes: number;
    movimientosCaja: number;
    mesas: number;
  };
}> {
  const cfg = getR2Config();
  if (!cfg) {
    throw new Error("El respaldo en la nube (R2) no está configurado.");
  }

  const conBase = usaBaseDeDatos();
  // Con PostgreSQL solo se restauran copias de la sede activa o respaldos de antes (migración)
  const claveValida =
    typeof key === "string" &&
    ((ALLOWED_BACKUP_KEY_REGEX.test(key) && puedeUsarRespaldosViejos(opciones)) ||
      (conBase && claveCopiaSedeValida(sedeActual()).test(key)));
  if (!claveValida) {
    throw new Error("Identificador de respaldo en la nube inválido.");
  }

  const client = createR2Client(cfg);

  try {
    const response = await client.send(
      new GetObjectCommand({
        Bucket: cfg.bucketName,
        Key: key,
      }),
      { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) }
    );

    if (response.ContentLength && response.ContentLength > MAX_BACKUP_BYTES) {
      throw new Error("El respaldo remoto excede el tamaño máximo permitido.");
    }

    if (!response.Body) {
      throw new Error("El respaldo remoto está vacío.");
    }

    const text = await leerRespaldo(response.Body);

    const parsed = JSON.parse(text);
    // restoreDb valida esquema, protege contra prototype pollution y guarda database.bak.json
    const restored = restoreDb(parsed);

    if (conBase) {
      // La copia de la sede trae sus obsequios; un respaldo de antes no, y se dejan como están
      const obsequios = parsed?.obsequios;
      if (obsequios && typeof obsequios === "object" && Array.isArray(obsequios.registros)) {
        guardarObsequios(combinarObsequios({ productosObsequio: [], registros: [], ultimoConsecutivo: 0 }, JSON.stringify(obsequios)));
      }
      updateSyncState({ lastBackupKey: key, lastError: null });
      return {
        restored,
        resumen: {
          productos: restored.productos.length,
          ventas: restored.ventas.length,
          gruposAcompanantes: restored.gruposAcompanantes.length,
          movimientosCaja: restored.movimientosCaja?.length || 0,
          mesas: restored.mesas.length,
        },
      };
    }

    const { hash } = baseParaRespaldo();
    updateSyncState({
      lastSyncedAt: new Date().toISOString(),
      lastSyncedHash: hash,
      lastBackupKey: key,
      lastError: null,
    });

    return {
      restored,
      resumen: {
        productos: restored.productos.length,
        ventas: restored.ventas.length,
        gruposAcompanantes: restored.gruposAcompanantes.length,
        movimientosCaja: restored.movimientosCaja?.length || 0,
        mesas: restored.mesas.length,
      },
    };
  } catch (err: any) {
    if (
      err?.message?.includes("respaldo válido") ||
      err?.message?.includes("inválido") ||
      err?.message?.includes("inválida") ||
      err?.message?.includes("excede")
    ) {
      throw err;
    }
    throw new Error(sanitizeR2Error(err));
  }
}

/**
 * Sincronización bidireccional con R2 para mantener consistencia entre terminales (Mesero / Admin).
 * 1. Consulta metadata del último respaldo en la nube.
 * 2. Si la nube tiene cambios remotos distintos a nuestro último hash sincronizado, descarga y combina (merge).
 * 3. Si el resultado local/combinado difiere del remoto, sube la versión actualizada a la nube.
 */
export async function reconcileWithR2(): Promise<{
  synced: boolean;
  pulled: boolean;
  pushed: boolean;
  offline?: boolean;
  status: CloudBackupStatus;
  message: string;
}> {
  const cfg = getR2Config();
  if (!cfg) {
    return {
      synced: false,
      pulled: false,
      pushed: false,
      status: getCloudBackupStatus(),
      message: "El respaldo en la nube (R2) no está configurado.",
    };
  }

  if (usaBaseDeDatos()) {
    return {
      synced: true,
      pulled: false,
      pushed: false,
      status: getCloudBackupStatus(),
      message: "Los datos se guardan en la base de datos: no hace falta combinarlos con la nube.",
    };
  }

  if (enCurso.db) {
    return {
      synced: false,
      pulled: false,
      pushed: false,
      status: getCloudBackupStatus(),
      message: "Ya hay una sincronización en curso.",
    };
  }

  enCurso.db = true;
  let pulled = false;
  let pushed = false;

  try {
    const client = createR2Client(cfg);
    const localState = getSyncState();
    const { hash: localHash } = baseParaRespaldo();

    let remoteHash: string | null = null;
    let remoteSyncedAt: string | null = null;
    let remoteExists = true;

    try {
      const head = await client.send(
        new HeadObjectCommand({ Bucket: cfg.bucketName, Key: LATEST_KEY }),
        { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) }
      );
      remoteHash = head.Metadata?.sha256 || null;
      remoteSyncedAt =
        head.Metadata?.syncedat ||
        (head.LastModified ? head.LastModified.toISOString() : null);
    } catch (err: any) {
      const status = err?.$metadata?.httpStatusCode;
      if (status === 404 || err?.name === "NotFound" || err?.Code === "NoSuchKey") {
        remoteExists = false;
      } else {
        throw err;
      }
    }

    if (remoteExists && remoteHash && remoteHash === localHash) {
      updateSyncState({
        lastSyncedAt: new Date().toISOString(),
        lastSyncedHash: localHash,
        lastBackupKey: LATEST_KEY,
        lastError: null,
      });
      return {
        synced: true,
        pulled: false,
        pushed: false,
        status: getCloudBackupStatus(),
        message: "Sincronizado con la nube.",
      };
    }

    // Si existe un estado remoto distinto al último hash conocido, descargar y hacer merge
    if (remoteExists && (!remoteHash || remoteHash !== localState.lastSyncedHash)) {
      const resp = await client.send(
        new GetObjectCommand({ Bucket: cfg.bucketName, Key: LATEST_KEY }),
        { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) }
      );
      if (resp.Body) {
        const remoteDb = JSON.parse(await leerRespaldo(resp.Body)) as DbSchema;
        const localDb = localState.lastSyncedHash ? readDb() : quitarDatosDeFabrica(readDb());
        const remoteNewer =
          !localState.lastSyncedHash ||
          !localState.lastModifiedAt ||
          (remoteSyncedAt &&
            new Date(remoteSyncedAt).getTime() >=
              new Date(localState.lastModifiedAt).getTime());

        const merged = mergeDbSchemas(localDb, remoteDb, Boolean(remoteNewer));
        restoreDb(merged);
        pulled = true;
      }
    }

    const { json: finalJson, hash: finalHash, sizeBytes } = baseParaRespaldo();
    if (sizeBytes > MAX_BACKUP_BYTES) {
      throw new Error("El tamaño de la base de datos excede el límite permitido.");
    }

    if (!remoteExists || finalHash !== remoteHash) {
      const nowIso = new Date().toISOString();
      await client.send(
        new PutObjectCommand({
          Bucket: cfg.bucketName,
          Key: LATEST_KEY,
          ...contenidoComprimido(finalJson),
          Metadata: {
            sha256: finalHash,
            syncedat: nowIso,
          },
        }),
        { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) }
      );
      pushed = true;
    }

    updateSyncState({
      lastSyncedAt: new Date().toISOString(),
      lastSyncedHash: finalHash,
      lastBackupKey: LATEST_KEY,
      lastError: null,
    });

    return {
      synced: true,
      pulled,
      pushed,
      status: getCloudBackupStatus(),
      message: pulled
        ? "Datos combinados y sincronizados con la nube."
        : "Cambios subidos a la nube.",
    };
  } catch (err) {
    const safeMsg = sanitizeR2Error(err);
    updateSyncState({ lastError: safeMsg });
    const isOffline =
      safeMsg.includes("Sin conexión") || safeMsg.includes("contactar con la nube");
    return {
      synced: false,
      pulled,
      pushed,
      offline: isOffline,
      status: getCloudBackupStatus(),
      message: safeMsg,
    };
  } finally {
    enCurso.db = false;
  }
}

/**
 * Genera una Presigned URL (PUT) para que el navegador suba un Blob (PDF, Excel, CSV)
 * directamente a Cloudflare R2 sin pasar el archivo binario por el servidor.
 */
export async function generarPresignedUrlSubida(
  fileName: string,
  contentType: string
): Promise<{ url: string; key: string }> {
  const cfg = getR2Config();
  if (!cfg) {
    throw new Error("El respaldo en la nube (R2) no está configurado.");
  }

  const safeName = fileName
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^_+/, "")
    .slice(0, 120);
  if (!safeName) {
    throw new Error("Nombre de archivo inválido.");
  }

  const fecha = new Date().toISOString().slice(0, 10);
  const key = `reportes/${fecha}/${safeName}`;

  const client = createR2Client(cfg);
  const command = new PutObjectCommand({
    Bucket: cfg.bucketName,
    Key: key,
    ContentType: contentType || "application/octet-stream",
  });

  const url = await getSignedUrl(client, command, { expiresIn: 300 });
  return { url, key };
}

const OBSEQUIOS_KEY = "backups/obsequios-latest.json";
const OBSEQUIOS_HISTORY_PREFIX = "backups/obsequios-historial/";

/**
 * Respalda los obsequios si cambiaron. Un equipo que nunca leyó la nube (ej. disco recién
 * borrado) primero recupera lo que haya en ella, y mientras no pueda leerla no sube nada.
 * Devuelve false si quedó pendiente.
 */
export async function syncObsequiosToR2(): Promise<boolean> {
  // Con PostgreSQL los obsequios viajan dentro de la copia diaria de cada sede
  if (usaBaseDeDatos()) return true;
  const cfg = getR2Config();
  if (!cfg || enCurso.obsequios) return false;
  enCurso.obsequios = true;
  try {
    const client = createR2Client(cfg);

    if (!leerEstadoNube().hash) {
      let remoto: string | undefined;
      try {
        const res = await client.send(
          new GetObjectCommand({ Bucket: cfg.bucketName, Key: OBSEQUIOS_KEY }),
          { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) }
        );
        remoto = (await res.Body?.transformToString("utf-8")) || "";
      } catch (err) {
        const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
        if (e?.name !== "NoSuchKey" && e?.$metadata?.httpStatusCode !== 404) throw err;
      }
      if (remoto !== undefined) guardarObsequios(combinarObsequios(leerObsequios(), remoto));
      else if (!leerObsequiosCrudo()) guardarEstadoNube({ hash: "sin-datos", error: null });
    }

    // Se repite si registraron otro obsequio mientras se subía el anterior
    for (;;) {
      const actual = leerObsequiosCrudo();
      if (!actual || leerEstadoNube().hash === actual.hash) break;
      const fecha = new Date().toISOString().slice(0, 10);
      for (const Key of [OBSEQUIOS_KEY, `${OBSEQUIOS_HISTORY_PREFIX}obsequios-${fecha}.json`]) {
        await client.send(
          new PutObjectCommand({
            Bucket: cfg.bucketName,
            Key,
            Body: actual.json,
            ContentType: "application/json; charset=utf-8",
          }),
          { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) }
        );
      }
      guardarEstadoNube({ hash: actual.hash, error: null });
      await cleanupOldSnapshots(
        client,
        cfg.bucketName,
        OBSEQUIOS_HISTORY_PREFIX,
        /^backups\/obsequios-historial\/obsequios-\d{4}-\d{2}-\d{2}\.json$/
      );
    }
    return true;
  } catch (err) {
    console.error("[r2] No se pudieron respaldar los obsequios:", err);
    guardarEstadoNube({ error: `Obsequios: ${sanitizeR2Error(err)}` });
    return false;
  } finally {
    enCurso.obsequios = false;
  }
}

// ---------- Motor PostgreSQL: copia diaria comprimida por sede ----------

const PREFIJO_SEDES = "backups/sedes/";
/** La base ya guarda cada cambio: la copia en R2 es un seguro, basta con una cada 6 horas. */
const COPIA_SEDE_CADA_MS = 6 * 60 * 60_000;

const escaparRegex = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function claveCopiaSedeValida(sedeId: string): RegExp {
  return new RegExp(`^${escaparRegex(PREFIJO_SEDES + sedeId)}/database-\\d{4}-\\d{2}-\\d{2}\\.json$`);
}

function claveCopiaSede(sedeId: string, date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${PREFIJO_SEDES}${sedeId}/database-${stamp}.json`;
}

declare global {
  var __wallposCopiasSede:
    | Map<string, { clave: string; version: string; at: number; error: string | null }>
    | undefined;
}
const copiasSede = (globalThis.__wallposCopiasSede ??= new Map());

/**
 * Lo que un admin ve del estado de la base: solo los documentos apartados y el error de guardado
 * de SU sede (los de otras sedes o los globales no le tocan ni los puede arreglar). El superadmin
 * (o una tarea interna sin petición) ve todo.
 */
function estadoParaQuienPregunta(almacen: EstadoPersistencia, sede: string | null): EstadoPersistencia {
  const rol = rolDelContexto();
  if (!rol || rol === "superadmin") return almacen;
  const rechazados = almacen.rechazados.filter((r) => r.sede === sede);
  const errorDeCola = almacen.ultimoError && almacen.fallosSeguidos > 0 ? almacen.ultimoError : null;
  const colaMia = errorDeCola !== null && sede !== null && almacen.ultimoErrorSedes.includes(sede);
  const ultimoError = colaMia ? errorDeCola : mensajeRechazados(rechazados);
  return {
    ...almacen,
    rechazados,
    ultimoError,
    ultimoErrorAt: ultimoError ? (colaMia ? almacen.ultimoErrorAt : (rechazados.at(-1)?.at ?? null)) : null,
    ultimoErrorSedes: ultimoError && sede ? [sede] : [],
  };
}

function estadoConBaseDeDatos(configured: boolean): CloudBackupStatus & { almacen: EstadoPersistencia } {
  let sede: string | null = null;
  try {
    sede = sedeActual();
  } catch {
    // Sin sede definida: se informa solo el estado de la base
  }
  const almacen = estadoParaQuienPregunta(estadoPersistencia(), sede);
  const copia = sede ? copiasSede.get(sede) : undefined;
  return {
    configured,
    // Pendiente = cambios que aún no llegan a la base de datos
    pendingSync: almacen.pendientes > 0,
    lastModifiedAt: getSyncState().lastModifiedAt,
    lastSyncedAt: almacen.ultimoGuardadoAt,
    lastBackupKey: copia?.clave ?? null,
    lastError: almacen.ultimoError || copia?.error || null,
    almacen,
  };
}

const versionCopia = (sedeId: string) => `${versionDatos(sedeId)}|${versionDatos(SEDE_GLOBAL)}`;

/** Sube la copia del día de una sede si cambió y pasaron 6 h desde la anterior (o si force). */
async function exportarCopiaSede(
  cfg: R2Config,
  sedeId: string,
  force: boolean
): Promise<{ synced: boolean; skipped?: boolean; offline?: boolean; status: CloudBackupStatus; message: string }> {
  const previa = copiasSede.get(sedeId);
  const version = versionCopia(sedeId);
  const ahora = Date.now();
  if (
    !force &&
    previa &&
    (previa.version === version || ahora - previa.at < COPIA_SEDE_CADA_MS)
  ) {
    return {
      synced: false,
      skipped: true,
      status: getCloudBackupStatus(),
      message: "La copia del día ya está al día.",
    };
  }
  const llave = `sede:${sedeId}`;
  if (enCurso.db) {
    return { synced: false, skipped: true, status: getCloudBackupStatus(), message: "Ya hay una copia en curso." };
  }
  enCurso.db = true;
  try {
    const json = enSede(sedeId, () =>
      JSON.stringify({
        ...readDb(),
        obsequios: leerObsequios(),
        sede: listarSedes().find((s) => s._id === sedeId) ?? { _id: sedeId },
        exportadoAt: new Date(ahora).toISOString(),
      })
    );
    if (Buffer.byteLength(json, "utf-8") > MAX_BACKUP_BYTES) {
      throw new Error("El tamaño de la base de datos excede el límite permitido.");
    }
    // La huella no incluye la fecha de exportación: así se reconoce una copia idéntica
    const huella = crypto
      .createHash("sha256")
      .update(json.replace(/,"exportadoAt":"[^"]*"}$/, "}"), "utf-8")
      .digest("hex");
    const Key = claveCopiaSede(sedeId);
    const client = createR2Client(cfg);

    if (!force && !previa) {
      // Recién arrancado: si la copia de hoy ya es idéntica no se vuelve a subir
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket: cfg.bucketName, Key }), {
          abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS),
        });
        if (head.Metadata?.sha256 === huella) {
          copiasSede.set(sedeId, { clave: Key, version, at: ahora, error: null });
          return { synced: true, skipped: true, status: getCloudBackupStatus(), message: "La copia del día ya está al día." };
        }
      } catch {
        // No existe todavía (o no se pudo consultar): se sube
      }
    }

    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key,
        ...contenidoComprimido(json),
        Metadata: { sha256: huella, syncedat: new Date(ahora).toISOString(), sede: sedeId },
      }),
      { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) }
    );
    copiasSede.set(sedeId, { clave: Key, version, at: ahora, error: null });
    await cleanupOldSnapshots(client, cfg.bucketName, `${PREFIJO_SEDES}${sedeId}/`, claveCopiaSedeValida(sedeId));
    return { synced: true, status: getCloudBackupStatus(), message: "Copia del día guardada en Cloudflare R2." };
  } catch (err) {
    const safeMsg = (err as Error)?.message?.includes("excede") ? (err as Error).message : sanitizeR2Error(err);
    const actual = copiasSede.get(sedeId);
    copiasSede.set(sedeId, {
      clave: actual?.clave ?? "",
      version: actual?.version ?? "",
      // Se reintenta en la próxima revisión, sin esperar 6 h
      at: 0,
      error: `Copia diaria: ${safeMsg}`,
    });
    console.warn(`[r2] No se pudo subir la copia de ${llave}: ${safeMsg}`);
    const isOffline = safeMsg.includes("Sin conexión") || safeMsg.includes("contactar con la nube");
    return { synced: false, offline: isOffline, status: getCloudBackupStatus(), message: safeMsg };
  } finally {
    enCurso.db = false;
  }
}

/** Revisa todas las sedes y sube la copia del día de las que cambiaron. Solo motor PostgreSQL. */
export async function exportarCopiasDiarias(): Promise<void> {
  const cfg = getR2Config();
  if (!cfg || !usaBaseDeDatos()) return;
  for (const s of listarSedes()) {
    await exportarCopiaSede(cfg, s._id, false);
  }
}

async function listarCopiasSede(client: S3Client, cfg: R2Config): Promise<CloudBackupFile[]> {
  const sedeId = sedeActual();
  const valida = claveCopiaSedeValida(sedeId);
  const listed = await client.send(
    new ListObjectsV2Command({ Bucket: cfg.bucketName, Prefix: `${PREFIJO_SEDES}${sedeId}/`, MaxKeys: 50 }),
    { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) }
  );
  const nombre = listarSedes().find((s) => s._id === sedeId)?.nombre || sedeId;
  return (listed.Contents || [])
    .filter((o) => o.Key && valida.test(o.Key))
    .map((o) => {
      const fecha = o.Key!.match(/database-(\d{4}-\d{2}-\d{2})\.json$/)?.[1];
      return {
        key: o.Key!,
        label: `Copia del día ${fecha} · ${nombre}`,
        lastModified: o.LastModified ? o.LastModified.toISOString() : "",
        sizeBytes: o.Size || 0,
        esReciente: false,
      };
    });
}
