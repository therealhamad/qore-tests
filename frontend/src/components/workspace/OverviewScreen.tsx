"use client";

import Link from "next/link";
import {
  ArrowRight,
  FilePlus2,
  FileSignature,
  CircleCheck,
  AlertOctagon,
  PenLine,
  GitCommitHorizontal,
  Handshake,
  CircleDashed,
} from "lucide-react";
import { AppHeader } from "@/components/shell/AppHeader";
import { PageHeader } from "@/components/workspace/PageHeader";
import { MetricCard } from "@/components/workspace/MetricCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ErrorState, EmptyState, MetricSkeleton, ListSkeleton } from "@/components/ui/States";
import { useAgreements } from "@/lib/client/use-agreements";
import { useIdentity } from "@/lib/client/identity";
import { useNetwork } from "@/lib/client/use-network";
import { usePreferences } from "@/lib/client/preferences";
import { deriveInboxActions, provenanceLabel } from "@/lib/shared/inbox";
import { formatMicros, shortAddress, titleCase } from "@/lib/format";

const EVENT_ICON: Record<string, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  created: FileSignature,
  approval: PenLine,
  activated: CircleCheck,
  "dispute-opened": AlertOctagon,
  "dispute-resolved": Handshake,
  amended: GitCommitHorizontal,
  "completion-confirmed": CircleCheck,
  completed: CircleCheck,
};

