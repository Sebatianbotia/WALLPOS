import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { acompanantesService } from "@/services/acompanantes.service";
import { conSede } from "@/lib/almacen/rutas";

// PUT /api/acompanantes/[id] → Actualiza un grupo de acompañantes
async function manejarPUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("editar_menu");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const body = await request.json();
    const { nombre, opciones } = body as { nombre?: string; opciones?: string[] };

    if (!nombre && !opciones) {
      return NextResponse.json(
        { error: "Debes enviar al menos un campo para actualizar." },
        { status: 400 }
      );
    }

    const actualizado = acompanantesService.actualizar(id, {
      ...(nombre !== undefined ? { nombre } : {}),
      ...(opciones !== undefined ? { opciones } : {}),
    });

    if (!actualizado) {
      return NextResponse.json(
        { error: "Grupo de acompañantes no encontrado." },
        { status: 404 }
      );
    }

    return NextResponse.json(actualizado, { status: 200 });
  } catch (error) {
    console.error("[PUT /api/acompanantes/[id]]", error);
    return NextResponse.json(
      { error: "Error al actualizar el grupo de acompañantes." },
      { status: 500 }
    );
  }
}

// DELETE /api/acompanantes/[id] → Elimina un grupo de acompañantes
async function manejarDELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("editar_menu");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const ok = acompanantesService.eliminar(id);

    if (!ok) {
      return NextResponse.json(
        { error: "Grupo de acompañantes no encontrado." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { mensaje: "Grupo de acompañantes eliminado correctamente." },
      { status: 200 }
    );
  } catch (error) {
    console.error("[DELETE /api/acompanantes/[id]]", error);
    return NextResponse.json(
      { error: "Error al eliminar el grupo de acompañantes." },
      { status: 500 }
    );
  }
}

export const PUT = conSede(manejarPUT);
export const DELETE = conSede(manejarDELETE);
