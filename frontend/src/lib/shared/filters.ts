/**
 * Pure search / filter / sort logic for the agreement registry table.
 * No React, no I/O — fully unit-testable.
 */
import type { AgreementSummary } from "../types";

export type StatusFilter =
  | "all"
  | "pending"
  | "active"
  | "disputed"
  | "completed";

export type SortKey = "updated" | "created" | "title" | "status";

export interface AgreementFiltersState {
  query: string;
  status: StatusFilter;
  participant: string | null;
  sort: SortKey;
}

export const DEFAULT_FILTERS: AgreementFiltersState = {
  query: "",
  status: "all",
  participant: null,
  sort: "updated",
};

const STATUS_ORDER: Record<string, number> = {
  Disputed: 0,
  PendingApprovals: 1,
  Draft: 2,
  Active: 3,
  Completed: 4,
};

export function matchesFilters(
  agreements: AgreementSummary[],
  filters: AgreementFiltersState,
): AgreementSummary[] {
  const q = filters.query.trim().toLowerCase();
  let out = agreements.filter((a) => {
    if (q) {
      const haystack = [
        a.reference ?? "",
        a.agreementId,
        a.title,
        a.category ?? "",
        ...a.participants.map((p) => p.displayName ?? ""),
        ...a.participants.map((p) => p.role),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    if (filters.status !== "all" && !statusMatches(a, filters.status)) return false;
    if (filters.participant) {
      const p = filters.participant.toLowerCase();
      if (
        !a.participants.some(
          (x) =>
            x.address.toLowerCase() === p ||
            (x.displayName ?? "").toLowerCase() === p,
        )
      )
        return false;
    }
    return true;
  });
  out = sortAgreements(out, filters.sort);
  return out;
}

export function statusMatches(
  a: AgreementSummary,
  status: StatusFilter,
): boolean {
  switch (status) {
    case "pending":
      return a.state === "Draft" || a.state === "PendingApprovals";
    case "active":
      return a.state === "Active";
    case "disputed":
      return a.state === "Disputed";
    case "completed":
      return a.state === "Completed";
    default:
      return true;
  }
}

export function sortAgreements(
  agreements: AgreementSummary[],
  sort: SortKey,
): AgreementSummary[] {
  const copy = [...agreements];
  switch (sort) {
    case "created":
      return copy.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
    case "title":
      return copy.sort((a, b) => a.title.localeCompare(b.title));
    case "status":
      return copy.sort(
        (a, b) =>
          (STATUS_ORDER[a.state] ?? 9) - (STATUS_ORDER[b.state] ?? 9) ||
          (b.createdAt ?? "").localeCompare(a.createdAt ?? ""),
      );
    case "updated":
    default:
      // Best available: last event timestamp, falling back to creation.
      return copy.sort((a, b) => {
        const ta = a.lastActivity?.timestamp ?? a.createdAt ?? "";
        const tb = b.lastActivity?.timestamp ?? b.createdAt ?? "";
        return tb.localeCompare(ta);
      });
  }
}
