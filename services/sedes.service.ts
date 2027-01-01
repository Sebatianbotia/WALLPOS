import {
  SEDE_GLOBAL,
  SEDE_POR_DEFECTO,
  enSede,
  guardarCambios,
  listarSedes,
  usaBaseDeDatos,
} from "@/lib/almacen";
import { generateId, readDb, sembrarSedeNueva, writeDb } from "@/lib/localdb";
import { cortarTexto } from "@/lib/texto";
import { balanceService, filtrarPorInstantes } from "@/services/balance.service";
import type {
  CategoriaProducto,
  GrupoAcompanante,
  Producto,
  RolUsuario,
  Sede,
  SesionUsuario,
} from "@/types";

export interface SedeResumida {
  _id: string;
  nombre: string;
}

export const resumirSede = (s: Sede): SedeResumida => ({ _id: s._id, nombre: s.nombre });

/** Lo mínimo de un usuario para saber a qué sedes entra. */
interface MiembroSede {
  rol: RolUsuario;
  sedeIds?: string[];
}

/**
 * Sedes activas donde puede trabajar el usuario. El superadmin entra a todas. Un usuario
 * sin lista de sedes (datos de antes de las sedes) es de la sede que existía entonces: la
 * única, o la principal (a la que se migró todo) cuando ya hay varias. Nunca queda por
 * accidente en una sede nueva. El motor JSON (escritorio) tiene una sola sede.
 */
export function sedesDeUsuario(u: MiembroSede | null | undefined): Sede[] {
  const todas = listarSedes();
  if (!usaBaseDeDatos()) return todas;
  if (!u) return [];
  const activas = todas.filter((s) => s.activa !== false);
  if (u.rol === "superadmin") return activas;
  const ids = sedeIdsDeUsuario(u);
  return activas.filter((s) => ids.includes(s._id));
}

export function puedeUsarSede(u: MiembroSede | null | undefined, sedeId: string): boolean {
  return sedesDeUsuario(u).some((s) => s._id === sedeId);
}

/**
 * Ids de sede de un usuario para comparar membresía (incluye las inactivas). Sin lista: la
 * única sede, o la principal si ya hay varias (ver sedesDeUsuario).
 */
export function sedeIdsDeUsuario(u: MiembroSede): string[] {
  if (!usaBaseDeDatos()) return [SEDE_POR_DEFECTO];
  if (u.rol === "superadmin") return listarSedes().map((s) => s._id);
  if (Array.isArray(u.sedeIds)) return u.sedeIds;
  const todas = listarSedes();
  if (todas.length === 1) return [todas[0]._id];
  return todas.some((s) => s._id === SEDE_POR_DEFECTO) ? [SEDE_POR_DEFECTO] : [];
}

/**
 * Sede elegida en una sesión. Las sesiones de antes de las sedes no la tienen: valen para la
 * única sede mientras exista una sola. null = todavía no eligió.
 */
export function sedeDeSesion(s: Pick<SesionUsuario, "sedeId">): string | null {
  if (!usaBaseDeDatos()) return SEDE_POR_DEFECTO;
  if (typeof s.sedeId === "string" && s.sedeId) return s.sedeId;
  if (s.sedeId === null) return null;
  const todas = listarSedes();
  return todas.length === 1 ? todas[0]._id : null;
}

export function obtenerSede(id: string): Sede | undefined {
  return listarSedes().find((s) => s._id === id);
}

function texto(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  // Por caracteres completos: cortar por la mitad de un emoji dañaría el guardado
  const t = cortarTexto(v.trim(), max).trim();
  return t || undefined;
}

/** Id legible a partir del nombre ("Sede Norte" → "sede-norte"), sin repetir uno existente. */
function idParaSede(nombre: string): string {
  const base =
    nombre
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "sede";
  const usados = new Set(listarSedes().map((s) => s._id));
  usados.add(SEDE_GLOBAL);
  let id = base;
  for (let n = 2; usados.has(id); n++) id = `${base}-${n}`;
  return id;
}

