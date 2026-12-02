/**
 * Transaction actions: build → sign (ML-DSA-87) → send → confirm → read back.
 *
 * Message bytes are ALWAYS read from the contract itself (approvalMessage /
 * completionMessage / resolutionMessage), so the signed payload can never
 * diverge from what the contract will verify. Signatures are made with the
 * participant's own ML-DSA-87 key via @qorechain/pqc (deterministic FIPS-204,
 * empty context — identical to the POC's signing path).
 *
 * POC limitation (labeled in the UI): the EVM lane is gated by per-account
 * authorization windows opened with hybrid-signed native messages. If a
 * participant's window is exhausted, the chain rejects the transaction and the
 * error is surfaced verbatim.
 */
import {
  createPublicClient,
  createWalletClient,
  http,
  encodeFunctionData,
  type Address,
  type Hash,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mldsa87 } from "@qorechain/pqc";
import { chainConfig } from "./config";
import { participantByAddress } from "./keystore";
import {
  REGISTRY_ABI,
  approvalMessage,
  completionMessage,
  resolutionMessage,
  readAgreement,
  versionCommitment,
  completionConfirmations,
  hasApproved,
  hasConfirmed,
} from "./registry";
import { agreementCommitmentHex, type AgreementTerms } from "./terms";
import type { ActionResult, AgreementStateName } from "../types";

export type ActionKind =
  | "approve"
  | "open-dispute"
  | "resolve-dispute"
  | "amend"
  | "confirm-completion";

function toHex(b: Uint8Array): `0x${string}` {
  return `0x${Buffer.from(b).toString("hex")}`;
}

async function sendEvmTx(
  fromAddress: string,
  to: Address,
  data: `0x${string}`,
): Promise<Hash> {
  const cfg = await chainConfig();
  const participant = await participantByAddress(fromAddress);
  if (!participant?.privateKey) {
    throw new Error("no signing key available for this participant");
  }
  const pc = createPublicClient({ transport: http(cfg.evmRpcUrl) });
  const account = privateKeyToAccount(participant.privateKey as `0x${string}`);
  const wallet = createWalletClient({
    account,
    transport: http(cfg.evmRpcUrl),
  });
  const fees = await pc.estimateFeesPerGas();
  const hash = await wallet.sendTransaction({
    to,
    data,
    gas: 1_000_000n,
    chain: undefined,
    maxFeePerGas: fees.maxFeePerGas ?? (await pc.getGasPrice()) * 2n,
    maxPriorityFeePerGas: fees.maxPriorityFeePerGas ?? 0n,
  });
  return hash;
}

async function waitForReceipt(hash: Hash): Promise<{ status: string; gasUsed: bigint }> {
  const cfg = await chainConfig();
  const pc = createPublicClient({ transport: http(cfg.evmRpcUrl) });
  const receipt = await pc.waitForTransactionReceipt({ hash });
  return { status: receipt.status, gasUsed: receipt.gasUsed };
}

async function readBack(key: bigint): Promise<NonNullable<ActionResult["stateAfter"]>> {
  const a = await readAgreement(key);
  const confirmations = await completionConfirmations(key, a.currentVersion);
  return {
    state: a.stateName as AgreementStateName,
    version: a.currentVersion,
    approvalCount: a.approvalCount,
    completionConfirmations: confirmations,
  };
}

/** Sign the given message bytes with the participant's ML-DSA-87 key. */
async function mldsaSign(
  fromAddress: string,
  message: `0x${string}`,
): Promise<`0x${string}`> {
  const participant = await participantByAddress(fromAddress);
  if (!participant?.pqcSecretKey) {
    throw new Error("no ML-DSA key available for this participant");
  }
  const sk = hexToBytes(participant.pqcSecretKey);
  const msg = hexToBytes(message);
  const sig = mldsa87.sign(sk, msg); // deterministic, empty context
  return toHex(sig);
}

