import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { usuariosService } from "@/services/usuarios.service";
import {
  ErrorSede,
  compartidoConSedesAjenas,
  motivoSinPermisoSobreUsuario,
  sedeIdsDeUsuario,
  sedesAsignadasPor,
} from "@/services/sedes.service";
import { usaBaseDeDatos } from "@/lib/almacen";
import { RolUsuario } from "@/types";
import { conSede } from "@/lib/almacen/rutas";

async function manejarPATCH(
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

    const objetivo = usuariosService.obtenerPorId(id);
    if (!objetivo) {
      return NextResponse.json({ error: "Usuario no encontrado." }, { status: 404 });
    }
    const motivo = motivoSinPermisoSobreUsuario(auth.user, objetivo);
    if (motivo) return NextResponse.json({ error: motivo }, { status: 403 });
    if (rol === "superadmin" && auth.user.rol !== "superadmin") {
      return NextResponse.json(
        { error: "Solo el superadmin puede dar el rol de superadmin." },
        { status: 403 }
      );
    }
    // Nombre, rol, contraseña, activo y obsequios valen en todas sus sedes: si también trabaja
    // en sedes que este admin no administra, solo puede cambiarle las sedes propias (igual que
    // al eliminar). Mandar el mismo valor que ya tiene no cuenta como cambio.
    const cambiaAlgoGlobal =
      (typeof nombre === "string" && nombre.trim() !== "" && nombre.trim() !== objetivo.nombre) ||
      (rol !== undefined && rol !== objetivo.rol) ||
      (typeof password === "string" && password !== "") ||
      (activo !== undefined && Boolean(activo) !== objetivo.activo) ||
      (puedeEntregarObsequios !== undefined &&
        Boolean(puedeEntregarObsequios) !== Boolean(objetivo.puedeEntregarObsequios));
    if (cambiaAlgoGlobal && compartidoConSedesAjenas(auth.user, objetivo)) {
      return NextResponse.json(
        {
          error:
            "Ese usuario también trabaja en sedes que no administras: solo el superadmin puede cambiarle el nombre, el rol, la contraseña, los obsequios o desactivarlo.",
        },
        { status: 403 }
      );
    }
    const sedeIds =
      usaBaseDeDatos() && body?.sedeIds !== undefined
        ? sedesAsignadasPor(auth.user, objetivo, body.sedeIds)
        : undefined;

    const actualizado = usuariosService.actualizar(id, {
      nombre,
      rol,
      activo,
      puedeEntregarObsequios,
      password,
      sedeIds,
    });
    if (!actualizado) {
      return NextResponse.json({ error: "Usuario no encontrado." }, { status: 404 });
    }
    return NextResponse.json({ ...actualizado, sedeIds: sedeIdsDeUsuario(actualizado) }, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al actualizar el usuario." },
      { status: error instanceof ErrorSede ? error.status : 400 }
    );
  }
}

async function manejarDELETE(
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

    const objetivo = usuariosService.obtenerPorId(id);
    if (!objetivo) {
      return NextResponse.json({ error: "Usuario no encontrado." }, { status: 404 });
    }
    const motivo = motivoSinPermisoSobreUsuario(auth.user, objetivo);
    if (motivo) return NextResponse.json({ error: motivo }, { status: 403 });
    if (auth.user.rol !== "superadmin") {
      // Si también trabaja en sedes ajenas, borrarlo las dejaría sin ese usuario
      const mias = new Set(sedeIdsDeUsuario(auth.user));
      if (sedeIdsDeUsuario(objetivo).some((s) => !mias.has(s))) {
        return NextResponse.json(
          { error: "Ese usuario también trabaja en otras sedes: quítale tus sedes en vez de eliminarlo." },
          { status: 403 }
        );
      }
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

export const PATCH = conSede(manejarPATCH);
export const DELETE = conSede(manejarDELETE);
