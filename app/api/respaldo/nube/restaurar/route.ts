import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { restoreBackupFromR2, isR2Configured } from "@/lib/r2";
import { conSede } from "@/lib/almacen/rutas";

/**
 * POST /api/respaldo/nube/restaurar
 * Descarga y restaura un respaldo específico desde Cloudflare R2 previa validación estricta.
 */
async function manejarPOST(request: Request) {
  const auth = await requireAuth("gestionar_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    if (!isR2Configured()) {
      return NextResponse.json(
        { error: "El respaldo en la nube (R2) no está configurado." },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    const key = body && typeof body === "object" ? (body as { key?: unknown }).key : null;

    if (typeof key !== "string" || !key.trim()) {
      return NextResponse.json(
        { error: "Debes especificar el archivo de respaldo a restaurar." },
        { status: 400 }
      );
    }

    const result = await restoreBackupFromR2(key.trim(), { esSuperadmin: auth.user.rol === "superadmin" });

    return NextResponse.json(
      {
        mensaje: "Respaldo de la nube restaurado correctamente.",
        configuracionComanda: result.restored.configuracionComanda,
        resumen: result.resumen,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error("[POST /api/respaldo/nube/restaurar]", error);
    const msg = error?.message || "No se pudo restaurar el respaldo desde la nube.";
    const status =
      msg.includes("inválido") ||
      msg.includes("inválida") ||
      msg.includes("respaldo válido") ||
      msg.includes("excede")
        ? 400
        : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}

export const POST = conSede(manejarPOST);
