import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { balanceService } from "@/services/balance.service";
import { PeriodoFiltro } from "@/types";
import { conSede } from "@/lib/almacen/rutas";

async function manejarGET(request: Request) {
  const auth = await requireAuth(["gestionar_caja", "ver_ventas"]);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const periodo = (searchParams.get("periodo") as PeriodoFiltro) || "mes";
    const fechaInicio = searchParams.get("start") || undefined;
    const fechaFin = searchParams.get("end") || undefined;
    const metodoPago = searchParams.get("metodoPago") || undefined;
    const busqueda = searchParams.get("search") || undefined;

    const informe = balanceService.generarInforme({
      periodo,
      fechaInicio,
      fechaFin,
      metodoPago,
      busqueda,
    });

    return NextResponse.json(informe, { status: 200 });
  } catch (error) {
    console.error("[GET /api/balance]", error);
    return NextResponse.json(
      { error: "Error al generar el informe de balance." },
      { status: 500 }
    );
  }
}

export const GET = conSede(manejarGET);
