import { NextResponse } from "next/server";
import { readDb, writeDb, CONFIG_COMANDA_DEFECTO } from "@/lib/localdb";
import { ConfiguracionComanda } from "@/types";

export async function GET() {
  try {
    const db = readDb();
    const config = db.configuracionComanda || CONFIG_COMANDA_DEFECTO;
    return NextResponse.json(config);
  } catch (error) {
    console.error("Error al obtener configuración de comanda:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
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
    };

    db.configuracionComanda = actualizada;
    writeDb(db);

    return NextResponse.json(actualizada);
  } catch (error) {
    console.error("Error al guardar configuración de comanda:", error);
    return NextResponse.json({ error: "Error al guardar la configuración" }, { status: 500 });
  }
}
