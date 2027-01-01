import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { readDb, writeDb } from "@/lib/localdb";
import { conSede } from "@/lib/almacen/rutas";

// ─────────────────────────────────────────
// GET /api/historial/[id]
// ─────────────────────────────────────────
async function manejarGET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("ver_ventas");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;

    if (!id) {
      return NextResponse.json({ error: "ID inválido." }, { status: 400 });
    }

    const db = readDb();
    const mesa = db.historial.find(m => m._id === id);

    if (!mesa) {
      return NextResponse.json(
        { error: "Registro de historial no encontrado." },
        { status: 404 }
      );
    }

    return NextResponse.json(mesa, { status: 200 });
  } catch (error) {
    console.error("[GET /api/historial/[id]]", error);
    return NextResponse.json(
      { error: "Error al obtener el registro." },
      { status: 500 }
    );
  }
}

// ─────────────────────────────────────────
// DELETE /api/historial/[id]
// ─────────────────────────────────────────
async function manejarDELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth("anular_venta");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await params;

    if (!id) {
      return NextResponse.json({ error: "ID inválido." }, { status: 400 });
    }

    const db = readDb();
    const initialLength = db.historial.length;
    db.historial = db.historial.filter(m => m._id !== id);

    if (db.historial.length === initialLength) {
      return NextResponse.json(
        { error: "Registro no encontrado." },
        { status: 404 }
      );
    }

    writeDb(db);

    return NextResponse.json(
      { message: "Registro eliminado del historial correctamente." },
      { status: 200 }
    );
  } catch (error) {
    console.error("[DELETE /api/historial/[id]]", error);
    return NextResponse.json(
      { error: "Error al eliminar el registro." },
      { status: 500 }
    );
  }
}

export const GET = conSede(manejarGET);
export const DELETE = conSede(manejarDELETE);
