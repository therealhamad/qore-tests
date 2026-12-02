/**
 * Pure activity-feed logic: merge provenance-labeled lifecycle events across
 * agreements, filter and search them. No React, no I/O — unit-testable.
 */
import type { AgreementSummary, LifecycleEvent } from "../types";

export interface ActivityItem {
  id: string;
  agreementKey: string;
  agreementReference: string;
  agreementTitle: string;
  type: LifecycleEvent["type"];
  label: string;
  actor: string | null;
  actorRole: string | null;
  timestamp: string | null;
  version: number | null;
  txHash: string | null;
  detail: string | null;
  provenance: string;
}

export type ActivityCategory =
  | "all"
  | "creation"
  | "approvals"
  | "disputes"
  | "amendments"
  | "completion";

export const ACTIVITY_CATEGORIES: { key: ActivityCategory; label: string }[] = [
  { key: "all", label: "All activity" },
  { key: "creation", label: "Creation" },
  { key: "approvals", label: "Approvals" },
  { key: "disputes", label: "Disputes" },
  { key: "amendments", label: "Amendments" },
  { key: "completion", label: "Completion" },
];

/** Merge all events across agreements, newest first (timestamp when present). */
export function collectActivity(
  agreements: AgreementSummary[],
): ActivityItem[] {
  const items: ActivityItem[] = [];
  for (const a of agreements) {
    for (const e of a.events) {
      items.push({
        id: `${a.key}-${e.id}`,
        agreementKey: a.key,
        agreementReference: a.reference ?? a.agreementId,
        agreementTitle: a.title,
        type: e.type,
        label: e.label,
        actor: e.actor,
        actorRole: e.actorRole,
        timestamp: e.timestamp,
        version: e.version,
        txHash: e.txHash,
        detail: e.detail,
        provenance: e.provenance,
      });
    }
  }
  return items.sort((x, y) => {
    // Timestamped events first (newest first), then undated records in order.
    if (x.timestamp && y.timestamp) return y.timestamp.localeCompare(x.timestamp);
    if (x.timestamp) return -1;
    if (y.timestamp) return 1;
    return 0;
  });
}

const CATEGORY_TYPES: Record<Exclude<ActivityCategory, "all" | "creation">, string[]> = {
  approvals: ["approval", "activated"],
  disputes: ["dispute-opened", "dispute-resolved"],
  amendments: ["amended"],
  completion: ["completion-confirmed", "completed"],
};

export function filterActivity(
  items: ActivityItem[],
  opts: { category: ActivityCategory; query: string; participant?: string | null },
): ActivityItem[] {
  const q = opts.query.trim().toLowerCase();
  return items.filter((e) => {
    if (opts.category === "creation" && e.type !== "created") return false;
    if (
      opts.category !== "all" &&
      opts.category !== "creation" &&
      !CATEGORY_TYPES[opts.category].includes(e.type)
    )
      return false;
    if (
      opts.participant &&
      (!e.actor || e.actor.toLowerCase() !== opts.participant.toLowerCase())
    )
      return false;
    if (q) {
      const haystack =
        `${e.agreementReference} ${e.agreementTitle} ${e.label} ${e.actor ?? ""} ${e.txHash ?? ""}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

/** Provenance tier labels, in the order the UI presents them. */
export const PROVENANCE_TIERS: Record<string, string> = {
  "on-chain-log": "On-chain event",
  "application-record": "Recorded at execution",
  "indexed-run-record": "Indexed run record",
  "on-chain": "Live contract read",
  "verified-off-chain": "Verified application record",
  "unverified-off-chain": "Unverified application record",
};

export function provenanceTier(p: string): string {
  return PROVENANCE_TIERS[p] ?? p;
}
