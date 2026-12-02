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
} from "./registry";
import { lifecycleEvents } from "./events";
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

  // --- versions -------------------------------------------------------------
  const versions: AgreementVersionView[] = [];
  for (let v = 1; v <= raw.currentVersion; v++) {
    const commitment = await versionCommitment(key, v);
    const lookup = await findTermsByCommitment(commitment);
    const record = lookup?.record ?? null;
    const verified =
      record != null &&
      agreementCommitmentHex(canonicalTermsOf(record)) === commitment;

    const approvals = await Promise.all(
      participants.map(async (p) => ({
        participant: p,
        approved: await hasApproved(key, p, v),
      })),
    );
    const confirmations = await Promise.all(
      participants.map(async (p) => ({
        participant: p,
        confirmed: await hasConfirmed(key, p, v),
      })),
    );
    const confirmationCount = await completionConfirmations(key, v);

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
    reference: current?.appReference ?? raw.agreementId,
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

export { loadParticipants };
