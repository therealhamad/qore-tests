"use client";

/**
 * The wallet signing flow for agreement actions (QoreX path).
 *
 *   sign-request → QoreX signArbitrary → wallet-action (server verifies the
 *   signature against the on-chain registered key and returns calldata) →
 *   QoreX eth_sendTransaction (the wallet signs and broadcasts the EVM
 *   transaction itself) → wallet-confirm (receipt + contract read-back).
 *
 * The server never signs or broadcasts in this path; it only verifies and
 * confirms.
 */
import type { MessageSignature } from "@qorechain/qoresign";

export interface SignRequestResponse {
  kind: "approve" | "confirm-completion";
  payloadBase64: string;
  chainId: string;
  signer: string;
  evmAddress: string;
  agreementKey: string;
  version: number;
  summary: string;
}

export interface WalletFlowStep {
  phase:
    | "requesting-message"
    | "awaiting-signature"
    | "verifying"
    | "awaiting-transaction"
    | "confirming";
}

export type WalletFlowResult =
  | { ok: true; txHash: string; readBack: Record<string, unknown> | null }
  | { ok: false; error: string; txHash?: string };

interface QorexNativeSigner {
  signArbitrary(
    chainId: string,
    signer: string,
    data: Uint8Array,
  ): Promise<MessageSignature>;
}

interface QorexEvmRequester {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * Run the complete wallet approval flow. `onPhase` reports progress for UI
 * display; every failure is returned, never thrown past the caller.
 */
export async function runWalletAction(args: {
  agreementKey: string;
  kind: "approve" | "confirm-completion";
  evmAddress: string;
  /** The wallet's own native address (getKey) — the ML-DSA signer. */
  qorAddress: string;
  native: QorexNativeSigner;
  evm: QorexEvmRequester;
  registryAddress: string;
  onPhase?: (phase: WalletFlowStep["phase"]) => void;
}): Promise<WalletFlowResult> {
  const { agreementKey, kind, evmAddress, native, evm, registryAddress, onPhase } = args;
  try {
    // 1. Ask the backend for the exact canonical payload.
    onPhase?.("requesting-message");
    const res = await fetch(
      `/api/agreements/${agreementKey}/sign-request?kind=${kind}&address=${evmAddress}`,
    );
    const body = (await res.json()) as SignRequestResponse & { error?: string };
    if (!res.ok || body.error) {
      return { ok: false, error: body.error ?? "The signing request was refused." };
    }

    // 2. The wallet signs the exact payload with the participant's registered key.
    onPhase?.("awaiting-signature");
    const payload = base64ToBytes(body.payloadBase64);
    // The wallet signs with ITS OWN active account — the address the wallet
    // itself reported via getKey. The backend verifies the signature against
    // the participant's registered key, so a mismatched wallet account is
    // rejected there, never assumed here.
    const signature = (await native.signArbitrary(
      body.chainId,
      args.qorAddress,
      payload,
    )) as MessageSignature;

    // 3. The backend verifies the signature against the ON-CHAIN registered key
    //    and returns the calldata. It does not broadcast.
    onPhase?.("verifying");
    const verifyRes = await fetch(`/api/agreements/${agreementKey}/wallet-action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, actor: evmAddress, signature }),
    });
    const verified = (await verifyRes.json()) as {
      ok?: boolean;
      error?: string;
      transaction?: { to: string; data: string };
    };
    if (!verifyRes.ok || !verified.ok || !verified.transaction) {
      return { ok: false, error: verified.error ?? "Signature verification failed." };
    }

    // 4. The wallet signs and broadcasts the EVM transaction itself.
    onPhase?.("awaiting-transaction");
    const txHash = (await evm.request({
      method: "eth_sendTransaction",
      params: [
        {
          from: evmAddress,
          to: verified.transaction.to ?? registryAddress,
          data: verified.transaction.data,
        },
      ],
    })) as string;
    if (typeof txHash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
      return { ok: false, error: "QoreX did not return a transaction hash." };
    }

    // 5. Receipt + contract read-back on the server.
    onPhase?.("confirming");
    const confirmRes = await fetch(`/api/agreements/${agreementKey}/wallet-confirm`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, actor: evmAddress, txHash }),
    });
    const confirmed = (await confirmRes.json()) as {
      ok?: boolean;
      error?: string;
      stateAfter?: Record<string, unknown>;
    };
    if (!confirmRes.ok || !confirmed.ok) {
      return { ok: false, error: confirmed.error ?? "The transaction did not confirm.", txHash };
    }
    return { ok: true, txHash, readBack: confirmed.stateAfter ?? null };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/reject|denied|refus|4001/i.test(message)) {
      return { ok: false, error: "The request was rejected in QoreX." };
    }
    return { ok: false, error: message.slice(0, 240) };
  }
}
