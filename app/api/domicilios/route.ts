import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { domiciliosService } from "@/services/domicilios.service";
import { PeriodoFiltro } from "@/types";

/** GET /api/domicilios → Dinero recaudado por domicilios en un período. */
export async function GET(request: Request) {
  const auth = await requireAuth("gestionar_caja");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    return NextResponse.json(
      domiciliosService.generarInforme({
        periodo: (searchParams.get("periodo") as PeriodoFiltro) || undefined,
        fechaInicio: searchParams.get("start") || undefined,
        fechaFin: searchParams.get("end") || undefined,
      })
    );
  } catch (error) {
    console.error("[GET /api/domicilios]", error);
    return NextResponse.json({ error: "Error al obtener los domicilios." }, { status: 500 });
  }
}
