import { NextRequest, NextResponse } from "next/server";
import { buildSignRequest, type WalletActionKind } from "@/lib/server/wallet-actions";

export const dynamic = "force-dynamic";

/**
 * GET /api/agreements/[key]/sign-request?kind=approve&address=0x…
 *
 * Returns the exact canonical message payload the participant's QoreX wallet
 * must sign for this action, plus the signing context (chain id, qor1 signer,
 * EVM address). The payload is what the contract's message view wraps with the
 * QoreSign framing — the wallet applies that framing itself.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params;
  const url = new URL(req.url);
  const kind = url.searchParams.get("kind") as WalletActionKind | null;
  const address = url.searchParams.get("address");
  if (!kind || (kind !== "approve" && kind !== "confirm-completion")) {
    return NextResponse.json({ error: "Unsupported signing kind." }, { status: 400 });
  }
  if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
    return NextResponse.json({ error: "Missing or invalid connected address." }, { status: 400 });
  }
  if (!/^\d+$/.test(key)) {
    return NextResponse.json({ error: "Invalid agreement key." }, { status: 400 });
  }
  try {
    const result = await buildSignRequest(BigInt(key), kind, address as `0x${string}`);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 409 });
    }
    return NextResponse.json(result.request);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message.slice(0, 300) }, { status: 500 });
  }
}
