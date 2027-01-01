import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { getDbHash, getSyncState } from "@/lib/localdb";
import { conSede } from "@/lib/almacen/rutas";

async function manejarGET() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const hash = getDbHash();
  const syncState = getSyncState();

  return NextResponse.json(
    {
      hash,
      lastModifiedAt: syncState.lastModifiedAt,
      lastSyncedAt: syncState.lastSyncedAt,
    },
    { status: 200 }
  );
}

export const GET = conSede(manejarGET);
