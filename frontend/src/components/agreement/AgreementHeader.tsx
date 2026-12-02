"use client";

import { CalendarClock, GitBranch } from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CopyButton } from "@/components/shell/Breadcrumbs";
import { formatDateTime } from "@/lib/format";
import type { AgreementView } from "@/lib/types";

/**
 * Agreement identity: ID, external reference, title, live status, version,
 * creation timestamp and network. The action area lives in the contextual
 * action panel; this header is pure identity and state.
 */
export function AgreementHeader({ agreement }: { agreement: AgreementView }) {
  return (
    <section className="border-b-2 border-line-strong bg-surface">
      <div className="px-5 py-6 lg:px-8 lg:py-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-[12px] font-medium tracking-tight text-ink-secondary">
                {agreement.agreementId}
              </span>
              {agreement.reference && agreement.reference !== agreement.agreementId && (
                <>
                  <span className="text-ink-faint">·</span>
                  <span className="text-[12px] text-ink-secondary">
                    Ref {agreement.reference}
                  </span>
                </>
              )}
              {agreement.category && (
                <span className="border border-line bg-canvas px-1.5 py-px text-[10px] font-medium uppercase tracking-wider text-ink-secondary">
                  {agreement.category}
                </span>
              )}
              <CopyButton value={agreement.agreementId} label="Copy agreement ID" />
            </div>
            <h1 className="mt-2 text-[26px] font-semibold leading-tight tracking-tight text-ink lg:text-[32px]">
              {agreement.title}
            </h1>
            {agreement.description && (
              <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-ink-secondary">
                {agreement.description}
              </p>
            )}
          </div>

          <div className="flex flex-col items-end gap-2.5">
            <StatusBadge state={agreement.state} />
            <div className="flex items-center gap-2 text-[12px] text-ink-secondary">
              <GitBranch className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
              <span>
                Version <span className="font-semibold text-ink">{agreement.currentVersion}</span>
              </span>
            </div>
          </div>
        </div>

        <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-2 text-[12.5px]">
          <div className="flex items-center gap-1.5">
            <CalendarClock className="h-3.5 w-3.5 text-ink-faint" strokeWidth={1.8} aria-hidden />
            <dt className="text-ink-secondary">Created</dt>
            <dd className="font-medium text-ink">{formatDateTime(agreement.createdAt)}</dd>
          </div>
          <div className="flex items-center gap-1.5">
            <dt className="text-ink-secondary">Network</dt>
            <dd className="font-mono font-medium text-ink">
              {agreement.network.chainName} · {agreement.network.chainId}
            </dd>
          </div>
          <div className="flex items-center gap-1.5">
            <dt className="text-ink-secondary">Agreement key</dt>
            <dd className="font-mono font-medium text-ink">#{agreement.key}</dd>
          </div>
        </dl>

        {agreement.state === "Disputed" && agreement.disputeReason && (
          <div className="mt-5 border border-danger/40 bg-danger-surface px-3.5 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-danger">
              Open dispute · instance #{agreement.disputeNonce}
            </p>
            <p className="mt-0.5 font-mono text-[12px] text-danger">
              {agreement.disputeReason}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
