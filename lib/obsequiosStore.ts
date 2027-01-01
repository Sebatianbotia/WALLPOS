import crypto from "crypto";
import fs from "fs";
import { escribirArchivoAtomico, leerJsonSeguro } from "@/lib/jsonStore";
import { rutaArchivoDatos } from "@/lib/almacen/motorJson";
import {
  guardarCambios,
  leerDocumento,
  leerDocumentos,
  sedeActual,
  usaBaseDeDatos,
} from "@/lib/almacen";
import { ProductoObsequio, RegistroObsequio } from "@/types";

export interface ObsequiosDb {
  productosObsequio: ProductoObsequio[];
  registros: RegistroObsequio[];
  ultimoConsecutivo: number;
}

interface EstadoNube {
  /** Hash de lo último subido. Sin él, este equipo aún no leyó la nube. */
  hash: string | null;
  error: string | null;
}

const ruta = rutaArchivoDatos;
const rutaDatos = () => ruta("obsequios.json");
const rutaEstado = () => ruta("obsequios-sync.json");

function normalizar(raw: unknown): ObsequiosDb {
  const parsed = raw as Partial<ObsequiosDb>;
  return {
    productosObsequio: Array.isArray(parsed.productosObsequio) ? parsed.productosObsequio : [],
    registros: Array.isArray(parsed.registros) ? parsed.registros : [],
    ultimoConsecutivo:
      typeof parsed.ultimoConsecutivo === "number" ? parsed.ultimoConsecutivo : 0,
  };
}

/**
 * Con PostgreSQL: colecciones de la sede "obsequios" (registros), "obsequiosProductos" y
 * "obsequiosMeta" (documento "consecutivo").
 */
const COL_REGISTROS = "obsequios";
const COL_PRODUCTOS = "obsequiosProductos";
const COL_META = "obsequiosMeta";

export function leerObsequios(): ObsequiosDb {
  if (usaBaseDeDatos()) {
    const sede = sedeActual();
    return normalizar({
      productosObsequio: leerDocumentos(sede, COL_PRODUCTOS),
      registros: leerDocumentos(sede, COL_REGISTROS),
      ultimoConsecutivo: leerDocumento<{ ultimoConsecutivo?: number }>(sede, COL_META, "consecutivo")
        ?.ultimoConsecutivo,
    });
  }
  if (!fs.existsSync(rutaDatos())) return normalizar({});
  return leerJsonSeguro(rutaDatos(), normalizar);
}

export function guardarObsequios(db: ObsequiosDb): void {
  if (usaBaseDeDatos()) {
    const sede = sedeActual();
    const id = (x: { _id?: unknown }, i: number) => (x?._id ? String(x._id) : `_sin_id_${i}`);
    guardarCambios([
      {
        sede,
        coleccion: COL_PRODUCTOS,
        documentos: db.productosObsequio.map((p, i) => ({ id: id(p, i), datos: p })),
      },
      {
        sede,
        coleccion: COL_REGISTROS,
        documentos: db.registros.map((r, i) => ({ id: id(r, i), datos: r })),
      },
      { sede, coleccion: COL_META, id: "consecutivo", datos: { ultimoConsecutivo: db.ultimoConsecutivo } },
    ]);
    return;
  }
  escribirArchivoAtomico(rutaDatos(), JSON.stringify(db, null, 2), { conservarPrevio: true });
}

/** Contenido a respaldar, o null si todavía no hay obsequios en este equipo. */
export function leerObsequiosCrudo(): { json: string; hash: string } | null {
  if (!usaBaseDeDatos() && !fs.existsSync(rutaDatos())) return null;
  const json = JSON.stringify(leerObsequios(), null, 2);
  return { json, hash: crypto.createHash("sha256").update(json, "utf-8").digest("hex") };
}

declare global {
  // Con PostgreSQL los obsequios van en la copia diaria de la sede: este estado es solo informativo
  var __wallposObsequiosNube: EstadoNube | undefined;
}

export function leerEstadoNube(): EstadoNube {
  if (usaBaseDeDatos()) return { ...(globalThis.__wallposObsequiosNube ?? { hash: null, error: null }) };
  try {
    const e = JSON.parse(fs.readFileSync(rutaEstado(), "utf-8"));
    return {
      hash: typeof e?.hash === "string" ? e.hash : null,
      error: typeof e?.error === "string" ? e.error : null,
    };
  } catch {
    return { hash: null, error: null };
  }
}

export function guardarEstadoNube(cambios: Partial<EstadoNube>): void {
  if (usaBaseDeDatos()) {
    globalThis.__wallposObsequiosNube = { ...leerEstadoNube(), ...cambios };
    return;
  }
  escribirArchivoAtomico(rutaEstado(), JSON.stringify({ ...leerEstadoNube(), ...cambios }));
}

/** Combina lo de este equipo con lo que hay en la nube, sin perder registros de ninguno. */
export function combinarObsequios(local: ObsequiosDb, textoRemoto: string): ObsequiosDb {
  const raw: unknown = JSON.parse(textoRemoto);
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as ObsequiosDb).registros)) {
    throw new Error("El respaldo de obsequios en la nube no es válido.");
  }
  const remoto = normalizar(raw);
  const idsProductos = new Set(remoto.productosObsequio.map((p) => p._id));
  const idsRegistros = new Set(remoto.registros.map((r) => r._id));
  const codigos = new Set(remoto.registros.map((r) => r.codigo));
  let consecutivo = Math.max(remoto.ultimoConsecutivo, local.ultimoConsecutivo);

  const nuevos = local.registros
    .filter((r) => !idsRegistros.has(r._id))
    .map((r) =>
      // Registrado con el sistema vacío: su código ya lo usaba otro obsequio
      codigos.has(r.codigo)
        ? { ...r, codigo: `OBS-${String(++consecutivo).padStart(4, "0")}` }
        : r
    );
  return {
    productosObsequio: [
      ...remoto.productosObsequio,
      ...local.productosObsequio.filter((p) => !idsProductos.has(p._id)),
    ],
    registros: [...remoto.registros, ...nuevos],
    ultimoConsecutivo: consecutivo,
  };
}
