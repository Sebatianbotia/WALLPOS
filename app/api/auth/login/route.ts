import { NextResponse } from "next/server";
import { signJWT } from "@/lib/auth";
import { usuariosService } from "@/services/usuarios.service";
import { getHomeRouteForRole } from "@/lib/roles";
import { setActiveCajaSession } from "@/lib/cajaSesion";

const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000; // 15 minutos
const failedAttempts = new Map<string, { count: number; resetAt: number }>();

function getClientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip") || "local";
}

function isSecureRequest(request: Request): boolean {
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) return proto === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  try {
    if (!process.env.JWT_SECRET) {
      console.error("[POST /api/auth/login] JWT_SECRET no configurado.");
      return NextResponse.json(
        { error: "Configuración de autenticación incompleta en el servidor." },
        { status: 500 }
      );
    }

    const clientKey = getClientKey(request);
    const now = Date.now();
    const record = failedAttempts.get(clientKey);
    if (record && record.resetAt > now && record.count >= MAX_ATTEMPTS) {
      return NextResponse.json(
        { error: "Demasiados intentos fallidos. Intenta de nuevo en unos minutos." },
        { status: 429 }
      );
    }

    const body = await request.json();
    const username = typeof body?.username === "string" ? body.username : "";
    const password = typeof body?.password === "string" ? body.password : "";

    if (!username || !password || username.length > 128 || password.length > 256) {
      return NextResponse.json({ error: "Credenciales inválidas" }, { status: 401 });
    }

    const usuario = usuariosService.autenticar(username, password);

    if (usuario) {
      failedAttempts.delete(clientKey);

      if (usuario.rol === "cajero") {
        const abierta = usuariosService.obtenerSesionCajero();
        if (abierta && body?.cerrarOtraCaja !== true) {
          return NextResponse.json(
            {
              error: "Ya hay una sesión de Caja abierta.",
              cajaAbierta: {
                nombre: abierta.nombre,
                dispositivo: abierta.dispositivo,
                ultimoAcceso: abierta.ultimoAcceso,
              },
            },
            { status: 409 }
          );
        }
      }

      const userAgent = request.headers.get("user-agent") || "";
      const dispositivo = userAgent.includes("Electron")
        ? "App Escritorio"
        : userAgent.includes("Mobile") || userAgent.includes("Android") || userAgent.includes("iPhone")
        ? "Móvil / Tablet"
        : "Navegador Web";

      const sesion = usuariosService.registrarSesion(usuario, dispositivo);
      // La pestaña de la sesión reemplazada deja de ser la Caja activa de inmediato
      if (usuario.rol === "cajero") setActiveCajaSession(null);

      const token = await signJWT({
        jti: sesion._id,
        sub: usuario._id,
        username: usuario.username,
        nombre: usuario.nombre,
        rol: usuario.rol,
      });

      const response = NextResponse.json(
        {
          success: true,
          user: usuario,
          homeRoute: getHomeRouteForRole(usuario.rol),
        },
        { status: 200 }
      );

      response.cookies.set({
        name: "auth_token",
        value: token,
        httpOnly: true,
        secure: isSecureRequest(request),
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24, // 24 hours
      });

      return response;
    }

    if (!record || record.resetAt <= now) {
      failedAttempts.set(clientKey, { count: 1, resetAt: now + WINDOW_MS });
    } else {
      record.count += 1;
    }

    return NextResponse.json({ error: "Usuario o contraseña incorrectos" }, { status: 401 });
  } catch (error) {
    console.error("[POST /api/auth/login]", error);
    return NextResponse.json({ error: "Error en el servidor" }, { status: 500 });
  }
}
