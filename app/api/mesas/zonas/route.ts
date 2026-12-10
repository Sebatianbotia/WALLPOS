import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { mesasService } from "@/services/mesas.service";

export async function GET() {
  try {
    const { zonas } = mesasService.obtenerMapa();
    return NextResponse.json(zonas, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Error al obtener zonas." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth("gestionar_mesas_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const nueva = mesasService.crearZona(body?.nombre);
    return NextResponse.json(nueva, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al crear zona." },
      { status: 400 }
    );
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAuth("gestionar_mesas_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id") || "";
    if (!id) {
      return NextResponse.json({ error: "ID de zona requerido." }, { status: 400 });
    }
    const ok = mesasService.eliminarZona(id);
    if (!ok) {
      return NextResponse.json({ error: "Zona no encontrada." }, { status: 404 });
    }
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al eliminar zona." },
      { status: 400 }
    );
  }
}
