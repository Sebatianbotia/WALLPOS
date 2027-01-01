import fs from "fs";
import crypto from "crypto";
import { escribirArchivoAtomico } from "@/lib/jsonStore";
import { rutaArchivoDatos } from "@/lib/almacen/motorJson";
import { guardarCambios, leerDocumentos, sedeActual, usaBaseDeDatos } from "@/lib/almacen";
import { cortarTexto } from "@/lib/texto";

export type TipoTrabajoImpresion = "comanda_orden" | "comanda_venta" | "comanda_obsequio";

export interface TrabajoImpresion {
  id: string;
  tipo: TipoTrabajoImpresion;
  payload: Record<string, unknown>;
  estado: "pendiente" | "imprimiendo" | "impreso" | "error" | "descartado";
  creadoPor?: string;
  creadoEn: string;
  impresoEn?: string;
  intentos?: number;
  proximoIntento?: number;
  reclamadoPor?: string;
  reclamadoEn?: number;
  error?: string;
}

/** Datos del trabajo sin su contenido, para listados y avisos. */
export interface ResumenTrabajoImpresion {
  id: string;
  tipo: TipoTrabajoImpresion;
  estado: TrabajoImpresion["estado"];
  descripcion: string;
  creadoPor?: string;
  creadoEn: string;
  error?: string;
}

export const MAX_INTENTOS = 3;
const ESPERA_REINTENTO_MS = 5_000;
/** Sin respuesta en este tiempo no se sabe si salió el papel: se avisa en vez de reimprimir solo. */
export const LIMITE_CONFIRMACION_MS = 2 * 60_000;
const MAX_FINALIZADOS = 50;

const TIPOS: TipoTrabajoImpresion[] = ["comanda_orden", "comanda_venta", "comanda_obsequio"];

export function esTipoTrabajo(tipo: unknown): tipo is TipoTrabajoImpresion {
  return TIPOS.includes(tipo as TipoTrabajoImpresion);
}

/** Con PostgreSQL cada trabajo es un documento de la colección "colaImpresion" de la sede. */
const COLECCION = "colaImpresion";

function getQueuePath(): string {
  return rutaArchivoDatos("print-queue.json");
}

