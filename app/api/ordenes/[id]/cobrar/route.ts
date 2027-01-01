import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { ordenesService } from "@/services/ordenes.service";
import { conSede } from "@/lib/almacen/rutas";

async function manejarPOST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("cobrar_orden");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const body = await request.json();
    const resultado = ordenesService.cobrarOrden(id, {
      metodoPago: body?.metodoPago || "efectivo",
      pagos: body?.pagos,
      descuento: body?.descuento,
      propina: body?.propina,
      valorDomicilio: body?.valorDomicilio,
      cliente: body?.cliente,
      notas: body?.notas,
      cajeroNombre: auth.user.nombre,
    });
    return NextResponse.json(resultado, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al cobrar la orden." },
      { status: 400 }
    );
  }
}

export const POST = conSede(manejarPOST);
