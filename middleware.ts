import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { RolUsuario } from "@/types";
import { canAccessPage, getHomeRouteForRole } from "@/lib/roles";

const publicPagePaths = ["/login"];
const publicApiPaths = ["/api/auth/login", "/api/auth/logout"];

function applySecurityHeaders(response: NextResponse): NextResponse {
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  return response;
}

async function getTokenPayload(
  token: string | undefined
): Promise<{ valid: boolean; rol?: RolUsuario }> {
  if (!token) return { valid: false };
  const secret = process.env.JWT_SECRET;
  if (!secret || !secret.trim()) return { valid: false };

  try {
    const key = new TextEncoder().encode(secret);
    const { payload } = await jwtVerify(token, key);
    const rol = (payload.rol as RolUsuario) || "admin";
    return { valid: true, rol };
  } catch {
    return { valid: false };
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/static/") ||
    pathname === "/favicon.ico" ||
    (!pathname.startsWith("/api/") &&
      pathname.match(/\.(png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|css|js)$/i))
  ) {
    return applySecurityHeaders(NextResponse.next());
  }

  if (publicApiPaths.includes(pathname)) {
    return applySecurityHeaders(NextResponse.next());
  }

  const token = request.cookies.get("auth_token")?.value;
  const { valid: isValid, rol } = await getTokenPayload(token);

  if (pathname.startsWith("/api/")) {
    if (!isValid) {
      return applySecurityHeaders(
        NextResponse.json({ error: "No autorizado." }, { status: 401 })
      );
    }
    return applySecurityHeaders(NextResponse.next());
  }

  const isPublicPage = publicPagePaths.includes(pathname);

  if (!isValid && !isPublicPage) {
    const response = NextResponse.redirect(new URL("/login", request.url));
    if (token) {
      response.cookies.delete("auth_token");
    }
    return applySecurityHeaders(response);
  }

  if (isValid && pathname === "/login") {
    return applySecurityHeaders(
      NextResponse.redirect(new URL(getHomeRouteForRole(rol), request.url))
    );
  }

  const esRutaObsequios =
    pathname === "/obsequios" || pathname.startsWith("/obsequios/");

  if (isValid && !isPublicPage && !esRutaObsequios && !canAccessPage(rol, pathname)) {
    return applySecurityHeaders(
      NextResponse.redirect(new URL(getHomeRouteForRole(rol), request.url))
    );
  }

  return applySecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
