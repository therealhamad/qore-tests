import { NextResponse } from "next/server";
import { listIdentities } from "@/lib/server/keystore";

export const dynamic = "force-dynamic";

/** Demo participant identities (role + address only — no secrets). */
export async function GET() {
  const identities = await listIdentities();
  return NextResponse.json({ identities });
}
