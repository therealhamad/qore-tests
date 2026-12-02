"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { RefreshCw, Search, ChevronDown } from "lucide-react";
import { AppHeader } from "@/components/shell/AppHeader";
import { PageHeader } from "@/components/workspace/PageHeader";
import { LoadingState, ErrorState, EmptyState } from "@/components/ui/States";
import { CopyButton } from "@/components/shell/Breadcrumbs";
import { useAgreements } from "@/lib/client/use-agreements";
import { useIdentity } from "@/lib/client/identity";
import {
  collectActivity,
  filterActivity,
  provenanceTier,
  ACTIVITY_CATEGORIES,
  type ActivityCategory,
  type ActivityItem,
} from "@/lib/shared/activity";
import { shortAddress, titleCase } from "@/lib/format";
import { useNetwork } from "@/lib/client/use-network";

export function ActivityScreen() {
  const { connected, address } = useIdentity();
  const { network } = useNetwork();
  const { agreements, error, loading, refresh } = useAgreements(address);
  const [category, setCategory] = useState<ActivityCategory>("all");
  const [query, setQuery] = useState("");
  const [participant, setParticipant] = useState<string>("");

  const all = useMemo(() => collectActivity(agreements), [agreements]);
  const filtered = useMemo(
    () =>
      filterActivity(all, {
        category,
        query,
        participant: participant || null,
      }),
    [all, category, query, participant],
  );

  const participantOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agreements) {
      for (const p of a.participants) {
        map.set(p.address, p.displayName ?? titleCase(p.role));
      }
    }
    return [...map.entries()];
  }, [agreements]);

  const dated = all.filter((e) => e.timestamp).length;
  const undated = all.length - dated;

  return (
    <>
      <AppHeader crumbs={[{ label: "Activity" }]} />
      <PageHeader
        kicker="System"
        title="Activity"
        description="A chronological record of what has happened across the workspace. Every event carries its source: live on-chain events where the node still holds the logs, records captured when actions were executed, or indexed records of the original POC run."
        aside={
          <div className="text-right">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Records
            </p>
            <p className="text-[20px] font-semibold leading-none text-ink">
              {loading && all.length === 0 ? "…" : all.length}
            </p>
            <p className="text-[10.5px] text-ink-faint">
              {undated > 0 ? `${dated} dated · ${undated} undated` : "all dated"}
            </p>
          </div>
        }
      />

      <main className="px-5 py-6 lg:px-8">
        {loading && all.length === 0 ? (
          <LoadingState label="Collecting activity from contract reads and indexed records…" />
        ) : error && all.length === 0 ? (
          <ErrorState title="Activity unavailable" message={error} onRetry={() => void refresh()} />
        ) : (
          <div className="space-y-4">
            {/* Filters */}
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative">
                <span className="sr-only">Search activity</span>
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-faint"
                  strokeWidth={1.8}
                  aria-hidden
                />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search reference, title, actor, tx…"
                  className="w-[240px] border border-line bg-surface py-2 pl-8 pr-3 text-[12.5px] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
                />
              </label>
              {ACTIVITY_CATEGORIES.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setCategory(c.key)}
                  aria-pressed={category === c.key}
                  className={[
                    "border px-3 py-1.5 text-[12px] font-medium transition-colors",
                    category === c.key
                      ? "border-line-strong bg-ink text-white"
                      : "border-line bg-surface text-ink-secondary hover:border-ink hover:text-ink",
                  ].join(" ")}
                >
                  {c.label}
                </button>
              ))}
              <select
                aria-label="Filter by participant"
                value={participant}
                onChange={(e) => setParticipant(e.target.value)}
                className="border border-line bg-surface px-2.5 py-2 text-[12.5px] text-ink focus:border-ink focus:outline-none"
              >
                <option value="">All participants</option>
                {participantOptions.map(([addr, label]) => (
                  <option key={addr} value={addr}>
                    {label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void refresh()}
                aria-label="Refresh activity"
                className="ml-auto flex items-center gap-1.5 whitespace-nowrap border border-line bg-surface px-3 py-2 text-[12px] text-ink-secondary transition-colors hover:border-ink hover:text-ink"
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            </div>

            {all.length === 0 ? (
              <EmptyState
                title="No activity recorded"
                message="Lifecycle events will appear here as agreements are created and progressed. The registry currently has no recorded events this application can access."
              />
            ) : filtered.length === 0 ? (
              <EmptyState
                title="No matching activity"
                message="No events match the current filters. Clear the search or switch categories."
              />
            ) : (
              <ul className="divide-y divide-line border border-line bg-surface">
                {filtered.map((e) => (
                  <ActivityRow key={e.id} event={e} network={network} />
                ))}
              </ul>
            )}

            <p className="text-[11px] leading-relaxed text-ink-faint">
              Why some events are only indexed records: the Diana node prunes
              old block history, so events from before the prune horizon can no
              longer be read as on-chain logs. For those, the workspace shows
              the transaction references recorded when the actions were executed
              or by the original POC run — never presented as live chain reads.
            </p>
          </div>
        )}
      </main>
    </>
  );
}

