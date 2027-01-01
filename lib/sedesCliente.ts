/**
 * Cliente de sedes (Fase 2 multisede): tipos y llamadas del frontend en un solo lugar.
 *
 * El backend de sedes se construye en paralelo: si una ruta o un campo cambia, se ajusta
 * aquí y no en cada pantalla. Las respuestas se "normalizan" para tolerar variantes
 * (arreglo suelto u objeto con la lista) y campos que todavía no existan.
 */
import { ROLES_META, canAccessPage, esAdministrador, esSuperadmin } from "@/lib/roles";

export { esAdministrador, esSuperadmin };

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

/**
 * Rol tal como llega del servidor. Incluye "superadmin" aunque `RolUsuario`
 * (types/index.ts, del backend) todavía no lo tenga.
 */
export type RolCliente = "superadmin" | "admin" | "cajero" | "mesero" | "cocina";

/**
 * Para la impresión de comandas el superadmin cuenta como admin: si la comanda se
 * imprime en el equipo del administrador, también debe imprimirse en el del dueño.
 */
export function rolParaImpresion(rol: string | null | undefined): string | undefined {
  if (!rol) return undefined;
  return rol === "superadmin" ? "admin" : rol;
}

export interface MetaRol {
  label: string;
  descripcion: string;
  badgeClass: string;
}

const META_SUPERADMIN: MetaRol = {
  label: "Super admin",
  descripcion: "El dueño: todo lo del administrador en todas las sedes, y gestión de sedes.",
  badgeClass: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30",
};

/** Etiqueta y colores del rol; tolera roles que lib/roles.ts aún no conozca. */
export function metaRol(rol: string | null | undefined): MetaRol {
  const meta = rol ? (ROLES_META as Record<string, MetaRol | undefined>)[rol] : undefined;
  if (meta) return meta;
  if (rol === "superadmin") return META_SUPERADMIN;
  return { label: rol || "Sin rol", descripcion: "", badgeClass: "bg-zinc-800 text-zinc-300 border-zinc-700" };
}

/** Roles en el orden en que se muestran; superadmin primero. */
export const ROLES_LISTA: RolCliente[] = ["superadmin", "admin", "cajero", "mesero", "cocina"];

/**
 * Acceso a páginas desde el frontend. El superadmin ve todo lo que ve el admin
 * (aunque lib/roles.ts aún no lo tenga) y /superadmin es solo suyo.
 */
export function puedeVerPagina(
  rol: string | null | undefined,
  pathname: string,
  puedeEntregarObsequios?: boolean
): boolean {
  if (pathname === "/superadmin" || pathname.startsWith("/superadmin/")) return esSuperadmin(rol);
  if (esSuperadmin(rol)) return true;
  return canAccessPage(rol as Parameters<typeof canAccessPage>[0], pathname, puedeEntregarObsequios);
}

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export interface SedeResumida {
  _id: string;
  nombre: string;
}

export interface Sede extends SedeResumida {
  direccion?: string;
  telefono?: string;
  nit?: string;
  activa: boolean;
  creadaAt?: string;
  /** Cuántos usuarios (sin contar superadmins) trabajan en la sede; lo manda GET /api/superadmin/sedes. */
  usuarios?: number;
}

export interface UsuarioConSedes {
  _id: string;
  nombre: string;
  username: string;
  rol: RolCliente;
  activo: boolean;
  sedeIds: string[];
}

export interface TotalesResumen {
  ventas: { cantidad: number; total: number };
  /** método → total cobrado */
  porMetodoPago: Record<string, number>;
  propinas: number;
  /** total = lo cobrado en pedidos a domicilio; valorDomicilio = solo los envíos */
  domicilios: { cantidad: number; total: number; valorDomicilio?: number };
  egresos: number;
}

export interface ResumenSede extends TotalesResumen {
  sedeId: string;
  nombre: string;
}

