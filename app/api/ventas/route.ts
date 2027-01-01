import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { ErrorVenta, ventasService } from "@/services/ventas.service";
import { PeriodoFiltro, MetodoPago, TipoServicio, PagoParcial } from "@/types";
import { conSede } from "@/lib/almacen/rutas";

async function manejarGET(request: Request) {
  const auth = await requireAuth("ver_ventas");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const periodo = (searchParams.get("periodo") as PeriodoFiltro) || undefined;
    const fechaInicio = searchParams.get("start") || undefined;
    const fechaFin = searchParams.get("end") || undefined;
    const busqueda = searchParams.get("search") || undefined;
    const metodoPago = searchParams.get("metodoPago") || undefined;

    const resultado = ventasService.obtenerTodas({
      periodo,
      fechaInicio,
      fechaFin,
      busqueda,
      metodoPago,
    });

    return NextResponse.json(resultado, { status: 200 });
  } catch (error) {
    console.error("[GET /api/ventas]", error);
    return NextResponse.json(
      { error: "Error al obtener las ventas." },
      { status: 500 }
    );
  }
}

async function manejarPOST(request: Request) {
  const auth = await requireAuth("cobrar_orden");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const {
      cliente,
      metodoPago,
      items,
      notas,
      tipoServicio,
      descuento,
      propina,
      valorDomicilio,
      pagos,
    } = body as {
      cliente?: string;
      metodoPago?: MetodoPago;
      items: {
        idProducto: string;
        nombre: string;
        precioUnitario: number;
        cantidad: number;
        notas?: string;
      }[];
      notas?: string;
      tipoServicio?: TipoServicio;
      descuento?: number;
      propina?: number;
      valorDomicilio?: number;
      pagos?: PagoParcial[];
    };

    if (!items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { error: "Debes agregar al menos un producto a la venta." },
        { status: 400 }
      );
    }

    const nuevaVenta = ventasService.crear({
      cliente,
      metodoPago,
      items,
      notas,
      tipoServicio,
      descuento,
      propina,
      valorDomicilio,
      pagos,
      cajeroNombre: auth.user.nombre,
    });

    return NextResponse.json(nuevaVenta, { status: 201 });
  } catch (error: any) {
    const esDelCliente = error instanceof ErrorVenta;
    if (!esDelCliente) console.error("[POST /api/ventas]", error);
    return NextResponse.json(
      { error: error?.message || "Error al registrar la venta." },
      { status: esDelCliente ? 400 : 500 }
    );
  }
}

export const GET = conSede(manejarGET);
export const POST = conSede(manejarPOST);
