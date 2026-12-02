"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { FilePlus2, RefreshCw } from "lucide-react";
import { AppHeader } from "@/components/shell/AppHeader";
import { PageHeader } from "@/components/workspace/PageHeader";
import {
  AgreementTable,
  AgreementFilters,
  SearchInput,
} from "@/components/workspace/AgreementTable";
import { ErrorState, ListSkeleton } from "@/components/ui/States";
import { useAgreements } from "@/lib/client/use-agreements";
import { useIdentity } from "@/lib/client/identity";
import { usePreferences } from "@/lib/client/preferences";
import {
  DEFAULT_FILTERS,
  type AgreementFiltersState,
} from "@/lib/shared/filters";
import { titleCase } from "@/lib/format";

export function AgreementsScreen() {
  const { connected } = useIdentity();
  const { prefs, ready } = usePreferences();
  const { agreements, error, loading, refresh } = useAgreements(
    connected?.address ?? null,
    prefs.autoRefresh,
  );
  const [filters, setFilters] = useState<AgreementFiltersState>({
    ...DEFAULT_FILTERS,
    sort: ready ? prefs.defaultSort : DEFAULT_FILTERS.sort,
  });
  // Adopt the saved sort once preferences have loaded from storage.
  useEffect(() => {
    if (ready) setFilters((f) => ({ ...f, sort: prefs.defaultSort }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const participantOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agreements) {
      for (const p of a.participants) {
        map.set(p.address, p.displayName ?? titleCase(p.role));
      }
    }
    return [...map.entries()].map(([address, label]) => ({ address, label }));
  }, [agreements]);

  return (
    <>
      <AppHeader crumbs={[{ label: "Agreements" }]} />
      <PageHeader
        kicker="Workspace"
        title="Agreements"
        description="Every agreement registered on the CoordinationRegistry, with its live lifecycle state and commitment-verified commercial value."
        action={{ label: "Create agreement", href: "/app/agreements/new", icon: <FilePlus2 className="h-4 w-4" strokeWidth={2} /> }}
        aside={
          <div className="text-right">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Registered
            </p>
            <p className="text-[20px] font-semibold leading-none text-ink">
              {loading && agreements.length === 0 ? "…" : agreements.length}
            </p>
          </div>
        }
      />

      <main className="px-5 py-6 lg:px-8">
        {loading && agreements.length === 0 ? (
          <ListSkeleton rows={6} aria-label="Loading agreements" />
        ) : error && agreements.length === 0 ? (
          <ErrorState title="Registry unavailable" message={error} onRetry={() => void refresh()} />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SearchInput
                label="Search agreements"
                value={filters.query}
                onChange={(query) => setFilters({ ...filters, query })}
                placeholder="Search reference, title, party…"
              />
              <div className="flex items-center gap-3">
                <AgreementFilters
                  filters={filters}
                  onChange={setFilters}
                  participants={participantOptions}
                />
                <button
                  type="button"
                  onClick={() => void refresh()}
                  className="flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-[12px] text-ink-secondary transition-colors hover:border-ink hover:text-ink"
                >
                  <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
                  Refresh
                </button>
              </div>
            </div>

            <AgreementTable agreements={agreements} filters={filters} density={prefs.density} />

            <p className="text-[11px] leading-relaxed text-ink-faint">
              Values are shown only where the application-side terms record
              verifies against the on-chain commitment. Statuses are live
              contract reads.
            </p>
          </div>
        )}
      </main>
    </>
  );
}
