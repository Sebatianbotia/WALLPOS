import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { categoriasService } from "@/services/categorias.service";
import { conSede } from "@/lib/almacen/rutas";

async function manejarGET() {
  try {
    const categorias = categoriasService.obtenerTodas();
    return NextResponse.json(categorias, { status: 200 });
  } catch (error) {
    console.error("[GET /api/categorias]", error);
    return NextResponse.json({ error: "Error al obtener categorías." }, { status: 500 });
  }
}

async function manejarPOST(request: Request) {
  const auth = await requireAuth("editar_menu");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const nueva = categoriasService.crear({
      nombre: body?.nombre,
      color: body?.color,
      orden: body?.orden,
    });
    return NextResponse.json(nueva, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al crear categoría." },
      { status: 400 }
    );
  }
}

export const GET = conSede(manejarGET);
export const POST = conSede(manejarPOST);
