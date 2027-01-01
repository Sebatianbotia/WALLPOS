import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { conSede } from "@/lib/almacen/rutas";
import { sedesService } from "@/services/sedes.service";

const valida = (v: string | null) => !v || Number.isFinite(new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00` : v).getTime());

/**
 * Totales por sede y consolidados entre desde y hasta (ISO con hora, o solo fecha = día
 * completo). Sin fechas, todo el historial.
 */
async function manejarGET(request: Request) {
  const auth = await requireAuth("gestionar_sedes");
  if (auth.errorResponse) return auth.errorResponse;
  const { searchParams } = new URL(request.url);
  const desde = searchParams.get("desde");
  const hasta = searchParams.get("hasta");
  if (!valida(desde) || !valida(hasta)) {
    return NextResponse.json({ error: "Las fechas del resumen no son válidas." }, { status: 400 });
  }
  try {
    const resumen = sedesService.resumen({ desde: desde || undefined, hasta: hasta || undefined });
    return NextResponse.json({ desde, hasta, ...resumen }, { status: 200 });
  } catch (error) {
    console.error("[GET /api/superadmin/resumen]", error);
    return NextResponse.json({ error: "Error al generar el resumen." }, { status: 500 });
  }
}

export const GET = conSede(manejarGET, { sinSede: true });
