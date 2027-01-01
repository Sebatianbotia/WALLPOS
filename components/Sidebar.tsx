"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  UtensilsCrossed,
  ShoppingBag,
  ChefHat,
  BookOpen,
  ReceiptText,
  Wallet,
  Bike,
  Scale,
  LogOut,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Gift,
  Menu,
  X,
  Crown,
  Building2,
  ChevronsUpDown,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { esAdministrador, metaRol, puedeVerPagina } from "@/lib/sedesCliente";

const NAV_ITEMS = [
  {
    href: "/mesas",
    label: "Mesas",
    icon: UtensilsCrossed,
    exact: false,
  },
  {
    href: "/",
    label: "Para Llevar",
    icon: ShoppingBag,
    exact: true,
  },
  {
    href: "/cocina",
    label: "Cocina (KDS)",
    icon: ChefHat,
    exact: false,
  },
  {
    href: "/ventas",
    label: "Ventas",
    icon: ReceiptText,
    exact: false,
  },
  {
    href: "/caja",
    label: "Caja",
    icon: Wallet,
    exact: false,
  },
  {
    href: "/domicilios",
    label: "Domicilios",
    icon: Bike,
    exact: false,
  },
  {
    href: "/balance",
    label: "Balance",
    icon: Scale,
    exact: false,
  },
  {
    href: "/obsequios",
    label: "Obsequios",
    icon: Gift,
    exact: false,
  },
  {
    href: "/productos",
    label: "Menú",
    icon: BookOpen,
    exact: false,
  },
  {
    href: "/configuracion",
    label: "Configuración",
    icon: Settings,
    exact: false,
  },
  // Solo para el rol superadmin (ver puedeVerPagina)
  {
    href: "/superadmin",
    label: "Super admin",
    icon: Crown,
    exact: false,
  },
];

interface SidebarProps {
  collapsed?: boolean;
  onToggle?: () => void;
}

