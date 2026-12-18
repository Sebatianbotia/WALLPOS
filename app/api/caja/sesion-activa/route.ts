import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";

interface ActiveCajaSession {
  clientId: string;
  userId: string;
  userName: string;
  lastSeen: number;
}

const STALE_MS = 25000;

declare global {
  var __wallposActiveCajaSession: ActiveCajaSession | null | undefined;
}

function getActiveSession(): ActiveCajaSession | null {
  const current = globalThis.__wallposActiveCajaSession || null;
  if (!current) return null;
  if (Date.now() - current.lastSeen > STALE_MS) {
    globalThis.__wallposActiveCajaSession = null;
    return null;
  }
  return current;
}

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  const clientId = req.nextUrl.searchParams.get("clientId") || "";
  const active = getActiveSession();

  return NextResponse.json({
    activeClientId: active?.clientId || null,
    userName: active?.userName || null,
    isOwner: Boolean(active && clientId && active.clientId === clientId),
    ocupadaPorOtro: Boolean(active && clientId && active.clientId !== clientId),
  });
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const clientId = String(body?.clientId || "").trim();
    const action = body?.action === "claim" ? "claim" : "heartbeat";

    if (!clientId) {
      return NextResponse.json({ error: "clientId requerido" }, { status: 400 });
    }

    const active = getActiveSession();

    if (action === "claim" || !active || active.clientId === clientId) {
      globalThis.__wallposActiveCajaSession = {
        clientId,
        userId: user._id,
        userName: user.nombre,
        lastSeen: Date.now(),
      };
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

export async function DELETE(req: NextRequest) {
  const clientId = req.nextUrl.searchParams.get("clientId") || "";
  const active = getActiveSession();
  if (active && clientId && active.clientId === clientId) {
    globalThis.__wallposActiveCajaSession = null;
  }
  return NextResponse.json({ ok: true });
}
