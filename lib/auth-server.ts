import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { verifyJWT } from "@/lib/auth";
import { RolUsuario } from "@/types";
import { esAdministrador, hasPermission, Permiso } from "@/lib/roles";
import { usuariosService } from "@/services/usuarios.service";
import { sedeActualSiHay } from "@/lib/almacen";

export interface SessionUser {
  _id: string;
  username: string;
  nombre: string;
  rol: RolUsuario;
  puedeEntregarObsequios?: boolean;
  sessionId?: string;
  /** Sede en la que trabaja esta petición (la fija conSede). Sin ella, aún no eligió. */
  sedeId?: string;
  /** Sedes asignadas al usuario (el superadmin entra a todas aunque no estén aquí). */
  sedeIds?: string[];
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get("auth_token")?.value;
  if (!token) return null;

  const payload = await verifyJWT(token);
  if (!payload) return null;

  const sessionId = typeof payload.jti === "string" ? payload.jti : undefined;
  const userId = String(payload.sub || payload.username || "admin");
  const usuarioDb = usuariosService.obtenerPorId(userId);
  // Un usuario eliminado o desactivado queda fuera de inmediato, aunque su token siga vigente.
  // Los tokens se firman siempre con el _id del usuario (sub) y duran 24 h: no hay tokens
  // válidos de otra forma. Tras restaurar un respaldo con otros usuarios, toca volver a entrar.
  if (!usuarioDb || usuarioDb.activo === false) return null;
  // El rol vigente es el guardado: si el dueño cambia el rol de alguien, vale de inmediato
  const rol = usuarioDb.rol;
  if (!usuariosService.validarYTocarSesion(sessionId, rol)) {
    return null;
  }

  return {
    _id: userId,
    username: String(payload.username || "admin"),
    nombre: String(payload.nombre || payload.username || "Administrador"),
    rol,
    puedeEntregarObsequios: esAdministrador(rol) || Boolean(usuarioDb.puedeEntregarObsequios),
    sessionId,
    sedeId: sedeActualSiHay() ?? undefined,
    sedeIds: usuarioDb.sedeIds,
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
