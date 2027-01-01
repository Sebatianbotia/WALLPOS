import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { autorDe } from "@/lib/auditoria";
import { ordenesService } from "@/services/ordenes.service";
import { conSede } from "@/lib/almacen/rutas";

async function manejarPATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(["operar_cocina", "tomar_pedidos"]);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const body = await request.json();
    const orden = ordenesService.actualizarEstadoCocina(id, {
      itemId: body?.itemId,
      ronda: body?.ronda,
      estado: body?.estado,
    }, autorDe(auth.user, request));
    return NextResponse.json(orden, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al actualizar estado en cocina." },
      { status: 400 }
    );
  }
}

export const PATCH = conSede(manejarPATCH);
