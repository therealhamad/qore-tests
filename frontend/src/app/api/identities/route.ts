import { NextResponse } from "next/server";
import { listIdentities } from "@/lib/server/keystore";
import { pqcKeyStatus } from "@/lib/server/registry";
import type { Address } from "viem";

export const dynamic = "force-dynamic";

/**
 * Demo participant identities (role + address + on-chain PQC status — no
 * secrets). The PQC status is a live read of PqcVerifier.keyStatus.
 */
export async function GET() {
  const identities = await listIdentities();
  const enriched = await Promise.all(
    identities.map(async (identity) => {
      const pqc = await pqcKeyStatus(identity.address as Address);
      return { ...identity, pqc };
    }),
  );
  return NextResponse.json({ identities: enriched });
}
