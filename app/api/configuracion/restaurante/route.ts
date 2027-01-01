import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { readDb, writeDb, CONFIG_RESTAURANTE_DEFECTO } from "@/lib/localdb";
import { conSede } from "@/lib/almacen/rutas";

async function manejarGET() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const db = readDb();
  return NextResponse.json(
    { ...CONFIG_RESTAURANTE_DEFECTO, ...(db.configuracionRestaurante || {}) },
    { status: 200 }
  );
}

async function manejarPUT(request: Request) {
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

    const descuentosRaw = Array.isArray(body?.descuentos)
      ? body.descuentos.map((d: any) => ({
          id: String(d.id || crypto.randomUUID()),
          nombre: String(d.nombre || "Descuento").trim(),
          tipo: d.tipo === "monto_fijo" ? ("monto_fijo" as const) : ("porcentaje" as const),
          valor: Math.max(0, Number(d.valor) || 0),
          diasSemana: Array.isArray(d.diasSemana)
            ? d.diasSemana.map((n: any) => Number(n)).filter((n: number) => n >= 0 && n <= 6)
            : [],
          fechaEspecial: d.fechaEspecial ? String(d.fechaEspecial).trim() : "",
          activo: Boolean(d.activo),
        }))
      : actual.descuentos || [];

    db.configuracionRestaurante = {
      moduloCocinaActivo:
        body?.moduloCocinaActivo !== undefined
          ? Boolean(body.moduloCocinaActivo)
          : actual.moduloCocinaActivo,
      propinaSugeridaPct: Number.isFinite(propinaRaw)
        ? Math.max(0, Math.min(100, propinaRaw))
        : actual.propinaSugeridaPct,
      descuentos: descuentosRaw,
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

export const GET = conSede(manejarGET);
export const PUT = conSede(manejarPUT);
