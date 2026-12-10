export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  try {
    const {
      isR2Configured,
      reconcileWithR2,
      restoreObsequiosFromR2,
    } = await import("@/lib/r2");

    if (!isR2Configured()) return;

    await reconcileWithR2().catch((err) => {
      console.warn("[instrumentation] Error al reconciliar database con R2:", err);
    });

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
