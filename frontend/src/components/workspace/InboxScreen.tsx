"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { UserCircle2, Inbox } from "lucide-react";
import { AppHeader } from "@/components/shell/AppHeader";
import { PageHeader } from "@/components/workspace/PageHeader";
import { InboxActionCard, CompletedActionRow, InboxTabs } from "@/components/workspace/Inbox";
import { LoadingState, ErrorState, EmptyState } from "@/components/ui/States";
import { useAgreements } from "@/lib/client/use-agreements";
import { useIdentity } from "@/lib/client/identity";
import {
  deriveInboxActions,
  deriveCompletedActions,
  filterInbox,
  type InboxCategory,
} from "@/lib/shared/inbox";
import { titleCase } from "@/lib/format";

const TABS: { key: InboxCategory; label: string }[] = [
  { key: "all", label: "All actions" },
  { key: "approvals", label: "Awaiting my approval" },
  { key: "disputes", label: "Disputes" },
  { key: "amendments", label: "Amendments" },
  { key: "completions", label: "Completion confirmations" },
  { key: "completed", label: "Completed actions" },
];

export function InboxScreen() {
  const { connected, address } = useIdentity();
  const { agreements, error, loading, refresh } = useAgreements(address);
  const [tab, setTab] = useState<InboxCategory>("all");

  const allActions = useMemo(
    () => deriveInboxActions(agreements, address),
    [agreements, address],
  );
  const completed = useMemo(
    () => deriveCompletedActions(agreements, address),
    [agreements, address],
  );

  const tabCounts = useMemo(
    () =>
      TABS.map((t) => {
        const { actions, completed: done } = filterInbox(allActions, completed, t.key);
        return { ...t, count: t.key === "completed" ? done.length : actions.length };
      }),
    [allActions, completed],
  );

  const { actions, completed: completedForTab } = filterInbox(allActions, completed, tab);

  return (
    <>
      <AppHeader crumbs={[{ label: "Approvals & Inbox" }]} />
      <PageHeader
        kicker="Workspace"
        title="Approvals & Inbox"
        description="What you are expected to review or authorise. Every action opens the Agreement Details page — approvals, dispute resolutions and completion confirmations are always executed there, through the contract-backed lifecycle."
        aside={
          connected ? (
            <div className="text-right">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                Inbox for
              </p>
              <p className="text-[13px] font-medium text-ink">{titleCase(connected.role)}</p>
              <p className="font-mono text-[11px] text-ink-secondary">
                {allActions.length} pending action{allActions.length === 1 ? "" : "s"}
              </p>
            </div>
          ) : undefined
        }
      />

      <main className="px-5 py-6 lg:px-8">
        {loading && agreements.length === 0 ? (
          <LoadingState label="Checking your pending actions…" />
        ) : error && agreements.length === 0 ? (
          <ErrorState title="Inbox unavailable" message={error} onRetry={() => void refresh()} />
        ) : !connected || !address ? (
          <div className="mx-auto max-w-md py-16 text-center" role="alert">
            <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center border-2 border-line bg-surface">
              <UserCircle2 className="h-5 w-5 text-ink-secondary" strokeWidth={1.8} />
            </div>
            <h2 className="text-[16px] font-semibold text-ink">Select your participant identity</h2>
            <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-ink-secondary">
              The inbox is personal: it lists the approvals, disputes and
              completion confirmations that wait on the connected participant.
              Use <span className="font-medium text-ink">Connect participant</span> in
              the top bar to continue.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <InboxTabs categories={tabCounts} active={tab} onChange={(k) => setTab(k as InboxCategory)} />

            {tab === "completed" ? (
              completedForTab.length === 0 ? (
                <EmptyState
                  title="No completed actions yet"
                  message="Actions you have taken — approvals, confirmations, dispute participation — will be listed here."
                />
              ) : (
                <ul className="border border-line bg-surface">
                  {completedForTab.map((a, i) => (
                    <CompletedActionRow key={`${a.agreementKey}-${a.txHash ?? i}`} action={a} />
                  ))}
                </ul>
              )
            ) : actions.length === 0 ? (
              <EmptyState
                title="Nothing waiting on you"
                message="You have no pending actions in this category. The inbox updates from live contract state."
                action={
                  <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-secondary">
                    <Inbox className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
                    All caught up
                  </span>
                }
              />
            ) : (
              <div className="space-y-3">
                {actions.map((a) => (
                  <InboxActionCard key={`${a.agreementKey}-${a.kind}`} action={a} />
                ))}
              </div>
            )}

            <p className="text-[11px] leading-relaxed text-ink-faint">
              Eligibility shown here is derived from live contract state for
              guidance; the backend re-verifies membership and contract state on
              every action.{" "}
              <Link href="/agreements" className="underline-offset-2 hover:underline">
                Back to all agreements
              </Link>
            </p>
          </div>
        )}
      </main>
    </>
  );
}
