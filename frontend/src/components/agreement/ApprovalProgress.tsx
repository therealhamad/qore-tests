"use client";

import type { AgreementVersionView } from "@/lib/types";

/**
 * Approval progress for one version: n of m independent authorisations,
 * rendered as square segments — one per participant, no partial credit.
 */
export function ApprovalProgress({
  version,
  participants,
}: {
  version: AgreementVersionView;
  participants: { address: string; role: string }[];
}) {
  const approved = version.approvals.filter((a) => a.approved);
  return (
    <div
      className="flex items-center gap-3 whitespace-nowrap"
      role="status"
      aria-label={`${approved.length} of ${version.requiredApprovals} approvals recorded`}
    >
      <div className="flex gap-1" aria-hidden>
        {participants.map((p) => {
          const ok = version.approvals.some(
            (a) => a.approved && a.participant.toLowerCase() === p.address.toLowerCase(),
          );
          return (
            <span
              key={p.address}
              title={`${p.role}: ${ok ? "approved" : "pending"}`}
              className={[
                "h-2.5 w-6 border",
                ok ? "border-accent-deep bg-accent" : "border-line bg-surface",
              ].join(" ")}
            />
          );
        })}
      </div>
      <span className="font-mono text-[12px] font-medium text-ink">
        {approved.length}/{version.requiredApprovals}
      </span>
    </div>
  );
}
