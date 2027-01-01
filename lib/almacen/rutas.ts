import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { verifyJWT } from "@/lib/auth";
import { prepararAlmacen } from "@/lib/localdb";
import {
  SEDE_GLOBAL,
  enPeticion,
  esperarSecuencia,
  guardarCambios,
  leerDocumento,
  usaBaseDeDatos,
} from "@/lib/almacen";
import {
  obtenerSede,
  puedeUsarSede,
  resumirSede,
  sedeDeSesion,
  sedesDeUsuario,
} from "@/services/sedes.service";
import type { RolUsuario, SesionUsuario, Usuario } from "@/types";

/** Tiempo máximo que una respuesta espera a que lo guardado llegue a la base. */
const ESPERA_GUARDADO_MS = 8_000;

interface SedeDePeticion {
  /** Sede elegida y válida para el usuario, o null. */
  sedeId: string | null;
  /** Hay una sesión abierta (aunque no tenga sede). */
  autenticado: boolean;
  /** Usuario de la sesión, para listar sus sedes en el 409. */
  usuario: { rol: RolUsuario; sedeIds?: string[] } | null;
  /** Por qué no hay sede (para el mensaje del 409). */
  motivo?: MotivoSinSede;
}

/** sedeDesactivada: la sesión estaba en una sede que el superadmin desactivó. */
export type MotivoSinSede = "sedeDesactivada" | "sinAcceso";

/** Sesión sin sede anotada: se le fija una, así no depende de cuántas sedes haya después. */
function anotarSedeEnSesion(sesion: SesionUsuario, sedeId: string): void {
  try {
    guardarCambios([{ sede: SEDE_GLOBAL, coleccion: "sesiones", id: sesion._id, datos: { ...sesion, sedeId } }]);
  } catch (err) {
    // Se vuelve a intentar en la próxima petición
    console.warn("[almacen] No se pudo anotar la sede de la sesión:", (err as Error)?.message);
  }
}

/**
 * Sede de la petición: la que eligió la sesión, si sigue existiendo, está activa y el usuario
 * todavía pertenece a ella. Una sesión sin sede (de antes de las sedes, o que aún no eligió)
 * toma la única sede válida del usuario y la deja anotada: así crear la segunda sede no
 * bloquea a quienes ya estaban trabajando.
 */
async function resolverSede(): Promise<SedeDePeticion> {
  let sesion: SesionUsuario | undefined;
  let usuario: { rol: RolUsuario; sedeIds?: string[] } | null = null;
  try {
    const token = (await cookies()).get("auth_token")?.value;
    const payload = token ? await verifyJWT(token) : null;
    if (payload) {
      const jti = typeof payload.jti === "string" ? payload.jti : null;
      sesion = jti ? leerDocumento<SesionUsuario>(SEDE_GLOBAL, "sesiones", jti) : undefined;
      const sub = String(payload.sub || "");
      const guardado = sub ? leerDocumento<Usuario>(SEDE_GLOBAL, "usuarios", sub) : undefined;
      // Usuario eliminado o desactivado: sin sesión (nunca se le presta la sede principal)
      if (!guardado || guardado.activo === false) return { sedeId: null, autenticado: false, usuario: null };
      usuario = { rol: guardado.rol, sedeIds: guardado.sedeIds };
      if (sesion && !sesion.activa) return { sedeId: null, autenticado: false, usuario: null };
    }
  } catch {
    // Sin cookie o token inválido: la ruta misma responde 401
  }
  if (!usuario) return { sedeId: null, autenticado: false, usuario: null };

  // Token sin registro de sesión (heredado): con una sola sede se usa esa
  const elegida = sesion ? sedeDeSesion(sesion) : sedeDeSesion({});
  if (elegida && puedeUsarSede(usuario, elegida)) {
    if (sesion && sesion.sedeId === undefined) anotarSedeEnSesion(sesion, elegida);
    return { sedeId: elegida, autenticado: true, usuario };
  }
  if (elegida) {
    const sede = obtenerSede(elegida);
    const motivo: MotivoSinSede = sede && sede.activa === false ? "sedeDesactivada" : "sinAcceso";
    return { sedeId: null, autenticado: true, usuario, motivo };
  }

  // Sin sede: si el usuario tiene una sola posible, esa. Un cajero que aún no eligió pasa por
  // el selector (ahí se revisa que no haya otra Caja abierta en la sede).
  const posibles = sedesDeUsuario(usuario);
  const legado = !sesion || sesion.sedeId === undefined;
  if (posibles.length === 1 && (legado || usuario.rol !== "cajero")) {
    if (sesion) anotarSedeEnSesion(sesion, posibles[0]._id);
    return { sedeId: posibles[0]._id, autenticado: true, usuario };
  }
  return { sedeId: null, autenticado: true, usuario };
}

function codigoError(err: unknown): string | undefined {
  return (err as { code?: string } | null)?.code;
}

const MENSAJES_SIN_SEDE: Record<MotivoSinSede, string> = {
  sedeDesactivada: "Tu sede fue desactivada. Pide a un administrador que te asigne otra.",
  sinAcceso: "Ya no tienes acceso a esa sede. Elige otra.",
};

