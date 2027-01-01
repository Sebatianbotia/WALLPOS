import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { usuariosService } from "@/services/usuarios.service";
import { ErrorSede, sedeIdsDeUsuario, sedesAsignadasPor } from "@/services/sedes.service";
import { usaBaseDeDatos } from "@/lib/almacen";
import { RolUsuario } from "@/types";
import { conSede } from "@/lib/almacen/rutas";

/** Usuarios de la sede activa (con sus sedeIds). Un admin no ve a los superadmin. */
async function manejarGET() {
  const auth = await requireAuth("gestionar_usuarios");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const sede = auth.user.sedeId;
    const esSuper = auth.user.rol === "superadmin";
    const usuarios = usuariosService
      .obtenerTodos()
      .map((u) => ({ ...u, sedeIds: sedeIdsDeUsuario(u) }))
      .filter((u) => (esSuper || u.rol !== "superadmin") && (!sede || u.sedeIds.includes(sede)));
    return NextResponse.json(usuarios, { status: 200 });
  } catch (error) {
    console.error("[GET /api/usuarios]", error);
    return NextResponse.json({ error: "Error al obtener usuarios." }, { status: 500 });
  }
}

async function manejarPOST(request: Request) {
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
    if (rol === "superadmin" && auth.user.rol !== "superadmin") {
      return NextResponse.json(
        { error: "Solo el superadmin puede crear otro superadmin." },
        { status: 403 }
      );
    }

    // Sin sedes indicadas, el usuario nuevo trabaja en la sede activa de quien lo crea
    let sedeIds: string[] | undefined;
    if (usaBaseDeDatos()) {
      sedeIds =
        body?.sedeIds !== undefined
          ? sedesAsignadasPor(auth.user, null, body.sedeIds)
          : auth.user.sedeId
            ? [auth.user.sedeId]
            : [];
    }

    const nuevo = usuariosService.crear({ nombre, username, password, rol, sedeIds });
    return NextResponse.json({ ...nuevo, sedeIds: sedeIdsDeUsuario(nuevo) }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al crear el usuario." },
      { status: error instanceof ErrorSede ? error.status : 400 }
    );
  }
}

export const GET = conSede(manejarGET);
export const POST = conSede(manejarPOST);
