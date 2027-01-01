import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { datosParaDescargar, getDbMetadata, restoreDb } from "@/lib/localdb";
import { conSede } from "@/lib/almacen/rutas";

/**
 * GET /api/respaldo
 * - Sin ?download=1: devuelve resumen, tamaño y ruta local de la base de datos.
 * - Con ?download=1: descarga el archivo JSON completo de la base de datos.
 */
async function manejarGET(request: Request) {
  const auth = await requireAuth("gestionar_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const download = searchParams.get("download") === "1";

    if (download) {
      // Con PostgreSQL: solo la sede activa y sus usuarios, sin contraseñas ni sesiones
      const db = datosParaDescargar();
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      const timestamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
        now.getDate()
      )}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
      const filename = `respaldo-gestion-mesas-${timestamp}.json`;

      return new NextResponse(JSON.stringify(db, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const metadata = getDbMetadata();
    return NextResponse.json(metadata, { status: 200 });
  } catch (error) {
    console.error("[GET /api/respaldo]", error);
    return NextResponse.json(
      { error: "No se pudo leer la información de respaldo." },
      { status: 500 }
    );
  }
}

/**
 * POST /api/respaldo
 * Restaura una copia de seguridad JSON validada en database.json.
 */
async function manejarPOST(request: Request) {
  const auth = await requireAuth("gestionar_config");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const payload =
      body && typeof body === "object" && !Array.isArray(body) && "datos" in body
        ? (body as { datos: unknown }).datos
        : body;

    const restored = restoreDb(payload);

    return NextResponse.json(
      {
        mensaje: "Respaldo restaurado correctamente.",
        configuracionComanda: restored.configuracionComanda,
        resumen: {
          productos: restored.productos.length,
          ventas: restored.ventas.length,
          gruposAcompanantes: restored.gruposAcompanantes.length,
          mesas: restored.mesas.length,
        },
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error("[POST /api/respaldo]", error);
    const message = error?.message || "No se pudo restaurar el respaldo.";
    const status =
      message.includes("inválido") || message.includes("respaldo válido") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export const GET = conSede(manejarGET);
export const POST = conSede(manejarPOST);
