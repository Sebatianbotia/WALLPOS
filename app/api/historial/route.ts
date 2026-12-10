import { NextResponse } from "next/server";
import { ventasService } from "@/services/ventas.service";

export async function GET() {
  try {
    const { ventas } = ventasService.obtenerTodas();
    // Compatibilidad con cualquier llamada residual
    return NextResponse.json(ventas, { status: 200 });
  } catch (error) {
    console.error("[GET /api/historial]", error);
    return NextResponse.json({ error: "Error al obtener historial." }, { status: 500 });
  }
}
