import fs from "fs";
import path from "path";

/** Ruta de la última copia válida de un archivo de datos (ej. database.prev.json). */
export function rutaCopiaPrevia(filePath: string): string {
  const { dir, name, ext } = path.parse(filePath);
  return path.join(dir, `${name}.prev${ext}`);
}

function esperar(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** En Windows un antivirus o respaldo puede bloquear el archivo unos instantes. */
function renombrarConReintentos(origen: string, destino: string): void {
  for (let intento = 0; ; intento++) {
    try {
      fs.renameSync(origen, destino);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code || "";
      if (intento >= 4 || !["EPERM", "EACCES", "EBUSY"].includes(code)) throw err;
      esperar(20 * (intento + 1));
    }
  }
}

/**
 * Escribe en un temporal y luego reemplaza el archivo, de modo que un corte de energía
 * nunca deje el original a medias. Lanza si no se pudo guardar.
 */
export function escribirArchivoAtomico(
  filePath: string,
  contenido: string,
  opciones?: { conservarPrevio?: boolean }
): void {
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  try {
    const fd = fs.openSync(tmpPath, "w");
    try {
      fs.writeFileSync(fd, contenido, "utf-8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (opciones?.conservarPrevio && fs.existsSync(filePath)) {
      const prevPath = rutaCopiaPrevia(filePath);
      const prevTmp = `${prevPath}.${process.pid}.tmp`;
      fs.copyFileSync(filePath, prevTmp);
      renombrarConReintentos(prevTmp, prevPath);
    }
    renombrarConReintentos(tmpPath, filePath);
  } catch (err) {
    fs.rmSync(tmpPath, { force: true });
    throw err;
  }
}

/**
 * Lee un JSON existente. Si está dañado, guarda una copia del archivo dañado y recupera la
 * última copia válida. Si no hay copia válida lanza: nunca devuelve datos vacíos, porque la
 * siguiente escritura borraría la información real.
 */
export function leerJsonSeguro<T>(filePath: string, interpretar: (raw: unknown) => T): T {
  const parsear = (texto: string): T => {
    const parsed: unknown = JSON.parse(texto);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("El contenido no es un objeto JSON.");
    }
    return interpretar(parsed);
  };

  // Un error de lectura (archivo bloqueado, permisos) no es corrupción: se propaga tal cual.
  const texto = fs.readFileSync(filePath, "utf-8");
  try {
    return parsear(texto);
  } catch (errorOriginal) {
    const nombre = path.basename(filePath);
    console.error(`[jsonStore] ${nombre} está dañado:`, errorOriginal);

    const prevPath = rutaCopiaPrevia(filePath);
    let textoPrevio: string;
    let datos: T;
    try {
      textoPrevio = fs.readFileSync(prevPath, "utf-8");
      datos = parsear(textoPrevio);
    } catch {
      throw new Error(
        `El archivo de datos ${nombre} está dañado y no hay una copia previa válida. No se modificó; restaura un respaldo en ${path.dirname(filePath)}.`
      );
    }

    const { dir, name, ext } = path.parse(filePath);
    fs.copyFileSync(filePath, path.join(dir, `${name}.danado-${Date.now()}${ext}`));
    escribirArchivoAtomico(filePath, textoPrevio);
    console.warn(`[jsonStore] ${nombre} se recuperó desde ${path.basename(prevPath)}.`);
    return datos;
  }
}
