import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { acompanantesService } from "@/services/acompanantes.service";
import { conSede } from "@/lib/almacen/rutas";

// GET /api/acompanantes → Lista todos los grupos de acompañantes
async function manejarGET() {
  try {
    const grupos = acompanantesService.obtenerTodos();
    return NextResponse.json(grupos, { status: 200 });
  } catch (error) {
    console.error("[GET /api/acompanantes]", error);
    return NextResponse.json(
      { error: "Error al obtener los grupos de acompañantes." },
      { status: 500 }
    );
  }
}

// POST /api/acompanantes → Crea un nuevo grupo de acompañantes
// Body: { nombre: string; opciones: string[] }
async function manejarPOST(request: Request) {
  const auth = await requireAuth("editar_menu");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const { nombre, opciones } = body as { nombre: string; opciones: string[] };

    if (!nombre || !nombre.trim()) {
      return NextResponse.json(
        { error: 'El campo "nombre" del grupo es obligatorio.' },
        { status: 400 }
      );
    }

    if (!Array.isArray(opciones) || opciones.length === 0) {
      return NextResponse.json(
        { error: "Debes incluir al menos una opción para el grupo." },
        { status: 400 }
      );
    }

    const nuevo = acompanantesService.crear(nombre, opciones);
    return NextResponse.json(nuevo, { status: 201 });
  } catch (error) {
    console.error("[POST /api/acompanantes]", error);
    return NextResponse.json(
      { error: "Error al crear el grupo de acompañantes." },
      { status: 500 }
    );
  }
}

export const GET = conSede(manejarGET);
export const POST = conSede(manejarPOST);
