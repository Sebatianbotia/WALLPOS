import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { sedeActualSiHay } from "@/lib/almacen";
import { conSede } from "@/lib/almacen/rutas";
import { resumirSede, sedesDeUsuario } from "@/services/sedes.service";

/** Sedes donde puede trabajar el usuario conectado y la que tiene elegida. */
async function manejarGET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const sedes = sedesDeUsuario(user);
  const actual = sedeActualSiHay();
  const activa = actual && sedes.some((s) => s._id === actual) ? actual : null;
  return NextResponse.json({ sedes: sedes.map(resumirSede), activa }, { status: 200 });
}

export const GET = conSede(manejarGET, { sinSede: true });
