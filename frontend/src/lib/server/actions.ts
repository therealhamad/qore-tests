/**
 * Server-side action execution against the deployed CoordinationRegistry.
 *
 * Message bytes are ALWAYS read from the contract itself (approvalMessage /
 * completionMessage / resolutionMessage), so the signed payload can never
 * diverge from what the contract will verify. Signatures are made with the
 * participant's own ML-DSA-87 key via @qorechain/pqc (deterministic FIPS-204,
 * empty context — identical to the POC's signing path).
 *
 * Every write follows the same discipline:
 *   1. precondition reads (existence, membership, state, duplicates)
 *   2. exact message bytes from the contract
 *   3. ML-DSA-87 signature with the participant's own key
 *   4. broadcast + receipt verification
 *   5. state read-back (aggregate AND per-actor)
 *   6. application-side recording of the transaction reference
 *
 * POC limitation (labeled in the UI): the EVM lane is gated by per-account
 * authorization windows opened with hybrid-signed native messages. If a
 * participant's window is exhausted, the chain rejects the transaction and the
 * error is surfaced verbatim.
 */
import {
  createPublicClient,
  http,
  encodeFunctionData,
  decodeEventLog,
  parseAbi,
  type Address,
  type Hash,
} from "viem";
import { mldsa87 } from "@qorechain/pqc";
import { chainConfig } from "./config";
import { participantByAddress } from "./keystore";
import {
  publicClient,
  REGISTRY_ABI,
  REGISTRY_EVENTS_ABI,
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
import { invalidate } from "./cache";
import {
  upsertTerms,
  upsertDispute,
  appendTxRef,
  type StoredTerms,
} from "./store";
import { findTermsByCommitment, canonicalTermsOf, registerTermsIndex } from "./terms-records";
import type { ActionResult, AgreementStateName } from "../types";

export type ActionKind =
  | "create"
  | "approve"
  | "open-dispute"
  | "resolve-dispute"
  | "amend"
  | "confirm-completion";

function toHex(b: Uint8Array): `0x${string}` {
  return `0x${Buffer.from(b).toString("hex")}`;
}

function hexToBytes(hex: string): Uint8Array {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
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
  const sig = mldsa87.sign(hexToBytes(participant.pqcSecretKey), hexToBytes(message));
  return toHex(sig);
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
  const { createWalletClient } = await import("viem");
  const { privateKeyToAccount } = await import("viem/accounts");
  const pc = createPublicClient({ transport: http(cfg.evmRpcUrl) });
  const account = privateKeyToAccount(participant.privateKey as `0x${string}`);
  const wallet = createWalletClient({
    account,
    transport: http(cfg.evmRpcUrl),
  });
  const fees = await pc.estimateFeesPerGas();
  return wallet.sendTransaction({
    to,
    data,
    gas: 1_000_000n,
    chain: undefined,
    maxFeePerGas: fees.maxFeePerGas ?? (await pc.getGasPrice()) * 2n,
    maxPriorityFeePerGas: fees.maxPriorityFeePerGas ?? 0n,
  });
}

interface ReceiptInfo {
  status: string;
  gasUsed: bigint;
  blockNumber: bigint;
  logs: { topics: string[]; data: string }[];
}

export async function waitForReceipt(hash: Hash): Promise<ReceiptInfo> {
  const cfg = await chainConfig();
  const pc = createPublicClient({ transport: http(cfg.evmRpcUrl) });
  // Bounded wait: if a receipt never arrives (node outage, dropped tx), the
  // caller gets a truthful error instead of a request that hangs forever.
  const receipt = await pc.waitForTransactionReceipt({ hash, timeout: 120_000, pollingInterval: 1_000 });
  return {
    status: receipt.status,
    gasUsed: receipt.gasUsed,
    blockNumber: receipt.blockNumber,
    logs: receipt.logs.map((l) => ({ topics: l.topics as string[], data: l.data })),
  };
}

interface StateAfter {
  state: AgreementStateName;
  version: number;
  approvalCount: number;
  completionConfirmations: number;
  actorApproved: boolean;
  actorConfirmed: boolean;
}

export async function readBack(
  key: bigint,
  actor: Address,
): Promise<StateAfter> {
  const a = await readAgreement(key);
  const [confirmations, approved, confirmed] = await Promise.all([
    completionConfirmations(key, a.currentVersion),
    hasApproved(key, actor, a.currentVersion),
    hasConfirmed(key, actor, a.currentVersion),
  ]);
  return {
    state: a.stateName as AgreementStateName,
    version: a.currentVersion,
    approvalCount: a.approvalCount,
    completionConfirmations: confirmations,
    actorApproved: approved,
    actorConfirmed: confirmed,
  };
}

export async function recordTx(
  agreementKey: string,
  txHash: string,
  label: string,
  kind: string,
  actor: string | null,
  blockNumber: bigint | null,
): Promise<void> {
  await appendTxRef(agreementKey, {
    txHash,
    label,
    kind,
    actor,
    blockNumber: blockNumber != null ? blockNumber.toString() : null,
    recordedAt: new Date().toISOString(),
  });
}

/** Decode the AgreementCreated event to learn the new agreement's key. */
function agreementKeyFromReceipt(logs: ReceiptInfo["logs"]): bigint | null {
  for (const log of logs) {
    try {
      const decoded = decodeEventLog({
        abi: REGISTRY_EVENTS_ABI,
        data: log.data as `0x${string}`,
        topics: log.topics as [`0x${string}`, ...`0x${string}`[]],
      });
      if (decoded.eventName === "AgreementCreated") {
        return decoded.args.agreementKey as bigint;
      }
    } catch {
      // not a registry event
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export interface CreateAgreementInput {
  actor: string;
  title: string;
  reference: string;
  category: string;
  description: string;
  /** Exactly three distinct participants; actor must be one of them. */
  participants: { address: string; role: string; displayName?: string }[];
  terms: {
    product: string;
    quantity: number;
    unitPrice: string; // human decimal, e.g. "50" or "50.00"
    currency: string;
    deliveryDeadline: string;
    conditions: string;
  };
}

export interface ValidationResult {
  ok: boolean;
  error?: string;
  canonicalTerms?: AgreementTerms;
  roleLabels?: [string, string, string];
}

/**
 * Validate a creation request against the ACTUAL contract constraints:
 * exactly three distinct non-zero participants, creator among them, positive
 * integer quantity, positive price. Role labels are application-side; the
 * commitment's canonical slots stay fixed (buyer/supplier/logistics are the
 * serialization's slot names, not enforced roles).
 */
export function validateCreateInput(input: CreateAgreementInput): ValidationResult {
  const title = (input.title ?? "").trim();
  const reference = (input.reference ?? "").trim();
  if (title.length < 3 || title.length > 120) {
    return { ok: false, error: "Title must be 3–120 characters." };
  }
  if (reference.length < 3 || reference.length > 64) {
    return { ok: false, error: "Reference must be 3–64 characters." };
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(reference)) {
    return { ok: false, error: "Reference may contain letters, digits, dots, dashes and underscores." };
  }
  const participants = input.participants ?? [];
  if (participants.length !== 3) {
    return {
      ok: false,
      error:
        "The deployed contract requires exactly three participants (address[3]). Configure three parties with role labels.",
    };
  }
  const seen = new Set<string>();
  for (const p of participants) {
    if (!p.address || !EVM_ADDRESS.test(p.address)) {
      return { ok: false, error: `Invalid participant address: ${p.address || "(empty)"}` };
    }
    if (/^0x0{40}$/i.test(p.address)) {
      return { ok: false, error: "The zero address cannot be a participant (contract rule)." };
    }
    const lower = p.address.toLowerCase();
    if (seen.has(lower)) {
      return { ok: false, error: "Participants must be three DISTINCT addresses (contract rule)." };
    }
    seen.add(lower);
    const role = (p.role ?? "").trim();
    if (role.length < 2 || role.length > 40) {
      return { ok: false, error: "Each participant needs a role label (2–40 characters)." };
    }
  }
  if (!seen.has(input.actor.toLowerCase())) {
    return { ok: false, error: "The creating participant must be one of the agreement's parties (contract rule)." };
  }
  const terms = input.terms ?? ({} as CreateAgreementInput["terms"]);
  const product = (terms.product ?? "").trim();
  if (product.length < 1 || product.length > 120) {
    return { ok: false, error: "Item or service description is required (1–120 characters)." };
  }
  const quantity = Number(terms.quantity);
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 4_294_967_295) {
    return { ok: false, error: "Quantity must be a positive whole number." };
  }
  const unitPrice = (terms.unitPrice ?? "").toString().trim();
  if (!/^\d+(\.\d{1,6})?$/.test(unitPrice) || parseFloat(unitPrice) <= 0) {
    return { ok: false, error: "Unit price must be a positive number with up to 6 decimals." };
  }
  const currency = (terms.currency ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3,6}$/.test(currency)) {
    return { ok: false, error: "Currency must be a 3–6 letter code (e.g. USDC)." };
  }
  const deadline = (terms.deliveryDeadline ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || Number.isNaN(Date.parse(deadline))) {
    return { ok: false, error: "Delivery deadline must be an ISO date (YYYY-MM-DD)." };
  }
  const conditions = (terms.conditions ?? "").trim();
  if (conditions.length > 200) {
    return { ok: false, error: "Conditions must be at most 200 characters." };
  }

  const micros = BigInt(Math.round(parseFloat(unitPrice) * 1_000_000));
  const canonicalTerms: AgreementTerms = {
    agreementId: reference,
    version: 1,
    buyer: participants[0].address,
    supplier: participants[1].address,
    logistics: participants[2].address,
    product,
    quantity,
    unitPrice: micros.toString(),
    currency,
    deliveryDeadline: deadline,
    conditions,
  };
  return {
    ok: true,
    canonicalTerms,
    roleLabels: participants.map((p) => p.role.trim()) as [string, string, string],
  };
}

// ---------------------------------------------------------------------------
// Action execution
// ---------------------------------------------------------------------------

export interface ActionRequest {
  kind: ActionKind;
  /** Connected participant performing the action. Resolved against the keystore. */
  actor: string;
  agreementKey?: string;
  /** create */
  create?: CreateAgreementInput;
  /** open-dispute */
  reason?: string;
  category?: string;
  evidenceNote?: string;
  /** resolve-dispute */
  resumeActive?: boolean;
  /** amend */
  newQuantity?: number;
  newUnitPriceMicros?: string;
}

export async function performAction(req: ActionRequest): Promise<ActionResult> {
  const cfg = await chainConfig();

  if (req.kind === "create") {
    return createAgreement(req.create!);
  }

  const key = BigInt(req.agreementKey!);
  const actor = req.actor as Address;

  // Identity resolution: the actor must be a configured demo identity whose
  // key the server holds. Client-supplied addresses are never trusted for
  // authorization — membership is checked against the contract below.
  const wallet = await participantByAddress(actor);
  if (!wallet?.privateKey || !wallet.pqcSecretKey) {
    return { ok: false, error: "No signing key held for this identity. Connect a configured demo participant." };
  }

  // Precondition read: the agreement must exist and the actor must be a participant.
  const before = await readAgreement(key).catch(() => null);
  if (!before) return { ok: false, error: "Agreement not found." };
  if (!before.participants.some((p) => p.toLowerCase() === actor.toLowerCase())) {
    return { ok: false, error: "Connected participant is not a party to this agreement." };
  }

  try {
    switch (req.kind) {
      case "approve": {
        const version = before.currentVersion;
        if (before.stateName !== "Draft" && before.stateName !== "PendingApprovals") {
          return { ok: false, error: `Approvals are only accepted while Draft or PendingApprovals (current: ${before.stateName}).` };
        }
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
        await recordTx(key.toString(), hash, `Version ${version} approved`, "approve", actor, receipt.blockNumber);
        invalidate("summaries");
        invalidate("participants");
        return { ok: true, txHash: hash, stateAfter: await readBack(key, actor) };
      }
      case "open-dispute": {
        const reason = (req.reason ?? "").trim();
        if (!reason) return { ok: false, error: "A reason tag is required." };
        if (reason.length > 64 || !/^[\x20-\x7E]+$/.test(reason)) {
          return { ok: false, error: "Reason must be 1–64 printable ASCII characters (it is stored publicly on-chain)." };
        }
        if (before.stateName !== "Active" && before.stateName !== "PendingApprovals" && before.stateName !== "Draft") {
          return { ok: false, error: `A dispute can only be opened from Draft, PendingApprovals or Active (current: ${before.stateName}).` };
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
        const nonceAfter = await readBack(key, actor);
        await upsertDispute({
          agreementKey: key.toString(),
          disputeNonce: nonceAfter.version === before.currentVersion ? await currentDisputeNonce(key) : 0,
          category: (req.category ?? "other").trim(),
          reason,
          evidenceNote: (req.evidenceNote ?? "").trim() || null,
          initiator: actor,
          openedTxHash: hash,
          openedAt: new Date().toISOString(),
        });
        await recordTx(key.toString(), hash, "Dispute opened", "open-dispute", actor, receipt.blockNumber);
        invalidate("summaries");
        invalidate("participants");
        return { ok: true, txHash: hash, stateAfter: nonceAfter };
      }
      case "resolve-dispute": {
        if (before.stateName !== "Disputed") {
          return { ok: false, error: "The agreement is not in a disputed state." };
        }
        // The contract does not expose resolvedDisputeNonce as a view, so the
        // only pre-flight signal is the DisputeResolved event for the current
        // nonce. Checking it here avoids burning gas on a tx the chain will
        // revert (DisputeAlreadyResolved); the contract still enforces this
        // authoritatively.
        if (await disputeAlreadyResolved(key)) {
          return { ok: false, error: "This dispute instance has already been resolved (on-chain event)." };
        }
        // Unanimous, nonce-bound: every participant signs the CURRENT dispute
        // instance. In this POC the demo keystore holds all three testnet
        // keys, so the server assembles the signature set — in production each
        // participant would sign through their own QoreSign client.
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
        await recordTx(
          key.toString(),
          hash,
          req.resumeActive ? "Dispute resolved — resumed" : "Dispute resolved — renegotiation authorised",
          "resolve-dispute",
          actor,
          receipt.blockNumber,
        );
        invalidate("summaries");
        invalidate("participants");
        return { ok: true, txHash: hash, stateAfter: await readBack(key, actor) };
      }
      case "amend": {
        if (before.stateName !== "Active" && before.stateName !== "Disputed") {
          return { ok: false, error: `Amendment is only possible from Active or Disputed (current: ${before.stateName}).` };
        }
        const quantity = req.newQuantity;
        if (!quantity || !Number.isInteger(quantity) || quantity <= 0) {
          return { ok: false, error: "A positive whole-number quantity is required." };
        }
        const unitPriceMicros = req.newUnitPriceMicros;
        if (!unitPriceMicros || !/^\d+$/.test(unitPriceMicros) || BigInt(unitPriceMicros) <= 0n) {
          return { ok: false, error: "A positive unit price is required." };
        }
        // Base the new terms on the CURRENT verified terms record — never on
        // hardcoded values. If the current commitment has no verified record,
        // refuse rather than invent terms.
        const currentCommitment = await versionCommitment(key, before.currentVersion);
        const lookup = await findTermsByCommitment(currentCommitment);
        if (!lookup) {
          return {
            ok: false,
            error:
              "The current version has no verified terms record in this application, so an amendment cannot be derived safely. Import the terms record first.",
          };
        }
        const base = canonicalTermsOf(lookup.record);
        const newVersion = before.currentVersion + 1;
        const terms: AgreementTerms = {
          ...base,
          version: newVersion,
          quantity,
          unitPrice: unitPriceMicros,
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
        // Persist the new terms record, then verify it against the chain.
        const stored: StoredTerms = {
          ...lookup.record,
          version: newVersion,
          quantity,
          unitPrice: unitPriceMicros,
          meta: { ...lookup.record.meta, createdAt: new Date().toISOString() },
        };
        await upsertTerms(key.toString(), stored);
        const onChainCommitment = await versionCommitment(key, newVersion);
        if (onChainCommitment.toLowerCase() !== commitment.toLowerCase()) {
          return {
            ok: false,
            txHash: hash,
            error: `Amendment recorded but the stored commitment does not match the derived terms (${commitment}).`,
          };
        }
        await registerTermsIndex(key.toString());
        await recordTx(key.toString(), hash, `Amended to version ${newVersion}`, "amend", actor, receipt.blockNumber);
        invalidate("summaries");
        invalidate("participants");
        return { ok: true, txHash: hash, stateAfter: await readBack(key, actor) };
      }
      case "confirm-completion": {
        if (before.stateName !== "Active") {
          return { ok: false, error: `Completion can only be confirmed while Active (current: ${before.stateName}).` };
        }
        if (await hasConfirmed(key, actor, before.currentVersion)) {
          return { ok: false, error: "This participant has already confirmed completion of this version." };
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
        await recordTx(key.toString(), hash, "Completion confirmed", "confirm-completion", actor, receipt.blockNumber);
        invalidate("summaries");
        invalidate("participants");
        return { ok: true, txHash: hash, stateAfter: await readBack(key, actor) };
      }
      default:
        return { ok: false, error: "Unknown action." };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: humanizeError(message) };
  }
}

async function currentDisputeNonce(key: bigint): Promise<number> {
  const { disputeNonce } = await import("./registry");
  return disputeNonce(key);
}

const DISPUTE_RESOLVED_EVENT = parseAbi([
  "event DisputeResolved(uint256 indexed agreementKey, uint32 indexed disputeNonce, bool resumedActive)",
])[0];

/**
 * True when a DisputeResolved event exists for the agreement's CURRENT dispute
 * nonce — i.e. this instance has already been resolved. Uses node logs for
 * recent agreements (they are retained); older agreements fall back to the
 * application-recorded transaction references.
 */
export async function disputeAlreadyResolved(
  key: bigint,
  opts: { maxChunks?: number } = {},
): Promise<boolean> {
  const cfg = await chainConfig();
  const nonce = await currentDisputeNonce(key);
  // Shared client: concurrent callers batch through one transport.
  const pc = publicClient();
  try {
    const latest = await pc.getBlockNumber();
    for (let i = 0; i < (opts.maxChunks ?? 4); i++) {
      const to = latest - BigInt(i) * 9000n;
      const from = to - 9000n;
      const logs = await pc.getLogs({
        address: cfg.registryAddress,
        event: DISPUTE_RESOLVED_EVENT,
        args: { agreementKey: key, disputeNonce: nonce } as never,
        fromBlock: from,
        toBlock: to,
      });
      if (logs.length > 0) return true;
    }
  } catch {
    // logs unavailable — fall back to recorded references
  }
  // Fallback: a resolve-dispute reference recorded after the dispute was opened.
  const { loadTxRefs } = await import("./store");
  const refs = await loadTxRefs(key.toString());
  const lastOpen = [...refs].reverse().find((r) => r.kind === "open-dispute");
  const resolvedAfter = refs.some(
    (r) =>
      r.kind === "resolve-dispute" &&
      (!lastOpen || refs.indexOf(r) > refs.indexOf(lastOpen)),
  );
  return resolvedAfter;
}

/**
 * Create an agreement: validate → canonicalize → SHAKE-256 commitment →
 * createAgreement tx → receipt → read back key → verify commitment → persist
 * the terms record.
 */
async function createAgreement(input: CreateAgreementInput): Promise<ActionResult> {
  const cfg = await chainConfig();
  const validation = validateCreateInput(input);
  if (!validation.ok || !validation.canonicalTerms) {
    return { ok: false, error: validation.error };
  }
  const actor = input.actor as Address;
  const wallet = await participantByAddress(actor);
  if (!wallet?.privateKey || !wallet.pqcSecretKey) {
    return { ok: false, error: "No signing key held for the creating identity. Connect a configured demo participant." };
  }

  const terms = validation.canonicalTerms;
  const commitment = agreementCommitmentHex(terms);

  try {
    const data = encodeFunctionData({
      abi: REGISTRY_ABI,
      functionName: "createAgreement",
      args: [
        terms.agreementId,
        [terms.buyer, terms.supplier, terms.logistics] as [Address, Address, Address],
        commitment,
      ],
    });
    const hash = await sendEvmTx(actor, cfg.registryAddress, data);
    const receipt = await waitForReceipt(hash);
    if (receipt.status !== "success") {
      return { ok: false, txHash: hash, error: "Creation transaction reverted on-chain." };
    }
    const key = agreementKeyFromReceipt(receipt.logs);
    if (key == null) {
      return { ok: false, txHash: hash, error: "Creation transaction confirmed but the agreement key could not be decoded from the receipt." };
    }

    // Read-back: the registry must return the agreement with our commitment.
    const onChain = await readAgreement(key);
    const onChainCommitment = await versionCommitment(key, 1);
    if (onChainCommitment.toLowerCase() !== commitment.toLowerCase()) {
      return {
        ok: false,
        txHash: hash,
        error: `Agreement ${key} created but the on-chain commitment does not match the derived terms.`,
      };
    }

    // Persist the terms record + register the agreement in the index.
    const stored: StoredTerms = {
      ...terms,
      roleLabels: validation.roleLabels!,
      meta: {
        title: input.title.trim(),
        reference: input.reference.trim(),
        category: (input.category ?? "").trim(),
        description: (input.description ?? "").trim(),
        displayNames: Object.fromEntries(
          input.participants
            .filter((p) => (p.displayName ?? "").trim().length > 0)
            .map((p) => [p.address, p.displayName!.trim()]),
        ),
        createdBy: actor,
        createdAt: new Date().toISOString(),
      },
    };
    await upsertTerms(key.toString(), stored);
    await registerTermsIndex(key.toString());
    await recordTx(key.toString(), hash, "Agreement created", "create", actor, receipt.blockNumber);
    invalidate("summaries");
    invalidate("participants");

    return {
      ok: true,
      txHash: hash,
      agreementKey: key.toString(),
      stateAfter: await readBack(key, actor),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: humanizeError(message) };
  }
}

/** Map raw RPC/contract errors to operator-readable messages. */
export function humanizeError(raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes("authorisation window") || m.includes("authorization window")) {
    return "The chain rejected this transaction: the participant's EVM authorization window is exhausted or expired. Open a new window for the participant and retry.";
  }
  if (m.includes("does not list")) {
    return "The chain rejected this transaction: the authorization window does not allow this contract as a target.";
  }
  if (m.includes("wrongstate") || m.includes("wrong state")) {
    return "The contract rejected this action for the agreement's current state.";
  }
  if (m.includes("duplicateparticipant")) return "Participants must be three distinct addresses.";
  if (m.includes("badparticipantcount")) return "The contract requires exactly three participants.";
  if (m.includes("notparticipant")) return "The transaction sender is not a participant of this agreement.";
  if (m.includes("alreadyapproved")) return "Already approved for this version.";
  if (m.includes("alreadyconfirmed")) return "Already confirmed for this version.";
  if (m.includes("disputealreadyresolved")) return "This dispute instance has already been resolved.";
  if (m.includes("noopendispute")) return "There is no open dispute to resolve.";
  if (m.includes("signatureinvalid")) return "Signature verification failed on-chain.";
  if (m.includes("emptyreason")) return "The dispute reason tag must not be empty.";
  if (m.includes("insufficient funds")) return "Insufficient testnet balance for gas.";
  if (
    m.includes("nonce") ||
    m.includes("replacement transaction underpriced") ||
    m.includes("already known") ||
    m.includes("missing or invalid parameters")
  ) {
    return "Another transaction from this participant is still being processed. Wait for it to confirm, then retry — the action was not applied.";
  }
  if (m.includes("timeout") || m.includes("receipt")) {
    return "The transaction did not confirm in time. Check the network page and retry — the action was not applied unless the receipt shows otherwise.";
  }
  return raw.length > 300 ? raw.slice(0, 300) + "…" : raw;
}
