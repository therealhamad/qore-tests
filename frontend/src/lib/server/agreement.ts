/**
 * Assembles the full typed AgreementView from live contract reads, contract
 * event logs (when the node still holds them), the recorded run artifact,
 * stored transaction references, and commitment-verified application terms
 * records.
 */
import type { Address } from "viem";
import { chainConfig } from "./config";
import {
  readAgreement,
  versionCommitment,
  hasApproved,
  hasConfirmed,
  completionConfirmations,
  disputeNonce,
  pqcKeyStatus,
  nextAgreementId,
} from "./registry";
import { lifecycleEvents } from "./events";
import { disputeAlreadyResolved } from "./actions";
import { cached } from "./cache";
import { findTermsByCommitment, canonicalTermsOf } from "./terms-records";
import { loadParticipants } from "./keystore";
import { agreementCommitmentHex } from "./terms";
import { loadDisputes, loadTxRefs } from "./store";
import type {
  AgreementView,
  AgreementVersionView,
  ParticipantView,
  TransactionRef,
} from "../types";

export class AgreementNotFound extends Error {}

export async function getAgreementView(
  key: bigint,
  connectedAddress: string | null,
): Promise<AgreementView> {
  const cfg = await chainConfig();
  const keyStr = key.toString();
  const raw = await readAgreement(key).catch(() => null);
  if (!raw) throw new AgreementNotFound(`agreement ${key} not found`);

  const participants = raw.participants;

  // --- versions (all versions read in parallel) ------------------------------
  const versions: AgreementVersionView[] = [];
  const versionResults = await Promise.all(
    Array.from({ length: raw.currentVersion }, (_, i) => i + 1).map(async (v) => {
      const commitment = await versionCommitment(key, v);
      const lookup = await findTermsByCommitment(commitment);
      const record = lookup?.record ?? null;
      const verified =
        record != null &&
        agreementCommitmentHex(canonicalTermsOf(record)) === commitment;

      const [approvals, confirmations, confirmationCount] = await Promise.all([
        Promise.all(participants.map((p) => hasApproved(key, p, v))),
        Promise.all(participants.map((p) => hasConfirmed(key, p, v))),
        completionConfirmations(key, v),
      ]);

      return {
        v,
        commitment,
        record,
        verified,
        approvals: approvals.map((approved, i) => ({ participant: participants[i], approved })),
        confirmations: confirmations.map((confirmed, i) => ({ participant: participants[i], confirmed })),
        confirmationCount,
      };
    }),
  );
  for (const result of versionResults) {
    const { v, commitment, record, verified, approvals, confirmations, confirmationCount } = result;

    versions.push({
      version: v,
      commitment,
      terms: verified && record
        ? {
            product: record.product,
            quantity: record.quantity,
            unitPriceMicros: record.unitPrice,
            currency: record.currency,
            deliveryDeadline: record.deliveryDeadline,
            conditions: record.conditions,
          }
        : null,
      termsProvenance: verified ? "verified-off-chain" : "unverified-off-chain",
      approvals: approvals.map((a) => ({
        participant: a.participant,
        approved: a.approved,
        txHash: null,
        provenance: "on-chain" as const,
      })),
      approvalCount: approvals.filter((a) => a.approved).length,
      requiredApprovals: participants.length,
      completionConfirmations: confirmations
        .filter((c) => c.confirmed)
        .map((c) => c.participant),
      createdAt: null,
      creationTxHash: null,
      creationProvenance: "indexed-run-record" as const,
      isCurrent: v === raw.currentVersion,
      displayNames: verified && record ? record.meta.displayNames : undefined,
      roleLabels: verified && record ? record.roleLabels : undefined,
      appTitle: verified && record ? record.meta.title : undefined,
      appReference: verified && record ? record.meta.reference : undefined,
      appCategory: verified && record ? record.meta.category : undefined,
      appDescription: verified && record ? record.meta.description : undefined,
    });
    // completionConfirmations counter is per version on-chain; cross-check.
    if (confirmationCount !== versions[versions.length - 1].completionConfirmations.length) {
      versions[versions.length - 1].completionConfirmations =
        versions[versions.length - 1].completionConfirmations.slice(
          0,
          confirmationCount,
        );
    }
  }

  // --- participants ---------------------------------------------------------
  const current = versions[versions.length - 1];
  const participantViews: ParticipantView[] = await Promise.all(
    participants.map(async (p, i) => {
      const pqc = await pqcKeyStatus(p);
      const roleFromRecord = current?.roleLabels?.[i] ?? null;
      return {
        address: p,
        role: roleFromRecord ?? `Party ${i + 1}`,
        roleProvenance: roleFromRecord ? "verified-off-chain" : "unverified-off-chain",
        displayName: current?.displayNames?.[p] ?? null,
        approvedCurrentVersion: current
          ? current.approvals.some(
              (a) =>
                a.participant.toLowerCase() === p.toLowerCase() && a.approved,
            )
          : false,
        confirmedCurrentVersion: current
          ? current.completionConfirmations.some(
              (c) => c.toLowerCase() === p.toLowerCase(),
            )
          : false,
        pqc,
        isConnected:
          connectedAddress != null &&
          p.toLowerCase() === connectedAddress.toLowerCase(),
      };
    }),
  );

  // --- lifecycle events -----------------------------------------------------
  const { events, source } = await lifecycleEvents(key, participants);
  const dataNotes: string[] = [];
  if (source === "indexed-run-record") {
    dataNotes.push(
      "Historical events are indexed application records of the executed on-chain run (the node prunes old block history); current state, approvals and confirmations are live contract reads.",
    );
  } else if (source === "application-record") {
    dataNotes.push(
      "Historical events are indexed application records with the transaction references recorded when each action was executed; current state is a live contract read.",
    );
  }

  // --- transactions (only what we actually have) -----------------------------
  const transactions: TransactionRef[] = [];
  for (const e of events) {
    if (e.txHash && !transactions.some((t) => t.txHash === e.txHash)) {
      transactions.push({
        label: e.label,
        txHash: e.txHash,
        provenance: e.provenance,
        blockNumber: null,
        actor: e.actor,
      });
    }
  }
  // Stored references recorded at execution time (live actions).
  for (const ref of await loadTxRefs(keyStr)) {
    if (!transactions.some((t) => t.txHash.toLowerCase() === ref.txHash.toLowerCase())) {
      transactions.push({
        label: ref.label,
        txHash: ref.txHash,
        provenance: "application-record",
        blockNumber: ref.blockNumber,
        actor: ref.actor,
      });
    }
  }

  // --- dispute metadata (on-chain reason + application-side context) ---------
  const nonce = await disputeNonce(key);
  const storedDisputes = await loadDisputes(keyStr);
  const storedDispute = storedDisputes.find((d) => d.disputeNonce === nonce) ?? null;
  const dispute =
    nonce > 0 || storedDispute
      ? {
          nonce,
          reason: raw.disputeReason || storedDispute?.reason || null,
          reasonOnChain: Boolean(raw.disputeReason),
          category: storedDispute?.category ?? null,
          evidenceNote: storedDispute?.evidenceNote ?? null,
          initiator: storedDispute?.initiator ?? null,
          openedTxHash: storedDispute?.openedTxHash ?? null,
          hasStoredRecord: Boolean(storedDispute),
        }
      : null;

  const createdAtIso =
    raw.createdAtSec > 0n
      ? new Date(Number(raw.createdAtSec) * 1000).toISOString()
      : null;

  return {
    key: keyStr,
    agreementId: raw.agreementId,
    reference: raw.agreementId,
    title: current?.appTitle ?? raw.agreementId,
    category: current?.appCategory ?? null,
    description: current?.appDescription ?? null,
    state: raw.stateName as AgreementView["state"],
    rawState: raw.state,
    currentVersion: raw.currentVersion,
    createdAt: createdAtIso,
    disputeReason: raw.disputeReason || null,
    disputeNonce: nonce,
    dispute,
    participants: participantViews,
    versions,
    events,
    transactions,
    network: {
      chainId: cfg.evmChainId,
      chainName: cfg.chainName,
      latestBlock: null,
      registryAddress: cfg.registryAddress,
      verifierAddress: cfg.verifierAddress,
      explorerUrl: cfg.explorerUrl,
      reachable: true,
    },
    dataNotes,
  };
}

