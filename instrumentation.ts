export async function register() {
  // Condición positiva e import dinámico: así webpack descarta este código en el build de
  // Edge (con "!== nodejs return" intentaba resolver fs/os/path y fallaba)
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registrarNodo } = await import("./instrumentation-node");
    await registrarNodo();
  }
}
