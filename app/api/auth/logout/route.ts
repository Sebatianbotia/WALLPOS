import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { usuariosService } from "@/services/usuarios.service";
import { conSede } from "@/lib/almacen/rutas";

async function manejarPOST(request: Request) {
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

// Sin sede: cerrar sesión siempre debe funcionar
export const POST = conSede(manejarPOST, { sinSede: true });
