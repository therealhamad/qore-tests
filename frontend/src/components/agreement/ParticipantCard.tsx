"use client";

import { Check, CircleDashed, KeyRound, CircleCheck } from "lucide-react";
import { CopyButton } from "@/components/shell/Breadcrumbs";
import { shortAddress, titleCase } from "@/lib/format";
import type { AgreementView, ParticipantView } from "@/lib/types";

/**
 * One independent participant. The layout deliberately reads as a separate
 * authorising entity: each party approves, confirms and holds its own
 * post-quantum key — nothing is shared.
 */
export function ParticipantCard({
  participant,
  showCompletion,
}: {
  participant: ParticipantView;
  showCompletion: boolean;
}) {
  return (
    <article
      className={[
        "border bg-surface",
        participant.isConnected ? "border-line-strong shadow-hard-sm" : "border-line",
      ].join(" ")}
      aria-label={`Participant ${participant.role}`}
    >
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
            {titleCase(participant.role)}
          </p>
          <p className="mt-0.5 truncate text-[14px] font-semibold tracking-tight text-ink">
            {participant.displayName ?? titleCase(participant.role)}
          </p>
        </div>
        {participant.isConnected && (
          <span className="shrink-0 border border-line-strong bg-accent px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-ink">
            You
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 px-4 py-2.5">
        <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink-secondary" title={participant.address}>
          {shortAddress(participant.address)}
        </code>
        <CopyButton value={participant.address} label={`Copy ${participant.role} address`} />
      </div>

      <dl className="space-y-2 border-t border-line px-4 py-3 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-ink-secondary">Version approval</dt>
          <dd
            className={[
              "flex items-center gap-1 font-medium",
              participant.approvedCurrentVersion ? "text-ink" : "text-warning",
            ].join(" ")}
          >
            {participant.approvedCurrentVersion ? (
              <>
                <Check className="h-3.5 w-3.5 text-accent-deep" strokeWidth={2.6} aria-hidden />
                Approved
              </>
            ) : (
              <>
                <CircleDashed className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                Pending
              </>
            )}
          </dd>
        </div>

        {showCompletion && (
          <div className="flex items-center justify-between gap-2">
            <dt className="text-ink-secondary">Completion</dt>
            <dd
              className={[
                "flex items-center gap-1 font-medium",
                participant.confirmedCurrentVersion ? "text-ink" : "text-ink-faint",
              ].join(" ")}
            >
              {participant.confirmedCurrentVersion ? (
                <>
                  <CircleCheck className="h-3.5 w-3.5 text-accent-deep" strokeWidth={2.2} aria-hidden />
                  Confirmed
                </>
              ) : (
                <>
                  <CircleDashed className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                  Not confirmed
                </>
              )}
            </dd>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <dt className="flex items-center gap-1 text-ink-secondary">
            <KeyRound className="h-3.5 w-3.5 text-ink-faint" strokeWidth={1.8} aria-hidden />
            PQC key
          </dt>
          <dd
            className={[
              "font-medium",
              participant.pqc == null
                ? "text-ink-faint"
                : participant.pqc.registered && participant.pqc.possessionProven
                  ? "text-ink"
                  : "text-warning",
            ].join(" ")}
          >
            {participant.pqc == null
              ? "Unknown"
              : participant.pqc.registered && participant.pqc.possessionProven
                ? "Registered · proven"
                : participant.pqc.registered
                  ? "Registered"
                  : "Not registered"}
          </dd>
        </div>
      </dl>
    </article>
  );
}

export function ParticipantGrid({ agreement }: { agreement: AgreementView }) {
  const showCompletion =
    agreement.state === "Active" || agreement.state === "Completed";
  return (
    <section aria-label="Agreement participants">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {agreement.participants.map((p) => (
          <ParticipantCard key={p.address} participant={p} showCompletion={showCompletion} />
        ))}
      </div>
    </section>
  );
}
