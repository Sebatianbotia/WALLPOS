import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { readDb, writeDb, CONFIG_RESTAURANTE_DEFECTO } from "@/lib/localdb";

export async function GET() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const db = readDb();
  return NextResponse.json(
    { ...CONFIG_RESTAURANTE_DEFECTO, ...(db.configuracionRestaurante || {}) },
    { status: 200 }
  );
}

export async function PUT(request: Request) {
  const auth = await requireAuth("gestionar_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const db = readDb();
    const actual = { ...CONFIG_RESTAURANTE_DEFECTO, ...(db.configuracionRestaurante || {}) };

    const propinaRaw =
      body?.propinaSugeridaPct !== undefined
        ? Number(body.propinaSugeridaPct)
        : actual.propinaSugeridaPct;

    db.configuracionRestaurante = {
      moduloCocinaActivo:
        body?.moduloCocinaActivo !== undefined
          ? Boolean(body.moduloCocinaActivo)
          : actual.moduloCocinaActivo,
      propinaSugeridaPct: Number.isFinite(propinaRaw)
        ? Math.max(0, Math.min(100, propinaRaw))
        : actual.propinaSugeridaPct,
    };
    writeDb(db);
    return NextResponse.json(db.configuracionRestaurante, { status: 200 });
  } catch (error) {
    console.error("[PUT /api/configuracion/restaurante]", error);
    return NextResponse.json(
      { error: "Error al guardar la configuración del restaurante." },
      { status: 500 }
    );
  }
}
