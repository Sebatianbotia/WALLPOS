import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { ordenesService } from "@/services/ordenes.service";

export async function GET() {
  const auth = await requireAuth(["tomar_pedidos", "operar_cocina", "cobrar_orden"]);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const ordenes = ordenesService.obtenerActivas();
    return NextResponse.json(ordenes, { status: 200 });
  } catch (error) {
    console.error("[GET /api/ordenes]", error);
    return NextResponse.json({ error: "Error al obtener órdenes activas." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth("tomar_pedidos");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const nueva = ordenesService.crearOrdenDirecta({
      tipoServicio: body?.tipoServicio === "domicilio" ? "domicilio" : "llevar",
      cliente: body?.cliente,
      notas: body?.notas,
      items: body?.items,
      meseroId: auth.user._id,
      meseroNombre: auth.user.nombre,
    });
    return NextResponse.json(nueva, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al crear la orden." },
      { status: 400 }
    );
  }
}
