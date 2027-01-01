import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { usuariosService } from "@/services/usuarios.service";
import { conSede } from "@/lib/almacen/rutas";
import { sedeDeSesion, sedeIdsDeUsuario } from "@/services/sedes.service";
import type { SesionUsuario } from "@/types";

/**
 * Sesión de alguien que HOY es superadmin. Se mira el rol actual del usuario, no el que se
 * guardó al entrar: así un admin ascendido después (o el dueño tras la migración) tampoco
 * queda a la vista de los admin.
 */
function esDeSuperadmin(s: SesionUsuario): boolean {
  const rol = usuariosService.obtenerPorId(s.usuarioId)?.rol ?? s.rol;
  return rol === "superadmin";
}

/**
 * Un admin ve y cierra las sesiones que trabajan en su sede y también las que aún no eligieron
 * sede (sedeId null) de usuarios que pertenecen a ella; nunca las de superadmins.
 */
function visibleParaAdmin(s: SesionUsuario, sedeId: string | null): boolean {
  if (esDeSuperadmin(s) || sedeId === null) return false;
  const sede = sedeDeSesion(s);
  if (sede === sedeId) return true;
  if (sede !== null) return false;
  const usuario = usuariosService.obtenerPorId(s.usuarioId);
  return Boolean(usuario && sedeIdsDeUsuario(usuario).includes(sedeId));
}

async function manejarGET() {
  const auth = await requireAuth("gestionar_usuarios");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    // Un admin ve las sesiones de su sede (sin las de superadmins); el superadmin, todas
    const esSuper = auth.user.rol === "superadmin";
    const sedeId = auth.user.sedeId ?? null;
    const sesiones = usuariosService
      .obtenerSesionesActivas()
      .filter((s) => esSuper || visibleParaAdmin(s, sedeId));
    return NextResponse.json(
      { sesiones, sesionActualId: auth.user.sessionId || null },
      { status: 200 }
    );
  } catch (error) {
    console.error("[GET /api/auth/sesiones]", error);
    return NextResponse.json({ error: "Error al consultar sesiones." }, { status: 500 });
  }
}

async function manejarDELETE(request: Request) {
  const auth = await requireAuth("gestionar_usuarios");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id") || "";
    if (!id) {
      return NextResponse.json({ error: "ID de sesión requerido." }, { status: 400 });
    }
    if (auth.user.sessionId === id) {
      return NextResponse.json(
        { error: "No puedes revocar tu propia sesión activa desde aquí." },
        { status: 400 }
      );
    }
    const sesion = usuariosService.obtenerSesion(id);
    if (
      sesion &&
      auth.user.rol !== "superadmin" &&
      !visibleParaAdmin(sesion, auth.user.sedeId ?? null)
    ) {
      return NextResponse.json(
        { error: "Solo puedes cerrar sesiones de tu sede." },
        { status: 403 }
      );
    }
    const ok = usuariosService.revocarSesion(id);
    if (!ok) {
      return NextResponse.json({ error: "Sesión no encontrada." }, { status: 404 });
    }
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("[DELETE /api/auth/sesiones]", error);
    return NextResponse.json({ error: "Error al cerrar sesión remota." }, { status: 500 });
  }
}

export const GET = conSede(manejarGET);
export const DELETE = conSede(manejarDELETE);
