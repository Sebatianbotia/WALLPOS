import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { hasPermission } from "@/lib/roles";
import {
  getCloudBackupStatus,
  isR2Configured,
  listCloudBackups,
  syncBackupToR2,
  syncObsequiosToR2,
  reconcileWithR2,
} from "@/lib/r2";
import { conSede } from "@/lib/almacen/rutas";

/**
 * GET /api/respaldo/nube
 * - Sin ?list=1: devuelve estado local de sincronización (no bloquea si no hay internet).
 * - Con ?list=1: consulta la lista de respaldos disponibles en Cloudflare R2.
 */
async function manejarGET(request: Request) {
  const auth = await requireAuth("gestionar_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const includeList = searchParams.get("list") === "1";
    const status = getCloudBackupStatus();

    if (!includeList) {
      return NextResponse.json({ status }, { status: 200 });
    }

    if (!isR2Configured()) {
      return NextResponse.json(
        {
          status,
          backups: [],
          error: "El respaldo en la nube (R2) no está configurado.",
        },
        { status: 400 }
      );
    }

    const backups = await listCloudBackups({ esSuperadmin: auth.user.rol === "superadmin" });
    return NextResponse.json({ status, backups }, { status: 200 });
  } catch (error: any) {
    const status = getCloudBackupStatus();
    return NextResponse.json(
      {
        status,
        backups: [],
        error: error?.message || "No se pudo consultar los respaldos en la nube.",
      },
      { status: 502 }
    );
  }
}

/**
 * POST /api/respaldo/nube
 * Sincroniza la base de datos local con Cloudflare R2 si hay cambios pendientes (o force=true).
 * El respaldo automático corre en la sesión de cualquier rol; forzar o reconciliar es solo de administración.
 */
async function manejarPOST(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    let force = false;
    let mode: "push" | "reconcile" = "push";
    try {
      const body = await request.json();
      if (body && typeof body === "object") {
        if (body.force === true) force = true;
        if (body.mode === "reconcile") mode = "reconcile";
      }
    } catch {
      // Body vacío es válido
    }

    if (
      (force || mode === "reconcile") &&
      !hasPermission(auth.user.rol, "gestionar_config")
    ) {
      return NextResponse.json(
        { error: "No tienes permisos suficientes para realizar esta acción." },
        { status: 403 }
      );
    }

    if (!isR2Configured()) {
      return NextResponse.json(
        {
          synced: false,
          status: getCloudBackupStatus(),
          message: "El respaldo en la nube (R2) no está configurado.",
        },
        { status: 400 }
      );
    }

    const obsequiosOk = await syncObsequiosToR2();
    const result =
      mode === "reconcile"
        ? await reconcileWithR2()
        : await syncBackupToR2({ force });
    return NextResponse.json({ ...result, obsequiosOk }, { status: 200 });
  } catch (error: any) {
    console.error("[POST /api/respaldo/nube]", error);
    return NextResponse.json(
      {
        synced: false,
        status: getCloudBackupStatus(),
        message: "Error inesperado al intentar respaldar en la nube.",
      },
      { status: 500 }
    );
  }
}

export const GET = conSede(manejarGET);
export const POST = conSede(manejarPOST);
