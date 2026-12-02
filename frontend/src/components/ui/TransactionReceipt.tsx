"use client";

import { CheckCircle2, XCircle, Loader2, ExternalLink } from "lucide-react";
import { CopyButton } from "@/components/shell/Breadcrumbs";
import { shortHash } from "@/lib/format";
import type { ActionPhase } from "@/lib/types";

export interface TxRecord {
  phase: ActionPhase;
  label: string;
  txHash: string | null;
  error?: string | null;
  readBack?: string | null;
  explorerUrl?: string | null;
}

const PHASE_STEPS: { key: ActionPhase; label: string }[] = [
  { key: "review", label: "Review" },
  { key: "signing", label: "Signature" },
  { key: "pending", label: "Broadcast" },
  { key: "confirmed", label: "Confirmed" },
];

/**
 * Transaction receipt: the visible lifecycle of one on-chain action —
 * signature, broadcast, confirmation and state read-back. A transaction is
 * only ever shown as confirmed after the receipt status AND a fresh state
 * read-back agree.
 */
export function TransactionReceipt({ tx }: { tx: TxRecord }) {
  const stepIndex = tx.phase === "error" ? -1 : PHASE_STEPS.findIndex((s) => s.key === tx.phase);

  return (
    <div className="border border-line bg-surface" aria-live="polite">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        {tx.phase === "confirmed" ? (
          <CheckCircle2 className="h-4 w-4 text-accent-deep" strokeWidth={2.2} />
        ) : tx.phase === "error" ? (
          <XCircle className="h-4 w-4 text-danger" strokeWidth={2.2} />
        ) : (
          <Loader2 className="h-4 w-4 animate-spin text-ink-secondary" strokeWidth={2} />
        )}
        <p className="text-[12.5px] font-medium text-ink">{tx.label}</p>
      </div>

      <ol className="flex items-center gap-0 px-4 py-3" aria-label="Transaction progress">
        {PHASE_STEPS.map((step, i) => {
          const done = stepIndex > i || tx.phase === "confirmed";
          const active = stepIndex === i && tx.phase !== "confirmed";
          const failed = tx.phase === "error" && stepIndex === i - 1;
          return (
            <li key={step.key} className="flex flex-1 items-center gap-1.5 last:flex-none">
              <span
                className={[
                  "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[8.5px] font-bold",
                  done
                    ? "border-accent-deep bg-accent text-ink"
                    : active
                      ? "border-ink bg-surface text-ink"
                      : failed
                        ? "border-danger bg-danger-surface text-danger"
                        : "border-line bg-surface text-ink-faint",
                ].join(" ")}
                aria-current={active ? "step" : undefined}
              >
                {done ? "✓" : failed ? "×" : i + 1}
              </span>
              <span
                className={[
                  "text-[10.5px] font-medium",
                  done || active ? "text-ink" : "text-ink-faint",
                ].join(" ")}
              >
                {step.label}
              </span>
              {i < PHASE_STEPS.length - 1 && (
                <span
                  className={[
                    "mx-1 h-px flex-1",
                    done ? "bg-accent-deep" : "bg-line",
                  ].join(" ")}
                  aria-hidden
                />
              )}
            </li>
          );
        })}
      </ol>

      {tx.txHash && (
        <div className="flex items-center gap-2 border-t border-line px-4 py-2.5">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
            Tx
          </span>
          <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink">
            {tx.txHash}
          </code>
          {tx.explorerUrl && (
            <a
              href={`${tx.explorerUrl}/tx/${tx.txHash}`}
              target="_blank"
              rel="noreferrer"
              aria-label="View transaction in explorer"
              className="text-ink-secondary hover:text-ink"
            >
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.8} />
            </a>
          )}
          <CopyButton value={tx.txHash} label="Copy transaction hash" />
        </div>
      )}

      {tx.readBack && (
        <div className="border-t border-line bg-canvas px-4 py-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
            State read-back
          </p>
          <p className="mt-0.5 text-[12px] text-ink">{tx.readBack}</p>
        </div>
      )}

      {tx.error && (
        <div className="border-t border-danger/40 bg-danger-surface px-4 py-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-danger">
            Failed
          </p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-danger">{tx.error}</p>
        </div>
      )}
    </div>
  );
}

export { shortHash };
