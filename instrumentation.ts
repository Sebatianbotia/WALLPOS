export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  try {
    const {
      isR2Configured,
      reconcileWithR2,
      syncBackupToR2,
      restoreObsequiosFromR2,
    } = await import("@/lib/r2");

    if (!isR2Configured()) return;

    // Con el disco vacío no se atiende hasta recuperar los datos: insistir antes de seguir.
    // Un equipo que ya tiene sus datos (ej. escritorio sin internet) no espera.
    const { getSyncState } = await import("@/lib/localdb");
    const intentos = getSyncState().lastSyncedHash ? 1 : 4;
    for (let i = 1; i <= intentos; i++) {
      const res = await reconcileWithR2().catch(() => null);
      if (res?.synced) break;
      console.warn(`[instrumentation] No se pudo leer la nube (${i}/${intentos}): ${res?.message}`);
      if (i < intentos) await new Promise((r) => setTimeout(r, 3000 * i));
    }

    // Render borra el disco al reiniciar: respaldar aunque no quede ninguna pantalla abierta
    if (process.env.RENDER) {
      setInterval(() => {
        syncBackupToR2().catch(() => {});
      }, 20_000).unref();
    }

    const fs = await import("fs");
    const os = await import("os");
    const path = await import("path");
    const customDir = process.env.WALLPOS_DB_DIR?.trim();
    const appDataPath =
      process.env.APPDATA || process.env.LOCALAPPDATA || os.tmpdir();
    const dbDir = customDir || path.join(appDataPath, "gestion-mesas-db");
    const obsequiosPath = path.join(dbDir, "obsequios.json");

    if (!fs.existsSync(obsequiosPath)) {
      const rawObs = await restoreObsequiosFromR2();
      if (rawObs) {
        if (!fs.existsSync(dbDir)) {
          fs.mkdirSync(dbDir, { recursive: true });
        }
        fs.writeFileSync(obsequiosPath, rawObs, "utf-8");
      }
    }
  } catch (err) {
    console.warn("[instrumentation] Error en arranque R2:", err);
  }
}
