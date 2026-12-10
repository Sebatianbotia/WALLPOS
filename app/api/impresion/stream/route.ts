import { NextRequest } from "next/server";
import { printEmitter } from "@/lib/printEmitter";
import type { TrabajoImpresion } from "../route";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      const enviar = (trabajo: TrabajoImpresion) => {
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(trabajo)}\n\n`)
          );
        } catch {
          // Stream closed
        }
      };

      const onNuevoTrabajo = (trabajo: TrabajoImpresion) => {
        enviar(trabajo);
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
