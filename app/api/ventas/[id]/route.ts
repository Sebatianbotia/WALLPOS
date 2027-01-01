import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { ventasService } from "@/services/ventas.service";
import { conSede } from "@/lib/almacen/rutas";

async function manejarGET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("ver_ventas");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const venta = ventasService.obtenerPorId(id);

    if (!venta) {
      return NextResponse.json(
        { error: "Venta no encontrada." },
        { status: 404 }
      );
    }

    return NextResponse.json(venta, { status: 200 });
  } catch (error) {
    console.error("[GET /api/ventas/[id]]", error);
    return NextResponse.json(
      { error: "Error al obtener la venta." },
      { status: 500 }
    );
  }
}

async function manejarDELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("anular_venta");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const ok = ventasService.eliminar(id);

    if (!ok) {
      return NextResponse.json(
        { error: "Venta no encontrada." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { mensaje: "Venta anulada correctamente." },
      { status: 200 }
    );
  } catch (error) {
    console.error("[DELETE /api/ventas/[id]]", error);
    return NextResponse.json(
      { error: "Error al anular la venta." },
      { status: 500 }
    );
  }
}

export const GET = conSede(manejarGET);
export const DELETE = conSede(manejarDELETE);
