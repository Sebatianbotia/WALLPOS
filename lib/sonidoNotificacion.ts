let contexto: AudioContext | null = null;

function activar() {
  try {
    contexto ??= new AudioContext();
    if (contexto.state !== "running") contexto.resume().catch(() => {});
  } catch {
    // Equipo sin audio: se sigue imprimiendo igual
  }
}

/**
 * El navegador no deja sonar una página hasta que alguien la toca: se activa con cada toque,
 * porque la tablet también puede suspender el audio al cambiar de aplicación.
 * Devuelve la función que deja de escuchar los toques.
 */
export function prepararSonido(): () => void {
  activar();
  const eventos = ["pointerup", "keydown"] as const;
  eventos.forEach((e) => window.addEventListener(e, activar, true));
  return () => eventos.forEach((e) => window.removeEventListener(e, activar, true));
}

/** Timbre corto de dos notas. Si el audio está bloqueado no suena, ni se acumula para después. */
export function sonarNotificacion() {
  if (contexto?.state !== "running") return;
  const ctx = contexto;
  [880, 1318.5].forEach((frecuencia, i) => {
    const inicio = ctx.currentTime + i * 0.16;
    const nota = ctx.createOscillator();
    const volumen = ctx.createGain();
    nota.type = "triangle";
    nota.frequency.value = frecuencia;
    volumen.gain.setValueAtTime(0.0001, inicio);
    volumen.gain.exponentialRampToValueAtTime(0.6, inicio + 0.015);
    volumen.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.6);
    nota.connect(volumen).connect(ctx.destination);
    nota.start(inicio);
    nota.stop(inicio + 0.62);
  });
}
