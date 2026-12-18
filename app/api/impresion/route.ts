import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { getActiveCajaSession } from "@/lib/cajaSesion";
import { leerDbCompartida } from "@/lib/localdb";
import { printEmitter } from "@/lib/printEmitter";
import { esTipoTrabajo, printQueue, resumirTrabajo } from "@/lib/printQueue";

/** GET /api/impresion → Resumen de los trabajos (sin su contenido). */
export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  return NextResponse.json({
    trabajos: printQueue.listar(req.nextUrl.searchParams.get("estado")),
  });
}

/** POST /api/impresion → Agrega una comanda a la cola. */
export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await req.json();
    const { tipo, payload, creadoPor } = body || {};

    if (!esTipoTrabajo(tipo) || !payload || typeof payload !== "object") {
      return NextResponse.json(
        { error: "tipo y payload son requeridos" },
        { status: 400 }
      );
    }

    const nuevo = printQueue.encolar({
      tipo,
      payload,
      creadoPor: typeof creadoPor === "string" ? creadoPor : auth.user.nombre,
    });
    printEmitter.emit("nuevo_trabajo", nuevo.id);

    return NextResponse.json({ trabajo: resumirTrabajo(nuevo) }, { status: 201 });
  } catch (error) {
    console.error("Error al encolar impresion:", error);
    return NextResponse.json(
      { error: "Error al encolar impresión" },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/impresion → Acciones del equipo que imprime:
 * - reclamar: recibe el siguiente trabajo, exclusivo para ese equipo.
 * - resultado: informa si el trabajo se imprimió o falló.
 * - reintentar / descartar: resuelve un trabajo fallido.
 */
export async function PATCH(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await req.json().catch(() => null);
    const accion = body?.accion;
    const id = String(body?.id || "");
    const clientId = String(body?.clientId || "").trim();

    if (accion === "reclamar" || accion === "resultado") {
      if (!clientId) {
        return NextResponse.json({ error: "clientId requerido" }, { status: 400 });
      }
    }

    // Se acepta aunque el equipo haya dejado de ser el activo: ya tenía el trabajo en curso
    if (accion === "resultado") {
      const trabajo = printQueue.registrarResultado(id, clientId, {
        ok: body?.ok === true,
        incierto: body?.incierto === true,
        error: typeof body?.error === "string" ? body.error : undefined,
      });
      if (!trabajo) {
        return NextResponse.json(
          { error: "El trabajo ya no pertenece a este equipo" },
          { status: 409 }
        );
      }
      return NextResponse.json({ trabajo: resumirTrabajo(trabajo) });
    }

    const rolImpresion = leerDbCompartida().configuracionComanda?.rolImpresionComanda || "cajero";
    const tieneRol = auth.user.rol === rolImpresion;

    if (accion === "reclamar") {
      const cajaActiva = rolImpresion === "cajero" ? getActiveCajaSession() : null;
      const esOtroEquipo = Boolean(cajaActiva && cajaActiva.clientId !== clientId);
      if (!tieneRol || esOtroEquipo) {
        return NextResponse.json({ habilitado: false, trabajo: null, fallidos: [] });
      }
      return NextResponse.json({ habilitado: true, ...printQueue.reclamar(clientId) });
    }

    if (accion === "reintentar" || accion === "descartar") {
      if (!tieneRol && auth.user.rol !== "admin") {
        return NextResponse.json(
          { error: "No tienes permisos suficientes para realizar esta acción." },
          { status: 403 }
        );
      }
      const trabajo = printQueue.resolverFallido(id, accion);
      if (!trabajo) {
        return NextResponse.json({ error: "Trabajo no encontrado" }, { status: 404 });
      }
      if (accion === "reintentar") printEmitter.emit("nuevo_trabajo", trabajo.id);
      return NextResponse.json({ trabajo: resumirTrabajo(trabajo) });
    }

    return NextResponse.json({ error: "Acción no válida" }, { status: 400 });
  } catch (error) {
    console.error("Error al actualizar impresion:", error);
    return NextResponse.json(
      { error: "Error al actualizar impresión" },
      { status: 500 }
    );
  }
}
