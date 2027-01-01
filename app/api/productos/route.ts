import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { productosService } from "@/services/productos.service";
import { AreaPreparacion } from "@/types";
import { conSede } from "@/lib/almacen/rutas";

async function manejarGET() {
  try {
    const productos = productosService.obtenerTodos();
    return NextResponse.json(productos, { status: 200 });
  } catch (error) {
    console.error("[GET /api/productos]", error);
    return NextResponse.json(
      { error: "Error al obtener los productos." },
      { status: 500 }
    );
  }
}

async function manejarPOST(request: Request) {
  const auth = await requireAuth("editar_menu");
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const {
      nombre,
      precio,
      gruposAcompanantes,
      descripcion,
      categoriaId,
      areaPreparacion,
      disponible,
    } = body as {
      nombre: string;
      precio: number;
      gruposAcompanantes?: string[];
      descripcion?: string;
      categoriaId?: string;
      areaPreparacion?: AreaPreparacion;
      disponible?: boolean;
    };

    const nombreLimpio = typeof nombre === "string" ? nombre.trim() : "";
    const precioNum = Number(precio);
    if (!nombreLimpio || !Number.isFinite(precioNum) || precioNum < 0) {
      return NextResponse.json(
        { error: 'Los campos "nombre" válido y "precio" mayor o igual a 0 son obligatorios.' },
        { status: 400 }
      );
    }

    const gruposLimpios = Array.isArray(gruposAcompanantes)
      ? gruposAcompanantes.filter((g): g is string => typeof g === "string" && g.trim().length > 0)
      : [];

    const nuevoProducto = productosService.crear(
      nombreLimpio,
      precioNum,
      gruposLimpios,
      {
        descripcion,
        categoriaId,
        areaPreparacion,
        disponible,
      }
    );
    return NextResponse.json(nuevoProducto, { status: 201 });
  } catch (error) {
    console.error("[POST /api/productos]", error);
    return NextResponse.json(
      { error: "Error al crear el producto." },
      { status: 500 }
    );
  }
}

export const GET = conSede(manejarGET);
export const POST = conSede(manejarPOST);
