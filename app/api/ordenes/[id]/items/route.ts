import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { autorDe } from "@/lib/auditoria";
import { ordenesService } from "@/services/ordenes.service";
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
    const resultado = ordenesService.agregarItems(id, body?.items);
    return NextResponse.json(resultado, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al agregar productos a la orden." },
      { status: 400 }
    );
  }
}

async function manejarPATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("tomar_pedidos");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const body = await request.json();
    const orden = ordenesService.actualizarItem(id, body?.itemId, {
      cantidad: body?.cantidad,
      notas: body?.notas,
      cancelar: body?.cancelar,
    }, autorDe(auth.user, request));
    return NextResponse.json(orden, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al actualizar ítem de la orden." },
      { status: 400 }
    );
  }
}

export const POST = conSede(manejarPOST);
export const PATCH = conSede(manejarPATCH);
