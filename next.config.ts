import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // PGlite carga su propio WebAssembly y archivos de datos con rutas relativas: empaquetado
  // dejaría de encontrarlos. pg ya viene excluido por Next.
  serverExternalPackages: ["@electric-sql/pglite"],
  // Sin outputFileTracingExcludes: con Turbopack sus patrones también quitaban archivos de
  // node_modules/next/dist/build y el servidor perdía el contexto de la petición (cookies()
  // fallaba en todas las rutas). El tamaño se controla con los comentarios turbopackIgnore
  // de lib/localdb.ts y lib/almacen: sin ellos se copiaba todo el proyecto (dist, build, tests).
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
};

export default nextConfig;
