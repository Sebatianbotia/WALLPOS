import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { syncObsequiosToR2 } from "@/lib/r2";
import { getSessionUser } from "@/lib/auth-server";
import { escribirArchivoAtomico, leerJsonSeguro } from "@/lib/jsonStore";
import {
  ProductoObsequio,
  RegistroObsequio,
  MetricasObsequios,
  ItemObsequio,
} from "@/types";

interface ObsequiosDb {
  productosObsequio: ProductoObsequio[];
  registros: RegistroObsequio[];
  ultimoConsecutivo: number;
}

const DEFAULT_DB: ObsequiosDb = {
  productosObsequio: [],
  registros: [],
  ultimoConsecutivo: 0,
};

function getObsequiosPath(): string {
  const customDir = process.env.WALLPOS_DB_DIR?.trim();
  const appDataPath =
    process.env.APPDATA || process.env.LOCALAPPDATA || os.tmpdir();
  const dbDir = customDir || path.join(appDataPath, "gestion-mesas-db");
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
  return path.join(dbDir, "obsequios.json");
}

function readDb(): ObsequiosDb {
  const filePath = getObsequiosPath();
  if (!fs.existsSync(filePath)) return structuredClone(DEFAULT_DB);
  return leerJsonSeguro(filePath, (raw) => {
    const parsed = raw as Partial<ObsequiosDb>;
    return {
      productosObsequio: Array.isArray(parsed.productosObsequio)
        ? parsed.productosObsequio
        : [],
      registros: Array.isArray(parsed.registros) ? parsed.registros : [],
      ultimoConsecutivo:
        typeof parsed.ultimoConsecutivo === "number"
          ? parsed.ultimoConsecutivo
          : 0,
    };
  });
}

function writeDb(db: ObsequiosDb): void {
  const filePath = getObsequiosPath();
  const json = JSON.stringify(db, null, 2);
  escribirArchivoAtomico(filePath, json, { conservarPrevio: true });
  syncObsequiosToR2(json).catch(() => {});
}

