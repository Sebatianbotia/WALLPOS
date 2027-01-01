import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { getActiveCajaSession, setActiveCajaSession } from "@/lib/cajaSesion";
import { conSede } from "@/lib/almacen/rutas";

async function manejarGET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  const clientId = req.nextUrl.searchParams.get("clientId") || "";
  const active = getActiveCajaSession();

  return NextResponse.json({
    activeClientId: active?.clientId || null,
    userName: active?.userName || null,
    isOwner: Boolean(active && clientId && active.clientId === clientId),
    ocupadaPorOtro: Boolean(active && clientId && active.clientId !== clientId),
  });
}

async function manejarPOST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    // El middleware ya descartó los tokens vencidos: este fue cerrado desde otro lugar
    return NextResponse.json(
      { error: "La sesión fue cerrada.", sesionCerrada: true },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const clientId = String(body?.clientId || "").trim();
    const action = body?.action === "claim" ? "claim" : "heartbeat";

    if (!clientId) {
      return NextResponse.json({ error: "clientId requerido" }, { status: 400 });
    }

    const active = getActiveCajaSession();

    if (action === "claim" || !active || active.clientId === clientId) {
      setActiveCajaSession({
        clientId,
        userId: user._id,
        userName: user.nombre,
        lastSeen: Date.now(),
      });
      return NextResponse.json({
        isOwner: true,
        ocupadaPorOtro: false,
      });
    }

    return NextResponse.json({
      isOwner: false,
      ocupadaPorOtro: true,
      userName: active.userName,
    });
  } catch {
    return NextResponse.json({ error: "Error en sesión de caja" }, { status: 500 });
  }
}

async function manejarDELETE(req: NextRequest) {
  const clientId = req.nextUrl.searchParams.get("clientId") || "";
  const active = getActiveCajaSession();
  if (active && clientId && active.clientId === clientId) {
    setActiveCajaSession(null);
  }
  return NextResponse.json({ ok: true });
}

export const GET = conSede(manejarGET);
export const POST = conSede(manejarPOST);
export const DELETE = conSede(manejarDELETE);
