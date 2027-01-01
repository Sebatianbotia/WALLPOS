import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { mesasService } from "@/services/mesas.service";
import { conSede } from "@/lib/almacen/rutas";

async function manejarGET() {
  try {
    const mapa = mesasService.obtenerMapa();
    return NextResponse.json(mapa, { status: 200 });
  } catch (error) {
    console.error("[GET /api/mesas]", error);
    return NextResponse.json(
      { error: "Error al obtener el mapa de mesas." },
      { status: 500 }
    );
  }
}

async function manejarPOST(request: Request) {
  const auth = await requireAuth("gestionar_mesas_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const nuevaMesa = mesasService.crearMesa({
      nombre: body?.nombre,
      zonaId: body?.zonaId,
      posX: body?.posX,
      posY: body?.posY,
    });
    return NextResponse.json(nuevaMesa, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al crear la mesa." },
      { status: 400 }
    );
  }
}

export const GET = conSede(manejarGET);
export const POST = conSede(manejarPOST);
