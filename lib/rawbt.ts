/**
 * Impresión sin confirmación en tablets Android con RawBT.
 *
 * La app "Server for RawBT" recibe bytes ESC/POS por WebSocket en el propio equipo y los imprime
 * en la impresora configurada en RawBT. El enlace rawbt: no sirve para la cola, porque Chrome
 * exige un toque del usuario cada vez que abre otra app.
 */
const URL_SERVIDOR = "ws://127.0.0.1:40213/";
const CLAVE = "wallpos_rawbt_activo";
const EVENTO_CAMBIO = "wallpos:rawbt-cambio";

export const EVENTO_DIALOGO_IMPRESION = "wallpos:dialogo-impresion";
export const URL_PLAY_SERVIDOR =
  "https://play.google.com/store/apps/details?id=rawbt.server";

export interface ResultadoRawBt {
  ok: boolean;
  incierto?: boolean;
  error?: string;
}

/** Es una preferencia de este equipo: los demás terminales siguen imprimiendo a su manera. */
export function equipoUsaRawBt(): boolean {
  try {
    return localStorage.getItem(CLAVE) === "1";
  } catch {
    return false;
  }
}

export function guardarUsoRawBt(activo: boolean): void {
  try {
    if (activo) localStorage.setItem(CLAVE, "1");
    else localStorage.removeItem(CLAVE);
  } catch {}
  window.dispatchEvent(new CustomEvent(EVENTO_CAMBIO));
}

export function suscribirUsoRawBt(avisar: () => void): () => void {
  window.addEventListener(EVENTO_CAMBIO, avisar);
  return () => window.removeEventListener(EVENTO_CAMBIO, avisar);
}

/** En tablets Chrome suele pedir el "sitio de escritorio" y se presenta como Linux con pantalla táctil. */
export function pareceAndroid(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /Android/i.test(ua) || (/Linux/i.test(ua) && navigator.maxTouchPoints > 0);
}

/**
 * Envía bytes a RawBT. Sin bytes solo comprueba la conexión. El servidor no confirma que el papel
 * haya salido: "ok" significa que RawBT recibió la comanda completa.
 */
export function enviarARawBt(
  bytes: Uint8Array | null,
  limites: { conexionMs?: number; envioMs?: number } = {}
): Promise<ResultadoRawBt> {
  const { conexionMs = 6_000, envioMs = 10_000 } = limites;

  return new Promise((resolve) => {
    let socket: WebSocket;
    let abierto = false;
    let terminado = false;
    let revision: ReturnType<typeof setInterval> | undefined;

    const terminar = (resultado: ResultadoRawBt) => {
      if (terminado) return;
      terminado = true;
      clearTimeout(limite);
      clearInterval(revision);
      resolve(resultado);
      try {
        socket?.close();
      } catch {}
    };
    const sinConexion = () =>
      terminar({
        ok: false,
        error: "RawBT no responde. Abre la app Server for RawBT en esta tablet.",
      });
    const cortado = () =>
      terminar({
        ok: false,
        incierto: true,
        error: "Se cortó la conexión con RawBT. Revisa si salió el papel.",
      });

    let limite = setTimeout(sinConexion, conexionMs);
    try {
      socket = new WebSocket(URL_SERVIDOR);
    } catch {
      sinConexion();
      return;
    }

    socket.onopen = () => {
      if (terminado) return;
      if (!bytes) {
        terminar({ ok: true });
        return;
      }
      abierto = true;
      clearTimeout(limite);
      limite = setTimeout(cortado, envioMs);
      socket.send(new Uint8Array(bytes));
      // Cerrar recién cuando todo salió del navegador; el cierre limpio confirma la entrega
      revision = setInterval(() => {
        if (socket.bufferedAmount > 0) return;
        clearInterval(revision);
        socket.close(1000);
      }, 25);
    };
    socket.onclose = (e) => {
      if (!abierto) sinConexion();
      else if (e.wasClean && e.code !== 1011) terminar({ ok: true });
      else cortado();
    };
    // onclose siempre llega después de onerror y tiene el detalle
    socket.onerror = () => {};
  });
}