export function OverviewScreen() {
  const { connected, address } = useIdentity();
  const { network } = useNetwork();
  const { prefs } = usePreferences();
  const { agreements, error, loading, refresh } = useAgreements(address, prefs.autoRefresh);

  const metrics = {
    total: agreements.length,
    active: agreements.filter((a) => a.state === "Active").length,
    disputed: agreements.filter((a) => a.state === "Disputed").length,
    completed: agreements.filter((a) => a.state === "Completed").length,
    pendingForMe: deriveInboxActions(agreements, address).length,
  };

  const attention = deriveInboxActions(agreements, address);
  const recent = collectRecentEvents(agreements, 8);
  const recentlyUpdated = [...agreements]
    .sort((a, b) => {
      const ta = a.lastActivity?.timestamp ?? a.createdAt ?? "";
      const tb = b.lastActivity?.timestamp ?? b.createdAt ?? "";
      return tb.localeCompare(ta);
    })
    .slice(0, 6);

  return (
    <>
      <AppHeader crumbs={[{ label: "Overview" }]} />
      <PageHeader
        kicker="Workspace"
        title={prefs.displayName ? `${prefs.displayName} — Overview` : "Coordination Overview"}
        description="Multi-party commercial agreements on QoreChain Diana — approvals, disputes, amendments and completion, each authorised independently by every participant."
        action={{ label: "Create agreement", href: "/app/agreements/new", icon: <FilePlus2 className="h-4 w-4" strokeWidth={2} /> }}
        aside={
          <div className="text-right">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Connected as{" "}
              <span className="ml-1 font-sans text-[13px] font-semibold normal-case tracking-normal text-ink">
                {connected ? titleCase(connected.role) : "No participant"}
              </span>
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-ink-secondary">
              {network ? `${network.chainName} · ${network.chainId}` : "…"}
            </p>
          </div>
        }
      />

      <main className="px-5 py-6 lg:px-8">
        {loading && agreements.length === 0 ? (
          <div aria-busy="true">
            <MetricSkeleton />
            <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
              <div className="xl:col-span-2"><ListSkeleton rows={5} /></div>
              <ListSkeleton rows={6} />
            </div>
          </div>
        ) : error && agreements.length === 0 ? (
          <ErrorState title="Workspace unavailable" message={error} onRetry={() => void refresh()} />
        ) : (
          <div className="space-y-8">
            {/* Metrics */}
            <section aria-label="Key metrics">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
                <MetricCard label="Agreements" value={metrics.total} hint="registered on-chain" />
                <MetricCard label="Active" value={metrics.active} hint="fully approved, in force" />
                <MetricCard
                  label="Needs my action"
                  value={connected ? metrics.pendingForMe : "—"}
                  hint={connected ? "approvals, disputes, confirmations" : "connect a participant"}
                  tone={metrics.pendingForMe > 0 ? "accent" : "neutral"}
                />
                <MetricCard label="Disputed" value={metrics.disputed} tone={metrics.disputed > 0 ? "danger" : "neutral"} />
                <MetricCard label="Completed" value={metrics.completed} />
              </div>
              {!connected && (
                <p className="mt-3 border border-line bg-surface px-3.5 py-2.5 text-[12.5px] text-ink-secondary">
                  No participant connected — workspace totals are shown, but
                  participant-specific counts and the attention list need an
                  identity. Use <span className="font-medium text-ink">Connect participant</span> in
                  the top bar.
                </p>
              )}
            </section>

            <div className="grid grid-cols-1 gap-8 xl:grid-cols-3">
              <div className="space-y-8 xl:col-span-2">
                {/* Attention required */}
                <section aria-label="Attention required">
                  <div className="mb-3 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
                        Requires your attention
                      </p>
                      <h2 className="mt-0.5 text-[17px] font-semibold tracking-tight text-ink">
                        {connected ? "Your pending actions" : "Connect to see your actions"}
                      </h2>
                    </div>
                    <Link
                      href="/app/approvals"
                      className="text-[12px] text-ink-secondary underline-offset-2 hover:text-ink hover:underline"
                    >
                      Full inbox
                    </Link>
                  </div>
                  {!connected ? (
                    <EmptyState
                      title="No participant connected"
                      message="Select your participant identity to see the approvals, disputes and confirmations waiting for you."
                    />
                  ) : attention.length === 0 ? (
                    <EmptyState
                      title="Nothing waiting on you"
                      message="You have no pending approvals, disputes or completion confirmations across the workspace."
                    />
                  ) : (
                    <ul className="space-y-2">
                      {attention.slice(0, 5).map((a) => (
                        <li key={`${a.agreementKey}-${a.kind}`}>
                          <Link
                            href={`/app/agreements/${a.agreementKey}`}
                            className="flex items-center gap-3 border border-line bg-surface px-4 py-3 transition-colors hover:border-ink"
                          >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-line bg-canvas">
                              {a.kind === "resolve-dispute" || a.kind === "dispute" ? (
                                <AlertOctagon className="h-4 w-4 text-danger" strokeWidth={2} aria-hidden />
                              ) : a.kind === "confirm-completion" ? (
                                <CircleCheck className="h-4 w-4 text-ink" strokeWidth={2} aria-hidden />
                              ) : (
                                <PenLine className="h-4 w-4 text-ink" strokeWidth={2} aria-hidden />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13.5px] font-semibold text-ink">
                                {a.title}
                                {a.progress ? (
                                  <span className="ml-2 font-mono text-[11px] font-medium text-ink-secondary">
                                    {a.progress.done}/{a.progress.total} approvals
                                  </span>
                                ) : null}
                              </p>
                              <p className="truncate text-[12px] text-ink-secondary">
                                {a.actionLabel} · <span className="font-mono">{a.reference}</span>
                              </p>
                            </div>
                            <StatusBadge state={a.state} size="sm" />
                            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-ink-faint" strokeWidth={2} aria-hidden />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Agreement overview */}
                <section aria-label="Agreement overview">
                  <div className="mb-3 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
                        Registry
                      </p>
                      <h2 className="mt-0.5 text-[17px] font-semibold tracking-tight text-ink">
                        Agreements
                      </h2>
                    </div>
                    <Link
                      href="/app/agreements"
                      className="text-[12px] text-ink-secondary underline-offset-2 hover:text-ink hover:underline"
                    >
                      All agreements
                    </Link>
                  </div>
                  {agreements.length === 0 ? (
                    <EmptyState
                      title="No agreements yet"
                      message="Create the first agreement to start coordinating obligations on-chain."
                      action={
                        <Link
                          href="/app/agreements/new"
                          className="btn-hard inline-flex items-center gap-2 bg-ink px-4 py-2 text-[13px] font-medium text-white"
                        >
                          <FilePlus2 className="h-4 w-4" strokeWidth={2} />
                          Create agreement
                        </Link>
                      }
                    />
                  ) : (
                    <ul className="divide-y divide-line border border-line bg-surface">
                      {recentlyUpdated.map((a) => (
                        <li key={a.key}>
                          <Link
                            href={`/app/agreements/${a.key}`}
                            className="flex flex-col gap-1.5 px-4 py-3 transition-colors hover:bg-canvas sm:flex-row sm:items-center sm:gap-x-4"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13px] font-medium text-ink">{a.title}</p>
                              <p className="font-mono text-[11px] text-ink-secondary">{a.reference}</p>
                            </div>
                            <div className="flex items-center gap-4">
                              <span className="font-mono text-[12px] text-ink">
                                {a.value ? formatMicros(a.value.amount) : "—"}
                              </span>
                              <span className="font-mono text-[12px] text-ink-secondary">v{a.currentVersion}</span>
                              <StatusBadge state={a.state} size="sm" />
                            </div>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              {/* Recent activity */}
              <section aria-label="Recent activity">
                <div className="mb-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
                    Activity
                  </p>
                  <h2 className="mt-0.5 text-[17px] font-semibold tracking-tight text-ink">
                    Recent events
                  </h2>
                </div>
                {recent.length === 0 ? (
                  <EmptyState
                    title="No activity recorded"
                    message="Lifecycle events will appear here as agreements are created, approved, disputed and completed."
                  />
                ) : (
                  <ol className="relative border border-line bg-surface px-4 py-4">
                    <span className="absolute bottom-6 left-[27px] top-8 w-px bg-line" aria-hidden />
                    {recent.map((e) => {
                      const Icon = EVENT_ICON[e.type] ?? CircleDashed;
                      return (
                        <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
                          <span className="relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center border border-line bg-surface">
                            <Icon className="h-3 w-3 text-ink" strokeWidth={2} aria-hidden />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[12.5px] font-medium text-ink">{e.label}</p>
                            <p className="truncate text-[11px] text-ink-secondary">
                              <Link href={`/app/agreements/${e.key}`} className="hover:underline">
                                {e.reference}
                              </Link>
                              {e.actor && (
                                <>
                                  {" · "}
                                  <span className="font-mono">{shortAddress(e.actor, 4)}</span>
                                </>
                              )}
                              {e.timestamp
                                ? ` · ${new Date(e.timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })}`
                                : ""}
                            </p>
                            <p className="mt-0.5">
                              <span className="border border-line bg-canvas px-1 py-px text-[9px] font-medium uppercase tracking-wider text-ink-faint">
                                {provenanceLabel(e.provenance)}
                              </span>
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
                <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
                  Events are shown with their source: live chain-derived events
                  where the node still holds the logs, otherwise indexed records
                  of executed transactions.
                </p>
              </section>
            </div>
          </div>
        )}
      </main>
    </>
  );
}

interface RecentEvent {
  id: string;
  key: string;
  reference: string;
  type: string;
  label: string;
  actor: string | null;
  timestamp: string | null;
  provenance: string;
}

/** Merge the most recent events across agreements, newest first. */
function collectRecentEvents(agreements: import("@/lib/types").AgreementSummary[], limit: number): RecentEvent[] {
  const all: RecentEvent[] = [];
  for (const a of agreements) {
    for (const e of [...a.events].reverse()) {
      all.push({
        id: `${a.key}-${e.id}`,
        key: a.key,
        reference: a.reference ?? a.agreementId,
        type: e.type,
        label: e.label,
        actor: e.actor,
        timestamp: e.timestamp,
        provenance: e.provenance,
      });
    }
  }
  return all
    .sort((x, y) => (y.timestamp ?? "").localeCompare(x.timestamp ?? ""))
    .slice(0, limit);
}
