/**
 * Pure derivation of a participant's operational inbox from agreement
 * summaries. No React, no I/O — fully unit-testable.
 *
 * Eligibility derived here is presentation guidance only; the backend
 * re-verifies membership and contract state on every action.
 */
import type { AgreementSummary } from "../types";

export type InboxCategory =
  | "all"
  | "approvals"
  | "disputes"
  | "amendments"
  | "completions"
  | "completed";

export type InboxActionKind =
  | "approve"
  | "approve-amendment"
  | "dispute"
  | "resolve-dispute"
  | "confirm-completion";

export interface InboxAction {
  agreementKey: string;
  reference: string;
  title: string;
  category: string | null;
  kind: InboxActionKind;
  /** Short imperative label, e.g. "Review and approve version 1". */
  actionLabel: string;
  /** One-line explanation naming the counterparty context where available. */
  detail: string;
  version: number;
  state: AgreementSummary["state"];
  progress: { done: number; total: number } | null;
  /** Other participants (name/role) for context. */
  others: { label: string; role: string }[];
  initiator: string | null;
  initiatedAt: string | null;
  value: { amount: string; currency: string } | null;
  provenance: string | null;
}

export interface CompletedAction {
  agreementKey: string;
  reference: string;
  title: string;
  kindLabel: string;
  timestamp: string | null;
  provenance: string;
  txHash: string | null;
}

const PROVENANCE_LABEL: Record<string, string> = {
  "on-chain-log": "on-chain event",
  "indexed-run-record": "indexed run record",
  "application-record": "recorded at execution",
  "on-chain": "on-chain",
  "verified-off-chain": "verified record",
  "unverified-off-chain": "unverified record",
};

export function provenanceLabel(p: string): string {
  return PROVENANCE_LABEL[p] ?? p;
}

/**
 * Derive the actions awaiting the given participant. Every item maps to an
 * action the Agreement Details page already performs through the lifecycle
 * APIs — this page never creates its own transaction path.
 */
export function deriveInboxActions(
  agreements: AgreementSummary[],
  participantAddress: string | null,
): InboxAction[] {
  if (!participantAddress) return [];
  const me = participantAddress.toLowerCase();
  const actions: InboxAction[] = [];

  for (const a of agreements) {
    if (!a.viewer?.isParticipant) continue;
    const others = a.participants
      .filter((p) => p.address.toLowerCase() !== me)
      .map((p) => ({ label: p.displayName ?? p.role, role: p.role }));

    // Awaiting my approval of the current version (original or amended).
    if (
      (a.state === "Draft" || a.state === "PendingApprovals") &&
      !a.viewer.approved
    ) {
      const isAmendment = a.currentVersion > 1;
      actions.push({
        agreementKey: a.key,
        reference: a.reference ?? a.agreementId,
        title: a.title,
        category: a.category,
        kind: isAmendment ? "approve-amendment" : "approve",
        actionLabel: isAmendment
          ? `Review the amended version ${a.currentVersion}`
          : `Review and approve version ${a.currentVersion}`,
        detail: isAmendment
          ? `The agreement was amended and needs your fresh approval — version ${a.currentVersion - 1} approvals do not carry over.`
          : `Your approval is required before the agreement can become active. ${a.requiredApprovals - a.approvalCount} of ${a.requiredApprovals} approvals outstanding.`,
        version: a.currentVersion,
        state: a.state,
        progress: { done: a.approvalCount, total: a.requiredApprovals },
        others,
        initiator: initiatorOf(a, "created") ?? initiatorOf(a, "amended"),
        initiatedAt: lastTimestampOf(a),
        value: a.value,
        provenance: null,
      });
    }

    // Dispute requiring participation (open and not yet resolved).
    if (a.state === "Disputed" && a.dispute && !a.dispute.resolved) {
      actions.push({
        agreementKey: a.key,
        reference: a.reference ?? a.agreementId,
        title: a.title,
        category: a.category,
        kind: "resolve-dispute",
        actionLabel: `Review the open dispute (instance #${a.dispute.nonce})`,
        detail: `A dispute is open${a.dispute.reason ? ` — “${a.dispute.reason}”` : ""}. Unanimous resolution is required before work can continue.`,
        version: a.currentVersion,
        state: a.state,
        progress: null,
        others,
        initiator: disputeInitiatorOf(a),
        initiatedAt: lastTimestampOf(a),
        value: a.value,
        provenance: null,
      });
    }

    // Amendment decided, waiting to be registered.
    if (a.state === "Disputed" && a.dispute?.resolved) {
      actions.push({
        agreementKey: a.key,
        reference: a.reference ?? a.agreementId,
        title: a.title,
        category: a.category,
        kind: "dispute",
        actionLabel: `Register the renegotiated amendment`,
        detail: `Renegotiation was authorised unanimously; the agreement stays disputed until an amended version is registered.`,
        version: a.currentVersion,
        state: a.state,
        progress: null,
        others,
        initiator: disputeInitiatorOf(a),
        initiatedAt: lastTimestampOf(a),
        value: a.value,
        provenance: null,
      });
    }

    // Completion confirmation pending.
    if (a.state === "Active" && !a.viewer.confirmed) {
      actions.push({
        agreementKey: a.key,
        reference: a.reference ?? a.agreementId,
        title: a.title,
        category: a.category,
        kind: "confirm-completion",
        actionLabel: `Confirm completion of version ${a.currentVersion}`,
        detail: `Your confirmation is required to complete version ${a.currentVersion}.`,
        version: a.currentVersion,
        state: a.state,
        progress: null,
        others,
        initiator: null,
        initiatedAt: lastTimestampOf(a),
        value: a.value,
        provenance: null,
      });
    }
  }

  return actions;
}

