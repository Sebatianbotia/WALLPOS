import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { mesasService } from "@/services/mesas.service";
import { ordenesService } from "@/services/ordenes.service";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const mesa = mesasService.obtenerPorId(id);
    if (!mesa) {
      return NextResponse.json({ error: "Mesa no encontrada." }, { status: 404 });
    }

    let orden = mesa.ordenActualId
      ? ordenesService.obtenerPorId(mesa.ordenActualId)
      : null;

    // Auto-reparar mesas ocupadas heredadas sin ordenActualId
    if (!orden && (mesa.estado === "ocupada" || mesa.estado === "cuenta_pedida")) {
      const reparada = mesasService.abrirMesa(id, {
        meseroId: mesa.meseroId,
        meseroNombre: mesa.meseroNombre || "Mesero",
      });
      return NextResponse.json(reparada, { status: 200 });
    }

    return NextResponse.json({ mesa, orden }, { status: 200 });
  } catch (error) {
    console.error("[GET /api/mesas/[id]]", error);
    return NextResponse.json({ error: "Error al obtener la mesa." }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("gestionar_mesas_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const body = await request.json();
    const actualizada = mesasService.actualizarMesa(id, body);
    if (!actualizada) {
      return NextResponse.json({ error: "Mesa no encontrada." }, { status: 404 });
    }
    return NextResponse.json(actualizada, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al actualizar la mesa." },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("gestionar_mesas_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const ok = mesasService.eliminarMesa(id);
    if (!ok) {
      return NextResponse.json({ error: "Mesa no encontrada." }, { status: 404 });
    }
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al eliminar la mesa." },
      { status: 400 }
    );
  }
}