export interface RespuestaResumen {
  sedes: ResumenSede[];
  consolidado: TotalesResumen;
}

/** Error de la API con el mensaje del servidor (en español). */
export class ErrorApi extends Error {
  constructor(
    message: string,
    public status: number,
    public datos?: unknown
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Utilidades internas
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const esObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const txt = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));

async function pedir<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    cache: "no-store",
    ...init,
    headers: init?.body ? { "Content-Type": "application/json", ...(init?.headers || {}) } : init?.headers,
  });
  const datos = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = esObj(datos) && typeof datos.error === "string" ? datos.error : `Error ${res.status}`;
    throw new ErrorApi(msg, res.status, datos);
  }
  return datos as T;
}

/** Acepta `[...]` o `{ <clave>: [...] }`. */
function lista(datos: unknown, clave: string): unknown[] {
  if (Array.isArray(datos)) return datos;
  if (esObj(datos) && Array.isArray(datos[clave])) return datos[clave] as unknown[];
  return [];
}

export function normalizarSedeResumida(v: unknown): SedeResumida | null {
  if (!esObj(v) || !v._id) return null;
  return { _id: txt(v._id), nombre: txt(v.nombre) || "Sede" };
}

function normalizarSede(v: unknown): Sede | null {
  const base = normalizarSedeResumida(v);
  if (!base || !esObj(v)) return null;
  return {
    ...base,
    direccion: txt(v.direccion) || undefined,
    telefono: txt(v.telefono) || undefined,
    nit: txt(v.nit) || undefined,
    activa: v.activa !== false,
    creadaAt: txt(v.creadaAt) || undefined,
    usuarios: typeof v.usuarios === "number" ? v.usuarios : undefined,
  };
}

export function normalizarListaSedes(v: unknown): SedeResumida[] {
  if (!Array.isArray(v)) return [];
  return v.map(normalizarSedeResumida).filter((s): s is SedeResumida => Boolean(s));
}

/**
 * Lee la sede activa y las sedes del usuario desde la respuesta de /api/auth/me.
 * Se aceptan en la raíz o dentro de `user`; si faltan, se asume una sola sede (sin selector).
 */
export function sedesDesdeMe(datos: unknown): {
  sedeActiva: SedeResumida | null;
  sedes: SedeResumida[];
  elegirSede: boolean;
  /** En el sistema hay más de una sede (aunque este usuario tenga solo una). */
  hayVariasSedes: boolean;
  motivo?: string;
} {
  const raiz = esObj(datos) ? datos : {};
  const user = esObj(raiz.user) ? raiz.user : {};
  const sedeActiva = normalizarSedeResumida(raiz.sedeActiva ?? user.sedeActiva);
  const sedes = normalizarListaSedes(raiz.sedes ?? user.sedes);
  // /api/auth/me responde 200 con elegirSede: true si la sesión aún no tiene sede
  return {
    sedeActiva,
    sedes,
    elegirSede: raiz.elegirSede === true,
    hayVariasSedes: raiz.hayVariasSedes === true,
    motivo: typeof raiz.motivo === "string" ? raiz.motivo : undefined,
  };
}

// ---------------------------------------------------------------------------
// Sede activa (cualquier usuario)
// ---------------------------------------------------------------------------

/** GET /api/sedes → `{ sedes: [{_id, nombre}], activa }` */
export async function obtenerMisSedes(): Promise<{ sedes: SedeResumida[]; activa: string | null }> {
  const d = await pedir<unknown>("/api/sedes");
  const sedes = normalizarListaSedes(lista(d, "sedes"));
  let activa: string | null = null;
  if (esObj(d)) {
    if (typeof d.activa === "string") activa = d.activa;
    else if (esObj(d.activa) && d.activa._id) activa = txt(d.activa._id);
  }
  return { sedes, activa };
}

