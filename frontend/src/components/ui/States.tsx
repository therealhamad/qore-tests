"use client";

import { Loader2, AlertTriangle, Inbox } from "lucide-react";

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
