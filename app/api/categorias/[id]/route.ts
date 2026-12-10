import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { categoriasService } from "@/services/categorias.service";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("editar_menu");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const body = await request.json();
    const actualizada = categoriasService.actualizar(id, body);
    if (!actualizada) {
      return NextResponse.json({ error: "Categoría no encontrada." }, { status: 404 });
    }
    return NextResponse.json(actualizada, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al actualizar categoría." },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("editar_menu");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const ok = categoriasService.eliminar(id);
    if (!ok) {
      return NextResponse.json({ error: "Categoría no encontrada." }, { status: 404 });
    }
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al eliminar categoría." },
      { status: 400 }
    );
  }
}
