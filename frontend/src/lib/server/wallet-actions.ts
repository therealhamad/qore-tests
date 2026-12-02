/**
 * Wallet-driven agreement authorization (QoreX path).
 *
 * Unlike performAction() — which signs with server-held demo keys — this
 * module lets the PARTICIPANT'S OWN WALLET produce the ML-DSA-87 signature:
 *
 *   1. GET  sign-request   → the exact canonical message payload to sign
 *                            (QoreSign message-signing-v1 framing is applied
 *                            by the wallet: "qorechain-msg-v1|<chainId>|" +
 *                            payload — the same bytes the contract verifies).
 *   2. The wallet signs it (signArbitrary) with the participant's registered
 *      ML-DSA-87 key.
 *   3. POST wallet-action  → the backend verifies the hybrid signature against
 *                            the key registered ON CHAIN for the signer, then
 *                            returns the contract calldata. It never broadcasts.
 *   4. The wallet submits the EVM transaction itself (eth_sendTransaction),
 *      so msg.sender is the participant's own account.
 *   5. POST wallet-confirm → the backend waits for the receipt, reads back the
 *      contract state, records the transaction reference and invalidates
 *      cached read views.
 *
 * The backend never signs on behalf of the participant in this path, and a
 * connected wallet address is verified against the participant directory and
 * the on-chain key registry before anything is signed or submitted.
 */
import type { Address } from "viem";
import { encodeFunctionData, type Hash } from "viem";
import { verifyMessage, type MessageSignature } from "@qorechain/qoresign";
import { chainConfig } from "./config";
import { participantByAddress } from "./keystore";
import {
  approvalMessage,
  completionMessage,
  hasApproved,
  hasConfirmed,
  pqcKeyStatus,
  readAgreement,
  publicClient,
} from "./registry";
import { REGISTRY_ABI } from "./registry";
import { waitForReceipt, recordTx, readBack, humanizeError } from "./actions";
import { invalidate } from "./cache";

/** The native-lane chain id signatures are made for (fixed by the contract). */
export const SIGNING_CHAIN_ID = "qorechain-diana";
/** The QoreSign message framing the contract wraps every payload with. */
const FRAMING_PREFIX = `qorechain-msg-v1|${SIGNING_CHAIN_ID}|`;

export type WalletActionKind = "approve" | "confirm-completion";

export interface SignRequest {
  kind: WalletActionKind;
  /** Bytes the wallet must sign (QoreSign adds the framing domain itself). */
  payloadBase64: string;
  chainId: string;
  /** The qor1… address that must sign (the wallet's native account). */
  signer: string;
  /** The participant's EVM address — must equal the connected wallet account. */
  evmAddress: string;
  agreementKey: string;
  version: number;
  commitment: `0x${string}` | null;
  /** Human-readable summary shown in the wallet review dialog. */
  summary: string;
}

export async function buildSignRequest(
  key: bigint,
  kind: WalletActionKind,
  actor: Address,
): Promise<{ ok: true; request: SignRequest } | { ok: false; error: string }> {
  const before = await readAgreement(key).catch(() => null);
  if (!before) return { ok: false, error: "Agreement not found." };
  if (!before.participants.some((p) => p.toLowerCase() === actor.toLowerCase())) {
    return { ok: false, error: "The connected wallet is not a party to this agreement." };
  }
  const participant = await participantByAddress(actor);
  if (!participant?.qorAddress) {
    return { ok: false, error: "This address is not a configured participant of this workspace." };
  }
  const keyStatus = await pqcKeyStatus(actor);
  if (!keyStatus?.registered || !keyStatus.possessionProven) {
    return {
      ok: false,
      error:
        "This participant has no verified ML-DSA-87 key registered on-chain, so the wallet cannot produce a verifiable agreement signature.",
    };
  }

  const version = before.currentVersion;
  let framed: `0x${string}`;
  let summary: string;
  if (kind === "approve") {
    if (before.stateName !== "Draft" && before.stateName !== "PendingApprovals") {
      return { ok: false, error: `Approvals are only accepted while Draft or PendingApprovals (current: ${before.stateName}).` };
    }
    if (await hasApproved(key, actor, version)) {
      return { ok: false, error: "This participant has already approved this version." };
    }
    framed = await approvalMessage(key, version, actor);
    summary = `Approve version ${version} of agreement ${key}`;
  } else {
    if (before.stateName !== "Active") {
      return { ok: false, error: `Completion can only be confirmed while Active (current: ${before.stateName}).` };
    }
    if (await hasConfirmed(key, actor, version)) {
      return { ok: false, error: "This participant has already confirmed completion of this version." };
    }
    framed = await completionMessage(key, actor);
    summary = `Confirm completion of agreement ${key}, version ${version}`;
  }

  // The wallet applies the QoreSign framing itself; hand it the unframed
  // payload. The prefix is a fixed constant of this deployment — refuse
  // anything unexpected rather than guessing where the payload starts.
  const framedBytes = Buffer.from(framed.slice(2), "hex");
  const prefix = Buffer.from(FRAMING_PREFIX, "utf8");
  if (framedBytes.length <= prefix.length || !framedBytes.subarray(0, prefix.length).equals(prefix)) {
    return { ok: false, error: "The contract returned an unexpected message framing." };
  }
  const payload = framedBytes.subarray(prefix.length);

  return {
    ok: true,
    request: {
      kind,
      payloadBase64: payload.toString("base64"),
      chainId: SIGNING_CHAIN_ID,
      signer: participant.qorAddress,
      evmAddress: actor,
      agreementKey: key.toString(),
      version,
      commitment: null,
      summary,
    },
  };
}

