import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { printEmitter } from "@/lib/printEmitter";

export interface TrabajoImpresion {
  id: string;
  tipo: "comanda_orden" | "comanda_venta" | "comanda_obsequio";
  payload: Record<string, unknown>;
  estado: "pendiente" | "impreso" | "error";
  creadoPor?: string;
  creadoEn: string;
  impresoEn?: string;
}

function getQueuePath(): string {
  const customDir = process.env.WALLPOS_DB_DIR?.trim();
  const appDataPath = process.env.APPDATA || process.env.LOCALAPPDATA || os.tmpdir();
  const dbDir = customDir || path.join(appDataPath, "gestion-mesas-db");
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
  return path.join(dbDir, "print-queue.json");
}

function readQueue(): TrabajoImpresion[] {
  const filePath = getQueuePath();
  if (!fs.existsSync(filePath)) return [];
  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeQueue(items: TrabajoImpresion[]): void {
  const filePath = getQueuePath();
  // Keep only the last 50 jobs so the file stays small
  const trimmed = items.slice(-50);
  fs.writeFileSync(filePath, JSON.stringify(trimmed, null, 2), "utf-8");
}

export async function GET(req: NextRequest) {
  const estado = req.nextUrl.searchParams.get("estado");
  const queue = readQueue();
  const filtered = estado ? queue.filter((j) => j.estado === estado) : queue;
  return NextResponse.json({ trabajos: filtered });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { tipo, payload, creadoPor } = body || {};

    if (!tipo || !payload) {
      return NextResponse.json(
        { error: "tipo y payload son requeridos" },
        { status: 400 }
      );
    }

    const queue = readQueue();
    const nuevo: TrabajoImpresion = {
      id: crypto.randomUUID(),
      tipo,
      payload,
      estado: "pendiente",
      creadoPor: creadoPor || "Mesero",
      creadoEn: new Date().toISOString(),
    };

    queue.push(nuevo);
    writeQueue(queue);
    printEmitter.emit("nuevo_trabajo", nuevo);

    return NextResponse.json({ trabajo: nuevo }, { status: 201 });
  } catch (error) {
    console.error("Error al encolar impresion:", error);
    return NextResponse.json(
      { error: "Error al encolar impresión" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const { id, estado } = body || {};

    if (!id || !estado) {
      return NextResponse.json(
        { error: "id y estado son requeridos" },
        { status: 400 }
      );
    }

    const queue = readQueue();
    const idx = queue.findIndex((j) => j.id === id);
    if (idx === -1) {
      return NextResponse.json({ error: "Trabajo no encontrado" }, { status: 404 });
    }

    queue[idx] = {
      ...queue[idx],
      estado,
      impresoEn: estado === "impreso" ? new Date().toISOString() : queue[idx].impresoEn,
    };
    writeQueue(queue);

    return NextResponse.json({ trabajo: queue[idx] });
  } catch (error) {
    console.error("Error al actualizar impresion:", error);
    return NextResponse.json(
      { error: "Error al actualizar impresión" },
      { status: 500 }
    );
  }
}
