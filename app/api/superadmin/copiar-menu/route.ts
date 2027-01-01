import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { conSede } from "@/lib/almacen/rutas";
import { ErrorSede, sedesService } from "@/services/sedes.service";

/**
 * Copia categorías, productos y acompañantes de una sede a otra con ids nuevos.
 * { origen, destino, reemplazar? } → { copiados: { categorias, productos, acompanantes }, reemplazados }
 */
async function manejarPOST(request: Request) {
  const auth = await requireAuth("gestionar_sedes");
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = (await request.json().catch(() => ({}))) || {};
    const origen = String(body.origen ?? "").trim();
    const destino = String(body.destino ?? "").trim();
    if (!origen || !destino) {
      return NextResponse.json({ error: "Indica la sede de origen y la de destino." }, { status: 400 });
    }
    const { reemplazados, ...copiados } = sedesService.copiarMenu(origen, destino, body.reemplazar === true);
    return NextResponse.json({ success: true, copiados, reemplazados }, { status: 200 });
  } catch (error) {
    if (error instanceof ErrorSede) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[POST /api/superadmin/copiar-menu]", error);
    return NextResponse.json({ error: "Error al copiar el menú." }, { status: 500 });
  }
}

export const POST = conSede(manejarPOST, { sinSede: true });
