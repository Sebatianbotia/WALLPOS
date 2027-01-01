import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { conSede } from "@/lib/almacen/rutas";
import { usuariosService } from "@/services/usuarios.service";
import { resumirSede, sedeIdsDeUsuario, sedesService } from "@/services/sedes.service";
import type { RolUsuario } from "@/types";

/** Todos los usuarios con sus sedes (sedeIds), y la lista de sedes para asignar. */
async function manejarGET() {
  const auth = await requireAuth("gestionar_sedes");
  if (auth.errorResponse) return auth.errorResponse;
  const usuarios = usuariosService.obtenerTodos().map((u) => ({ ...u, sedeIds: sedeIdsDeUsuario(u) }));
  const sedes = sedesService.listar().map((s) => ({ ...resumirSede(s), activa: s.activa !== false }));
  return NextResponse.json({ usuarios, sedes }, { status: 200 });
}

/** Asigna sedes, rol y/o estado a un usuario. El id va en el cuerpo. */
async function manejarPATCH(request: Request) {
  const auth = await requireAuth("gestionar_sedes");
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = (await request.json().catch(() => ({}))) || {};
    const id = String(body.id ?? body._id ?? body.usuarioId ?? "").trim();
    if (!id) return NextResponse.json({ error: "Indica el usuario." }, { status: 400 });
    if (body.sedeIds !== undefined && !Array.isArray(body.sedeIds)) {
      return NextResponse.json({ error: "Las sedes deben ser una lista." }, { status: 400 });
    }
    const actualizado = usuariosService.actualizar(id, {
      sedeIds: body.sedeIds,
      rol: body.rol as RolUsuario | undefined,
      activo: typeof body.activo === "boolean" ? body.activo : undefined,
    });
    if (!actualizado) return NextResponse.json({ error: "Usuario no encontrado." }, { status: 404 });
    return NextResponse.json(
      { usuario: { ...actualizado, sedeIds: sedeIdsDeUsuario(actualizado) } },
      { status: 200 }
    );
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error)?.message || "Error al actualizar el usuario." },
      { status: 400 }
    );
  }
}

export const GET = conSede(manejarGET, { sinSede: true });
export const PATCH = conSede(manejarPATCH, { sinSede: true });
