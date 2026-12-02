import { NextRequest, NextResponse } from "next/server";
import { verifyWalletAction, type WalletActionBody } from "@/lib/server/wallet-actions";

export const dynamic = "force-dynamic";

/**
 * POST /api/agreements/[key]/wallet-action
 *
 * Verifies a wallet-produced ML-DSA-87 signature against the key registered
 * ON CHAIN for the participant and — only if it verifies — returns the
 * contract calldata for the wallet to submit itself. Never broadcasts.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params;
  if (!/^\d+$/.test(key)) {
    return NextResponse.json({ error: "Invalid agreement key." }, { status: 400 });
  }
  let body: WalletActionBody;
  try {
    body = (await req.json()) as WalletActionBody;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  if (!body?.actor || !/^0x[0-9a-fA-F]{40}$/.test(body.actor)) {
    return NextResponse.json({ error: "Missing or invalid actor address." }, { status: 400 });
  }
  if (!body?.signature || typeof body.signature !== "object") {
    return NextResponse.json({ error: "Missing wallet signature." }, { status: 400 });
  }
  try {
    const result = await verifyWalletAction(BigInt(key), body);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 409 });
    }
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message.slice(0, 300) }, { status: 500 });
  }
}
