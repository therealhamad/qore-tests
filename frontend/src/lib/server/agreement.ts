/**
 * Assembles the full typed AgreementView from live contract reads, contract
 * event logs (when the node still holds them), the recorded run artifact, and
 * commitment-verified application terms records.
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
import { findTermsByCommitment } from "./terms-records";
import { loadParticipants } from "./keystore";
import { agreementCommitmentHex } from "./terms";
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
  const raw = await readAgreement(key).catch(() => null);
  if (!raw) throw new AgreementNotFound(`agreement ${key} not found`);

  const participants = raw.participants;
  const keystore = await loadParticipants();
  const roleByAddress = new Map(
    keystore.map((p) => [p.evmAddress.toLowerCase(), p.role]),
  );
  const roleFallback = ["buyer", "supplier", "logistics"];

  // --- versions -------------------------------------------------------------
  const versions: AgreementVersionView[] = [];
  const transactions: TransactionRef[] = [];
  for (let v = 1; v <= raw.currentVersion; v++) {
    const commitment = await versionCommitment(key, v);
    const termsRecord = findTermsByCommitment(commitment);
    const verified =
      termsRecord != null && agreementCommitmentHex(termsRecord) === commitment;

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
      terms: verified && termsRecord
        ? {
            product: termsRecord.product,
            quantity: termsRecord.quantity,
            unitPriceMicros: termsRecord.unitPrice,
            currency: termsRecord.currency,
            deliveryDeadline: termsRecord.deliveryDeadline,
            conditions: termsRecord.conditions,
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
      displayNames: verified && termsRecord ? termsRecord.displayNames : undefined,
      appTitle: verified && termsRecord ? termsRecord.title : undefined,
      appReference: verified && termsRecord ? termsRecord.reference : undefined,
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
      return {
        address: p,
        role: roleByAddress.get(p.toLowerCase()) ?? roleFallback[i] ?? `party ${i + 1}`,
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
  }

  // --- transactions (only what we actually have) -----------------------------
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

  const createdAtIso =
    raw.createdAtSec > 0n
      ? new Date(Number(raw.createdAtSec) * 1000).toISOString()
      : null;

  const title = current?.appTitle ?? raw.agreementId;
  const reference = current?.appReference ?? raw.agreementId;

  return {
    key: key.toString(),
    agreementId: raw.agreementId,
    reference,
    title,
    state: raw.stateName as AgreementView["state"],
    rawState: raw.state,
    currentVersion: raw.currentVersion,
    createdAt: createdAtIso,
    disputeReason: raw.disputeReason || null,
    disputeNonce: await disputeNonce(key),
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
