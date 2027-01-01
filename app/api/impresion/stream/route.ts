import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { escucharNuevosTrabajos } from "@/lib/printEmitter";
import { sedeActualSiHay } from "@/lib/almacen";
import { conSede } from "@/lib/almacen/rutas";

export const dynamic = "force-dynamic";

/**
 * Avisos en vivo de trabajos de impresión nuevos. Cada conexión solo recibe los de la sede
 * de su sesión (la fija conSede al conectarse): una Caja de otra sede no se entera.
 */
async function manejarGET(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;
  const sedeId = sedeActualSiHay();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      // Solo avisa que hay trabajo: el contenido lo entrega la cola al equipo que lo reclame
      const dejarDeEscuchar = escucharNuevosTrabajos(sedeId, (id) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ id })}\n\n`));
        } catch {
          // Stream closed
        }
      });

      // Keep-alive ping every 25s so proxies/browsers keep the SSE connection open
      const keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          clearInterval(keepAlive);
        }
      }, 25000);

      req.signal.addEventListener("abort", () => {
        dejarDeEscuchar();
        clearInterval(keepAlive);
        try {
          controller.close();
        } catch {
          // Already closed
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

// Sin sede elegida responde 409 (la pestaña muestra el selector); no espera guardados
export const GET = conSede(manejarGET);