/** Restrained history of actions the participant has already taken. */
export function deriveCompletedActions(
  agreements: AgreementSummary[],
  participantAddress: string | null,
): CompletedAction[] {
  if (!participantAddress) return [];
  const me = participantAddress.toLowerCase();
  const out: CompletedAction[] = [];
  for (const a of agreements) {
    for (const e of a.events) {
      if (!e.actor || e.actor.toLowerCase() !== me) continue;
      const kindLabel =
        e.type === "approval"
          ? "Approved"
          : e.type === "completion-confirmed"
            ? "Confirmed completion"
            : e.type === "dispute-opened"
              ? "Opened dispute"
              : e.type === "dispute-resolved"
                ? "Participated in resolution"
                : e.type === "amended"
                  ? "Registered amendment"
                  : e.type === "created"
                    ? "Created agreement"
                    : null;
      if (!kindLabel) continue;
      out.push({
        agreementKey: a.key,
        reference: a.reference ?? a.agreementId,
        title: a.title,
        kindLabel,
        timestamp: e.timestamp,
        provenance: provenanceLabel(e.provenance),
        txHash: e.txHash,
      });
    }
  }
  // Newest first, based on the best available timestamp.
  return out.sort((x, y) => (y.timestamp ?? "").localeCompare(x.timestamp ?? ""));
}

/** Filter the inbox by category tab. */
export function filterInbox(
  actions: InboxAction[],
  completed: CompletedAction[],
  category: InboxCategory,
): { actions: InboxAction[]; completed: CompletedAction[] } {
  switch (category) {
    case "approvals":
      return {
        actions: actions.filter((a) => a.kind === "approve" || a.kind === "approve-amendment"),
        completed: [],
      };
    case "disputes":
      return {
        actions: actions.filter(
          (a) => a.kind === "resolve-dispute" || a.kind === "dispute",
        ),
        completed: [],
      };
    case "amendments":
      return {
        actions: actions.filter((a) => a.kind === "approve-amendment" || a.kind === "dispute"),
        completed: [],
      };
    case "completions":
      return {
        actions: actions.filter((a) => a.kind === "confirm-completion"),
        completed: [],
      };
    case "completed":
      return { actions: [], completed };
    default:
      return { actions, completed: [] };
  }
}

function initiatorOf(a: AgreementSummary, type: string): string | null {
  const e = [...a.events].reverse().find((x) => x.type === type && x.actor);
  return e?.actor ?? null;
}

function disputeInitiatorOf(a: AgreementSummary): string | null {
  const e = [...a.events].reverse().find((x) => x.type === "dispute-opened" && x.actor);
  return e?.actor ?? null;
}

function lastTimestampOf(a: AgreementSummary): string | null {
  const e = [...a.events].reverse().find((x) => x.timestamp);
  return e?.timestamp ?? a.createdAt ?? null;
}