export default function Sidebar({ collapsed = false, onToggle }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, moduloCocinaActivo, sedeActiva, sedes, hayVariasSedes, abrirSelectorSede } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (pathname === "/login") {
    return null;
  }

  function isActive(href: string, exact: boolean) {
    if (exact) return pathname === href;
    return pathname.startsWith(href);
  }

  async function handleLogout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } catch (err) {
      console.error("Error al cerrar sesión", err);
    }
  }

  const visibleItems = (
    user
      ? NAV_ITEMS.filter((item) =>
          puedeVerPagina(user.rol, item.href, user.puedeEntregarObsequios)
        )
      : []
  ).filter((item) => moduloCocinaActivo || item.href !== "/cocina");

  const roleMeta = user ? metaRol(user.rol) : null;
  const inicial = user?.nombre ? user.nombre.charAt(0).toUpperCase() : "A";
  const usarHamburguesaMovil = esAdministrador(user?.rol) || user?.rol === "cajero";
  // Con una sola sede en el sistema la barra queda igual que siempre: sin nombre de sede ni
  // selector. Con varias se muestra siempre la sede activa; el selector, solo a quien tiene
  // más de una.
  const variasSedes = sedes.length > 1;
  const mostrarSede = variasSedes || (hayVariasSedes && Boolean(sedeActiva));
  const nombreSede = sedeActiva?.nombre || "Elegir sede";
  const cambiarSede = () => abrirSelectorSede(false, sedes);
  const itemActivo =
    visibleItems.find((i) => isActive(i.href, i.exact)) || visibleItems[0];

  return (
    <>
      {usarHamburguesaMovil && mobileMenuOpen && (
        <div
          onClick={(e) => e.target === e.currentTarget && setMobileMenuOpen(false)}
          className="md:hidden fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex flex-col justify-end"
        >
          <div className="bg-[#0d0d10] border-t border-zinc-800 rounded-t-2xl p-4 pb-6 space-y-4 max-h-[82vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-indigo-950/70 border border-indigo-700/40 flex items-center justify-center shrink-0">
                  <span className="text-xs font-bold text-indigo-300">{inicial}</span>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-100 truncate">
                    {user?.nombre || "Usuario"}
                  </p>
                  {roleMeta && (
                    <span
                      className={`inline-block mt-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded border ${roleMeta.badgeClass}`}
                    >
                      {roleMeta.label}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg bg-zinc-900 text-zinc-300 hover:text-white"
                aria-label="Cerrar menú"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {variasSedes ? (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  cambiarSede();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-3 rounded-xl border border-zinc-800 bg-zinc-900/70 text-left"
              >
                <Building2 className="w-4 h-4 text-indigo-400 shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block text-[10px] uppercase tracking-wider text-zinc-500">Sede</span>
                  <span className="block text-xs font-semibold text-zinc-100 truncate">{nombreSede}</span>
                </span>
                <span className="text-[11px] text-indigo-300 shrink-0">Cambiar</span>
              </button>
            ) : mostrarSede ? (
              <div className="w-full flex items-center gap-2.5 px-3 py-3 rounded-xl border border-zinc-800 bg-zinc-900/70">
                <Building2 className="w-4 h-4 text-indigo-400 shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block text-[10px] uppercase tracking-wider text-zinc-500">Sede</span>
                  <span className="block text-xs font-semibold text-zinc-100 truncate">{nombreSede}</span>
                </span>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-2">
              {visibleItems.map((item) => {
                const active = isActive(item.href, item.exact);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-2.5 px-3 py-3 rounded-xl border text-xs font-medium transition-colors ${
                      active
                        ? "bg-indigo-600 border-indigo-500 text-white"
                        : "bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:bg-zinc-800"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                handleLogout();
              }}
              className="w-full py-2.5 px-3 rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 text-xs font-medium flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>Cerrar Sesión</span>
            </button>
          </div>
        </div>
      )}

      <aside
      className={`fixed bottom-0 left-0 right-0 h-[72px] md:right-auto md:top-0 md:bottom-auto md:h-dvh bg-[#09090b]/95 md:bg-[#0a0a0c] backdrop-blur-lg md:backdrop-blur-none border-t md:border-t-0 md:border-r border-zinc-800/80 flex flex-row md:flex-col z-50 transition-all duration-200 ${
        collapsed ? "md:w-16" : "md:w-64"
      }`}
    >
      {/* Header / Brand (Solo Desktop) */}
      <div
        className={`hidden md:flex shrink-0 py-6 md:[@media(max-height:700px)]:py-3 items-center border-b border-zinc-800/80 ${
          collapsed ? "px-0 justify-center" : "px-6 justify-between"
        }`}
      >
        {!collapsed && (
          <div className="flex flex-col min-w-0">
            <span className="text-base font-semibold text-zinc-100 tracking-tight truncate">
              Restaurante POS
            </span>
            {variasSedes ? (
              <button
                type="button"
                onClick={cambiarSede}
                title="Cambiar de sede"
                className="mt-0.5 -ml-1 px-1 py-0.5 rounded-md flex items-center gap-1.5 text-xs text-indigo-300 hover:text-indigo-200 hover:bg-zinc-800/60 min-w-0 max-w-full"
              >
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{nombreSede}</span>
                <ChevronsUpDown className="w-3 h-3 shrink-0 text-zinc-500" />
              </button>
            ) : mostrarSede ? (
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-indigo-300 min-w-0 max-w-full" title="Sede">
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{nombreSede}</span>
              </span>
            ) : (
              <span className="text-xs text-zinc-500 truncate">
                Mesas · Cocina · Caja
              </span>
            )}
          </div>
        )}

        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            title={collapsed ? "Expandir menú" : "Ocultar menú"}
            aria-label={collapsed ? "Expandir menú" : "Ocultar menú"}
            className="p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60 transition-colors focus:outline-none focus-visible:bg-zinc-800"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        )}
      </div>

      {/* Navigation */}
      {usarHamburguesaMovil && (
        <div className="md:hidden flex-1 min-w-0 flex items-center justify-between px-4 gap-3">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-100 text-xs font-semibold"
          >
            <Menu className="w-4 h-4 text-indigo-400" />
            <span>Menú</span>
          </button>
          {itemActivo && (
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-300 truncate">
              <itemActivo.icon className="w-4 h-4 text-indigo-400 shrink-0" />
              <span className="truncate">{itemActivo.label}</span>
            </div>
          )}
        </div>
      )}

      <nav className={`${usarHamburguesaMovil ? "hidden md:flex" : "flex"} flex-1 min-w-0 md:min-h-0 px-0 py-0 md:py-4 md:[@media(max-height:700px)]:py-2 flex-row md:flex-col justify-around md:justify-start gap-0 w-full overflow-x-auto md:overflow-x-hidden md:overflow-y-auto [scrollbar-width:thin]`}>
        {visibleItems.map((item) => {
          const active = isActive(item.href, item.exact);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              title={collapsed ? item.label : undefined}
              className={`
                group relative flex flex-col md:flex-row items-center justify-center gap-1 p-1.5 flex-1 min-w-0 md:flex-none md:w-full md:py-3.5 md:[@media(max-height:700px)]:py-2.5 rounded-none text-[10px] md:text-sm font-medium
                transition-colors duration-200 focus:outline-none
                ${collapsed ? "md:px-0 md:justify-center" : "md:px-6 md:justify-start md:gap-3.5"}
                ${active
                  ? "md:bg-indigo-600 md:focus-visible:bg-indigo-500 text-indigo-400 md:text-white"
                  : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50 focus-visible:bg-zinc-800/70 focus-visible:text-zinc-100"
                }
              `}
            >
              {active && (
                <div className="md:hidden absolute top-0 left-0 right-0 h-0.5 bg-indigo-500" />
              )}
              <Icon
                className={`w-5 h-5 md:w-5 md:h-5 shrink-0 transition-colors ${
                  active ? "text-indigo-400 md:text-white" : "text-zinc-400 md:group-hover:text-zinc-200"
                }`}
                strokeWidth={active ? 2.5 : 2}
              />
              <span className={`truncate ${collapsed ? "md:hidden" : ""}`}>
                {item.label}
              </span>
              {active && !collapsed && (
                <div className="hidden md:block ml-auto w-1.5 h-1.5 rounded-full bg-white shadow-sm animate-pulse" />
              )}
            </Link>
          );
        })}
      </nav>

      {/* Footer (Desktop) y Botón Logout (Móvil) */}
      <div
        className={`shrink-0 md:py-4 md:[@media(max-height:700px)]:py-2 md:border-t border-zinc-800/80 flex items-center px-3 py-2 ${
          collapsed
            ? "md:px-0 md:flex-col md:justify-center md:gap-3 md:[@media(max-height:700px)]:gap-1"
            : "md:px-5 md:justify-between gap-2"
        }`}
      >
        <div
          className={`hidden md:flex items-center min-w-0 ${collapsed ? "justify-center" : "gap-2.5"}`}
          title={collapsed && user ? `${user.nombre} (${roleMeta?.label})` : undefined}
        >
          <div className="w-8 h-8 rounded-full bg-indigo-950/70 border border-indigo-700/40 flex items-center justify-center shrink-0">
            <span className="text-xs font-bold text-indigo-300">{inicial}</span>
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="text-xs font-medium text-zinc-200 truncate">
                {user?.nombre || "Cargando..."}
              </p>
              {roleMeta && (
                <span
                  className={`inline-block mt-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded border ${roleMeta.badgeClass}`}
                >
                  {roleMeta.label}
                </span>
              )}
            </div>
          )}
        </div>

        {mostrarSede && !variasSedes && (
          <div
            title={`Sede: ${nombreSede}`}
            className={`flex-col items-center justify-center gap-1 p-1.5 md:p-2 rounded-xl text-[10px] font-medium text-indigo-300 shrink-0 ${
              usarHamburguesaMovil ? "hidden" : "flex"
            } ${collapsed ? "md:flex" : "md:hidden"}`}
          >
            <Building2 className="w-5 h-5 md:w-4 md:h-4" strokeWidth={2} />
            <span className="md:hidden max-w-16 truncate">{sedeActiva?.nombre || "Sede"}</span>
          </div>
        )}

        {variasSedes && (
          <button
            type="button"
            onClick={cambiarSede}
            title={`Sede: ${nombreSede} · cambiar`}
            className={`group flex-col items-center justify-center gap-1 p-1.5 md:p-2 rounded-xl text-[10px] font-medium text-indigo-300 hover:text-indigo-200 shrink-0 ${
              // Celular: solo en la barra inferior sin hamburguesa. PC: solo con la barra colapsada.
              usarHamburguesaMovil ? "hidden" : "flex"
            } ${collapsed ? "md:flex" : "md:hidden"}`}
          >
            <Building2 className="w-5 h-5 md:w-4 md:h-4" strokeWidth={2} />
            <span className="md:hidden max-w-16 truncate">{sedeActiva?.nombre || "Sede"}</span>
          </button>
        )}

        <button
          onClick={handleLogout}
          title="Cerrar Sesión"
          className={`group flex flex-col md:flex-row items-center justify-center md:justify-start gap-1 p-1.5 md:p-2 rounded-xl text-[10px] md:text-sm font-medium text-red-400 hover:text-red-300 md:hover:bg-red-500/10 transition-all duration-200 shrink-0 ${
            collapsed ? "md:px-2" : "md:px-2.5"
          }`}
        >
          <LogOut
            className="w-5 h-5 md:w-4 md:h-4 transition-transform md:group-hover:-translate-x-0.5"
            strokeWidth={2}
          />
          <span className="md:hidden">Salir</span>
        </button>
      </div>
    </aside>
    </>
  );
}
