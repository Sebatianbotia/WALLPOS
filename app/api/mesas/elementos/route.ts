import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { mesasService } from "@/services/mesas.service";
import { TipoElementoPlano } from "@/types";
import { conSede } from "@/lib/almacen/rutas";

async function manejarPOST(request: Request) {
  const auth = await requireAuth("gestionar_mesas_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const nuevo = mesasService.crearElementoPlano({
      tipo: body?.tipo as TipoElementoPlano,
      etiqueta: body?.etiqueta,
      zonaId: body?.zonaId,
      posX: body?.posX,
      posY: body?.posY,
      ancho: body?.ancho,
      alto: body?.alto,
    });
    return NextResponse.json(nuevo, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al crear elemento en el plano." },
      { status: 400 }
    );
  }
}

async function manejarPATCH(request: Request) {
  const auth = await requireAuth("gestionar_mesas_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const actualizado = mesasService.actualizarElementoPlano(body?.id, {
      etiqueta: body?.etiqueta,
      zonaId: body?.zonaId,
      posX: body?.posX,
      posY: body?.posY,
      ancho: body?.ancho,
      alto: body?.alto,
    });
    if (!actualizado) {
      return NextResponse.json({ error: "Elemento no encontrado." }, { status: 404 });
    }
    return NextResponse.json(actualizado, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al actualizar elemento." },
      { status: 400 }
    );
  }
}

async function manejarDELETE(request: Request) {
  const auth = await requireAuth("gestionar_mesas_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id") || "";
    if (!id) {
      return NextResponse.json({ error: "ID de elemento requerido." }, { status: 400 });
    }
    const ok = mesasService.eliminarElementoPlano(id);
    if (!ok) {
      return NextResponse.json({ error: "Elemento no encontrado." }, { status: 404 });
    }
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al eliminar elemento." },
      { status: 400 }
    );
  }
}

export const POST = conSede(manejarPOST);
export const PATCH = conSede(manejarPATCH);
export const DELETE = conSede(manejarDELETE);
