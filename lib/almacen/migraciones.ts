import type { Conexion } from "@/lib/almacen/conexion";

interface Migracion {
  version: number;
  nombre: string;
  /** Una sentencia por elemento: PGlite no acepta varias en una consulta con parámetros. */
  sentencias: string[];
}

/**
 * Cambios de esquema en orden. Nunca editar una ya publicada: agregar otra con la versión
 * siguiente. Todas usan "if not exists" para que correrlas dos veces no rompa nada.
 */
export const MIGRACIONES: Migracion[] = [
  {
    version: 1,
    nombre: "documentos",
    sentencias: [
      `create table if not exists documentos (
        sede_id text not null,
        coleccion text not null,
        id text not null,
        datos jsonb not null,
        posicion double precision not null default 0,
        actualizado_at timestamptz not null default now(),
        primary key (sede_id, coleccion, id)
      )`,
    ],
  },
];

/** Número arbitrario y fijo: evita que dos servidores migren a la vez (ej. durante un deploy). */
const CANDADO_MIGRACIONES = 72_017_301;

export async function aplicarMigraciones(con: Conexion): Promise<number> {
  await con.consultar(
    `create table if not exists esquema_version (
      version integer primary key,
      nombre text not null,
      aplicada_at timestamptz not null default now()
    )`
  );
  const filas = await con.consultar<{ v: number | null }>(
    "select max(version)::int as v from esquema_version"
  );
  let actual = Number(filas[0]?.v) || 0;
  const pendientes = MIGRACIONES.filter((m) => m.version > actual);
  for (const m of pendientes) {
    await con.transaccion(async (tx) => {
      await tx.consultar("select pg_advisory_xact_lock($1)", [CANDADO_MIGRACIONES]);
      const ya = await tx.consultar("select 1 from esquema_version where version = $1", [
        m.version,
      ]);
      if (ya.length) return; // Otro servidor la aplicó mientras esperábamos el candado
      for (const sql of m.sentencias) await tx.consultar(sql);
      await tx.consultar("insert into esquema_version (version, nombre) values ($1, $2)", [
        m.version,
        m.nombre,
      ]);
    });
    actual = m.version;
  }
  return actual;
}
