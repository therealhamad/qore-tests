"use client";

import { useEffect, useRef } from "react";
import { X, PenLine, ShieldCheck } from "lucide-react";

export interface ConfirmationDialogProps {
  open: boolean;
  title: string;
  /** What will happen, in plain operational language. */
  description: string;
  /** The exact on-chain call, shown technically. */
  call?: { contract?: string; function: string; args: string[] };
  /** The exact bytes that will be ML-DSA-signed, when applicable. */
  signedMessage?: { label: string; preview: string };
  /** Optional review content (e.g. the exact terms being approved). */
  children?: React.ReactNode;
  confirmLabel?: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Review/confirmation step for every on-chain action. Nothing is sent before
 * this dialog is explicitly confirmed.
 */
export function ConfirmationDialog({
  open,
  title,
  description,
  call,
  signedMessage,
  children,
  confirmLabel = "Confirm and sign",
  busy,
  error,
  onConfirm,
  onCancel,
}: ConfirmationDialogProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    document.addEventListener("keydown", onKey);
    ref.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <button
        aria-label="Cancel"
        className="absolute inset-0 bg-ink/50"
        onClick={() => !busy && onCancel()}
        tabIndex={-1}
      />
      <div
        ref={ref}
        tabIndex={-1}
        className="panel-hard relative w-full max-w-lg bg-surface outline-none"
      >
        <div className="flex items-center justify-between border-b-2 border-line-strong px-5 py-3.5">
          <h2 className="text-[15px] font-semibold tracking-tight text-ink">{title}</h2>
          <button
            type="button"
            onClick={() => !busy && onCancel()}
            aria-label="Close dialog"
            className="p-1 text-ink-secondary transition-colors hover:text-ink"
            disabled={busy}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <p className="text-[13.5px] leading-relaxed text-ink-secondary">{description}</p>

          {children}
          {call && (
            <div className="border border-line bg-canvas px-3.5 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                On-chain call
              </p>
              <p className="mt-1.5 font-mono text-[12px] text-ink">
                {call.function}
              </p>
              <ul className="mt-1.5 space-y-1">
                {call.args.map((arg, i) => (
                  <li key={i} className="flex items-baseline gap-2">
                    <span className="dotline min-w-0 flex-1 truncate font-mono text-[11px] text-ink-secondary">
                      {arg}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {signedMessage && (
            <div className="border border-line bg-canvas px-3.5 py-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                <PenLine className="h-3 w-3" strokeWidth={2} />
                {signedMessage.label}
              </p>
              <p className="mt-1.5 break-all font-mono text-[10.5px] leading-relaxed text-ink-secondary">
                {signedMessage.preview}
              </p>
            </div>
          )}

          {error && (
            <p className="border border-danger/40 bg-danger-surface px-3 py-2 text-[12.5px] leading-relaxed text-danger" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-line bg-canvas px-5 py-3.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:border-ink disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="btn-hard flex items-center gap-2 bg-ink px-4 py-2 text-[13px] font-medium text-white"
          >
            <ShieldCheck className="h-4 w-4" strokeWidth={2} />
            {busy ? "Signing…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
