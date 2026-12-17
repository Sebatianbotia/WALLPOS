import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { usuariosService } from "@/services/usuarios.service";
import { RolUsuario } from "@/types";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("gestionar_usuarios");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    const body = await request.json();
    const { nombre, rol, activo, puedeEntregarObsequios, password } = body as {
      nombre?: string;
      rol?: RolUsuario;
      activo?: boolean;
      puedeEntregarObsequios?: boolean;
      password?: string;
    };

    const actualizado = usuariosService.actualizar(id, {
      nombre,
      rol,
      activo,
      puedeEntregarObsequios,
      password,
    });
    if (!actualizado) {
      return NextResponse.json({ error: "Usuario no encontrado." }, { status: 404 });
    }
    return NextResponse.json(actualizado, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al actualizar el usuario." },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("gestionar_usuarios");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;
    if (auth.user._id === id) {
      return NextResponse.json(
        { error: "No puedes eliminar tu propio usuario mientras estás conectado." },
        { status: 400 }
      );
    }

    const eliminado = usuariosService.eliminar(id);
    if (!eliminado) {
      return NextResponse.json({ error: "Usuario no encontrado." }, { status: 404 });
    }
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al eliminar el usuario." },
      { status: 400 }
    );
  }
}