function leer(): TrabajoImpresion[] {
  if (usaBaseDeDatos()) return leerDocumentos<TrabajoImpresion>(sedeActual(), COLECCION);
  const filePath = getQueuePath();
  if (!fs.existsSync(filePath)) return [];
  const texto = fs.readFileSync(filePath, "utf-8");
  try {
    const parsed = JSON.parse(texto);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function guardar(items: TrabajoImpresion[]): void {
  // Solo se recortan los terminados: un pendiente o fallido nunca se descarta en silencio
  const esFinal = (t: TrabajoImpresion) => t.estado === "impreso" || t.estado === "descartado";
  let sobrantes = items.filter(esFinal).length - MAX_FINALIZADOS;
  const recortados = items.filter((t) => !(esFinal(t) && sobrantes-- > 0));
  if (usaBaseDeDatos()) {
    // La memoria se actualiza en el acto: el reclamo sigue siendo síncrono y sin duplicados
    guardarCambios([
      {
        sede: sedeActual(),
        coleccion: COLECCION,
        documentos: recortados.map((t) => ({ id: t.id, datos: t })),
      },
    ]);
    return;
  }
  escribirArchivoAtomico(getQueuePath(), JSON.stringify(recortados, null, 2));
}

function describir(t: TrabajoImpresion): string {
  const p = t.payload as Record<string, Record<string, unknown> | undefined>;
  const doc = p.orden || p.venta || p.registro || {};
  const detalle = doc.mesaNombre || doc.cliente || doc.beneficiario;
  return [doc.codigo, detalle].filter(Boolean).join(" · ") || "Comanda";
}

export function resumirTrabajo(t: TrabajoImpresion): ResumenTrabajoImpresion {
  return {
    id: t.id,
    tipo: t.tipo,
    estado: t.estado,
    descripcion: describir(t),
    creadoPor: t.creadoPor,
    creadoEn: t.creadoEn,
    error: t.error,
  };
}

export const printQueue = {
  listar(estado?: string | null): ResumenTrabajoImpresion[] {
    return leer()
      .filter((t) => !estado || t.estado === estado)
      .map(resumirTrabajo);
  },

  encolar(datos: {
    tipo: TipoTrabajoImpresion;
    payload: Record<string, unknown>;
    creadoPor?: string;
  }): TrabajoImpresion {
    const cola = leer();
    const nuevo: TrabajoImpresion = {
      id: crypto.randomUUID(),
      tipo: datos.tipo,
      payload: datos.payload,
      estado: "pendiente",
      creadoPor: datos.creadoPor || "Mesero",
      creadoEn: new Date().toISOString(),
      intentos: 0,
    };
    cola.push(nuevo);
    guardar(cola);
    return nuevo;
  },

  /**
   * Entrega el siguiente trabajo a un único equipo. Leer y guardar ocurre de forma síncrona,
   * así que dos peticiones simultáneas nunca reciben el mismo trabajo.
   */
  reclamar(
    clientId: string,
    ahora: number = Date.now()
  ): { trabajo: TrabajoImpresion | null; fallidos: ResumenTrabajoImpresion[] } {
    const cola = leer();
    let cambio = false;

    for (const t of cola) {
      if (
        t.estado === "imprimiendo" &&
        ahora - (t.reclamadoEn || 0) > LIMITE_CONFIRMACION_MS
      ) {
        t.estado = "error";
        t.error = "No se confirmó la impresión. Revisa si salió el papel.";
        cambio = true;
      }
    }

    const trabajo =
      cola.find((t) => t.estado === "pendiente" && (t.proximoIntento || 0) <= ahora) || null;
    if (trabajo) {
      trabajo.estado = "imprimiendo";
      trabajo.reclamadoPor = clientId;
      trabajo.reclamadoEn = ahora;
      trabajo.intentos = (trabajo.intentos || 0) + 1;
      cambio = true;
    }

    if (cambio) guardar(cola);
    return {
      trabajo,
      fallidos: cola.filter((t) => t.estado === "error").map(resumirTrabajo),
    };
  },

  /** Registra el resultado. Devuelve null si el trabajo ya no pertenece a este equipo. */
  registrarResultado(
    id: string,
    clientId: string,
    resultado: { ok: boolean; incierto?: boolean; error?: string },
    ahora: number = Date.now()
  ): TrabajoImpresion | null {
    const cola = leer();
    const t = cola.find((x) => x.id === id);
    if (!t || t.reclamadoPor !== clientId) return null;
    // "error" también se acepta: la confirmación pudo llegar después del límite
    if (t.estado !== "imprimiendo" && t.estado !== "error") return null;

    if (resultado.ok) {
      t.estado = "impreso";
      t.impresoEn = new Date(ahora).toISOString();
      t.error = undefined;
    } else {
      t.error = (resultado.error && cortarTexto(resultado.error, 200)) || "La impresora no respondió.";
      if (resultado.incierto || (t.intentos || 0) >= MAX_INTENTOS) {
        t.estado = "error";
      } else {
        t.estado = "pendiente";
        t.proximoIntento = ahora + ESPERA_REINTENTO_MS * (t.intentos || 1);
        t.reclamadoPor = undefined;
      }
    }
    guardar(cola);
    return t;
  },

  /** Reintenta o descarta manualmente un trabajo fallido. */
  resolverFallido(id: string, accion: "reintentar" | "descartar"): TrabajoImpresion | null {
    const cola = leer();
    const t = cola.find((x) => x.id === id && x.estado === "error");
    if (!t) return null;
    t.estado = accion === "reintentar" ? "pendiente" : "descartado";
    t.intentos = 0;
    t.proximoIntento = undefined;
    t.reclamadoPor = undefined;
    t.error = undefined;
    guardar(cola);
    return t;
  },
};
