import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-server";
import { getRawDbJson, getSyncState } from "@/lib/localdb";

export async function GET() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { hash } = getRawDbJson();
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