/** Resolve a participant's role label for an agreement (server-side use). */
export async function participantRole(
  key: bigint,
  address: string,
): Promise<string | null> {
  const raw = await readAgreement(key).catch(() => null);
  if (!raw) return null;
  const idx = raw.participants.findIndex(
    (p) => p.toLowerCase() === address.toLowerCase(),
  );
  if (idx < 0) return null;
  const commitment = await versionCommitment(key, raw.currentVersion);
  const lookup = await findTermsByCommitment(commitment);
  return lookup?.record.roleLabels[idx] ?? null;
}

/**
 * Workspace agreement summaries for the list pages.
 *
 * Enumerates agreement keys via the registry's own `nextAgreementId()` counter
 * and assembles a bounded summary per agreement: live state, participants,
 * commitment-verified value, approval progress, viewer-specific flags, dispute
 * status and recent events (provenance-labeled). Event scanning is bounded to
 * one log chunk for lists to keep the request fast.
 */
export async function getAgreementSummaries(
  viewerAddress: string | null,
): Promise<import("../types").AgreementSummary[]> {
  return cached(
    `summaries:${viewerAddress ?? "none"}`,
    15_000,
    () => buildAgreementSummaries(viewerAddress),
  );
}

async function buildAgreementSummaries(
  viewerAddress: string | null,
): Promise<import("../types").AgreementSummary[]> {
  const cfg = await chainConfig();
  const total = await nextAgreementId();
  const keys: bigint[] = [];
  for (let k = 1n; k < BigInt(total); k++) keys.push(k);

  type Summary = import("../types").AgreementSummary;
  // One concurrent wave per dependency level: readAgreement first, then every
  // independent read for all agreements together (the RPC batches them).
  const raws = await Promise.all(keys.map((key) => readAgreement(key).catch(() => null)));

  const summaries = await Promise.all(
    raws.map(async (raw, idx): Promise<Summary | null> => {
      if (!raw) return null;
      const key = keys[idx];
      const keyStr = key.toString();

      const isParticipant =
        viewerAddress != null &&
        raw.participants.some((p) => p.toLowerCase() === viewerAddress.toLowerCase());

      const [commitment, viewerApproved, viewerConfirmed, eventsResult, disputeNonceRead, disputeResolvedRead] =
        await Promise.all([
          versionCommitment(key, raw.currentVersion),
          isParticipant && viewerAddress
            ? hasApproved(key, viewerAddress as Address, raw.currentVersion)
            : Promise.resolve(false),
          isParticipant && viewerAddress
            ? hasConfirmed(key, viewerAddress as Address, raw.currentVersion)
            : Promise.resolve(false),
          lifecycleEvents(key, raw.participants, { maxChunks: 1 }),
          raw.stateName === "Disputed" ? disputeNonce(key) : Promise.resolve(0),
          raw.stateName === "Disputed"
            ? disputeAlreadyResolved(key, { maxChunks: 1 })
            : Promise.resolve(false),
        ]);

      const lookup = await findTermsByCommitment(commitment);
      const verified =
        lookup != null &&
        agreementCommitmentHex(canonicalTermsOf(lookup.record)) === commitment;
      const record = verified ? lookup!.record : null;

      const viewer = viewerAddress
        ? {
            isParticipant,
            approved: isParticipant ? viewerApproved : false,
            confirmed: isParticipant ? viewerConfirmed : false,
          }
        : null;

      const { events, source } = eventsResult;
      const lastWithTime = [...events].reverse().find((e) => e.timestamp);

      const dispute =
        raw.stateName === "Disputed"
          ? {
              nonce: Number(disputeNonceRead),
              reason: raw.disputeReason || null,
              resolved: disputeResolvedRead,
            }
          : null;

      return {
        key: keyStr,
        agreementId: raw.agreementId,
        reference: raw.agreementId,
        title: record?.meta.title ?? raw.agreementId,
        category: record?.meta.category ?? null,
        state: raw.stateName as import("../types").AgreementStateName,
        currentVersion: raw.currentVersion,
        createdAt:
          raw.createdAtSec > 0n
            ? new Date(Number(raw.createdAtSec) * 1000).toISOString()
            : null,
        participants: raw.participants.map((p, i) => ({
          address: p,
          role: record?.roleLabels[i] ?? `Party ${i + 1}`,
          displayName: record?.meta.displayNames[p] ?? null,
        })),
        value:
          record != null
            ? {
                amount: (
                  BigInt(record.unitPrice) * BigInt(record.quantity)
                ).toString(),
                currency: record.currency,
              }
            : null,
        valueProvenance: verified ? "verified-off-chain" : "unverified-off-chain",
        approvalCount: raw.approvalCount,
        requiredApprovals: raw.participants.length,
        viewer,
        dispute,
        lastActivity: lastWithTime
          ? { label: lastWithTime.label, timestamp: lastWithTime.timestamp, provenance: lastWithTime.provenance }
          : source === "indexed-run-record" && keyStr === "1"
            ? { label: "Scenario executed", timestamp: null, provenance: "indexed-run-record" as const }
            : null,
        events,
      };
    }),
  );
  return summaries.filter((s): s is Summary => s != null);
}

export { loadParticipants };
