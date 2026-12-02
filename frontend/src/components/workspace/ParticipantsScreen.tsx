"use client";

import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { AppHeader } from "@/components/shell/AppHeader";
import { PageHeader } from "@/components/workspace/PageHeader";
import { ParticipantDirectoryCard } from "@/components/workspace/ParticipantDirectory";
import { LoadingState, ErrorState, EmptyState } from "@/components/ui/States";
import { useIdentity } from "@/lib/client/identity";
import { useNetwork } from "@/lib/client/use-network";
import { fetchParticipantsDirectory } from "@/lib/client/api";
import type { ParticipantDirectoryEntry } from "@/lib/types";

export function ParticipantsScreen() {
  const { connected, address } = useIdentity();
  const { network } = useNetwork();
  const [participants, setParticipants] = useState<ParticipantDirectoryEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      setParticipants(await fetchParticipantsDirectory());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load participants");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <AppHeader crumbs={[{ label: "Participants" }]} />
      <PageHeader
        kicker="Workspace"
        title="Participants"
        description="Who is configured in this workspace, whether their post-quantum identity is correctly registered, and which agreements they hold which roles in. Roles are per agreement — a participant can be a buyer in one and an inspector in another."
        aside={
          <div className="text-right">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Identities · network
            </p>
            <p className="text-[20px] font-semibold leading-none text-ink">
              {loading && participants.length === 0 ? "…" : participants.length}
            </p>
            <p className="font-mono text-[11px] text-ink-secondary">
              {network ? `${network.chainName} · ${network.chainId}` : "…"}
            </p>
          </div>
        }
      />

      <main className="px-5 py-6 lg:px-8">
        {loading && participants.length === 0 ? (
          <LoadingState label="Reading participant identities and verifier status…" />
        ) : error && participants.length === 0 ? (
          <ErrorState title="Directory unavailable" message={error} onRetry={() => void load()} />
        ) : participants.length === 0 ? (
          <EmptyState
            title="No participants configured"
            message="The server keystore holds no demo identities. Configure participants in the POC keystore to use the workspace."
          />
        ) : (
          <div className="space-y-3">
            {participants.map((p) => (
              <ParticipantDirectoryCard
                key={p.address}
                participant={p}
                isConnected={address?.toLowerCase() === p.address.toLowerCase()}
              />
            ))}
            <p className="flex items-center gap-1.5 pt-1 text-[11px] leading-relaxed text-ink-faint">
              <Users className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
              Registration and proof-of-possession status come from live reads of
              the PqcVerifier on QoreChain Diana — an identity is only shown as
              cryptographically ready when the verifier confirms it.
            </p>
          </div>
        )}
      </main>
    </>
  );
}
