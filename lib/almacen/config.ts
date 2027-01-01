import path from "path";

/**
 * Motor de datos según DATABASE_URL:
 * - vacío → archivo JSON (app de escritorio y pruebas de siempre).
 * - postgres:// o postgresql:// → PostgreSQL (Neon en Render).
 * - pglite:memory o pglite:<carpeta> → PostgreSQL embebido, para pruebas y ensayos sin Neon.
 */
export type ConfigMotor =
  | { tipo: "json" }
  | { tipo: "pg"; url: string }
  | { tipo: "pglite"; carpeta: string | null };

export type TipoMotor = ConfigMotor["tipo"];

export function leerConfigMotor(url: string | undefined = process.env.DATABASE_URL): ConfigMotor {
  const valor = (url || "").trim();
  if (!valor) return { tipo: "json" };
  if (/^postgres(ql)?:\/\//i.test(valor)) return { tipo: "pg", url: valor };
  if (/^pglite:/i.test(valor)) {
    const resto = valor.slice("pglite:".length).trim();
    if (!resto || resto.toLowerCase() === "memory") return { tipo: "pglite", carpeta: null };
    // turbopackIgnore: la carpeta se decide al ejecutar; sin esto Next empaqueta todo el proyecto
    return { tipo: "pglite", carpeta: path.resolve(/*turbopackIgnore: true*/ resto) };
  }
  // Nunca caer al JSON en silencio: el servidor arrancaría con datos vacíos
  throw new Error(
    "DATABASE_URL no es válida: debe empezar por postgres://, postgresql:// o pglite:."
  );
}
