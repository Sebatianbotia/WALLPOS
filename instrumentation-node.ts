/**
 * Arranque del servidor Node.js (lo llama instrumentation.ts). Va aparte para que el build
 * de Edge (y webpack) no intente empaquetar fs, os, path o crypto del almacén.
 */
export async function registrarNodo() {
  // Render corre en UTC: sin esto "Hoy" cambiaría de día a las 7 p. m. en Colombia
  if (process.env.RENDER) process.env.TZ ||= "America/Bogota";

  const { usaBaseDeDatos } = await import("@/lib/almacen");
  if (usaBaseDeDatos()) {
    await arrancarConBaseDeDatos();
    return;
  }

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

/**
 * Con PostgreSQL los datos viven en la base: se cargan todas las sedes a memoria antes de
 * atender. Si la base no responde se insiste como mucho ~25 s; si sigue caída el servidor
 * arranca igual, responde 503 y cada petición vuelve a intentar cargar. Nunca se siembran
 * datos por defecto sobre una base que no se pudo leer.
 */
async function arrancarConBaseDeDatos() {
  const { prepararAlmacen } = await import("@/lib/localdb");
  const { iniciarGuardadoPeriodico, instalarCierreOrdenado } = await import("@/lib/almacen");
  // Lo diferido (último acceso) se guarda cada 15 min si hay algo, y al apagar
  iniciarGuardadoPeriodico();
  instalarCierreOrdenado();

  const LIMITE_MS = 25_000;
  const inicio = Date.now();
  for (let i = 1; ; i++) {
    const t0 = Date.now();
    try {
      await prepararAlmacen();
      break;
    } catch (err) {
      const espera = 2000 * i;
      // Se cuenta también lo que tardaría otro intento (una conexión que no responde tarda)
      const seguir = Date.now() - inicio + espera + (Date.now() - t0) < LIMITE_MS;
      console.warn(
        `[instrumentation] No se pudo cargar la base de datos (intento ${i}${seguir ? "" : ", se sigue sin ella"}):`,
        (err as Error)?.message
      );
      if (!seguir) break;
      await new Promise((r) => setTimeout(r, espera));
    }
  }

  try {
    const { isR2Configured, exportarCopiasDiarias } = await import("@/lib/r2");
    if (!isR2Configured()) return;
    // Solo lee la memoria: no despierta a la base. Sube una copia por sede como mucho cada 6 h
    const revisar = () => {
      prepararAlmacen()
        .then(() => exportarCopiasDiarias())
        .catch(() => {});
    };
    setTimeout(revisar, 60_000).unref();
    setInterval(revisar, 30 * 60_000).unref();
  } catch (err) {
    console.warn("[instrumentation] Error al programar la copia diaria:", err);
  }
}
