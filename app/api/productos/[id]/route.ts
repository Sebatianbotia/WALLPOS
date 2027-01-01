import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { productosService } from "@/services/productos.service";
import { AreaPreparacion } from "@/types";
import { conSede } from "@/lib/almacen/rutas";

async function handleUpdate(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("editar_menu");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const body = await request.json();
    const {
      nombre,
      precio,
      gruposAcompanantes,
      descripcion,
      categoriaId,
      areaPreparacion,
      disponible,
    } = body as {
      nombre?: string;
      precio?: number;
      gruposAcompanantes?: string[];
      descripcion?: string;
      categoriaId?: string;
      areaPreparacion?: AreaPreparacion;
      disponible?: boolean;
    };

    if (nombre !== undefined && (typeof nombre !== "string" || !nombre.trim())) {
      return NextResponse.json(
        { error: "El nombre del producto no puede estar vacío." },
        { status: 400 }
      );
    }

    if (precio !== undefined && (!Number.isFinite(Number(precio)) || Number(precio) < 0)) {
      return NextResponse.json(
        { error: "El precio debe ser un número válido mayor o igual a 0." },
        { status: 400 }
      );
    }

    const gruposLimpios =
      gruposAcompanantes !== undefined
        ? Array.isArray(gruposAcompanantes)
          ? gruposAcompanantes.filter((g): g is string => typeof g === "string" && g.trim().length > 0)
          : []
        : undefined;

    const actualizado = productosService.actualizar(id, {
      ...(nombre !== undefined ? { nombre: nombre.trim() } : {}),
      ...(precio !== undefined ? { precio: Number(precio) } : {}),
      ...(gruposLimpios !== undefined ? { gruposAcompanantes: gruposLimpios } : {}),
      ...(descripcion !== undefined ? { descripcion } : {}),
      ...(categoriaId !== undefined ? { categoriaId } : {}),
      ...(areaPreparacion !== undefined ? { areaPreparacion } : {}),
      ...(disponible !== undefined ? { disponible } : {}),
    });

    if (!actualizado) {
      return NextResponse.json(
        { error: "Producto no encontrado." },
        { status: 404 }
      );
    }

    return NextResponse.json(actualizado, { status: 200 });
  } catch (error) {
    console.error("[PUT/PATCH /api/productos/[id]]", error);
    return NextResponse.json(
      { error: "Error al actualizar el producto." },
      { status: 500 }
    );
  }
}

async function manejarPUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpdate(request, context);
}

async function manejarPATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpdate(request, context);
}

async function manejarDELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("editar_menu");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const ok = productosService.eliminar(id);

    if (!ok) {
      return NextResponse.json(
        { error: "Producto no encontrado." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { mensaje: "Producto eliminado correctamente." },
      { status: 200 }
    );
  } catch (error) {
    console.error("[DELETE /api/productos/[id]]", error);
    return NextResponse.json(
      { error: "Error al eliminar el producto." },
      { status: 500 }
    );
  }
}

export const PUT = conSede(manejarPUT);
export const PATCH = conSede(manejarPATCH);
export const DELETE = conSede(manejarDELETE);