export interface DatosSede {
  nombre?: unknown;
  direccion?: unknown;
  telefono?: unknown;
  nit?: unknown;
  activa?: unknown;
}

export class ErrorSede extends Error {
  constructor(
    mensaje: string,
    public status = 400
  ) {
    super(mensaje);
  }
}

function exigirBaseDeDatos(): void {
  if (!usaBaseDeDatos()) {
    throw new ErrorSede("La app de escritorio trabaja con una sola sede: no se pueden crear ni editar sedes.");
  }
}

export const sedesService = {
  listar(): Sede[] {
    return listarSedes();
  },

  /** Crea la sede con mesas, zonas, acompañantes y configuración de ejemplo, sin productos. */
  crear(datos: DatosSede): Sede {
    exigirBaseDeDatos();
    const nombre = texto(datos.nombre, 80);
    if (!nombre || nombre.length < 2) throw new ErrorSede("El nombre de la sede es obligatorio.");
    if (listarSedes().some((s) => s.nombre.trim().toLowerCase() === nombre.toLowerCase())) {
      throw new ErrorSede(`Ya existe una sede llamada "${nombre}".`);
    }
    const sede: Sede = {
      _id: idParaSede(nombre),
      nombre,
      activa: true,
      creadaAt: new Date().toISOString(),
    };
    const direccion = texto(datos.direccion, 160);
    const telefono = texto(datos.telefono, 40);
    const nit = texto(datos.nit, 40);
    if (direccion) sede.direccion = direccion;
    if (telefono) sede.telefono = telefono;
    if (nit) sede.nit = nit;
    sembrarSedeNueva(sede, { idsNuevos: true });
    return sede;
  },

  editar(id: string, datos: DatosSede): Sede {
    exigirBaseDeDatos();
    const actual = obtenerSede(id);
    if (!actual) throw new ErrorSede("Sede no encontrada.", 404);
    const siguiente: Sede = { ...actual };
    if (datos.nombre !== undefined) {
      const nombre = texto(datos.nombre, 80);
      if (!nombre || nombre.length < 2) throw new ErrorSede("El nombre de la sede es obligatorio.");
      const repetida = listarSedes().some(
        (s) => s._id !== id && s.nombre.trim().toLowerCase() === nombre.toLowerCase()
      );
      if (repetida) throw new ErrorSede(`Ya existe una sede llamada "${nombre}".`);
      siguiente.nombre = nombre;
    }
    for (const campo of ["direccion", "telefono", "nit"] as const) {
      if (datos[campo] === undefined) continue;
      const valor = texto(datos[campo], campo === "direccion" ? 160 : 40);
      if (valor) siguiente[campo] = valor;
      else delete siguiente[campo];
    }
    if (datos.activa !== undefined) {
      const activa = Boolean(datos.activa);
      if (!activa && actual.activa !== false) {
        const otrasActivas = listarSedes().filter((s) => s._id !== id && s.activa !== false);
        if (!otrasActivas.length) throw new ErrorSede("Debe quedar al menos una sede activa.");
      }
      siguiente.activa = activa;
    }
    guardarCambios([{ sede: SEDE_GLOBAL, coleccion: "sedes", id, datos: siguiente }]);
    return siguiente;
  },

  /**
   * Copia categorías, productos y acompañantes de una sede a otra con ids nuevos (los precios
   * se editan después en la sede destino). Con reemplazar, el menú del destino se cambia por
   * la copia; sin él, la copia se agrega a lo que ya tiene.
   */
  copiarMenu(
    origen: string,
    destino: string,
    reemplazar = false
  ): { categorias: number; productos: number; acompanantes: number; reemplazados: boolean } {
    exigirBaseDeDatos();
    if (!obtenerSede(origen)) throw new ErrorSede("La sede de origen no existe.", 404);
    if (!obtenerSede(destino)) throw new ErrorSede("La sede de destino no existe.", 404);
    if (origen === destino) throw new ErrorSede("El origen y el destino deben ser sedes distintas.");

    const menu = enSede(origen, () => {
      const db = readDb();
      return {
        categorias: db.categorias || [],
        productos: db.productos || [],
        grupos: db.gruposAcompanantes || [],
      };
    });

    const idsCategoria = new Map<string, string>();
    const categorias: CategoriaProducto[] = menu.categorias.map((c) => {
      const _id = generateId();
      idsCategoria.set(c._id, _id);
      return { ...c, _id };
    });
    const idsGrupo = new Map<string, string>();
    const grupos: GrupoAcompanante[] = menu.grupos.map((g) => {
      const _id = generateId();
      idsGrupo.set(g._id, _id);
      return { ...g, opciones: [...(g.opciones || [])], _id };
    });
    const productos: Producto[] = menu.productos.map((p) => {
      const copia: Producto = { ...p, _id: generateId() };
      if (p.categoriaId) {
        const cat = idsCategoria.get(p.categoriaId);
        if (cat) copia.categoriaId = cat;
        else delete copia.categoriaId;
      }
      if (Array.isArray(p.gruposAcompanantes)) {
        copia.gruposAcompanantes = p.gruposAcompanantes
          .map((g) => idsGrupo.get(g))
          .filter((g): g is string => Boolean(g));
      }
      return copia;
    });

    enSede(destino, () => {
      const db = readDb();
      if (reemplazar) {
        db.categorias = categorias;
        db.productos = productos;
        db.gruposAcompanantes = grupos;
      } else {
        db.categorias = [...(db.categorias || []), ...categorias];
        db.productos = [...(db.productos || []), ...productos];
        db.gruposAcompanantes = [...(db.gruposAcompanantes || []), ...grupos];
      }
      writeDb(db);
    });

    return {
      categorias: categorias.length,
      productos: productos.length,
      acompanantes: grupos.length,
      reemplazados: reemplazar,
    };
  },

  /** Totales de cada sede entre dos instantes (ISO) con la lógica del balance, y la suma. */
  resumen(filtros: { desde?: string; hasta?: string }): {
    sedes: ResumenSede[];
    consolidado: TotalesSede;
  } {
    const sedes = listarSedes().map((s): ResumenSede => {
      const totales = enSede(s._id, () => totalesDeSede(filtros));
      return { sedeId: s._id, nombre: s.nombre, activa: s.activa !== false, ...totales };
    });
    const consolidado = totalesVacios();
    for (const s of sedes) sumarTotales(consolidado, s);
    return { sedes, consolidado };
  },
};

