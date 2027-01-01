import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { cajaService } from "@/services/caja.service";
import {
  PeriodoFiltro,
  TipoMovimientoCaja,
  OrigenMovimientoCaja,
  MetodoPago,
} from "@/types";
import { conSede } from "@/lib/almacen/rutas";

async function manejarGET(request: Request) {
  const auth = await requireAuth("gestionar_caja");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const periodo = (searchParams.get("periodo") as PeriodoFiltro) || undefined;
    const fechaInicio = searchParams.get("start") || undefined;
    const fechaFin = searchParams.get("end") || undefined;
    const tipo = (searchParams.get("tipo") as TipoMovimientoCaja | "todos") || undefined;
    const origen =
      (searchParams.get("origen") as OrigenMovimientoCaja | "todos") || undefined;
    const metodoPago = searchParams.get("metodoPago") || undefined;
    const busqueda = searchParams.get("search") || undefined;

    const resultado = cajaService.obtenerMovimientos({
      periodo,
      fechaInicio,
      fechaFin,
      tipo,
      origen,
      metodoPago,
      busqueda,
    });

    return NextResponse.json(resultado, { status: 200 });
  } catch (error) {
    console.error("[GET /api/caja]", error);
    return NextResponse.json(
      { error: "Error al obtener los movimientos de caja." },
      { status: 500 }
    );
  }
}

async function manejarPOST(request: Request) {
  const auth = await requireAuth("gestionar_caja");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const { tipo, monto, motivo, metodoPago, notas } = body as {
      tipo: TipoMovimientoCaja;
      monto: number;
      motivo: string;
      metodoPago?: MetodoPago;
      notas?: string;
    };

    const nuevo = cajaService.crearMovimiento({
      tipo,
      monto,
      motivo,
      metodoPago,
      notas,
    });

    return NextResponse.json(nuevo, { status: 201 });
  } catch (error: any) {
    console.error("[POST /api/caja]", error);
    return NextResponse.json(
      { error: error?.message || "Error al registrar el movimiento." },
      { status: 400 }
    );
  }
}

export const GET = conSede(manejarGET);
export const POST = conSede(manejarPOST);
