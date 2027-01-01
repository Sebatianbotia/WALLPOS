import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { reemitirConRol, verifyJWT } from "@/lib/auth";
import { leerDbCompartida, CONFIG_RESTAURANTE_DEFECTO } from "@/lib/localdb";
import { listarSedes, motivoSinSedeDelContexto, sedeActualSiHay, usaBaseDeDatos } from "@/lib/almacen";
import { conSede } from "@/lib/almacen/rutas";
import { resumirSede, sedesDeUsuario } from "@/services/sedes.service";

function esPeticionSegura(request: Request): boolean {
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) return proto === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

async function manejarGET(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const sedes = sedesDeUsuario(user);
  // Sin sede elegida (tiene varias) la configuración es la de por defecto hasta que elija
  const sedeId = sedeActualSiHay();
  const sede = sedeId ? sedes.find((s) => s._id === sedeId) : undefined;
  const config = sede ? leerDbCompartida().configuracionRestaurante : undefined;
  const motivo = sede ? undefined : motivoSinSedeDelContexto();
  const response = NextResponse.json(
    {
      user,
      configuracionRestaurante: {
        ...CONFIG_RESTAURANTE_DEFECTO,
        ...(config || {}),
      },
      sedeActiva: sede ? resumirSede(sede) : null,
      sedes: sedes.map(resumirSede),
      // Con varias sedes en el sistema la barra lateral muestra siempre la sede activa
      hayVariasSedes: usaBaseDeDatos() && listarSedes().length > 1,
      elegirSede: !sede,
      ...(motivo ? { motivo } : {}),
    },
    { status: 200 }
  );

  // El middleware decide qué páginas se ven con el rol del token: si el rol cambió (ej. la
  // migración hizo superadmin al dueño) se renueva la cookie con el rol vigente, mismo
  // id de sesión y mismo vencimiento, sin obligar a cerrar sesión
  try {
    const token = (await cookies()).get("auth_token")?.value;
    const payload = token ? await verifyJWT(token) : null;
    if (payload && payload.rol !== user.rol) {
      const nuevo = await reemitirConRol(payload as Record<string, unknown>, user.rol);
      const exp = typeof payload.exp === "number" ? payload.exp : 0;
      const restante = exp ? Math.max(0, exp - Math.floor(Date.now() / 1000)) : 60 * 60 * 24;
      response.cookies.set({
        name: "auth_token",
        value: nuevo,
        httpOnly: true,
        secure: esPeticionSegura(request),
        sameSite: "lax",
        path: "/",
        maxAge: restante,
      });
    }
  } catch (err) {
    console.warn("[GET /api/auth/me] No se pudo renovar el rol del token:", (err as Error)?.message);
  }
  return response;
}

// Sin sede: la interfaz la consulta para saber si debe mostrar el selector de sede
export const GET = conSede(manejarGET, { sinSede: true });
