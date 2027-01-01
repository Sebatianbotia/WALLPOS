import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { generarPresignedUrlSubida, isR2Configured } from "@/lib/r2";
import { conSede } from "@/lib/almacen/rutas";

async function manejarPOST(request: Request) {
  const auth = await requireAuth("ver_ventas");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    if (!isR2Configured()) {
      return NextResponse.json(
        { error: "El respaldo en la nube (R2) no está configurado." },
        { status: 400 }
      );
    }

    const body = await request.json();
    const fileName = String(body?.fileName || "").trim();
    const contentType = String(
      body?.contentType || "application/octet-stream"
    ).trim();

    if (!fileName) {
      return NextResponse.json(
        { error: "fileName es requerido" },
        { status: 400 }
      );
    }

    const { url, key } = await generarPresignedUrlSubida(fileName, contentType);
    return NextResponse.json({ url, key });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "No se pudo generar la URL firmada." },
      { status: 500 }
    );
  }
}

export const POST = conSede(manejarPOST);
