/**
 * Impresión sin confirmación en la tablet: Chrome 138 o posterior se conecta directo a la
 * impresora Bluetooth, sin instalar otra app.
 */
const CLAVE = "wallpos_bluetooth_directo";
const EVENTO_CAMBIO = "wallpos:bluetooth-cambio";

export const EVENTO_DIALOGO_IMPRESION = "wallpos:dialogo-impresion";

/** Es una preferencia de este equipo: los demás terminales siguen imprimiendo a su manera. */
export function equipoUsaBluetooth(): boolean {
  try {
    return localStorage.getItem(CLAVE) === "1";
  } catch {
    return false;
  }
}

export function guardarUsoBluetooth(activo: boolean): void {
  try {
    if (activo) localStorage.setItem(CLAVE, "1");
    else localStorage.removeItem(CLAVE);
  } catch {}
  window.dispatchEvent(new CustomEvent(EVENTO_CAMBIO));
}

export function suscribirUsoBluetooth(avisar: () => void): () => void {
  window.addEventListener(EVENTO_CAMBIO, avisar);
  return () => window.removeEventListener(EVENTO_CAMBIO, avisar);
}

/** En tablets Chrome suele pedir el "sitio de escritorio" y se presenta como Linux con pantalla táctil. */
export function pareceAndroid(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /Android/i.test(ua) || (/Linux/i.test(ua) && navigator.maxTouchPoints > 0);
}
