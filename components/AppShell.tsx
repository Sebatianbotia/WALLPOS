"use client";

import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import CloudSyncManager from "@/components/CloudSyncManager";
import PrintQueueListener from "@/components/PrintQueueListener";
import CajaSingleSessionGuard from "@/components/CajaSingleSessionGuard";
import SelectorSedeGlobal from "@/components/SelectorSedeGlobal";
import { AuthProvider, useAuth } from "@/components/AuthProvider";

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isLoginPage = pathname === "/login";
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const { user } = useAuth();

  useEffect(() => {
    try {
      const saved = localStorage.getItem("pos_sidebar_collapsed");
      if (saved === "true") {
        setSidebarCollapsed(true);
      }
    } catch {}
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--sidebar-offset",
      sidebarCollapsed ? "4rem" : "16rem"
    );
  }, [sidebarCollapsed]);

  function toggleSidebar() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("pos_sidebar_collapsed", String(next));
      } catch {}
      return next;
    });
  }

  if (isLoginPage) {
    return <main className="min-h-screen w-full">{children}</main>;
  }

  const puedeSincronizar = Boolean(user);

  return (
    <>
      {puedeSincronizar && <CloudSyncManager />}
      {puedeSincronizar && <PrintQueueListener />}
      {puedeSincronizar && <CajaSingleSessionGuard />}
      <Sidebar collapsed={sidebarCollapsed} onToggle={toggleSidebar} />
      <SelectorSedeGlobal />
      <div
        className={`flex-1 min-w-0 relative min-h-screen overflow-y-auto overflow-x-hidden transition-all duration-200 ${
          sidebarCollapsed ? "md:ml-16" : "md:ml-64"
        }`}
      >
        {children}
      </div>
    </>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <AppShellInner>{children}</AppShellInner>
    </AuthProvider>
  );
}
