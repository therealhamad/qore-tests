"use client";

import { Loader2, AlertTriangle, Inbox } from "lucide-react";

/** Pulse block used by the page-shaped skeletons below. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={["animate-pulse rounded-[3px] bg-line/70", className ?? ""].join(" ")}
    />
  );
}

/** Row of metric-card placeholders. */
export function MetricSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div
      aria-hidden
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="border border-line bg-surface p-4">
          <Skeleton className="h-2.5 w-24" />
          <Skeleton className="mt-3 h-7 w-14" />
          <Skeleton className="mt-2.5 h-2.5 w-32" />
        </div>
      ))}
    </div>
  );
}

/** Stacked list-row placeholders (tables, feeds, directories). */
export function ListSkeleton({ rows = 6, className }: { rows?: number; className?: string }) {
  return (
    <div aria-hidden className={["border border-line bg-surface", className ?? ""].join(" ")}>
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className={["flex items-center justify-between gap-4 px-4 py-4", i > 0 ? "border-t border-line" : ""].join(" ")}
        >
          <div className="min-w-0 flex-1">
            <Skeleton className="h-3 w-40 max-w-full" />
            <Skeleton className="mt-2 h-2.5 w-56 max-w-full" />
          </div>
          <Skeleton className="h-5 w-20 shrink-0" />
        </div>
      ))}
    </div>
  );
}

/** Two-column detail-page placeholder: header block, main column, right rail. */
export function DetailSkeleton() {
  return (
    <div aria-hidden className="px-5 py-6 lg:px-8">
      <div className="border border-line bg-surface p-5">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="mt-3 h-7 w-80 max-w-full" />
        <Skeleton className="mt-2.5 h-2.5 w-96 max-w-full" />
      </div>
      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <div className="border border-line bg-surface p-5">
            <Skeleton className="h-2.5 w-20" />
            <div className="mt-4 grid grid-cols-3 gap-3">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          </div>
          <div className="border border-line bg-surface p-5">
            <Skeleton className="h-2.5 w-24" />
            <div className="mt-4 space-y-3">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-8 w-full" />
              ))}
            </div>
          </div>
        </div>
        <div className="space-y-6">
          <div className="border-2 border-ink bg-surface p-5">
            <Skeleton className="h-2.5 w-16" />
            <Skeleton className="mt-3 h-4 w-40" />
            <Skeleton className="mt-2 h-2.5 w-full" />
          </div>
          <div className="border border-line bg-surface p-5">
            <Skeleton className="h-2.5 w-20" />
            <div className="mt-4 space-y-2.5">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-6 w-full" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LoadingState({ label = "Reading chain state…" }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24" role="status">
      <Loader2 className="h-6 w-6 animate-spin text-ink-secondary" strokeWidth={1.8} />
      <p className="text-[13px] text-ink-secondary">{label}</p>
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="mx-auto max-w-md py-20 text-center" role="alert">
      <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center border-2 border-danger/40 bg-danger-surface">
        <AlertTriangle className="h-5 w-5 text-danger" strokeWidth={2} />
      </div>
      <h2 className="text-[16px] font-semibold text-ink">{title}</h2>
      <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-ink-secondary">
        {message}
      </p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="btn-hard mt-6 bg-ink px-4 py-2 text-[13px] font-medium text-white"
        >
          Try again
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center border border-dashed border-line bg-surface px-8 py-16 text-center">
      <Inbox className="mb-3 h-6 w-6 text-ink-faint" strokeWidth={1.6} />
      <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-relaxed text-ink-secondary">
        {message}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