export interface WalletActionBody {
  kind: WalletActionKind;
  actor: string;
  signature: MessageSignature;
}

/**
 * Verify a wallet-produced hybrid signature and return the calldata the
 * WALLET should submit. Nothing is broadcast here.
 */
export async function verifyWalletAction(
  key: bigint,
  body: WalletActionBody,
): Promise<
  | { ok: true; transaction: { to: string; data: string }; summary: string }
  | { ok: false; error: string }
> {
  const actor = body.actor as Address;
  const before = await readAgreement(key).catch(() => null);
  if (!before) return { ok: false, error: "Agreement not found." };
  if (!before.participants.some((p) => p.toLowerCase() === actor.toLowerCase())) {
    return { ok: false, error: "The connected wallet is not a party to this agreement." };
  }
  const participant = await participantByAddress(actor);
  if (!participant?.qorAddress) {
    return { ok: false, error: "This address is not a configured participant of this workspace." };
  }
  if (body.kind !== "approve" && body.kind !== "confirm-completion") {
    return { ok: false, error: "Unsupported wallet action." };
  }
  const sig = body.signature;
  if (!sig || sig.signatureType !== "ml-dsa-87-hybrid" || !sig.pq?.signature) {
    return { ok: false, error: "Missing or malformed ML-DSA-87 signature." };
  }

  // Rebuild the exact payload from the CONTRACT (never from client input) and
  // verify the signature against the key registered ON CHAIN for the signer.
  const version = before.currentVersion;
  const framed =
    body.kind === "approve"
      ? await approvalMessage(key, version, actor)
      : await completionMessage(key, actor);
  const framedBytes = Buffer.from(framed.slice(2), "hex");
  const prefix = Buffer.from(FRAMING_PREFIX, "utf8");
  if (framedBytes.length <= prefix.length || !framedBytes.subarray(0, prefix.length).equals(prefix)) {
    return { ok: false, error: "The contract returned an unexpected message framing." };
  }
  const payload = new Uint8Array(framedBytes.subarray(prefix.length));

  const keyStatus = await pqcKeyStatus(actor);
  if (!keyStatus?.registered || !keyStatus.possessionProven) {
    return { ok: false, error: "No verified ML-DSA-87 key is registered on-chain for this participant." };
  }
  // The registered public key, read fresh from the verifier (not from the client).
  const pub = await registeredPublicKey(actor);
  if (!pub) return { ok: false, error: "The registered ML-DSA-87 public key could not be read." };

  try {
    verifyMessage({
      chainId: SIGNING_CHAIN_ID,
      signer: participant.qorAddress,
      data: payload,
      signature: sig,
      pqPublicKey: new Uint8Array(Buffer.from(pub.slice(2), "hex")),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: `Signature verification failed: the wallet signature does not match the participant's registered key for this action. ${message.slice(0, 160)}`,
    };
  }

  // Signature is genuine and current — build the calldata the wallet submits.
  const pqSigBytes = Buffer.from(sig.pq.signature, "base64");
  const data =
    body.kind === "approve"
      ? encodeFunctionData({
          abi: REGISTRY_ABI,
          functionName: "approve",
          args: [key, version, `0x${pqSigBytes.toString("hex")}`],
        })
      : encodeFunctionData({
          abi: REGISTRY_ABI,
          functionName: "confirmCompletion",
          args: [key, `0x${pqSigBytes.toString("hex")}`],
        });

  return {
    ok: true,
    transaction: { to: (await chainConfig()).registryAddress, data },
    summary:
      body.kind === "approve"
        ? `Approve version ${version} of agreement ${key}`
        : `Confirm completion of agreement ${key}, version ${version}`,
  };
}

export interface WalletConfirmBody {
  kind: WalletActionKind;
  actor: string;
  txHash: string;
}

/** Confirm a wallet-broadcast transaction: receipt, read-back, record. */
export async function confirmWalletAction(
  key: bigint,
  body: WalletConfirmBody,
): Promise<{ ok: boolean; txHash?: string; error?: string; stateAfter?: unknown }> {
  const actor = body.actor as Address;
  const hash = body.txHash as Hash;
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) {
    return { ok: false, error: "Invalid transaction hash." };
  }
  try {
    const receipt = await waitForReceipt(hash);
    if (receipt.status !== "success") {
      return { ok: false, txHash: hash, error: "Transaction reverted on-chain." };
    }
    const label =
      body.kind === "approve" ? `Version approved (wallet)` : `Completion confirmed (wallet)`;
    await recordTx(key.toString(), hash, label, body.kind, actor, receipt.blockNumber);
    invalidate("summaries");
    invalidate("participants");
    return { ok: true, txHash: hash, stateAfter: await readBack(key, actor) };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, txHash: hash, error: humanizeError(message) };
  }
}

/** The full ML-DSA-87 public key registered on-chain for an address. */
async function registeredPublicKey(address: Address): Promise<`0x${string}` | null> {
  const cfg = await chainConfig();
  const abi = [
    {
      type: "function" as const,
      name: "keyStatus",
      stateMutability: "view" as const,
      inputs: [{ type: "address" }],
      outputs: [
        { type: "bool", name: "registered" },
        { type: "uint8", name: "algo" },
        { type: "bytes", name: "pub" },
        { type: "bool", name: "proven" },
      ],
    },
  ];
  try {
    const r = await publicClient().readContract({
      address: cfg.verifierAddress,
      abi,
      functionName: "keyStatus",
      args: [address],
    });
    const pub = r[2] as `0x${string}`;
    return pub && pub !== "0x" ? pub : null;
  } catch {
    return null;
  }
}
