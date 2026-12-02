"use client";

import Link from "next/link";
import { ArrowRight, CircleDashed, CircleCheck, Search, ChevronDown } from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatMicros, shortAddress } from "@/lib/format";
import type { AgreementSummary } from "@/lib/types";
import {
  matchesFilters,
  DEFAULT_FILTERS,
  type AgreementFiltersState,
  type SortKey,
  type StatusFilter,
} from "@/lib/shared/filters";

/** Compact, functional search input. */
export function SearchInput({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  label: string;
}) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <Search
        className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-faint"
        strokeWidth={1.8}
        aria-hidden
      />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-[220px] border border-line bg-surface py-2 pl-8 pr-3 text-[12.5px] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
      />
    </label>
  );
}

/** Status / sort / participant filter controls. All functional. */
export function AgreementFilters({
  filters,
  onChange,
  participants,
}: {
  filters: AgreementFiltersState;
  onChange: (f: AgreementFiltersState) => void;
  participants: { address: string; label: string }[];
}) {
  const statusOptions: { key: StatusFilter; label: string }[] = [
    { key: "all", label: "All statuses" },
    { key: "pending", label: "Pending approvals" },
    { key: "active", label: "Active" },
    { key: "disputed", label: "Disputed" },
    { key: "completed", label: "Completed" },
  ];
  const sortOptions: { key: SortKey; label: string }[] = [
    { key: "updated", label: "Recently updated" },
    { key: "created", label: "Recently created" },
    { key: "title", label: "Title A–Z" },
    { key: "status", label: "Status" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label="Filter by status"
        value={filters.status}
        onChange={(e) => onChange({ ...filters, status: e.target.value as StatusFilter })}
        className="border border-line bg-surface px-2.5 py-2 text-[12.5px] text-ink focus:border-ink focus:outline-none"
      >
        {statusOptions.map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
      </select>
      <select
        aria-label="Filter by participant"
        value={filters.participant ?? ""}
        onChange={(e) => onChange({ ...filters, participant: e.target.value || null })}
        className="border border-line bg-surface px-2.5 py-2 text-[12.5px] text-ink focus:border-ink focus:outline-none"
      >
        <option value="">All participants</option>
        {participants.map((p) => (
          <option key={p.address} value={p.address}>
            {p.label}
          </option>
        ))}
      </select>
      <div className="relative">
        <select
          aria-label="Sort agreements"
          value={filters.sort}
          onChange={(e) => onChange({ ...filters, sort: e.target.value as SortKey })}
          className="appearance-none border border-line bg-surface pl-2.5 pr-7 py-2 text-[12.5px] text-ink focus:border-ink focus:outline-none"
        >
          {sortOptions.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-faint"
          strokeWidth={2}
          aria-hidden
        />
      </div>
      {(filters.query || filters.status !== "all" || filters.participant) && (
        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_FILTERS, sort: filters.sort })}
          className="text-[12px] text-ink-secondary underline-offset-2 hover:text-ink hover:underline"
        >
          Reset
        </button>
      )}
    </div>
  );
}

/**
 * The agreement registry table. Desktop: table. Mobile: stacked cards.
 * Rows navigate to the Agreement Details page.
 */
export function AgreementTable({
  agreements,
  filters,
  density = "comfortable",
}: {
  agreements: AgreementSummary[];
  filters: AgreementFiltersState;
  density?: "comfortable" | "compact";
}) {
  const rows = matchesFilters(agreements, filters);

  if (rows.length === 0) {
    const anyFilter =
      filters.query || filters.status !== "all" || filters.participant;
    return (
      <div className="border border-dashed border-line bg-surface px-8 py-12 text-center">
        <p className="text-[14px] font-semibold text-ink">
          {anyFilter ? "No agreements match" : "No agreements yet"}
        </p>
        <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-relaxed text-ink-secondary">
          {anyFilter
            ? "Adjust the search or filters to find the agreement you are looking for."
            : "Create the first agreement to start coordinating obligations on-chain."}
        </p>
      </div>
    );
  }

  return (
    <>
      {/* Desktop table */}
      <div className="hidden overflow-hidden border border-line bg-surface md:block">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-line bg-canvas text-left">
              <th className="whitespace-nowrap px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Agreement</th>
              <th className="whitespace-nowrap px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Participants</th>
              <th className="whitespace-nowrap px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Value</th>
              <th className="whitespace-nowrap px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Version</th>
              <th className="whitespace-nowrap px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Status</th>
              <th className="whitespace-nowrap px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Updated</th>
              <th className="w-10" aria-label="Open" />
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr
                key={a.key}
                className={[
                  "cursor-pointer border-b border-line transition-colors last:border-b-0 hover:bg-canvas",
                  density === "compact" ? "py-1" : "",
                ].join(" ")}
                onClick={() => (window.location.href = `/agreements/${a.key}`)}
              >
                <td className={["max-w-[280px] px-4", density === "compact" ? "py-1.5" : "py-3"].join(" ")}>
                  <p className="truncate font-medium text-ink">{a.title}</p>
                  <p className="font-mono text-[11px] text-ink-secondary">{a.reference}</p>
                </td>
                <td className="px-4 py-3">
                  <p className="text-ink">{a.participants.length} parties</p>
                  <p className="truncate text-[11px] text-ink-secondary">
                    {a.participants.map((p) => p.displayName ?? p.role).join(" · ")}
                  </p>
                </td>
                <td className="whitespace-nowrap px-4 py-3 font-mono">
                  {a.value ? (
                    <span className="text-ink">{formatMicros(a.value.amount)}</span>
                  ) : (
                    <span className="text-ink-faint" title="Terms not verified against the on-chain commitment">
                      —
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3 font-mono text-ink">v{a.currentVersion}</td>
                <td className="px-4 py-3">
                  <StatusBadge state={a.state} size="sm" />
                </td>
                <td className="px-4 py-3">
                  {a.lastActivity?.timestamp ? (
                    <>
                      <p className="text-ink">{new Date(a.lastActivity.timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</p>
                      <p className="truncate text-[11px] text-ink-secondary">{a.lastActivity.label}</p>
                    </>
                  ) : (
                    <span className="text-ink-faint">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-ink-faint">
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="space-y-2 md:hidden">
        {rows.map((a) => (
          <li key={a.key}>
            <Link
              href={`/agreements/${a.key}`}
              className="block border border-line bg-surface px-4 py-3.5 transition-colors hover:border-ink"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold leading-snug text-ink">{a.title}</p>
                  <p className="font-mono text-[11px] text-ink-secondary">{a.reference}</p>
                </div>
                <StatusBadge state={a.state} size="sm" />
              </div>
              <dl className="mt-2.5 grid grid-cols-3 gap-2 text-[11.5px]">
                <div>
                  <dt className="text-ink-faint">Value</dt>
                  <dd className="font-mono text-ink">
                    {a.value ? formatMicros(a.value.amount) : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-faint">Version</dt>
                  <dd className="font-mono text-ink">v{a.currentVersion}</dd>
                </div>
                <div>
                  <dt className="text-ink-faint">Parties</dt>
                  <dd className="text-ink">{a.participants.length}</dd>
                </div>
              </dl>
              {a.lastActivity && (
                <p className="mt-2 truncate text-[11px] text-ink-secondary">
                  {a.lastActivity.label}
                  {a.lastActivity.timestamp
                    ? ` · ${new Date(a.lastActivity.timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`
                    : ""}
                </p>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export { shortAddress, CircleDashed, CircleCheck };
