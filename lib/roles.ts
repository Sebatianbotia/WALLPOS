import { RolUsuario } from "@/types";

export type Permiso =
  | "tomar_pedidos"
  | "cobrar_orden"
  | "operar_cocina"
  | "ver_ventas"
  | "anular_venta"
  | "gestionar_caja"
  | "editar_menu"
  | "gestionar_mesas_config"
  | "gestionar_usuarios"
  | "gestionar_config"
  | "gestionar_sedes";

export const ROLES_META: Record<
  RolUsuario,
  { label: string; descripcion: string; homeRoute: string; badgeClass: string }
> = {
  superadmin: {
    label: "Super admin",
    descripcion: "El dueño: todo lo del administrador en todas las sedes, y gestión de sedes.",
    homeRoute: "/mesas",
    badgeClass: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30",
  },
  admin: {
    label: "Administrador",
    descripcion: "Acceso total al sistema, menú, usuarios, caja y configuración.",
    homeRoute: "/mesas",
    badgeClass: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  },
  cajero: {
    label: "Cajero",
    descripcion: "Cobro de mesas, venta rápida, apertura/cierre de caja y ventas.",
    homeRoute: "/mesas",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  },
  mesero: {
    label: "Mesero",
    descripcion: "Manejo de mesas, toma de pedidos, envío a cocina y pre-cuenta.",
    homeRoute: "/mesas",
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  },
  cocina: {
    label: "Cocina / Bar",
    descripcion: "Pantalla de comandas (KDS) para preparar y despachar pedidos.",
    homeRoute: "/cocina",
    badgeClass: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
  },
};

const PERMISOS_ADMIN: Permiso[] = [
  "tomar_pedidos",
  "cobrar_orden",
  "operar_cocina",
  "ver_ventas",
  "anular_venta",
  "gestionar_caja",
  "editar_menu",
  "gestionar_mesas_config",
  "gestionar_usuarios",
  "gestionar_config",
];

const PERMISOS_POR_ROL: Record<RolUsuario, Permiso[]> = {
  superadmin: [...PERMISOS_ADMIN, "gestionar_sedes"],
  admin: PERMISOS_ADMIN,
  cajero: [
    "tomar_pedidos",
    "cobrar_orden",
    "operar_cocina",
    "gestionar_caja",
  ],
  mesero: ["tomar_pedidos", "operar_cocina"],
  cocina: ["operar_cocina"],
};

/** Admin o superadmin: el superadmin tiene todo lo del admin (en todas las sedes). */
export function esAdministrador(rol: string | undefined | null): boolean {
  return rol === "admin" || rol === "superadmin";
}

export function esSuperadmin(rol: string | undefined | null): boolean {
  return rol === "superadmin";
}

export function hasPermission(rol: RolUsuario | undefined | null, permiso: Permiso): boolean {
  if (!rol) return false;
  return PERMISOS_POR_ROL[rol]?.includes(permiso) ?? false;
}

export function getHomeRouteForRole(rol: RolUsuario | undefined | null): string {
  if (!rol) return "/mesas";
  return ROLES_META[rol]?.homeRoute || "/mesas";
}

export function canAccessPage(
  rol: RolUsuario | undefined | null,
  pathname: string,
  puedeEntregarObsequios?: boolean
): boolean {
  if (!rol) return false;
  if (pathname === "/superadmin" || pathname.startsWith("/superadmin/")) {
    return hasPermission(rol, "gestionar_sedes");
  }
  if (esAdministrador(rol)) return true;

  if (pathname === "/cocina" || pathname.startsWith("/cocina/")) {
    return hasPermission(rol, "operar_cocina");
  }
  if (pathname === "/mesas" || pathname.startsWith("/mesas/")) {
    return hasPermission(rol, "tomar_pedidos");
  }
  if (pathname === "/") {
    return hasPermission(rol, "tomar_pedidos");
  }
  if (pathname === "/ventas" || pathname.startsWith("/ventas/")) {
    return hasPermission(rol, "ver_ventas");
  }
  if (pathname === "/caja" || pathname.startsWith("/caja/")) {
    return hasPermission(rol, "gestionar_caja");
  }
  if (pathname === "/domicilios" || pathname.startsWith("/domicilios/")) {
    return hasPermission(rol, "gestionar_caja");
  }
  if (pathname === "/balance" || pathname.startsWith("/balance/")) {
    return hasPermission(rol, "ver_ventas");
  }
  if (pathname === "/obsequios" || pathname.startsWith("/obsequios/")) {
    return Boolean(puedeEntregarObsequios);
  }
  if (pathname === "/productos" || pathname.startsWith("/productos/")) {
    return hasPermission(rol, "editar_menu");
  }
  if (pathname === "/configuracion" || pathname.startsWith("/configuracion/")) {
    return hasPermission(rol, "gestionar_config");
  }

  return false;
}
