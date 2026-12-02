import { NextRequest, NextResponse } from "next/server";
import { confirmWalletAction, type WalletConfirmBody } from "@/lib/server/wallet-actions";

export const dynamic = "force-dynamic";

/**
 * POST /api/agreements/[key]/wallet-confirm
 *
 * The wallet has broadcast the EVM transaction itself; this endpoint waits
 * for the receipt, reads the contract state back, records the transaction
 * reference and invalidates cached read views. Success is only reported for
 * a confirmed receipt with a successful status.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params;
  if (!/^\d+$/.test(key)) {
    return NextResponse.json({ error: "Invalid agreement key." }, { status: 400 });
  }
  let body: WalletConfirmBody;
  try {
    body = (await req.json()) as WalletConfirmBody;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  if (!body?.actor || !/^0x[0-9a-fA-F]{40}$/.test(body.actor)) {
    return NextResponse.json({ error: "Missing or invalid actor address." }, { status: 400 });
  }
  if (!body?.txHash || !/^0x[0-9a-fA-F]{64}$/.test(body.txHash)) {
    return NextResponse.json({ error: "Missing or invalid transaction hash." }, { status: 400 });
  }
  if (body.kind !== "approve" && body.kind !== "confirm-completion") {
    return NextResponse.json({ error: "Unsupported action kind." }, { status: 400 });
  }
  try {
    const result = await confirmWalletAction(BigInt(key), body);
    return NextResponse.json(result, { status: result.ok ? 200 : 409 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message.slice(0, 300) }, { status: 500 });
  }
}
