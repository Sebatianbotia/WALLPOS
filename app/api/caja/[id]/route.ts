import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { cajaService } from "@/services/caja.service";
import { conSede } from "@/lib/almacen/rutas";

// DELETE /api/caja/[id] → Elimina un movimiento manual de caja
async function manejarDELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("gestionar_caja");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const ok = cajaService.eliminarMovimiento(id);

    if (!ok) {
      return NextResponse.json(
        { error: "Movimiento no encontrado." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { mensaje: "Movimiento eliminado correctamente." },
      { status: 200 }
    );
  } catch (error: any) {
    console.error("[DELETE /api/caja/[id]]", error);
    const msg = error?.message || "Error al eliminar el movimiento.";
    const status = msg.includes("Registro de Ventas") ? 400 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}

export const DELETE = conSede(manejarDELETE);