/**
 * POST /api/sedes/activa { sedeId, cerrarOtraCaja? }. Para un cajero puede responder 409 con
 * `cajaAbierta` si otra sesión tiene la Caja de esa sede (ErrorApi.datos la trae).
 */
export async function elegirSedeActiva(sedeId: string, cerrarOtraCaja = false): Promise<void> {
  await pedir("/api/sedes/activa", {
    method: "POST",
    body: JSON.stringify(cerrarOtraCaja ? { sedeId, cerrarOtraCaja: true } : { sedeId }),
  });
  // Las demás pestañas de este navegador comparten la sesión: se recargan en la sede nueva
  avisarCambioDeSede(sedeId);
}

// ---------------------------------------------------------------------------
// Super admin
// ---------------------------------------------------------------------------

export interface DatosSede {
  nombre: string;
  direccion?: string;
  telefono?: string;
  nit?: string;
}

/** GET /api/superadmin/sedes */
export async function listarSedesAdmin(): Promise<Sede[]> {
  const d = await pedir<unknown>("/api/superadmin/sedes");
  return lista(d, "sedes").map(normalizarSede).filter((s): s is Sede => Boolean(s));
}

/** POST /api/superadmin/sedes (el servidor siembra mesas/zonas/config, sin productos) */
export async function crearSede(datos: DatosSede): Promise<Sede | null> {
  const d = await pedir<unknown>("/api/superadmin/sedes", { method: "POST", body: JSON.stringify(datos) });
  return normalizarSede(esObj(d) && esObj(d.sede) ? d.sede : d);
}

/**
 * PATCH /api/superadmin/sedes. La especificación no fija cómo va el id: se manda en el
 * cuerpo como `id` (anotado para el backend).
 */
export async function editarSede(id: string, cambios: Partial<DatosSede> & { activa?: boolean }): Promise<void> {
  await pedir("/api/superadmin/sedes", { method: "PATCH", body: JSON.stringify({ id, ...cambios }) });
}

function normalizarUsuario(v: unknown): UsuarioConSedes | null {
  if (!esObj(v) || !v._id) return null;
  return {
    _id: txt(v._id),
    nombre: txt(v.nombre),
    username: txt(v.username),
    rol: (txt(v.rol) || "mesero") as RolCliente,
    activo: v.activo !== false,
    sedeIds: Array.isArray(v.sedeIds) ? v.sedeIds.map(txt) : [],
  };
}

/** GET /api/superadmin/usuarios → todos los usuarios con sus `sedeIds` */
export async function listarUsuariosAdmin(): Promise<UsuarioConSedes[]> {
  const d = await pedir<unknown>("/api/superadmin/usuarios");
  return lista(d, "usuarios").map(normalizarUsuario).filter((u): u is UsuarioConSedes => Boolean(u));
}

/** PATCH /api/superadmin/usuarios { id, sedeIds?, rol? } (el id va en el cuerpo, anotado) */
export async function actualizarUsuarioAdmin(
  id: string,
  cambios: { sedeIds?: string[]; rol?: RolCliente }
): Promise<void> {
  await pedir("/api/superadmin/usuarios", { method: "PATCH", body: JSON.stringify({ id, ...cambios }) });
}

/**
 * Sedes de un usuario desde la pantalla de usuarios de Configuración (admin o superadmin).
 * La especificación no define esta ruta: se usa PATCH /api/usuarios/:id con `sedeIds`
 * (anotado para el backend, que debe validar que el admin solo asigne sus sedes).
 */
