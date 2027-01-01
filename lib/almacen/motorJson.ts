import fs from "fs";
import os from "os";
import path from "path";

/**
 * Motor JSON: los datos viven en archivos dentro de la carpeta de datos del equipo
 * (WALLPOS_DB_DIR o %APPDATA%/gestion-mesas-db). Es el comportamiento de siempre.
 */
export function carpetaDatos(): string {
  const customDir = process.env.WALLPOS_DB_DIR?.trim();
  const appDataPath = process.env.APPDATA || process.env.LOCALAPPDATA || os.tmpdir();
  // turbopackIgnore: la carpeta se decide al ejecutar; sin esto Next empaqueta todo el proyecto
  const dbDir = customDir || path.join(/*turbopackIgnore: true*/ appDataPath, "gestion-mesas-db");
  if (!fs.existsSync(/*turbopackIgnore: true*/ dbDir)) {
    fs.mkdirSync(/*turbopackIgnore: true*/ dbDir, { recursive: true });
  }
  return dbDir;
}

/** Ruta de un archivo de datos del motor JSON (ej. print-queue.json). */
export function rutaArchivoDatos(nombre: string): string {
  return path.join(/*turbopackIgnore: true*/ carpetaDatos(), nombre);
}

export function rutasJson() {
  const dbDir = carpetaDatos();
  return {
    dbDir,
    dbPath: path.join(/*turbopackIgnore: true*/ dbDir, "database.json"),
    syncStatePath: path.join(/*turbopackIgnore: true*/ dbDir, "sync-state.json"),
  };
}
