import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { ordenesService } from "@/services/ordenes.service";
import { leerDbCompartida } from "@/lib/localdb";
import { conSede } from "@/lib/almacen/rutas";

function esMismoDiaLocal(iso: string, ref: Date): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getFullYear() === ref.getFullYear() &&
    d.getMonth() === ref.getMonth() &&
    d.getDate() === ref.getDate()
  );
}

async function manejarGET(request: Request) {
  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope");

  if (scope === "llevar_caja") {
    const auth = await requireAuth("cobrar_orden");
    if (auth.errorResponse) return auth.errorResponse;

    try {
      const db = leerDbCompartida();
      const ahora = new Date();
      const ventasPorOrdenId = new Map(
        (db.ventas || [])
          .filter((v) => Boolean(v.ordenId))
          .map((v) => [v.ordenId as string, v])
      );

      const ordenesLlevar = (db.ordenes || []).filter(
        (o) =>
          (o.tipoServicio === "llevar" || o.tipoServicio === "domicilio") &&
          o.estado !== "cancelada" &&
          (o.estado !== "pagada" || esMismoDiaLocal(o.creadaAt, ahora))
      );

      const ordenesIdsVistos = new Set<string>();
      const resultado = ordenesLlevar.map((o) => {
        ordenesIdsVistos.add(o._id);
        const ventaVinculada = ventasPorOrdenId.get(o._id);
        return {
          _id: o._id,
          ordenId: o._id,
          ventaId: ventaVinculada?._id,
          codigo: ventaVinculada?.codigo || o.codigo,
          codigoOrden: o.codigo,
          tipoServicio: o.tipoServicio === "domicilio" ? "domicilio" : "llevar",
          cliente:
            ventaVinculada?.cliente ||
            o.cliente ||
            (o.tipoServicio === "domicilio" ? "Domicilio" : "Para Llevar"),
          notas: ventaVinculada?.notas ?? o.notas,
          estado: o.estado,
          fechaHora: ventaVinculada?.fechaHora || o.creadaAt,
          items: o.items.filter((i) => i.estadoCocina !== "cancelado"),
          subtotal: ventaVinculada?.subtotal ?? o.subtotal,
          descuento: ventaVinculada?.descuento ?? o.descuento ?? 0,
          propina: ventaVinculada?.propina ?? o.propina ?? 0,
          valorDomicilio: (ventaVinculada || o).valorDomicilio ?? 0,
          total: ventaVinculada?.total ?? o.total,
          metodoPago: ventaVinculada?.metodoPago,
          pagos: ventaVinculada?.pagos,
          meseroNombre: o.meseroNombre,
          cajeroNombre: ventaVinculada?.cajeroNombre,
        };
      });

      // Incluir ventas directas de hoy que fueran Para Llevar / Domicilio sin ordenId vinculado
      for (const v of db.ventas || []) {
        if (
          (v.tipoServicio === "llevar" || v.tipoServicio === "domicilio") &&
          esMismoDiaLocal(v.fechaHora, ahora) &&
          (!v.ordenId || !ordenesIdsVistos.has(v.ordenId))
        ) {
          resultado.push({
            _id: v._id,
            ordenId: v.ordenId || "",
            ventaId: v._id,
            codigo: v.codigo,
            codigoOrden: v.codigo,
            tipoServicio: v.tipoServicio === "domicilio" ? "domicilio" : "llevar",
            cliente: v.cliente || "Para Llevar",
            notas: v.notas,
            estado: "pagada" as const,
            fechaHora: v.fechaHora,
            items: (v.items || []).map((it, idx) => ({
              itemId: `${v._id}-${idx}`,
              idProducto: it.idProducto,
              nombre: it.nombre,
              precioUnitario: it.precioUnitario,
              cantidad: it.cantidad,
              subtotal: it.subtotal,
              acompanantes: it.acompanantes,
              notas: it.notas,
              estadoCocina: "entregado" as const,
              areaPreparacion: "cocina" as const,
              ronda: 1,
              creadoAt: v.fechaHora,
              enviadoCocinaAt: v.fechaHora,
            })),
            subtotal: v.subtotal ?? v.total,
            descuento: v.descuento ?? 0,
            propina: v.propina ?? 0,
            valorDomicilio: v.valorDomicilio ?? 0,
            total: v.total,
            metodoPago: v.metodoPago,
            pagos: v.pagos,
            meseroNombre: v.meseroNombre,
            cajeroNombre: v.cajeroNombre,
          });
        }
      }

      resultado.sort(
        (a, b) => new Date(b.fechaHora).getTime() - new Date(a.fechaHora).getTime()
      );

      return NextResponse.json({ pedidos: resultado }, { status: 200 });
    } catch (error) {
      console.error("[GET /api/ordenes?scope=llevar_caja]", error);
      return NextResponse.json(
        { error: "Error al obtener pedidos para llevar." },
        { status: 500 }
      );
    }
  }

  const auth = await requireAuth(["tomar_pedidos", "operar_cocina", "cobrar_orden"]);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const ordenes = ordenesService.obtenerActivas();
    return NextResponse.json(ordenes, { status: 200 });
  } catch (error) {
    console.error("[GET /api/ordenes]", error);
    return NextResponse.json({ error: "Error al obtener órdenes activas." }, { status: 500 });
  }
}

async function manejarPOST(request: Request) {
  const auth = await requireAuth("tomar_pedidos");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const nueva = ordenesService.crearOrdenDirecta({
      tipoServicio: body?.tipoServicio === "domicilio" ? "domicilio" : "llevar",
      cliente: body?.cliente,
      notas: body?.notas,
      valorDomicilio: body?.valorDomicilio,
      items: body?.items,
      meseroId: auth.user._id,
      meseroNombre: auth.user.nombre,
    });
    return NextResponse.json(nueva, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Error al crear la orden." },
      { status: 400 }
    );
  }
}

export const GET = conSede(manejarGET);
export const POST = conSede(manejarPOST);