export async function asignarSedesUsuario(id: string, sedeIds: string[]): Promise<void> {
  await pedir(`/api/usuarios/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ sedeIds }),
  });
}

export interface ResultadoCopia {
  categorias?: number;
  productos?: number;
  acompanantes?: number;
}

/** POST /api/superadmin/copiar-menu { origen, destino, reemplazar } */
export async function copiarMenu(origen: string, destino: string, reemplazar: boolean): Promise<ResultadoCopia> {
  const d = await pedir<unknown>("/api/superadmin/copiar-menu", {
    method: "POST",
    body: JSON.stringify({ origen, destino, reemplazar }),
  });
  const r = esObj(d) && esObj(d.copiados) ? d.copiados : esObj(d) ? d : {};
  const valor = (k: string) => (typeof r[k] === "number" ? (r[k] as number) : undefined);
  return { categorias: valor("categorias"), productos: valor("productos"), acompanantes: valor("acompanantes") };
}

function normalizarPorMetodo(v: unknown): Record<string, number> {
  const res: Record<string, number> = {};
  if (Array.isArray(v)) {
    for (const x of v) {
      if (esObj(x)) res[txt(x.metodo ?? x.metodoPago ?? x.id)] = num(x.total ?? x.monto ?? x.valor);
    }
  } else if (esObj(v)) {
    for (const [k, x] of Object.entries(v)) res[k] = esObj(x) ? num(x.total ?? x.monto) : num(x);
  }
  return res;
}

function normalizarConteo(v: unknown): { cantidad: number; total: number; valorDomicilio?: number } {
  if (esObj(v)) {
    const base = { cantidad: num(v.cantidad), total: num(v.total) };
    return typeof v.valorDomicilio === "number" ? { ...base, valorDomicilio: v.valorDomicilio } : base;
  }
  return { cantidad: 0, total: num(v) };
}

function normalizarTotales(v: unknown): TotalesResumen {
  const o = esObj(v) ? v : {};
  return {
    ventas: esObj(o.ventas)
      ? normalizarConteo(o.ventas)
      : { cantidad: num(o.cantidadVentas), total: num(o.totalVentas ?? o.total) },
    porMetodoPago: normalizarPorMetodo(o.porMetodoPago ?? o.metodosPago),
    propinas: num(esObj(o.propinas) ? o.propinas.total : o.propinas),
    domicilios: normalizarConteo(o.domicilios),
    egresos: num(esObj(o.egresos) ? o.egresos.total : o.egresos ?? o.gastos),
  };
}

/**
 * GET /api/superadmin/resumen?desde&hasta. `desde` y `hasta` van como fecha y hora ISO
 * (inicio y fin del día en la hora del equipo) para que el servidor en UTC no corra el día.
 */
export async function obtenerResumen(desde: Date, hasta: Date): Promise<RespuestaResumen> {
  const q = new URLSearchParams({ desde: desde.toISOString(), hasta: hasta.toISOString() });
  const d = await pedir<unknown>(`/api/superadmin/resumen?${q.toString()}`);
  const sedes = lista(d, "sedes").map((x) => {
    const o = esObj(x) ? x : {};
    const sede = esObj(o.sede) ? o.sede : {};
    return {
      ...normalizarTotales(o),
      sedeId: txt(o.sedeId ?? sede._id ?? o._id),
      nombre: txt(o.nombre ?? sede.nombre) || "Sede",
    };
  });
  let consolidado: TotalesResumen;
  if (esObj(d) && esObj(d.consolidado)) {
    consolidado = normalizarTotales(d.consolidado);
  } else {
    // Si el servidor no manda el consolidado, se suma aquí
    consolidado = { ventas: { cantidad: 0, total: 0 }, porMetodoPago: {}, propinas: 0, domicilios: { cantidad: 0, total: 0 }, egresos: 0 };
    for (const s of sedes) {
      consolidado.ventas.cantidad += s.ventas.cantidad;
      consolidado.ventas.total += s.ventas.total;
      consolidado.propinas += s.propinas;
      consolidado.domicilios.cantidad += s.domicilios.cantidad;
      consolidado.domicilios.total += s.domicilios.total;
      if (s.domicilios.valorDomicilio !== undefined) {
        consolidado.domicilios.valorDomicilio = (consolidado.domicilios.valorDomicilio || 0) + s.domicilios.valorDomicilio;
      }
      consolidado.egresos += s.egresos;
      for (const [k, v] of Object.entries(s.porMetodoPago)) {
        consolidado.porMetodoPago[k] = (consolidado.porMetodoPago[k] || 0) + v;
      }
    }
  }
  return { sedes, consolidado };
}

// ---------------------------------------------------------------------------
// Aviso central de "elige una sede" (409 con elegirSede: true) y sede de la pestaña
// ---------------------------------------------------------------------------

/** Respuestas de sede que no deben abrir el selector (son las que lo resuelven). */
const RUTAS_SIN_AVISO = ["/api/sedes", "/api/auth/login", "/api/auth/logout"];

let instalado = false;

/** Evento del navegador con `{ sedes, motivo }` en `detail` (sedes puede venir vacía). */
export const EVENTO_ELEGIR_SEDE = "wallpos:elegir-sede";

/** Por qué se pide elegir sede: "sedeDesactivada" = la sede de la sesión fue desactivada. */
export interface AvisoElegirSede {
  sedes: SedeResumida[];
  motivo?: string;
}

/** Último aviso, por si llega antes de que el proveedor de sesión escuche. */
let avisoPendiente: AvisoElegirSede | null = null;

export function tomarAvisoPendiente(): AvisoElegirSede | null {
  const v = avisoPendiente;
  avisoPendiente = null;
  return v;
}

/** Texto para quien no tiene sedes a las que entrar, según el motivo del servidor. */
export function mensajeSinSedes(motivo?: string | null): string {
  return motivo === "sedeDesactivada"
    ? "Tu sede fue desactivada. Pide a un administrador que te asigne otra."
    : "No tienes sedes asignadas. Pide al administrador que te asigne una.";
}

// ---- Sede que muestra esta pestaña ----

/** Se manda en cada /api/*: si otra pestaña cambió de sede, el servidor responde 409. */
const ENCABEZADO_SEDE = "X-Sede";
const CLAVE_SESION = "wallpos:sede-pestana";
const CANAL = "wallpos-sede";
const CLAVE_AVISO = "wallpos:sede-cambiada";

let sedePestana: string | null = null;
let recargando = false;

function leerSedeGuardada(): string | null {
  try {
    return sessionStorage.getItem(CLAVE_SESION);
  } catch {
    return null;
  }
}

/**
 * Fija la sede que muestra esta pestaña (la informa /api/auth/me). null = no mandar el
 * encabezado (aún no se sabe, o una sola sede sin datos de sede).
 */
export function fijarSedePestana(sedeId: string | null): void {
  sedePestana = sedeId;
  try {
    if (sedeId) sessionStorage.setItem(CLAVE_SESION, sedeId);
    else sessionStorage.removeItem(CLAVE_SESION);
  } catch {
    // Sin almacenamiento (modo privado estricto): se usa solo la memoria
  }
}

/** Recarga la pestaña en una página segura para mostrar la sede nueva. */
function recargarPorCambioDeSede(): void {
  if (recargando || typeof window === "undefined") return;
  recargando = true;
  // La sede vieja no debe volver a mandarse tras recargar (evita recargas en bucle)
  fijarSedePestana(null);
  window.location.assign(rutaTrasCambiarSede(window.location.pathname));
}

/** Avisa a las demás pestañas de este navegador que la sesión cambió a otra sede. */
export function avisarCambioDeSede(sedeId: string): void {
  if (typeof window === "undefined") return;
  fijarSedePestana(sedeId);
  try {
    const canal = new BroadcastChannel(CANAL);
    canal.postMessage({ sedeId });
    canal.close();
  } catch {
    // Navegador sin BroadcastChannel: queda el aviso por localStorage
  }
  try {
    // El evento storage llega a las otras pestañas (no a esta)
    localStorage.setItem(CLAVE_AVISO, JSON.stringify({ sedeId, at: Date.now() }));
  } catch {
    // Sin almacenamiento: las otras pestañas se enteran con el 409 de su próxima petición
  }
}

function escucharOtrasPestanas(): void {
  const alCambiar = (sedeId: unknown) => {
    if (typeof sedeId !== "string" || !sedeId) return;
    if (sedePestana && sedeId !== sedePestana) recargarPorCambioDeSede();
  };
  try {
    const canal = new BroadcastChannel(CANAL);
    canal.onmessage = (e: MessageEvent) => alCambiar((e.data as { sedeId?: unknown } | null)?.sedeId);
  } catch {
    // Sin BroadcastChannel: solo el evento storage
  }
  window.addEventListener("storage", (e) => {
    if (e.key !== CLAVE_AVISO || !e.newValue) return;
    try {
      alCambiar((JSON.parse(e.newValue) as { sedeId?: unknown }).sedeId);
    } catch {
      // Valor raro: se ignora
    }
  });
}

function urlPropia(input: RequestInfo | URL): URL | null {
  try {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      window.location.href
    );
    return url.origin === window.location.origin && url.pathname.startsWith("/api/") ? url : null;
  } catch {
    return null;
  }
}

/** Agrega X-Sede sin perder los encabezados de la petición original. */
function conEncabezadoSede(input: RequestInfo | URL, init: RequestInit | undefined, sede: string): RequestInit {
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((v, k) => headers.set(k, v));
  if (!headers.has(ENCABEZADO_SEDE)) headers.set(ENCABEZADO_SEDE, sede);
  return { ...init, headers };
}

/**
 * Envuelve `window.fetch` una sola vez:
 * - a cada /api/* le agrega X-Sede con la sede que muestra esta pestaña. Si otra pestaña
 *   cambió la sede de la sesión, el servidor responde 409 `sedeCambiada` sin hacer nada (así
 *   no se guarda un pedido en la sede equivocada) y esta pestaña se recarga;
 * - si una ruta responde 409 con `elegirSede: true`, dispara EVENTO_ELEGIR_SEDE para mostrar
 *   el selector, sin tocar cada página.
 * Se instala al cargar el módulo del proveedor de sesión, antes de que las páginas hagan sus
 * primeras peticiones. Solo lee el cuerpo (de una copia) cuando el estado es 409.
 */
export function instalarAvisoElegirSede(): void {
  if (instalado || typeof window === "undefined") return;
  instalado = true;
  sedePestana = leerSedeGuardada();
  escucharOtrasPestanas();
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlPropia(input);
    // Entrar o salir cambia de sesión: la sede de la anterior ya no vale
    if (url && (url.pathname === "/api/auth/login" || url.pathname === "/api/auth/logout")) fijarSedePestana(null);
    const sinAviso = url
      ? RUTAS_SIN_AVISO.some((r) => url.pathname === r || url.pathname.startsWith(r + "/"))
      : true;
    const res = await original(input, url && sedePestana ? conEncabezadoSede(input, init, sedePestana) : init);
    if (res.status === 409 && url && !sinAviso) {
      res
        .clone()
        .json()
        .then((d: unknown) => {
          if (!esObj(d) || d.elegirSede !== true) return;
          if (d.sedeCambiada === true) {
            recargarPorCambioDeSede();
            return;
          }
          const aviso: AvisoElegirSede = {
            sedes: normalizarListaSedes(d.sedes),
            motivo: typeof d.motivo === "string" ? d.motivo : undefined,
          };
          avisoPendiente = aviso;
          window.dispatchEvent(new CustomEvent(EVENTO_ELEGIR_SEDE, { detail: aviso }));
        })
        .catch(() => {});
    }
    return res;
  };
}

/** Lleva a una página segura tras cambiar de sede (una mesa abierta es de la sede anterior). */
export function rutaTrasCambiarSede(pathname: string): string {
  if (pathname.startsWith("/mesas/")) return "/mesas";
  return pathname || "/";
}
