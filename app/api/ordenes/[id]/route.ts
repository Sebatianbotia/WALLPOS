import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { autorDe } from "@/lib/auditoria";
import { ordenesService } from "@/services/ordenes.service";
import { conSede } from "@/lib/almacen/rutas";

async function manejarGET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(["tomar_pedidos", "operar_cocina", "cobrar_orden"]);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const orden = ordenesService.obtenerPorId(id);
    if (!orden) {
      return NextResponse.json({ error: "Orden no encontrada." }, { status: 404 });
    }
    return NextResponse.json(orden, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Error al obtener la orden." }, { status: 500 });
  }
}

/** PUT /api/ordenes/:id → Modifica un pedido para llevar o domicilio antes de cobrarlo. */
async function manejarPUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("tomar_pedidos");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const body = await request.json();
    return NextResponse.json(
      ordenesService.editarPedido(id, {
        tipoServicio: body?.tipoServicio === "domicilio" ? "domicilio" : "llevar",
        cliente: body?.cliente,
        notas: body?.notas,
        valorDomicilio: body?.valorDomicilio,
        items: body?.items,
        version: body?.version,
      }, autorDe(auth.user, request))
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Error al modificar el pedido." },
      { status: 400 }
    );
  }
}

/** DELETE /api/ordenes/:id → Cancela un pedido para llevar o domicilio sin cobrar. */
async function manejarDELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("cobrar_orden");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    return NextResponse.json(ordenesService.cancelarPedido(id, autorDe(auth.user, request)));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Error al cancelar el pedido." },
      { status: 400 }
    );
  }
}

export const GET = conSede(manejarGET);
export const PUT = conSede(manejarPUT);
export const DELETE = conSede(manejarDELETE);
