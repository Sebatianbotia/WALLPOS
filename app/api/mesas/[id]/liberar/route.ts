import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { mesasService } from "@/services/mesas.service";
import { hasPermission } from "@/lib/roles";
import { autorDe } from "@/lib/auditoria";
import { conSede } from "@/lib/almacen/rutas";

async function manejarPOST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("tomar_pedidos");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const forzar = Boolean(body?.forzar) && hasPermission(auth.user.rol, "cobrar_orden");
    const mesa = mesasService.liberarMesa(id, forzar, autorDe(auth.user, request));
    return NextResponse.json(mesa, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al liberar la mesa." },
      { status: 400 }
    );
  }
}

export const POST = conSede(manejarPOST);
