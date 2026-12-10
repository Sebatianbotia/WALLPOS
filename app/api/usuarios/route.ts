import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { usuariosService } from "@/services/usuarios.service";
import { RolUsuario } from "@/types";

export async function GET() {
  const auth = await requireAuth("gestionar_usuarios");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const usuarios = usuariosService.obtenerTodos();
    return NextResponse.json(usuarios, { status: 200 });
  } catch (error) {
    console.error("[GET /api/usuarios]", error);
    return NextResponse.json({ error: "Error al obtener usuarios." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth("gestionar_usuarios");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const { nombre, username, password, rol } = body as {
      nombre: string;
      username: string;
      password: string;
      rol: RolUsuario;
    };

    const nuevo = usuariosService.crear({ nombre, username, password, rol });
    return NextResponse.json(nuevo, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al crear el usuario." },
      { status: 400 }
    );
  }
}
