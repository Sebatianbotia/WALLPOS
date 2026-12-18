export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // Render corre en UTC: sin esto "Hoy" cambiaría de día a las 7 p. m. en Colombia
  if (process.env.RENDER) process.env.TZ ||= "America/Bogota";

  try {
    const {
      isR2Configured,
      reconcileWithR2,
      syncBackupToR2,
      syncObsequiosToR2,
    } = await import("@/lib/r2");

    if (!isR2Configured()) return;

    // Con el disco vacío no se atiende hasta recuperar los datos: insistir antes de seguir.
    // Un equipo que ya tiene sus datos (ej. escritorio sin internet) no espera.
    const { getSyncState } = await import("@/lib/localdb");
    const intentos = getSyncState().lastSyncedHash ? 1 : 4;
    for (let i = 1; i <= intentos; i++) {
      const res = await reconcileWithR2().catch(() => null);
      const obsequiosOk = await syncObsequiosToR2();
      if (res?.synced && obsequiosOk) break;
      console.warn(
        `[instrumentation] No se pudo leer la nube (${i}/${intentos}): ${res?.message}, obsequios: ${obsequiosOk}`
      );
      if (i < intentos) await new Promise((r) => setTimeout(r, 3000 * i));
    }

    // Render borra el disco al reiniciar: respaldar aunque no quede ninguna pantalla abierta
    if (process.env.RENDER) {
      setInterval(() => {
        syncBackupToR2().catch(() => {});
        syncObsequiosToR2().catch(() => {});
      }, 20_000).unref();
    }
  } catch (err) {
    console.warn("[instrumentation] Error en arranque R2:", err);
  }
}
