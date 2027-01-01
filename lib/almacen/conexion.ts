import type { ConfigMotor } from "@/lib/almacen/config";

/** Lo mínimo que el almacén necesita de una base PostgreSQL, sea Neon (pg) o PGlite. */
export interface Consultor {
  consultar<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface Conexion extends Consultor {
  /** Ejecuta todo en una transacción: si algo falla no queda nada a medias. */
  transaccion(fn: (c: Consultor) => Promise<void>): Promise<void>;
  cerrar(): Promise<void>;
}

/** Neon exige SSL. Solo se permite desactivarlo para un PostgreSQL local de desarrollo. */
function opcionesSsl(url: string): boolean | { rejectUnauthorized: boolean } {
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

/** Error de la conexión (no de la consulta): ECONNRESET, 08xxx, 57P01 (el servidor la cerró)… */
export function esFallaDeConexion(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  if (typeof code !== "string") return true;
  return !/^[0-9A-Z]{5}$/.test(code) || code.startsWith("08") || code.startsWith("57P");
}

/** Lo mínimo del Pool de pg que usa una transacción (así se puede probar con un doble). */
export interface PoolTransaccion {
  connect(): Promise<{
    query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
    release(err?: Error | boolean): void;
  }>;
}

/**
 * Transacción en un cliente del pool. Si la conexión se rompió (el rollback también falla) se
 * devuelve con release(err): así el pool la descarta en vez de entregarla rota a la próxima
 * consulta. Si solo falló la consulta (ej. datos inválidos) la conexión sirve y se reusa.
 */
export async function transaccionPg(pool: PoolTransaccion, fn: (c: Consultor) => Promise<void>): Promise<void> {
  const cliente = await pool.connect();
  let rota: Error | undefined;
  try {
    await cliente.query("begin");
    await fn({
      async consultar<T>(sql: string, params?: unknown[]) {
        const r = await cliente.query(sql, params as unknown[]);
        return r.rows as T[];
      },
    });
    await cliente.query("commit");
  } catch (err) {
    if (esFallaDeConexion(err)) {
      // Conexión caída o que no responde (ej. query_timeout): no se intenta el rollback, que
      // esperaría otro tanto; al descartarla, PostgreSQL deshace la transacción solo
      rota = err instanceof Error ? err : new Error(String(err));
    } else {
      try {
        await cliente.query("rollback");
      } catch (errRollback) {
        rota = errRollback instanceof Error ? errRollback : new Error(String(errRollback));
      }
    }
    throw err;
  } finally {
    cliente.release(rota);
  }
}

/** Límites del pool: nada puede quedarse esperando para siempre a un servidor que no responde. */
export interface AjustesPool {
  /** Máximo para abrir una conexión (incluye el SSL y el saludo de PostgreSQL). */
  connectionTimeoutMillis: number;
  /** Máximo que espera el cliente la respuesta de una consulta. */
  query_timeout: number;
}

export const AJUSTES_POOL: AjustesPool = {
  connectionTimeoutMillis: 10_000,
  // Neon puede tardar unos segundos en despertar; 20 s alcanzan de sobra para un lote normal
  query_timeout: 20_000,
};

/**
 * Opciones del Pool de pg. Con keepAlive el sistema detecta una conexión muerta (ej. cambio de
 * red) en vez de esperar sin fin. Los errores de estos límites ("timeout expired", "Query read
 * timeout") no traen código de PostgreSQL: cuentan como falla de conexión y la cola reintenta.
 */
export function opcionesPool(url: string, ajustes: Partial<AjustesPool> = {}) {
  // sslmode en la URL pisaría la configuración de ssl de abajo
  let limpia = url;
  try {
    const u = new URL(url);
    u.searchParams.delete("sslmode");
    u.searchParams.delete("channel_binding");
    limpia = u.toString();
  } catch {
    // Se usa tal cual
  }
  return {
    connectionString: limpia,
    ssl: opcionesSsl(url),
    // Pocas conexiones y que se cierren pronto: así Neon puede apagarse cuando no hay uso
    max: 3,
    idleTimeoutMillis: 10_000,
    allowExitOnIdle: true,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    ...AJUSTES_POOL,
    ...ajustes,
  };
}

/** Exportada para pruebas (con límites más cortos). */
export async function conectarPg(url: string, ajustes: Partial<AjustesPool> = {}): Promise<Conexion> {
  const { Pool } = await import("pg");
  const pool = new Pool(opcionesPool(url, ajustes));
  // Neon corta las conexiones inactivas: sin esto el error tumbaría el proceso
  pool.on("error", (err) => console.warn("[almacen] Conexión inactiva cerrada:", err.message));

  return {
    async consultar<T>(sql: string, params?: unknown[]) {
      const r = await pool.query(sql, params as unknown[]);
      return r.rows as T[];
    },
    transaccion: (fn) => transaccionPg(pool, fn),
    async cerrar() {
      await pool.end();
    },
  };
}

async function conectarPglite(carpeta: string | null): Promise<Conexion> {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = carpeta ? new PGlite(carpeta) : new PGlite();
  await db.waitReady;
  return {
    async consultar<T>(sql: string, params?: unknown[]) {
      const r = await db.query(sql, params as unknown[]);
      return r.rows as T[];
    },
    async transaccion(fn) {
      await db.transaction(async (tx) => {
        await fn({
          async consultar<T>(sql: string, params?: unknown[]) {
            const r = await tx.query(sql, params as unknown[]);
            return r.rows as T[];
          },
        });
      });
    },
    async cerrar() {
      await db.close();
    },
  };
}

export async function conectar(config: ConfigMotor): Promise<Conexion> {
  if (config.tipo === "pg") return conectarPg(config.url);
  if (config.tipo === "pglite") return conectarPglite(config.carpeta);
  throw new Error("El motor JSON no usa conexión a base de datos.");
}
