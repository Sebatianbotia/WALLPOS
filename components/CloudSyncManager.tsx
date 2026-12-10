"use client";

import { useEffect, useRef } from "react";

const VERSION_POLL_MS = 4_000;

/**
 * Mantiene la consistencia en red local (LAN) entre terminales (Mesero, Cajero, Admin)
 * consultando únicamente el hash local del servidor (/api/sync/estado), sin sincronizar con la nube.
 */
export default function CloudSyncManager() {
  const lastHashRef = useRef<string | null>(null);

  useEffect(() => {
    let mounted = true;

    async function checkLocalVersion() {
      if (!mounted) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      try {
        const res = await fetch("/api/sync/estado", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { hash?: string };
        if (data.hash) {
          if (lastHashRef.current && lastHashRef.current !== data.hash) {
            window.dispatchEvent(new CustomEvent("pos-data-updated"));
          }
          lastHashRef.current = data.hash;
        }
      } catch {}
    }

    const syncCloud = async () => {
      if (!mounted) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      try {
        await fetch("/api/respaldo/nube", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accion: "sync" }),
        });
      } catch {}
    };

    const initialTimer = setTimeout(checkLocalVersion, 1500);
    const initialCloudTimer = setTimeout(syncCloud, 4000);
    const versionInterval = setInterval(checkLocalVersion, VERSION_POLL_MS);
    const cloudInterval = setInterval(syncCloud, 30_000);
    window.addEventListener("focus", checkLocalVersion);
    window.addEventListener("online", syncCloud);

    return () => {
      mounted = false;
      clearTimeout(initialTimer);
      clearTimeout(initialCloudTimer);
      clearInterval(versionInterval);
      clearInterval(cloudInterval);
      window.removeEventListener("focus", checkLocalVersion);
      window.removeEventListener("online", syncCloud);
    };
  }, []);

  return null;
}
