import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { readDb, writeDb, CONFIG_COMANDA_DEFECTO } from "@/lib/localdb";
import { ConfiguracionComanda } from "@/types";
import { conSede } from "@/lib/almacen/rutas";

async function manejarGET() {
  try {
    const db = readDb();
    const config = db.configuracionComanda || CONFIG_COMANDA_DEFECTO;
    return NextResponse.json(config);
  } catch (error) {
    console.error("Error al obtener configuración de comanda:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

async function manejarPUT(request: Request) {
  const auth = await requireAuth(["gestionar_config", "cobrar_orden"]);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body: Partial<ConfiguracionComanda> = await request.json();
    const db = readDb();

    const actual = db.configuracionComanda || CONFIG_COMANDA_DEFECTO;

    const actualizada: ConfiguracionComanda = {
      activada: typeof body.activada === "boolean" ? body.activada : actual.activada,
      nombreImpresora: typeof body.nombreImpresora === "string" ? body.nombreImpresora.trim() : actual.nombreImpresora,
      anchoPapel: body.anchoPapel === "58mm" ? "58mm" : "80mm",
      incluirPrecios: typeof body.incluirPrecios === "boolean" ? body.incluirPrecios : actual.incluirPrecios,
      tamanoFuente: body.tamanoFuente === "grande" || body.tamanoFuente === "compacto" ? body.tamanoFuente : "normal",
      tituloComanda: typeof body.tituloComanda === "string" && body.tituloComanda.trim() ? body.tituloComanda.trim() : "COMANDA DE PREPARACIÓN",
      cortarPapel: typeof body.cortarPapel === "boolean" ? body.cortarPapel : true,
      copias: Math.max(1, Math.min(5, Number(body.copias) || 1)),
      imprimirFacturaAlCobrar:
        typeof body.imprimirFacturaAlCobrar === "boolean"
          ? body.imprimirFacturaAlCobrar
          : actual.imprimirFacturaAlCobrar,
      incluirPropinaEnFactura:
        typeof body.incluirPropinaEnFactura === "boolean"
          ? body.incluirPropinaEnFactura
          : actual.incluirPropinaEnFactura,
      rolImpresionComanda:
        body.rolImpresionComanda === "admin" || body.rolImpresionComanda === "cajero"
          ? body.rolImpresionComanda
          : actual.rolImpresionComanda || "cajero",
      nombreNegocio:
        typeof body.nombreNegocio === "string"
          ? body.nombreNegocio.trim() || "WallPos"
          : actual.nombreNegocio || "WallPos",
      anchoImpresionMm:
        typeof body.anchoImpresionMm === "number" && body.anchoImpresionMm >= 30 && body.anchoImpresionMm <= 85
          ? Math.round(body.anchoImpresionMm)
          : actual.anchoImpresionMm,
      margenIzquierdoMm:
        typeof body.margenIzquierdoMm === "number" && body.margenIzquierdoMm >= 0 && body.margenIzquierdoMm <= 15
          ? Math.round(body.margenIzquierdoMm)
          : actual.margenIzquierdoMm ?? 0,
      modoImpresion:
        body.modoImpresion === "escpos_serial" || body.modoImpresion === "navegador"
          ? body.modoImpresion
          : actual.modoImpresion || "navegador",
      baudRateSerial:
        typeof body.baudRateSerial === "number" && body.baudRateSerial > 0
          ? body.baudRateSerial
          : actual.baudRateSerial || 9600,
    };

    db.configuracionComanda = actualizada;
    writeDb(db);

    return NextResponse.json(actualizada);
  } catch (error) {
    console.error("Error al guardar configuración de comanda:", error);
    return NextResponse.json({ error: "Error al guardar la configuración" }, { status: 500 });
  }
}

export const GET = conSede(manejarGET);
export const PUT = conSede(manejarPUT);