export interface TotalesSede {
  ventas: { cantidad: number; total: number };
  /** Ingresos de caja por método de pago (efectivo, transferencia, tarjeta…). */
  porMetodoPago: Record<string, number>;
  propinas: number;
  descuentos: number;
  domicilios: { cantidad: number; total: number; valorDomicilio: number };
  ingresos: number;
  egresos: number;
  balanceNeto: number;
}

export interface ResumenSede extends TotalesSede {
  sedeId: string;
  nombre: string;
  activa: boolean;
}

function totalesVacios(): TotalesSede {
  return {
    ventas: { cantidad: 0, total: 0 },
    porMetodoPago: {},
    propinas: 0,
    descuentos: 0,
    domicilios: { cantidad: 0, total: 0, valorDomicilio: 0 },
    ingresos: 0,
    egresos: 0,
    balanceNeto: 0,
  };
}

function sumarTotales(a: TotalesSede, b: TotalesSede): void {
  a.ventas.cantidad += b.ventas.cantidad;
  a.ventas.total += b.ventas.total;
  for (const [k, v] of Object.entries(b.porMetodoPago)) a.porMetodoPago[k] = (a.porMetodoPago[k] || 0) + v;
  a.propinas += b.propinas;
  a.descuentos += b.descuentos;
  a.domicilios.cantidad += b.domicilios.cantidad;
  a.domicilios.total += b.domicilios.total;
  a.domicilios.valorDomicilio += b.domicilios.valorDomicilio;
  a.ingresos += b.ingresos;
  a.egresos += b.egresos;
  a.balanceNeto += b.balanceNeto;
}