function obtenerRangoFechas(
  periodo: string,
  fechaInicio?: string | null,
  fechaFin?: string | null
): { inicio: Date | null; fin: Date | null } {
  const ahora = new Date();

  if (periodo === "hoy") {
    const inicio = new Date(
      ahora.getFullYear(),
      ahora.getMonth(),
      ahora.getDate(),
      0,
      0,
      0,
      0
    );
    const fin = new Date(
      ahora.getFullYear(),
      ahora.getMonth(),
      ahora.getDate(),
      23,
      59,
      59,
      999
    );
    return { inicio, fin };
  }

  if (periodo === "semana") {
    const diaSemana = ahora.getDay();
    const diffLunes = diaSemana === 0 ? 6 : diaSemana - 1;
    const inicio = new Date(
      ahora.getFullYear(),
      ahora.getMonth(),
      ahora.getDate() - diffLunes,
      0,
      0,
      0,
      0
    );
    const fin = new Date(
      ahora.getFullYear(),
      ahora.getMonth(),
      ahora.getDate(),
      23,
      59,
      59,
      999
    );
    return { inicio, fin };
  }

  if (periodo === "mes") {
    const inicio = new Date(ahora.getFullYear(), ahora.getMonth(), 1, 0, 0, 0, 0);
    const fin = new Date(
      ahora.getFullYear(),
      ahora.getMonth(),
      ahora.getDate(),
      23,
      59,
      59,
      999
    );
    return { inicio, fin };
  }

  if (periodo === "rango") {
    const inicio = fechaInicio ? new Date(`${fechaInicio}T00:00:00`) : null;
    const fin = fechaFin ? new Date(`${fechaFin}T23:59:59.999`) : null;
    return {
      inicio: inicio && !isNaN(inicio.getTime()) ? inicio : null,
      fin: fin && !isNaN(fin.getTime()) ? fin : null,
    };
  }

  return { inicio: null, fin: null };
}

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (user.rol !== "admin" && !user.puedeEntregarObsequios) {
    return NextResponse.json(
      { error: "No tienes permiso para acceder a Obsequios." },
      { status: 403 }
    );
  }
  const params = req.nextUrl.searchParams;
  const periodo = params.get("periodo") || "hoy";
  const fechaInicio = params.get("fechaInicio");
  const fechaFin = params.get("fechaFin");
  const busqueda = (params.get("busqueda") || "").trim().toLowerCase();

  const db = readDb();
  const { inicio, fin } = obtenerRangoFechas(periodo, fechaInicio, fechaFin);

  const filtrados = db.registros
    .filter((reg) => {
      const fecha = new Date(reg.fechaHora);
      if (inicio && fecha < inicio) return false;
      if (fin && fecha > fin) return false;

      if (busqueda) {
        const coincideCodigo = reg.codigo.toLowerCase().includes(busqueda);
        const coincideBeneficiario = (reg.beneficiario || "")
          .toLowerCase()
          .includes(busqueda);
        const coincideMotivo = (reg.motivo || "").toLowerCase().includes(busqueda);
        const coincideProducto = reg.items.some((i) =>
          i.nombre.toLowerCase().includes(busqueda)
        );
        if (
          !coincideCodigo &&
          !coincideBeneficiario &&
          !coincideMotivo &&
          !coincideProducto
        ) {
          return false;
        }
      }
      return true;
    })
    .sort(
      (a, b) =>
        new Date(b.fechaHora).getTime() - new Date(a.fechaHora).getTime()
    );

  const metricas: MetricasObsequios = filtrados.reduce(
    (acc, reg) => {
      acc.totalRegistros += 1;
      acc.productosGratuitosEntregados += reg.cantidadGratuitos || 0;
      acc.productosEspecialesEntregados += reg.cantidadEspeciales || 0;
      acc.totalProductosEntregados +=
        (reg.cantidadGratuitos || 0) + (reg.cantidadEspeciales || 0);
      acc.totalRecaudado += reg.total || 0;
      acc.valorComercialRegalado += reg.ahorroTotal || 0;
      return acc;
    },
    {
      totalRegistros: 0,
      productosGratuitosEntregados: 0,
      productosEspecialesEntregados: 0,
      totalProductosEntregados: 0,
      totalRecaudado: 0,
      valorComercialRegalado: 0,
    }
  );

  return NextResponse.json({
    productosObsequio: db.productosObsequio,
    registros: filtrados,
    metricas,
  });
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (user.rol !== "admin" && !user.puedeEntregarObsequios) {
    return NextResponse.json(
      { error: "No tienes permiso para entregar obsequios." },
      { status: 403 }
    );
  }
  try {
    const body = await req.json();
    const db = readDb();

    if (body?.accion === "crear_producto") {
      const nombre = String(body?.nombre || "").trim();
      if (!nombre) {
        return NextResponse.json(
          { error: "El nombre del producto de obsequio es obligatorio." },
          { status: 400 }
        );
      }
      const nuevo: ProductoObsequio = {
        _id: crypto.randomUUID(),
        nombre,
        descripcion: String(body?.descripcion || "").trim(),
        categoria: String(body?.categoria || "").trim() || "Obsequio",
        precio: Math.max(0, Number(body?.precio) || 0),
        disponible: true,
        createdAt: new Date().toISOString(),
      };
      db.productosObsequio.push(nuevo);
      writeDb(db);
      return NextResponse.json({ producto: nuevo }, { status: 201 });
    }

    if (body?.accion === "actualizar_producto") {
      const id = String(body?.id || "");
      const idx = db.productosObsequio.findIndex((p) => p._id === id);
      if (idx === -1) {
        return NextResponse.json(
          { error: "Producto de obsequio no encontrado." },
          { status: 404 }
        );
      }
      const actual = db.productosObsequio[idx];
      db.productosObsequio[idx] = {
        ...actual,
        nombre:
          body?.nombre !== undefined
            ? String(body.nombre).trim() || actual.nombre
            : actual.nombre,
        descripcion:
          body?.descripcion !== undefined
            ? String(body.descripcion).trim()
            : actual.descripcion,
        categoria:
          body?.categoria !== undefined
            ? String(body.categoria).trim() || "Obsequio"
            : actual.categoria,
        precio:
          body?.precio !== undefined
            ? Math.max(0, Number(body.precio) || 0)
            : actual.precio,
        disponible:
          body?.disponible !== undefined
            ? Boolean(body.disponible)
            : actual.disponible,
      };
      writeDb(db);
      return NextResponse.json({ producto: db.productosObsequio[idx] });
    }

    if (body?.accion === "eliminar_producto") {
      const id = String(body?.id || "");
      db.productosObsequio = db.productosObsequio.filter((p) => p._id !== id);
      writeDb(db);
      return NextResponse.json({ ok: true });
    }

    const rawItems = Array.isArray(body?.items) ? body.items : [];
    if (rawItems.length === 0) {
      return NextResponse.json(
        { error: "Debes agregar al menos un producto al obsequio." },
        { status: 400 }
      );
    }

    const items: ItemObsequio[] = rawItems.map((item: any) => {
      const precioEspecial = Math.max(0, Number(item.precioEspecial) || 0);
      const precioNormal = Math.max(
        precioEspecial,
        Number(item.precioNormal) || precioEspecial
      );
      const cantidad = Math.max(1, Number(item.cantidad) || 1);
      return {
        idProducto: String(item.idProducto),
        nombre: String(item.nombre || "Obsequio"),
        precioNormal,
        precioEspecial,
        cantidad,
        subtotal: precioEspecial * cantidad,
        esGratuito: precioEspecial === 0,
      };
    });

    const total = items.reduce((s, i) => s + i.subtotal, 0);
    const valorComercial = items.reduce(
      (s, i) => s + i.precioNormal * i.cantidad,
      0
    );
    const ahorroTotal = Math.max(0, valorComercial - total);
    const cantidadGratuitos = items
      .filter((i) => i.esGratuito)
      .reduce((s, i) => s + i.cantidad, 0);
    const cantidadEspeciales = items
      .filter((i) => !i.esGratuito)
      .reduce((s, i) => s + i.cantidad, 0);

    const siguiente = (db.ultimoConsecutivo || 0) + 1;
    const codigo = `OBS-${String(siguiente).padStart(4, "0")}`;

    const nuevoRegistro: RegistroObsequio = {
      _id: crypto.randomUUID(),
      codigo,
      fechaHora: new Date().toISOString(),
      beneficiario:
        String(body?.beneficiario || "").trim() || "Cortesía / Cliente",
      motivo: String(body?.motivo || "").trim(),
      metodoPago:
        total === 0
          ? "cortesia"
          : body?.metodoPago === "transferencia"
          ? "transferencia"
          : "efectivo",
      items,
      total,
      valorComercial,
      ahorroTotal,
      cantidadGratuitos,
      cantidadEspeciales,
      creadoPor: body?.creadoPor ? String(body.creadoPor) : undefined,
    };

    db.ultimoConsecutivo = siguiente;
    db.registros.push(nuevoRegistro);
    writeDb(db);

    return NextResponse.json({ registro: nuevoRegistro }, { status: 201 });
  } catch (error) {
    console.error("Error en POST /api/obsequios:", error);
    return NextResponse.json(
      { error: "Error al procesar el obsequio." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (user.rol !== "admin" && !user.puedeEntregarObsequios) {
    return NextResponse.json(
      { error: "No tienes permiso para eliminar obsequios." },
      { status: 403 }
    );
  }
  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id requerido" }, { status: 400 });
  }
  const db = readDb();
  const antes = db.registros.length;
  db.registros = db.registros.filter((r) => r._id !== id);
  if (db.registros.length === antes) {
    return NextResponse.json(
      { error: "Registro no encontrado" },
      { status: 404 }
    );
  }
  writeDb(db);
  return NextResponse.json({ ok: true });
}
