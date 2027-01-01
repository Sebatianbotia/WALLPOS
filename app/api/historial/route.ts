import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { ventasService } from "@/services/ventas.service";
import { conSede } from "@/lib/almacen/rutas";

async function manejarGET() {
  const auth = await requireAuth("ver_ventas");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { ventas } = ventasService.obtenerTodas();
    // Compatibilidad con cualquier llamada residual
    return NextResponse.json(ventas, { status: 200 });
  } catch (error) {
    console.error("[GET /api/historial]", error);
    return NextResponse.json({ error: "Error al obtener historial." }, { status: 500 });
  }
}

export const GET = conSede(manejarGET);