/** Se ejecuta dentro del contexto de la sede: reusa el informe de balance. */
function totalesDeSede(filtros: { desde?: string; hasta?: string }): TotalesSede {
  const informe = balanceService.generarInforme({
    periodo: "todos",
    desde: filtros.desde,
    hasta: filtros.hasta,
  });
  const ventasRango = filtrarPorInstantes(readDb().ventas || [], filtros.desde, filtros.hasta);
  const domicilio = informe.porTipoServicio.find((t) => t.tipo === "domicilio");
  const porMetodoPago: Record<string, number> = {};
  for (const m of informe.porMetodoPago) {
    if (m.ingresos) porMetodoPago[m.metodo] = m.ingresos;
  }
  return {
    ventas: {
      cantidad: informe.resumen.totalVentas,
      total: ventasRango.reduce((s, v) => s + (v.total || 0), 0),
    },
    porMetodoPago,
    propinas: informe.resumen.totalPropinas,
    descuentos: informe.resumen.totalDescuentos,
    domicilios: {
      cantidad: domicilio?.cantidad ?? 0,
      total: domicilio?.total ?? 0,
      valorDomicilio: ventasRango.reduce((s, v) => s + (v.valorDomicilio || 0), 0),
    },
    ingresos: informe.resumen.totalIngresos,
    egresos: informe.resumen.totalEgresos,
    balanceNeto: informe.resumen.balanceNeto,
  };
}

// ---------- Quién administra a quién ----------

/**
 * Reglas para que un admin gestione usuarios: solo los de sus sedes, nunca superadmins, y no
 * puede dar el rol superadmin. El superadmin gestiona a todos. Devuelve el mensaje de error
 * o null si se permite.
 */
export function motivoSinPermisoSobreUsuario(
  quien: MiembroSede,
  objetivo: MiembroSede
): string | null {
  if (quien.rol === "superadmin") return null;
  if (objetivo.rol === "superadmin") return "Solo el superadmin puede modificar a otro superadmin.";
  const mias = new Set(sedeIdsDeUsuario(quien));
  if (!sedeIdsDeUsuario(objetivo).some((id) => mias.has(id))) {
    return "Ese usuario no pertenece a tus sedes.";
  }
  return null;
}

/**
 * El usuario también trabaja en sedes que `quien` no administra: su rol, su contraseña y si
 * está activo valen en todas, así que solo el superadmin (o un admin de todas sus sedes)
 * puede cambiarlos. Sus sedes propias sí se pueden poner o quitar.
 */
export function compartidoConSedesAjenas(quien: MiembroSede, objetivo: MiembroSede): boolean {
  if (quien.rol === "superadmin") return false;
  const mias = new Set(sedeIdsDeUsuario(quien));
  return sedeIdsDeUsuario(objetivo).some((id) => !mias.has(id));
}

/**
 * Sedes finales de un usuario cuando un admin le asigna `pedidas`: el admin solo puede poner o
 * quitar sus propias sedes; las demás que tenga el usuario se conservan siempre, aunque el
 * cliente las mande o no (la pantalla manda la lista completa que ve). Solo se rechaza
 * pedir una sede ajena que el usuario no tenía.
 */
export function sedesAsignadasPor(
  quien: MiembroSede,
  objetivo: MiembroSede | null,
  pedidas: unknown
): string[] {
  if (!Array.isArray(pedidas)) throw new ErrorSede("Las sedes del usuario deben ser una lista.");
  const ids = [...new Set(pedidas.map((x) => String(x)))];
  const existentes = new Set(listarSedes().map((s) => s._id));
  const desconocida = ids.find((id) => !existentes.has(id));
  if (desconocida) throw new ErrorSede(`La sede "${desconocida}" no existe.`);
  if (quien.rol === "superadmin") return ids;
  const mias = new Set(sedeIdsDeUsuario(quien));
  const conservadas = objetivo ? sedeIdsDeUsuario(objetivo).filter((id) => !mias.has(id)) : [];
  const ajena = ids.find((id) => !mias.has(id) && !conservadas.includes(id));
  if (ajena) throw new ErrorSede("Solo puedes asignar las sedes en las que trabajas.", 403);
  return [...conservadas, ...ids.filter((id) => mias.has(id))];
}
