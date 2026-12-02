"use client";

import {
  FilePlus2,
  PenLine,
  Zap,
  AlertOctagon,
  Handshake,
  GitCommitHorizontal,
  CircleCheck,
  Flag,
} from "lucide-react";
import { CopyButton } from "@/components/shell/Breadcrumbs";
import { shortAddress, shortHash, titleCase } from "@/lib/format";
import type { AgreementView, LifecycleEvent } from "@/lib/types";

const ICONS: Record<
  LifecycleEvent["type"],
  React.ComponentType<{ className?: string; strokeWidth?: number }>
> = {
  created: FilePlus2,
  approval: PenLine,
  activated: Zap,
  "dispute-opened": AlertOctagon,
  "dispute-resolved": Handshake,
  amended: GitCommitHorizontal,
  "completion-confirmed": CircleCheck,
  completed: Flag,
};

function tone(type: LifecycleEvent["type"]): string {
  switch (type) {
    case "dispute-opened":
      return "border-danger/40 bg-danger-surface text-danger";
    case "dispute-resolved":
      return "border-warning/40 bg-warning-surface text-warning";
    case "completed":
    case "completion-confirmed":
      return "border-line-strong bg-accent text-ink";
    case "activated":
    case "amended":
      return "border-line-strong bg-ink text-white";
    default:
      return "border-line bg-surface text-ink";
  }
}

const PROVENANCE_LABEL: Record<string, string> = {
  "on-chain-log": "on-chain event",
  "indexed-run-record": "indexed run record",
};

/**
 * The agreement's lifecycle as a chronological spine. Every event shows its
 * actor, version, transaction reference and — importantly — where the record
 * comes from (fresh on-chain log vs indexed run record).
 *
 * Consecutive same-type events for the same version (the three individual
 * approvals of a version, the three completion confirmations) are grouped
 * into one node with per-participant sub-rows, so the spine reads as phases
 * rather than a wall of near-identical rows.
 */
export function LifecycleTimeline({ agreement }: { agreement: AgreementView }) {
  const events = agreement.events;
  if (events.length === 0) {
    return (
      <p className="px-1 py-6 text-[13px] text-ink-secondary">
        No lifecycle events recorded for this agreement.
      </p>
    );
  }

  type Group = { event: LifecycleEvent; extra: LifecycleEvent[] };
  const GROUPABLE = new Set(["approval", "completion-confirmed"]);
  const groups: Group[] = [];
  for (const e of events) {
    const prev = groups[groups.length - 1];
    if (
      GROUPABLE.has(e.type) &&
      prev &&
      GROUPABLE.has(prev.event.type) &&
      prev.event.type === e.type &&
      prev.event.version === e.version &&
      prev.event.label === e.label
    ) {
      prev.extra.push(e);
    } else {
      groups.push({ event: e, extra: [] });
    }
  }

  const lastGroupIndex = groups.length - 1;

  return (
    <ol className="relative" aria-label="Agreement lifecycle">
      {/* connecting spine */}
      <span
        className="absolute bottom-5 left-[15px] top-3 w-px bg-line"
        aria-hidden
      />
      {groups.map((group, gi) => {
        const event = group.event;
        const Icon = ICONS[event.type] ?? CircleCheck;
        const last = gi === lastGroupIndex;
        const roleLabel = event.actorRole ? titleCase(event.actorRole) : null;
        const isCurrentVersion =
          event.version != null && event.version === agreement.currentVersion;
        const grouped = group.extra.length > 0;
        return (
          <li key={event.id} className="relative flex gap-4 pb-6 last:pb-0">
            <span
              className={[
                "relative z-10 mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center border",
                tone(event.type),
              ].join(" ")}
              aria-hidden
            >
              <Icon className="h-3.5 w-3.5" strokeWidth={2} />
            </span>

            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <p className="text-[13.5px] font-semibold tracking-tight text-ink">
                  {event.label}
                  {grouped && (
                    <span className="ml-2 font-mono text-[11px] font-medium text-ink-secondary">
                      {group.extra.length + 1} of {agreement.participants.length}
                    </span>
                  )}
                </p>
                {event.version != null && (
                  <span
                    className={[
                      "px-1.5 py-px font-mono text-[10px]",
                      isCurrentVersion
                        ? "border border-line-strong bg-accent font-medium text-ink"
                        : "border border-line bg-canvas text-ink-secondary",
                    ].join(" ")}
                  >
                    v{event.version}
                  </span>
                )}
                {last && (
                  <span className="border border-line bg-canvas px-1.5 py-px text-[10px] font-medium text-ink-secondary">
                    latest
                  </span>
                )}
              </div>

              {grouped ? (
                <ul className="mt-1.5 space-y-1">
                  {[event, ...group.extra].map((e) => {
                    const r = e.actorRole ? titleCase(e.actorRole) : null;
                    return (
                      <li
                        key={e.id}
                        className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-l-2 border-line pl-2.5 text-[12px] text-ink-secondary"
                      >
                        {e.actor ? (
                          <>
                            <span className="font-medium text-ink">{r ?? "Participant"}</span>
                            <span className="font-mono text-[11px] text-ink-faint">
                              {shortAddress(e.actor, 4)}
                            </span>
                          </>
                        ) : (
                          <span>System</span>
                        )}
                        {e.timestamp && (
                          <span>
                            {new Date(e.timestamp).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })}
                          </span>
                        )}
                        <span className="text-[11px] italic text-ink-faint">
                          {PROVENANCE_LABEL[e.provenance] ?? e.provenance}
                        </span>
                        {e.txHash && (
                          <code className="font-mono text-[10.5px] text-ink-faint" title={e.txHash}>
                            {shortHash(e.txHash, 8)}
                          </code>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-ink-secondary">
                    {event.actor ? (
                      <>
                        <span className="font-medium text-ink">{roleLabel ?? "Participant"}</span>
                        <span className="font-mono text-[11px] text-ink-faint">
                          {shortAddress(event.actor, 4)}
                        </span>
                      </>
                    ) : (
                      <span>System</span>
                    )}
                    {event.timestamp && (
                      <>
                        <span className="text-ink-faint">·</span>
                        <span>{new Date(event.timestamp).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })}</span>
                      </>
                    )}
                    <span className="text-ink-faint">·</span>
                    <span className="text-[11px] italic text-ink-faint">
                      {PROVENANCE_LABEL[event.provenance] ?? event.provenance}
                    </span>
                  </p>

                  {event.detail && (
                    <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">
                      {event.detail}
                    </p>
                  )}

                  {event.txHash && (
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <code className="font-mono text-[10.5px] text-ink-faint">
                        {shortHash(event.txHash, 8)}
                      </code>
                      <CopyButton
                        value={event.txHash}
                        label="Copy transaction hash"
                        className="h-5 w-5"
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
