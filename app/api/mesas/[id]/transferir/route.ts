import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { mesasService } from "@/services/mesas.service";
import { conSede } from "@/lib/almacen/rutas";

async function manejarPOST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("tomar_pedidos");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const body = await request.json();
    const resultado = mesasService.transferirMesa(id, body?.mesaDestinoId);
    return NextResponse.json(resultado, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al transferir la mesa." },
      { status: 400 }
    );
  }
}

export const POST = conSede(manejarPOST);
