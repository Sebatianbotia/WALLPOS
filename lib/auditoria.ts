import { CambioOrden, OrdenMesa, RolUsuario } from "@/types";

/** Quién hace un cambio y desde qué equipo, para poder aclarar después qué pasó con una cuenta. */
export interface Autor {
  por: string;
  rol: RolUsuario;
  equipo?: string;
}

const MAX_CAMBIOS = 100;

/** Resume el navegador en pocas palabras; los últimos caracteres de la sesión distinguen celulares iguales. */
export function describirEquipo(userAgent: string | null, sessionId?: string): string {
  const ua = userAgent || "";
  const modelo = ua.match(/Android [\d.]+; ([^;)]+)/)?.[1]?.replace(/ Build\/.*$/, "").trim();
  const sistema = /iPad/.test(ua)
    ? "iPad"
    : /iPhone/.test(ua)
      ? "iPhone"
      : /Android/.test(ua)
        ? modelo && modelo !== "K"
          ? `Android ${modelo}`
          : "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X/.test(ua)
            ? "Mac"
            : /Linux/.test(ua)
              ? "Linux"
              : "Equipo";
  const navegador = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "";
  const sesion = sessionId ? ` · sesión ${sessionId.slice(-4)}` : "";
  return `${sistema}${navegador ? ` ${navegador}` : ""}${sesion}`;
}

export function autorDe(
  user: { nombre: string; rol: RolUsuario; sessionId?: string },
  request: Request
): Autor {
  return {
    por: user.nombre,
    rol: user.rol,
    equipo: describirEquipo(request.headers.get("user-agent"), user.sessionId),
  };
}

/** Agrega el cambio al historial de la cuenta y lo deja también en el registro del servidor. */
export function anotarCambio(
  orden: OrdenMesa,
  autor: Autor | undefined,
  accion: CambioOrden["accion"],
  detalle: string,
  at: string = new Date().toISOString()
): OrdenMesa {
  const cambio: CambioOrden = {
    accion,
    detalle,
    por: autor?.por || "Sistema",
    rol: autor?.rol,
    equipo: autor?.equipo,
    at,
  };
  console.info(
    `[cuenta] ${orden.codigo} ${orden.mesaNombre || orden.cliente || ""} · ${accion}: ${detalle} · ${cambio.por} (${cambio.rol || "-"}, ${cambio.equipo || "-"})`
  );
  return { ...orden, cambios: [...(orden.cambios || []), cambio].slice(-MAX_CAMBIOS) };
}
