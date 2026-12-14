import { DbSchema, Mesa, OrdenMesa, SesionUsuario } from "@/types";

function mergeById<T extends { _id: string }>(
  localArr: T[] = [],
  remoteArr: T[] = [],
  preferRemote: boolean
): T[] {
  const map = new Map<string, T>();
  const first = preferRemote ? localArr : remoteArr;
  const second = preferRemote ? remoteArr : localArr;

  for (const item of first) {
    if (item && item._id) map.set(item._id, item);
  }
  for (const item of second) {
    if (item && item._id) map.set(item._id, item);
  }
  return Array.from(map.values());
}

function mergeOrdenes(local: OrdenMesa[] = [], remote: OrdenMesa[] = []): OrdenMesa[] {
  const map = new Map<string, OrdenMesa>();
  for (const o of local) {
    if (o && o._id) map.set(o._id, o);
  }
  for (const r of remote) {
    if (!r || !r._id) continue;
    const existing = map.get(r._id);
    if (!existing) {
      map.set(r._id, r);
      continue;
    }

    const rCerrada = r.estado === "pagada" || r.estado === "cancelada";
    const lCerrada = existing.estado === "pagada" || existing.estado === "cancelada";
    if (rCerrada && !lCerrada) {
      map.set(r._id, r);
      continue;
    }
    if (lCerrada && !rCerrada) {
      continue;
    }

    const tRemote = new Date(r.actualizadaAt || r.creadaAt || 0).getTime();
    const tLocal = new Date(existing.actualizadaAt || existing.creadaAt || 0).getTime();
    if (tRemote >= tLocal) {
      map.set(r._id, r);
    }
  }
  return Array.from(map.values());
}

function mergeSesiones(local: SesionUsuario[] = [], remote: SesionUsuario[] = []): SesionUsuario[] {
  const map = new Map<string, SesionUsuario>();
  for (const s of local) {
    if (s && s._id) map.set(s._id, s);
  }
  for (const r of remote) {
    if (!r || !r._id) continue;
    const existing = map.get(r._id);
    if (!existing) {
      map.set(r._id, r);
      continue;
    }
    // Si fue revocada en alguno de los lados, prevalece la revocación
    if (!r.activa || !existing.activa) {
      map.set(r._id, { ...r, activa: false });
      continue;
    }
    const tR = new Date(r.ultimoAcceso || 0).getTime();
    const tL = new Date(existing.ultimoAcceso || 0).getTime();
    if (tR >= tL) map.set(r._id, r);
  }
  return Array.from(map.values());
}

function mergeMesas(
  localMesas: Mesa[],
  remoteMesas: Mesa[],
  ordenesMerged: OrdenMesa[],
  preferRemote: boolean
): Mesa[] {
  const ordenById = new Map(ordenesMerged.map((o) => [o._id, o]));
  const base = mergeById(localMesas, remoteMesas, preferRemote);

  return base.map((mesa) => {
    const localM = localMesas.find((m) => m._id === mesa._id);
    const remoteM = remoteMesas.find((m) => m._id === mesa._id);

    // Buscar si alguno tiene una orden que sigue abierta en ordenesMerged
    const ordenActivaRemote =
      remoteM?.ordenActualId && ordenById.get(remoteM.ordenActualId);
    const ordenActivaLocal =
      localM?.ordenActualId && ordenById.get(localM.ordenActualId);

    const remoteEstaAbierta =
      ordenActivaRemote &&
      (ordenActivaRemote.estado === "abierta" || ordenActivaRemote.estado === "cuenta_pedida");
    const localEstaAbierta =
      ordenActivaLocal &&
      (ordenActivaLocal.estado === "abierta" || ordenActivaLocal.estado === "cuenta_pedida");

    if (remoteEstaAbierta && !localEstaAbierta) {
      return {
        ...mesa,
        estado: ordenActivaRemote.estado === "cuenta_pedida" ? "cuenta_pedida" : "ocupada",
        ordenActualId: ordenActivaRemote._id,
        meseroId: ordenActivaRemote.meseroId,
        meseroNombre: ordenActivaRemote.meseroNombre,
        horaApertura: remoteM?.horaApertura || ordenActivaRemote.creadaAt,
      };
    }

    if (localEstaAbierta && !remoteEstaAbierta) {
      return {
        ...mesa,
        estado: ordenActivaLocal.estado === "cuenta_pedida" ? "cuenta_pedida" : "ocupada",
        ordenActualId: ordenActivaLocal._id,
        meseroId: ordenActivaLocal.meseroId,
        meseroNombre: ordenActivaLocal.meseroNombre,
        horaApertura: localM?.horaApertura || ordenActivaLocal.creadaAt,
      };
    }

    if (mesa.ordenActualId) {
      const ord = ordenById.get(mesa.ordenActualId);
      if (ord && (ord.estado === "pagada" || ord.estado === "cancelada")) {
        return {
          ...mesa,
          estado: "libre",
          ordenActualId: null,
          meseroId: undefined,
          meseroNombre: undefined,
          horaApertura: null,
        };
      }
    }

    return mesa;
  });
}

/**
 * Combina dos snapshots de la base de datos (ej. terminal Mesero + terminal Admin en R2)
 * preservando ventas, movimientos de caja y estado consistente de mesas/órdenes.
 */
export function mergeDbSchemas(
  local: DbSchema,
  remote: DbSchema,
  preferRemote: boolean = true
): DbSchema {
  const ordenes = mergeOrdenes(local.ordenes, remote.ordenes);
  const mesas = mergeMesas(local.mesas || [], remote.mesas || [], ordenes, preferRemote);

  const productos = mergeById(local.productos, remote.productos, preferRemote);
  const usedCatIds = new Set(productos.map((p) => p.categoriaId).filter(Boolean));
  const legacyDefaultCatIds = new Set([
    "cat-entradas",
    "cat-fuertes",
    "cat-bebidas",
    "cat-postres",
    "cat-adicionales",
  ]);
  const categorias = mergeById(local.categorias, remote.categorias, preferRemote).filter(
    (c) => !(legacyDefaultCatIds.has(c._id) && !usedCatIds.has(c._id))
  );

  return {
    usuarios: mergeById(local.usuarios, remote.usuarios, preferRemote),
    sesiones: mergeSesiones(local.sesiones, remote.sesiones),
    categorias,
    productos,
    gruposAcompanantes: mergeById(
      local.gruposAcompanantes,
      remote.gruposAcompanantes,
      preferRemote
    ),
    zonas: mergeById(local.zonas, remote.zonas, preferRemote),
    elementosPlano: mergeById(local.elementosPlano, remote.elementosPlano, preferRemote),
    mesas,
    ordenes,
    ventas: mergeById(local.ventas, remote.ventas, preferRemote),
    movimientosCaja: mergeById(local.movimientosCaja, remote.movimientosCaja, preferRemote),
    historial: mergeById(local.historial, remote.historial, preferRemote),
    configuracionComanda: preferRemote
      ? remote.configuracionComanda || local.configuracionComanda
      : local.configuracionComanda || remote.configuracionComanda,
    configuracionRestaurante: preferRemote
      ? remote.configuracionRestaurante || local.configuracionRestaurante
      : local.configuracionRestaurante || remote.configuracionRestaurante,
  };
}