function ActivityRow({
  event,
  network,
}: {
  event: ActivityItem;
  network: ReturnType<typeof useNetwork>["network"];
}) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left transition-colors hover:bg-canvas"
      >
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-ink">{event.label}</p>
          <p className="truncate text-[11.5px] text-ink-secondary">
            <span className="font-mono">{event.agreementReference}</span> · {event.agreementTitle}
            {event.version != null ? ` · v${event.version}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11.5px]">
          {event.actor && (
            <span className="font-mono text-ink-secondary">{shortAddress(event.actor, 4)}</span>
          )}
          <span
            className={[
              "border px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-wider",
              event.provenance === "on-chain-log"
                ? "border-accent-deep text-ink"
                : event.provenance === "application-record"
                  ? "border-line text-ink-secondary"
                  : "border-line text-ink-faint",
            ].join(" ")}
          >
            {provenanceTier(event.provenance)}
          </span>
          <span className="w-[92px] text-right text-ink-faint">
            {event.timestamp
              ? new Date(event.timestamp).toLocaleString("en-US", {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                })
              : "undated"}
          </span>
          <ChevronDown
            className={["h-4 w-4 text-ink-faint transition-transform", open ? "rotate-180" : ""].join(" ")}
            strokeWidth={2}
            aria-hidden
          />
        </div>
      </button>

      {open && (
        <div className="border-t border-line bg-canvas px-4 py-3">
          <dl className="grid grid-cols-1 gap-x-8 gap-y-1.5 text-[12px] sm:grid-cols-2">
            <Detail label="Event type" value={event.type} mono />
            <Detail label="Agreement key" value={`#${event.agreementKey}`} mono />
            <Detail label="Agreement" value={`${event.agreementTitle} (${event.agreementReference})`} />
            <Detail label="Version" value={event.version != null ? `v${event.version}` : "not version-specific"} mono />
            <Detail
              label="Participant"
              value={
                event.actor
                  ? `${event.actorRole ? titleCase(event.actorRole) + " · " : ""}${event.actor}`
                  : "system / not attributed"
              }
              mono
            />
            <Detail label="Timestamp" value={event.timestamp ?? "not available for this record"} mono />
            <Detail label="Provenance" value={provenanceTier(event.provenance)} />
            <Detail label="Network" value={network ? `${network.chainName} · EVM ${network.chainId}` : "—"} mono />
            <Detail label="Registry contract" value={network?.registryAddress ?? "—"} mono />
            <Detail label="Detail" value={event.detail ?? "—"} />
          </dl>
          {event.txHash && (
            <div className="mt-2.5 flex items-center gap-2 border border-line bg-surface px-3 py-2">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                Transaction
              </span>
              <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-ink">{event.txHash}</code>
              <CopyButton value={event.txHash} label="Copy transaction hash" className="h-5 w-5" />
            </div>
          )}
          {!event.txHash && (
            <p className="mt-2.5 text-[11px] italic text-ink-faint">
              No transaction reference is available for this record — the
              application does not invent one.
            </p>
          )}
          <div className="mt-2.5 flex items-center justify-between">
            <span className="text-[11px] text-ink-faint">
              Commitment values are shown on the agreement&apos;s version history.
            </span>
            <Link
              href={`/agreements/${event.agreementKey}`}
              className="text-[12px] font-medium text-info underline-offset-2 hover:underline"
            >
              Open agreement →
            </Link>
          </div>
        </div>
      )}
    </li>
  );
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-ink-faint">{label}</dt>
      <dd className={["min-w-0 break-all text-right text-ink", mono ? "font-mono text-[11px]" : ""].join(" ")}>
        {value}
      </dd>
    </div>
  );
}
