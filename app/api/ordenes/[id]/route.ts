import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { ordenesService } from "@/services/ordenes.service";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(["tomar_pedidos", "operar_cocina", "cobrar_orden"]);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const orden = ordenesService.obtenerPorId(id);
    if (!orden) {
      return NextResponse.json({ error: "Orden no encontrada." }, { status: 404 });
    }
    return NextResponse.json(orden, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Error al obtener la orden." }, { status: 500 });
  }
}