function hexToBytes(hex: string): Uint8Array {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export interface ActionRequest {
  kind: ActionKind;
  /** Connected participant performing the action. */
  actor: string;
  agreementKey: string;
  /** open-dispute */
  reason?: string;
  /** resolve-dispute */
  resumeActive?: boolean;
  /** amend */
  newQuantity?: number;
  newUnitPriceMicros?: string;
}

export async function performAction(req: ActionRequest): Promise<ActionResult> {
  const cfg = await chainConfig();
  const key = BigInt(req.agreementKey);
  const actor = req.actor as Address;
  const pc = createPublicClient({ transport: http(cfg.evmRpcUrl) });

  // Precondition read: the agreement must exist and the actor must be a participant.
  const before = await readAgreement(key);
  if (!before.participants.some((p) => p.toLowerCase() === actor.toLowerCase())) {
    return { ok: false, error: "Connected participant is not a party to this agreement." };
  }

  const wallet = await participantByAddress(actor);
  if (!wallet?.privateKey || !wallet.pqcSecretKey) {
    return { ok: false, error: "No demo signing key held for this identity." };
  }

  try {
    switch (req.kind) {
      case "approve": {
        const version = before.currentVersion;
        if (await hasApproved(key, actor, version)) {
          return { ok: false, error: "This participant has already approved this version." };
        }
        const message = await approvalMessage(key, version, actor);
        const signature = await mldsaSign(actor, message);
        const data = encodeFunctionData({
          abi: REGISTRY_ABI,
          functionName: "approve",
          args: [key, version, signature],
        });
        const hash = await sendEvmTx(actor, cfg.registryAddress, data);
        const receipt = await waitForReceipt(hash);
        if (receipt.status !== "success") {
          return { ok: false, txHash: hash, error: "Transaction reverted on-chain." };
        }
        return { ok: true, txHash: hash, stateAfter: await readBack(key) };
      }
      case "open-dispute": {
        const reason = (req.reason ?? "").trim();
        if (!reason) return { ok: false, error: "A reason tag is required." };
        if (before.stateName !== "Active" && before.stateName !== "PendingApprovals" && before.stateName !== "Draft") {
          return { ok: false, error: "A dispute can only be opened from Draft, PendingApprovals or Active." };
        }
        const data = encodeFunctionData({
          abi: REGISTRY_ABI,
          functionName: "openDispute",
          args: [key, reason],
        });
        const hash = await sendEvmTx(actor, cfg.registryAddress, data);
        const receipt = await waitForReceipt(hash);
        if (receipt.status !== "success") {
          return { ok: false, txHash: hash, error: "Transaction reverted on-chain." };
        }
        return { ok: true, txHash: hash, stateAfter: await readBack(key) };
      }
      case "resolve-dispute": {
        if (before.stateName !== "Disputed") {
          return { ok: false, error: "The agreement is not in a disputed state." };
        }
        // Unanimous, nonce-bound: every participant signs the CURRENT dispute
        // instance. In this POC the demo keystore holds all three testnet
        // keys, so the server assembles the signature set.
        const signatures: [`0x${string}`, `0x${string}`, `0x${string}`] = ["0x", "0x", "0x"];
        for (const [i, p] of before.participants.entries()) {
          const message = await resolutionMessage(key, p, req.resumeActive ?? false);
          signatures[i] = await mldsaSign(p, message);
        }
        const data = encodeFunctionData({
          abi: REGISTRY_ABI,
          functionName: "resolveDispute",
          args: [key, req.resumeActive ?? false, signatures],
        });
        const hash = await sendEvmTx(actor, cfg.registryAddress, data);
        const receipt = await waitForReceipt(hash);
        if (receipt.status !== "success") {
          return { ok: false, txHash: hash, error: "Transaction reverted on-chain." };
        }
        return { ok: true, txHash: hash, stateAfter: await readBack(key) };
      }
      case "amend": {
        if (before.stateName !== "Active" && before.stateName !== "Disputed") {
          return { ok: false, error: "Amendment is only possible from Active or Disputed." };
        }
        const quantity = req.newQuantity;
        if (!quantity || quantity <= 0) {
          return { ok: false, error: "A positive quantity is required." };
        }
        const newVersion = before.currentVersion + 1;
        const terms: AgreementTerms = {
          agreementId: before.agreementId,
          version: newVersion,
          buyer: before.participants[0],
          supplier: before.participants[1],
          logistics: before.participants[2],
          product: "Component A",
          quantity,
          unitPrice: req.newUnitPriceMicros ?? "50000000",
          currency: "USDC",
          deliveryDeadline: "2026-12-15",
          conditions: "Buyer must confirm receipt.",
        };
        const commitment = agreementCommitmentHex(terms);
        const data = encodeFunctionData({
          abi: REGISTRY_ABI,
          functionName: "amendAgreement",
          args: [key, commitment],
        });
        const hash = await sendEvmTx(actor, cfg.registryAddress, data);
        const receipt = await waitForReceipt(hash);
        if (receipt.status !== "success") {
          return { ok: false, txHash: hash, error: "Transaction reverted on-chain." };
        }
        return { ok: true, txHash: hash, stateAfter: await readBack(key) };
      }
      case "confirm-completion": {
        if (before.stateName !== "Active") {
          return { ok: false, error: "Completion can only be confirmed while Active." };
        }
        if (await hasConfirmed(key, actor, before.currentVersion)) {
          return { ok: false, error: "This participant has already confirmed completion." };
        }
        const message = await completionMessage(key, actor);
        const signature = await mldsaSign(actor, message);
        const data = encodeFunctionData({
          abi: REGISTRY_ABI,
          functionName: "confirmCompletion",
          args: [key, signature],
        });
        const hash = await sendEvmTx(actor, cfg.registryAddress, data);
        const receipt = await waitForReceipt(hash);
        if (receipt.status !== "success") {
          return { ok: false, txHash: hash, error: "Transaction reverted on-chain." };
        }
        return { ok: true, txHash: hash, stateAfter: await readBack(key) };
      }
      default:
        return { ok: false, error: "Unknown action." };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: humanizeError(message) };
  }
}

/** Map raw RPC/contract errors to operator-readable messages. */
function humanizeError(raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes("authorisation window") || m.includes("authorization window")) {
    return "The chain rejected this transaction: the participant's EVM authorization window is exhausted or expired. Open a new window for the participant (scripts/open-authorization-windows.ts) and retry.";
  }
  if (m.includes("does not list")) {
    return "The chain rejected this transaction: the authorization window does not allow this contract as a target.";
  }
  if (m.includes("wrongstate") || m.includes("wrong state")) {
    return "The contract rejected this action for the agreement's current state.";
  }
  if (m.includes("alreadyapproved")) return "Already approved for this version.";
  if (m.includes("alreadyconfirmed")) return "Already confirmed for this version.";
  if (m.includes("signatureinvalid")) return "Signature verification failed on-chain.";
  if (m.includes("insufficient funds")) return "Insufficient testnet balance for gas.";
  return raw.length > 300 ? raw.slice(0, 300) + "…" : raw;
}
