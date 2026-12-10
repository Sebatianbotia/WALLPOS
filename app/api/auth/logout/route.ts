import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { usuariosService } from "@/services/usuarios.service";

export async function POST(request: Request) {
  try {
    const user = await getSessionUser();
    if (user?.sessionId) {
      usuariosService.cerrarSesion(user.sessionId);
    }
  } catch {}

  const response = NextResponse.json({ success: true }, { status: 200 });

  let isHttps = false;
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) {
    isHttps = proto === "https";
  } else {
    try {
      isHttps = new URL(request.url).protocol === "https:";
    } catch {
      isHttps = false;
    }
  }

  response.cookies.set({
    name: "auth_token",
    value: "",
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    expires: new Date(0),
    path: "/",
  });

  return response;
}