function respuestaElegirSede(
  usuario: SedeDePeticion["usuario"],
  mensaje?: string,
  extra: Record<string, unknown> = {}
): Response {
  return NextResponse.json(
    {
      error: mensaje || "Elige la sede en la que vas a trabajar.",
      elegirSede: true,
      sedes: sedesDeUsuario(usuario).map(resumirSede),
      ...extra,
    },
    { status: 409 }
  );
}

/** Encabezado con la sede que muestra la pestaña (lo manda el cliente en cada /api/*). */
export const ENCABEZADO_SEDE = "x-sede";

function sedeDelEncabezado(args: unknown[]): string | null {
  const req = args[0];
  if (!req || typeof req !== "object" || !("headers" in req)) return null;
  const h = (req as Request).headers;
  const valor = typeof h?.get === "function" ? h.get(ENCABEZADO_SEDE) : null;
  return valor && valor.trim() ? valor.trim() : null;
}

export interface OpcionesRuta {
  /**
   * La ruta funciona sin sede elegida (login, usuario actual, elegir sede, superadmin). Si la
   * sesión tiene sede igual se fija; si no, la ruta corre sin sede.
   */
  sinSede?: boolean;
}

/**
 * Envoltorio para las rutas de app/api que leen o escriben datos. Con PostgreSQL:
 * 1. se asegura de que la base esté cargada en memoria (503 si no responde),
 * 2. fija la sede de la petición; si hay varias y la sesión no eligió, responde 409
 *    { error, elegirSede: true, sedes } (401 si no hay sesión),
 * 3. si la pestaña manda X-Sede y no coincide con la sede de la sesión (otra pestaña cambió
 *    de sede), responde 409 { elegirSede, sedeCambiada } sin ejecutar la ruta: así nada se
 *    guarda en la sede equivocada. Sin el encabezado (clientes viejos) sigue como antes,
 * 4. espera a que llegue a la base lo que ESTA petición guardó (máx. 8 s; si no, responde
 *    igual y la cola sigue reintentando). Una petición que no escribió no espera nada.
 * Si algo pidió la sede sin tenerla (SedeNoDefinidaError) la respuesta es 409 aunque la ruta
 * haya atrapado el error. Con el motor JSON no cambia nada.
 */
export function conSede<A extends unknown[], R extends Response>(
  handler: (...args: A) => Promise<R> | R,
  opciones: OpcionesRuta = {}
): (...args: A) => Promise<Response> {
  return async (...args: A): Promise<Response> => {
    if (!usaBaseDeDatos()) return handler(...args);

    try {
      await prepararAlmacen();
    } catch (err) {
      console.error("[almacen] La base de datos no responde:", (err as Error)?.message);
      return NextResponse.json(
        { error: "La base de datos no está disponible. Intenta de nuevo en unos segundos." },
        { status: 503 }
      );
    }

    let respuesta: Response;
    let peticion: SedeDePeticion | null = null;
    let seq = 0;
    try {
      peticion = await resolverSede();
      if (!peticion.sedeId && !opciones.sinSede) {
        if (!peticion.autenticado) {
          return NextResponse.json({ error: "No autorizado." }, { status: 401 });
        }
        return respuestaElegirSede(
          peticion.usuario,
          peticion.motivo && MENSAJES_SIN_SEDE[peticion.motivo],
          peticion.motivo ? { motivo: peticion.motivo } : {}
        );
      }
      const pedida = opciones.sinSede ? null : sedeDelEncabezado(args);
      if (pedida && peticion.sedeId && pedida !== peticion.sedeId) {
        return respuestaElegirSede(
          peticion.usuario,
          "Cambiaste de sede en otra pestaña. Esta pantalla se va a recargar.",
          { sedeCambiada: true, sedeActiva: peticion.sedeId }
        );
      }
      const { resultado, contexto } = enPeticion(
        peticion.sedeId,
        () => handler(...args),
        {
          ...(peticion.motivo ? { motivoSinSede: peticion.motivo } : {}),
          ...(peticion.usuario ? { rolUsuario: peticion.usuario.rol } : {}),
        }
      );
      respuesta = await resultado;
      seq = contexto.seq ?? 0;
      // La ruta atrapó el error de sede y respondió 500: se corrige a 409
      if (contexto.sedeFaltante && respuesta.status >= 500) {
        return respuestaElegirSede(peticion.usuario);
      }
    } catch (err) {
      if (codigoError(err) === "SEDE_NO_DEFINIDA") {
        return respuestaElegirSede(peticion?.usuario ?? null, (err as Error).message);
      }
      if (codigoError(err) === "ALMACEN_NO_LISTO") {
        return NextResponse.json({ error: (err as Error).message }, { status: 503 });
      }
      throw err;
    }

    if (seq && !(await esperarSecuencia(seq, ESPERA_GUARDADO_MS))) {
      console.warn(
        "[almacen] La respuesta salió antes de confirmar el guardado; la cola sigue reintentando."
      );
    }
    return respuesta;
  };
}
