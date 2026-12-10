import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { usuariosService } from "@/services/usuarios.service";

export async function GET() {
  const auth = await requireAuth("gestionar_usuarios");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const sesiones = usuariosService.obtenerSesionesActivas();
    return NextResponse.json(
      { sesiones, sesionActualId: auth.user.sessionId || null },
      { status: 200 }
    );
  } catch (error) {
    console.error("[GET /api/auth/sesiones]", error);
    return NextResponse.json({ error: "Error al consultar sesiones." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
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
