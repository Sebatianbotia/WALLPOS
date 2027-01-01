import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { mesasService } from "@/services/mesas.service";
import { ordenesService } from "@/services/ordenes.service";
import { leerDbCompartida } from "@/lib/localdb";
import { conSede } from "@/lib/almacen/rutas";

const DOCE_HORAS = 12 * 60 * 60 * 1000;

/** Cuentas de esta mesa que se anularon hace poco, para ver quién las dejó en cero. */
function anuladasRecientes(mesaId: string) {
  const desde = new Date(Date.now() - DOCE_HORAS).toISOString();
  return (leerDbCompartida().ordenes || [])
    .filter((o) => o.mesaId === mesaId && o.estado === "cancelada" && (o.cerradaAt || "") > desde)
    .sort((a, b) => ((a.cerradaAt || "") < (b.cerradaAt || "") ? 1 : -1))
    .slice(0, 3)
    .map((o) => ({ codigo: o.codigo, cambios: o.cambios || [] }));
}

async function manejarGET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const mesa = mesasService.obtenerPorId(id);
    if (!mesa) {
      return NextResponse.json({ error: "Mesa no encontrada." }, { status: 404 });
    }

    let orden = mesa.ordenActualId
      ? ordenesService.obtenerPorId(mesa.ordenActualId)
      : null;

    // Auto-reparar mesas ocupadas heredadas sin ordenActualId
    if (!orden && (mesa.estado === "ocupada" || mesa.estado === "cuenta_pedida")) {
      const reparada = mesasService.abrirMesa(id, {
        meseroId: mesa.meseroId,
        meseroNombre: mesa.meseroNombre || "Mesero",
      });
      return NextResponse.json({ ...reparada, anuladas: anuladasRecientes(id) }, { status: 200 });
    }

    return NextResponse.json({ mesa, orden, anuladas: anuladasRecientes(id) }, { status: 200 });
  } catch (error) {
    console.error("[GET /api/mesas/[id]]", error);
    return NextResponse.json({ error: "Error al obtener la mesa." }, { status: 500 });
  }
}

async function manejarPATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("gestionar_mesas_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const body = await request.json();
    const actualizada = mesasService.actualizarMesa(id, body);
    if (!actualizada) {
      return NextResponse.json({ error: "Mesa no encontrada." }, { status: 404 });
    }
    return NextResponse.json(actualizada, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al actualizar la mesa." },
      { status: 400 }
    );
  }
}

async function manejarDELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("gestionar_mesas_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const ok = mesasService.eliminarMesa(id);
    if (!ok) {
      return NextResponse.json({ error: "Mesa no encontrada." }, { status: 404 });
    }
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al eliminar la mesa." },
      { status: 400 }
    );
  }
}

export const GET = conSede(manejarGET);
export const PATCH = conSede(manejarPATCH);
export const DELETE = conSede(manejarDELETE);
