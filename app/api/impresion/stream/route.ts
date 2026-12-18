import { NextRequest } from "next/server";
import { printEmitter } from "@/lib/printEmitter";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      // Solo avisa que hay trabajo: el contenido lo entrega la cola al equipo que lo reclame
      const onNuevoTrabajo = (id: string) => {
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ id })}\n\n`)
          );
        } catch {
          // Stream closed
        }
      };

      printEmitter.on("nuevo_trabajo", onNuevoTrabajo);

      // Keep-alive ping every 25s so proxies/browsers keep the SSE connection open
      const keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          clearInterval(keepAlive);
        }
      }, 25000);

      req.signal.addEventListener("abort", () => {
        printEmitter.off("nuevo_trabajo", onNuevoTrabajo);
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
