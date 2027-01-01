/**
 * Almacén de datos de WALLPOS.
 *
 * - Motor JSON (sin DATABASE_URL): el archivo database.json de siempre; lo maneja lib/localdb.
 * - Motor PostgreSQL / PGlite: documentos en la tabla `documentos`, cargados a memoria al
 *   arrancar y guardados con una cola ordenada (ver nucleo.ts).
 *
 * Las colecciones globales (usuarios, sesiones, sedes) usan la sede "_global"; el resto
 * pertenece a una sede. La sede se fija por petición con enSede() (ver rutas.ts).
 */
import { marcarSedeFaltante, sedeDelContexto } from "@/lib/almacen/contexto";
import {
  SEDE_GLOBAL,
  existeDocumento,
  leerDocumentos,
  motorActual,
} from "@/lib/almacen/nucleo";

export { leerConfigMotor } from "@/lib/almacen/config";
export type { ConfigMotor, TipoMotor } from "@/lib/almacen/config";
export type { Conexion, Consultor } from "@/lib/almacen/conexion";
export { conectar } from "@/lib/almacen/conexion";
export { MIGRACIONES, aplicarMigraciones } from "@/lib/almacen/migraciones";
export {
  enPeticion,
  enSede,
  motivoSinSedeDelContexto,
  rolDelContexto,
  sedeDelContexto,
} from "@/lib/almacen/contexto";
export {
  SEDE_GLOBAL,
  AlmacenNoListoError,
  almacenListo,
  cantidadDocumentos,
  cerrarAlmacen,
  esperarPersistencia,
  esperarSecuencia,
  ultimaSecuencia,
  limpiarJson,
  iniciarGuardadoPeriodico,
  guardarAntesDeApagar,
  instalarCierreOrdenado,
  GUARDAR_DIFERIDOS_CADA_MS,
  versionColeccion,
  estadoPersistencia,
  mensajeRechazados,
  existeDocumento,
  guardarCambios,
  guardarDiferidos,
  huellaArranque,
  iniciarAlmacen,
  leerDocumento,
  leerDocumentos,
  motorActual,
  sedesConDatos,
  versionDatos,
  versionLectura,
} from "@/lib/almacen/nucleo";
export type { Cambio, DocumentoRechazado, EstadoPersistencia, OpcionesInicio, ResultadoCarga } from "@/lib/almacen/nucleo";

/** Sede que se crea sola cuando la base está vacía (y la única del motor JSON). */
export const SEDE_POR_DEFECTO = "principal";

/** Colecciones que se comparten entre sedes. */
export const COLECCIONES_GLOBALES = ["usuarios", "sesiones", "sedes"] as const;

export type { Sede as SedeAlmacen } from "@/types";
import type { Sede as SedeAlmacen } from "@/types";

export class SedeNoDefinidaError extends Error {
  code = "SEDE_NO_DEFINIDA";
  constructor(mensaje = "Hay varias sedes y no se indicó en cuál trabajar. Elige una sede.") {
    super(mensaje);
    this.name = "SedeNoDefinidaError";
  }
}

export function usaBaseDeDatos(): boolean {
  return motorActual() !== "json";
}

/** Sedes registradas. El motor JSON tiene una sola sede implícita. */
export function listarSedes(): SedeAlmacen[] {
  if (!usaBaseDeDatos()) {
    return [{ _id: SEDE_POR_DEFECTO, nombre: "Sede principal", activa: true, creadaAt: "" }];
  }
  return leerDocumentos<SedeAlmacen>(SEDE_GLOBAL, "sedes");
}

/**
 * Sede en la que se lee y escribe ahora. Con contexto se usa ese; sin contexto solo se
 * permite si existe una única sede (scripts, pruebas, escritorio). Con varias sedes y sin
 * contexto lanza: nunca se escribe en una sede por accidente.
 */
export function sedeActual(): string {
  try {
    return resolverSedeActual();
  } catch (err) {
    // Aunque la ruta atrape el error y responda 500, conSede lo convierte en 409 elegirSede
    if ((err as { code?: string })?.code === "SEDE_NO_DEFINIDA") marcarSedeFaltante();
    throw err;
  }
}

function resolverSedeActual(): string {
  const ctx = sedeDelContexto();
  if (!usaBaseDeDatos()) return ctx || SEDE_POR_DEFECTO;
  if (ctx) {
    if (!existeDocumento(SEDE_GLOBAL, "sedes", ctx)) {
      throw new SedeNoDefinidaError(`La sede "${ctx}" no existe.`);
    }
    return ctx;
  }
  const sedes = leerDocumentos<SedeAlmacen>(SEDE_GLOBAL, "sedes");
  if (sedes.length === 1) return sedes[0]._id;
  if (sedes.length === 0) throw new SedeNoDefinidaError("Todavía no hay ninguna sede creada.");
  throw new SedeNoDefinidaError();
}

/** Igual que sedeActual() pero devuelve null en vez de lanzar. */
export function sedeActualSiHay(): string | null {
  try {
    // Sin marcar la petición: quien llama sabe qué hacer sin sede
    return resolverSedeActual();
  } catch {
    return null;
  }
}
