import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { verifyJWT } from "@/lib/auth";
import { RolUsuario } from "@/types";
import { hasPermission, Permiso } from "@/lib/roles";
import { usuariosService } from "@/services/usuarios.service";

export interface SessionUser {
  _id: string;
  username: string;
  nombre: string;
  rol: RolUsuario;
  puedeEntregarObsequios?: boolean;
  sessionId?: string;
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get("auth_token")?.value;
  if (!token) return null;

  const payload = await verifyJWT(token);
  if (!payload) return null;

  const sessionId = typeof payload.jti === "string" ? payload.jti : undefined;
  if (sessionId && !usuariosService.validarYTocarSesion(sessionId)) {
    return null;
  }

  const rol = (payload.rol as RolUsuario) || "admin";
  const userId = String(payload.sub || payload.username || "admin");
  const usuarioDb = usuariosService.obtenerPorId(userId);
  return {
    _id: userId,
    username: String(payload.username || "admin"),
    nombre: String(payload.nombre || payload.username || "Administrador"),
    rol,
    puedeEntregarObsequios:
      rol === "admin" || Boolean(usuarioDb?.puedeEntregarObsequios),
    sessionId,
  };
}

export async function requireAuth(
  permisoRequerido?: Permiso | Permiso[]
): Promise<{ user: SessionUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse }> {
  const user = await getSessionUser();
  if (!user) {
    return {
      errorResponse: NextResponse.json({ error: "No autorizado." }, { status: 401 }),
    };
  }

  if (permisoRequerido) {
    const lista = Array.isArray(permisoRequerido) ? permisoRequerido : [permisoRequerido];
    const permitido = lista.some((p) => hasPermission(user.rol, p));
    if (!permitido) {
      return {
        errorResponse: NextResponse.json(
          { error: "No tienes permisos suficientes para realizar esta acción." },
          { status: 403 }
        ),
      };
    }
  }

  return { user };
}
