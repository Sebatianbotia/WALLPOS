import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { leerDbCompartida, CONFIG_RESTAURANTE_DEFECTO } from "@/lib/localdb";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const db = leerDbCompartida();
  return NextResponse.json(
    {
      user,
      configuracionRestaurante: {
        ...CONFIG_RESTAURANTE_DEFECTO,
        ...(db.configuracionRestaurante || {}),
      },
    },
    { status: 200 }
  );
}
