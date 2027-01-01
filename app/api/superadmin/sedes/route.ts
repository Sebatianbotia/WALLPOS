import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { conSede } from "@/lib/almacen/rutas";
import { usuariosService } from "@/services/usuarios.service";
import { ErrorSede, sedeIdsDeUsuario, sedesService } from "@/services/sedes.service";

function responderError(error: unknown, ruta: string) {
  if (error instanceof ErrorSede) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(`[${ruta}]`, error);
  return NextResponse.json({ error: "Error al guardar la sede." }, { status: 500 });
}

/** Todas las sedes, con cuántos usuarios tiene cada una. */
async function manejarGET() {
  const auth = await requireAuth("gestionar_sedes");
  if (auth.errorResponse) return auth.errorResponse;
  const usuarios = usuariosService.obtenerTodos();
  const sedes = sedesService.listar().map((s) => ({
    ...s,
    usuarios: usuarios.filter((u) => u.rol !== "superadmin" && sedeIdsDeUsuario(u).includes(s._id)).length,
  }));
  return NextResponse.json({ sedes }, { status: 200 });
}

/** Crea una sede con mesas, zonas y configuración de ejemplo, sin productos. */
async function manejarPOST(request: Request) {
  const auth = await requireAuth("gestionar_sedes");
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await request.json().catch(() => ({}));
    const sede = sedesService.crear(body || {});
    return NextResponse.json({ sede }, { status: 201 });
  } catch (error) {
    return responderError(error, "POST /api/superadmin/sedes");
  }
}

/** Edita nombre, dirección, teléfono, NIT o la activa/desactiva. El id va en el cuerpo. */
async function manejarPATCH(request: Request) {
  const auth = await requireAuth("gestionar_sedes");
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = (await request.json().catch(() => ({}))) || {};
    const id = String(body.id ?? body._id ?? body.sedeId ?? "").trim();
    if (!id) return NextResponse.json({ error: "Indica la sede a editar." }, { status: 400 });
    const sede = sedesService.editar(id, body);
    return NextResponse.json({ sede }, { status: 200 });
  } catch (error) {
    return responderError(error, "PATCH /api/superadmin/sedes");
  }
}

// Sin sede: el dueño administra todas, esté donde esté
export const GET = conSede(manejarGET, { sinSede: true });
export const POST = conSede(manejarPOST, { sinSede: true });
export const PATCH = conSede(manejarPATCH, { sinSede: true });
