import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { getHomeRouteForRole } from "@/lib/roles";
import { setActiveCajaSession } from "@/lib/cajaSesion";
import { conSede } from "@/lib/almacen/rutas";
import { usuariosService } from "@/services/usuarios.service";
import { resumirSede, sedesDeUsuario } from "@/services/sedes.service";

/**
 * Cambia la sede en la que trabaja la sesión. Solo sedes activas del usuario (el superadmin,
 * cualquiera activa). Un cajero no puede quitarle la Caja a otro sin cerrarOtraCaja.
 */
async function manejarPOST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  if (!user.sessionId || !usuariosService.obtenerSesion(user.sessionId)) {
    return NextResponse.json(
      { error: "Tu sesión es antigua: vuelve a iniciar sesión para elegir la sede.", sesionCerrada: true },
      { status: 401 }
    );
  }

  let body: { sedeId?: unknown; cerrarOtraCaja?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    // Cuerpo vacío: se responde abajo
  }
  const sedeId = typeof body?.sedeId === "string" ? body.sedeId.trim() : "";
  if (!sedeId) return NextResponse.json({ error: "Indica la sede." }, { status: 400 });

  const sedes = sedesDeUsuario(user);
  const sede = sedes.find((s) => s._id === sedeId);
  if (!sede) {
    return NextResponse.json({ error: "No tienes acceso a esa sede o está desactivada." }, { status: 403 });
  }

  if (user.rol === "cajero") {
    const abierta = usuariosService.obtenerSesionCajero(sedeId);
    if (abierta && abierta._id !== user.sessionId && body?.cerrarOtraCaja !== true) {
      return NextResponse.json(
        {
          error: "Ya hay una sesión de Caja abierta en esa sede.",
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

  usuariosService.fijarSedeDeSesion(user.sessionId, sedeId);
  // La pestaña de Caja de la sesión reemplazada deja de ser la activa de inmediato
  if (user.rol === "cajero") setActiveCajaSession(null, sedeId);

  return NextResponse.json(
    {
      success: true,
      activa: resumirSede(sede),
      sedes: sedes.map(resumirSede),
      homeRoute: getHomeRouteForRole(user.rol),
    },
    { status: 200 }
  );
}

export const POST = conSede(manejarPOST, { sinSede: true });
