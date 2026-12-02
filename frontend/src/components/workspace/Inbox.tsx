"use client";

import Link from "next/link";
import {
  ArrowRight,
  PenLine,
  AlertOctagon,
  Handshake,
  GitCommitHorizontal,
  CircleCheck,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatMicros, shortAddress, titleCase } from "@/lib/format";
import type { InboxAction, CompletedAction } from "@/lib/shared/inbox";

const KIND_ICON: Record<string, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  approve: PenLine,
  "approve-amendment": GitCommitHorizontal,
  dispute: AlertOctagon,
  "resolve-dispute": Handshake,
  "confirm-completion": CircleCheck,
};

/**
 * One actionable inbox item. The button navigates to the Agreement Details
 * page — all transactions stay on the lifecycle APIs there.
 */
export function InboxActionCard({ action }: { action: InboxAction }) {
  const Icon = KIND_ICON[action.kind] ?? PenLine;
  return (
    <article className="border border-line bg-surface">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center border border-line bg-canvas">
            <Icon className="h-3.5 w-3.5 text-ink" strokeWidth={2} aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13.5px] font-semibold tracking-tight text-ink">
              {action.actionLabel}
            </p>
            <p className="font-mono text-[11px] text-ink-secondary">
              {action.reference} · v{action.version}
            </p>
          </div>
        </div>
        <StatusBadge state={action.state} size="sm" />
      </div>
      <div className="px-4 py-3">
        <p className="text-[12.5px] leading-relaxed text-ink-secondary">{action.detail}</p>
        <dl className="mt-2.5 flex flex-wrap gap-x-6 gap-y-1.5 text-[11.5px]">
          {action.progress && (
            <div className="flex items-center gap-1.5">
              <dt className="text-ink-faint">Progress</dt>
              <dd className="font-mono font-medium text-ink">
                {action.progress.done}/{action.progress.total}
              </dd>
            </div>
          )}
          {action.value && (
            <div className="flex items-center gap-1.5">
              <dt className="text-ink-faint">Value</dt>
              <dd className="font-mono font-medium text-ink">{formatMicros(action.value.amount)}</dd>
            </div>
          )}
          {action.initiator && (
            <div className="flex items-center gap-1.5">
              <dt className="text-ink-faint">Initiated by</dt>
              <dd className="font-mono text-ink">{shortAddress(action.initiator, 4)}</dd>
            </div>
          )}
          {action.initiatedAt && (
            <div className="flex items-center gap-1.5">
              <dt className="text-ink-faint">Last activity</dt>
              <dd className="text-ink">
                {new Date(action.initiatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })}
              </dd>
            </div>
          )}
        </dl>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-line bg-canvas px-4 py-2.5">
        <p className="min-w-0 flex-1 truncate text-[11.5px] text-ink-secondary">
          {action.others.map((o) => `${o.label} (${titleCase(o.role)})`).join(" · ")}
        </p>
        <Link
          href={`/app/agreements/${action.agreementKey}`}
          className="btn-hard inline-flex shrink-0 items-center gap-1.5 bg-ink px-3 py-1.5 text-[12px] font-medium text-white"
        >
          Open agreement
          <ArrowRight className="h-3 w-3" strokeWidth={2} aria-hidden />
        </Link>
      </div>
    </article>
  );
}

/** Restrained history row for actions the participant has already taken. */
export function CompletedActionRow({ action }: { action: CompletedAction }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2.5 last:border-b-0">
      <CircleCheck className="h-4 w-4 shrink-0 text-accent-deep" strokeWidth={2.2} aria-hidden />
      <span className="text-[12.5px] font-medium text-ink">{action.kindLabel}</span>
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-secondary">
        {action.title} · <span className="font-mono">{action.reference}</span>
      </span>
      <span className="text-[11px] italic text-ink-faint">{action.provenance}</span>
      {action.timestamp && (
        <span className="text-[11px] text-ink-faint">
          {new Date(action.timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
        </span>
      )}
      <Link
        href={`/app/agreements/${action.agreementKey}`}
        className="text-[11.5px] text-info underline-offset-2 hover:underline"
      >
        View
      </Link>
    </li>
  );
}

/** Segmented inbox navigation. Only categories with real operations exist. */
export function InboxTabs({
  categories,
  active,
  onChange,
}: {
  categories: { key: string; label: string; count: number }[];
  active: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Inbox categories">
      {categories.map((c) => (
        <button
          key={c.key}
          role="tab"
          aria-selected={active === c.key}
          type="button"
          onClick={() => onChange(c.key)}
          className={[
            "border px-3 py-1.5 text-[12.5px] font-medium transition-colors",
            active === c.key
              ? "border-line-strong bg-ink text-white"
              : "border-line bg-surface text-ink-secondary hover:border-ink hover:text-ink",
          ].join(" ")}
        >
          {c.label}
          {c.count > 0 && (
            <span
              className={[
                "ml-1.5 font-mono text-[11px]",
                active === c.key ? "text-accent" : "text-ink-faint",
              ].join(" ")}
            >
              {c.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
