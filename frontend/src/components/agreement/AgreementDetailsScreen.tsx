"use client";

import { useState } from "react";
import Link from "next/link";
import { RefreshCw, ArrowLeft } from "lucide-react";
import { AppHeader } from "@/components/shell/AppHeader";
import { DetailSkeleton, ErrorState } from "@/components/ui/States";
import { AgreementHeader } from "@/components/agreement/AgreementHeader";
import { CommercialSummary } from "@/components/agreement/CommercialSummary";
import { ParticipantGrid } from "@/components/agreement/ParticipantCard";
import { LifecycleTimeline } from "@/components/agreement/LifecycleTimeline";
import { VersionHistory } from "@/components/agreement/VersionHistory";
import { TermsComparison } from "@/components/agreement/TermsComparison";
import { CommitmentDisplay } from "@/components/agreement/CommitmentDisplay";
import { OnChainEvidence } from "@/components/agreement/OnChainEvidence";
import { ContextualActionPanel } from "@/components/agreement/ContextualActionPanel";
import { useAgreement } from "@/lib/client/use-agreement";
import { useIdentity } from "@/lib/client/identity";

function SectionHeading({
  kicker,
  title,
  aside,
}: {
  kicker: string;
  title: string;
  aside?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
          {kicker}
        </p>
        <h2 className="mt-0.5 text-[17px] font-semibold tracking-tight text-ink">
          {title}
        </h2>
      </div>
      {aside}
    </div>
  );
}

/**
 * The Agreement Details workspace: identity and state on top, the commercial
 * summary immediately visible, participants as independent authorising
 * entities, the lifecycle spine, version history, on-chain evidence and the
 * contextual action panel.
 */
export function AgreementDetailsScreen({ agreementKey }: { agreementKey: string }) {
  const { address } = useIdentity();
  const { agreement, error, loading, refresh } = useAgreement(
    agreementKey,
    address,
  );
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);

  if (loading && !agreement) {
    return (
      <>
        <AppHeader crumbs={[{ label: "Agreements", href: "/agreements" }, { label: "Loading agreement…" }]} />
        <DetailSkeleton />
      </>
    );
  }

  if (error && !agreement) {
    return (
      <>
        <AppHeader crumbs={[{ label: "Agreements", href: "/agreements" }, { label: "Unavailable" }]} />
        <ErrorState
          title="Agreement unavailable"
          message={error}
          onRetry={() => void refresh()}
        />
      </>
    );
  }

  if (!agreement) return null;

  const shown = selectedVersion ?? agreement.currentVersion;
  const selected = agreement.versions.find((v) => v.version === shown);
  const previous = agreement.versions.find((v) => v.version === shown - 1);

  return (
    <>
      <AppHeader
        crumbs={[
          { label: "Agreements", href: "/agreements" },
          { label: agreement.agreementId },
        ]}
      />

      <main className="pb-16">
        <AgreementHeader agreement={agreement} />

        <div className="px-5 py-6 lg:px-8">
          <Link
            href="/app/agreements"
            className="mb-5 inline-flex items-center gap-1.5 text-[12.5px] text-ink-secondary transition-colors hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            All agreements
          </Link>

          <CommercialSummary agreement={agreement} />

          <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
            {/* Main column */}
            <div className="space-y-8 xl:col-span-2">
              <section>
                <SectionHeading
                  kicker="Parties"
                  title="Participants"
                  aside={
                    <span className="text-[12px] text-ink-secondary">
                      {agreement.participants.length} independent authorising parties
                    </span>
                  }
                />
                <ParticipantGrid agreement={agreement} />
              </section>

              <section>
                <SectionHeading kicker="History" title="Lifecycle" />
                <div className="border border-line bg-surface px-5 py-5">
                  <LifecycleTimeline agreement={agreement} />
                </div>
                {agreement.dataNotes.map((note, i) => (
                  <p key={i} className="mt-2 border border-line bg-canvas px-3 py-2 text-[11.5px] leading-relaxed text-ink-secondary">
                    {note}
                  </p>
                ))}
              </section>

              <section>
                <SectionHeading
                  kicker="Terms"
                  title="Version history"
                  aside={
                    <span className="text-[12px] text-ink-secondary">
                      An amendment creates a new version — previous approvals never carry over
                    </span>
                  }
                />
                <VersionHistory
                  agreement={agreement}
                  selectedVersion={shown}
                  onSelect={setSelectedVersion}
                />

                {selected && previous && (
                  <div className="mt-4">
                    <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
                      What changed · v{previous.version} → v{selected.version}
                    </p>
                    <TermsComparison from={previous} to={selected} />
                  </div>
                )}

                {selected && (
                  <div className="mt-4">
                    <CommitmentDisplay
                      commitment={selected.commitment}
                      label={`Version ${selected.version} commitment`}
                      verified={selected.termsProvenance === "verified-off-chain"}
                    />
                  </div>
                )}
              </section>
            </div>

            {/* Right rail — the actions panel stays visible while the long
                timeline scrolls; evidence stays in normal flow. */}
            <div className="space-y-6">
              <div className="xl:sticky xl:top-[73px]">
                <SectionHeading kicker="Operate" title="Actions" />
                <ContextualActionPanel agreement={agreement} onDone={() => void refresh()} />
              </div>

              <section>
                <SectionHeading kicker="Evidence" title="On-chain records" />
                <OnChainEvidence agreement={agreement} />
              </section>

              <button
                type="button"
                onClick={() => void refresh()}
                className="flex items-center gap-2 border border-line bg-surface px-3 py-2 text-[12px] text-ink-secondary transition-colors hover:border-ink hover:text-ink"
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
                Refresh from chain
              </button>
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
