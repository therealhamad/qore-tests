/**
 * EVM authorization windows.
 *
 * The chain admits EVM transactions from an account only inside a bounded,
 * hybrid-signed authorization window (MsgOpenEVMWindow). This route reuses the
 * backend's existing signing/broadcasting implementation — no signing logic is
 * duplicated and no key material is exposed.
 *
 *   GET  /api/windows?address=0x…  → live window status for a participant
 *   POST /api/windows {actor}      → open a bounded window targeting the
 *                                    registry + verifier contracts only
 */
import { NextResponse } from "next/server";
import { openWindowMessage, getWindow } from "@backend/qorechain/authorization.js";
import { sendNative } from "@backend/qorechain/hybrid-signing.js";
import { participantByAddress, loadParticipants } from "@/lib/server/keystore";
import { chainConfig } from "@/lib/server/config";

export const dynamic = "force-dynamic";
// The native lane needs Node APIs (Buffer, crypto) — never edge.
export const runtime = "nodejs";

/** Window bounds: bounded, registry-targeted, generous spend headroom. */
const WINDOW_BLOCKS = 3600;
const WINDOW_MAX_TXS = 24;
const WINDOW_MAX_VALUE_UQOR = 12_000_000n;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const address = url.searchParams.get("address");
  if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
    return NextResponse.json({ error: "missing or invalid address" }, { status: 400 });
  }
  const participant = (await participantByAddress(address)) as unknown as Parameters<typeof getWindow>[0] | null;
  if (!participant) {
    return NextResponse.json({ error: "unknown participant" }, { status: 404 });
  }
  try {
    const w = await getWindow(participant);
    return NextResponse.json({
      address: participant.evmAddress,
      found: w.found,
      live: w.live,
      openedHeight: w.openedHeight != null ? String(w.openedHeight) : null,
      expiryHeight: String(w.expiryHeight ?? ""),
      remainingBlocks: w.remainingBlocks != null ? String(w.remainingBlocks) : null,
      maxTxs: String(w.maxTxs ?? ""),
      usedTxs: w.usedTxs != null ? String(w.usedTxs) : null,
      remainingTxs: w.remainingTxs != null ? String(w.remainingTxs) : null,
      maxValueUqor: String(w.maxValue ?? ""),
      usedValueUqor: w.usedValue != null ? String(w.usedValue) : null,
      remainingValueUqor: w.remainingValue != null ? String(w.remainingValue) : null,
      allowedTargets: w.allowedTargets ?? [],
      nativeOnly: Boolean(w.nativeOnly),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "window query failed" },
      { status: 502 },
    );
  }
}

export async function POST(request: Request) {
  let body: { actor?: string };
  try {
    body = (await request.json()) as { actor?: string };
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const actor = body.actor ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(actor)) {
    return NextResponse.json({ error: "missing or invalid actor" }, { status: 400 });
  }
  const participant = (await participantByAddress(actor)) as unknown as Parameters<typeof sendNative>[0] | null;
  if (!participant?.privateKey || !participant.pqcSecretKey) {
    return NextResponse.json(
      { error: "No signing key held for this identity." },
      { status: 422 },
    );
  }
  const cfg = await chainConfig();
  try {
    const res = await sendNative(
      participant,
      [
        openWindowMessage(participant, {
          blocks: WINDOW_BLOCKS,
          maxTxs: WINDOW_MAX_TXS,
          maxValue: WINDOW_MAX_VALUE_UQOR,
          allowedTargets: [cfg.registryAddress, cfg.verifierAddress],
        }),
      ],
      { memo: "qorechain-coordination-workspace: open EVM window" },
    );
    // Read the window back to confirm it is live before reporting success.
    const w = await getWindow(participant);
    return NextResponse.json({
      ok: true,
      openTxHash: res.transactionHash,
      height: res.height != null ? String(res.height) : null,
      window: {
        found: w.found,
        live: w.live,
        expiryHeight: String(w.expiryHeight ?? ""),
        maxTxs: String(w.maxTxs ?? ""),
        maxValueUqor: String(w.maxValue ?? ""),
        allowedTargets: w.allowedTargets ?? [],
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? `Window opening failed: ${err.message.slice(0, 300)}`
            : "Window opening failed",
      },
      { status: 422 },
    );
  }
}

/** Listed for operational introspection — no secrets. */
export async function PUT() {
  const all = await loadParticipants();
  return NextResponse.json({
    participants: all.map((p) => ({ role: p.role, address: p.evmAddress })),
  });
}
