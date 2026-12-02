"use client";

import { Check, CircleDashed, CircleCheck } from "lucide-react";
import { CopyButton } from "@/components/shell/Breadcrumbs";
import { ApprovalProgress } from "./ApprovalProgress";
import { formatMicros, shortHash } from "@/lib/format";
import type { AgreementView, AgreementVersionView } from "@/lib/types";

/**
 * Version history panel. Makes it visually obvious that an amendment creates a
 * NEW version: versions are listed as separate commitment records and old
 * approvals are shown only against the version they were given for.
 */
export function VersionHistory({
  agreement,
  selectedVersion,
  onSelect,
}: {
  agreement: AgreementView;
  selectedVersion: number;
  onSelect: (version: number) => void;
}) {
  return (
    <div className="space-y-2" role="tablist" aria-label="Agreement versions">
      {agreement.versions.map((v) => {
        const selected = v.version === selectedVersion;
        const fullyApproved =
          v.approvalCount >= v.requiredApprovals && v.requiredApprovals > 0;
        return (
          <div
            key={v.version}
            role="tab"
            aria-selected={selected}
            className={[
              "border transition-colors",
              selected
                ? "border-line-strong bg-surface shadow-hard-sm"
                : "border-line bg-surface hover:border-ink",
            ].join(" ")}
          >
            <button
              type="button"
              onClick={() => onSelect(v.version)}
              className="w-full px-4 py-3 text-left"
            >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span
                  className={[
                    "flex h-7 w-7 items-center justify-center border font-mono text-[12px] font-bold",
                    v.isCurrent
                      ? "border-line-strong bg-ink text-white"
                      : "border-line bg-canvas text-ink-secondary",
                  ].join(" ")}
                >
                  {v.version}
                </span>
                <div>
                  <p className="text-[13px] font-semibold text-ink">
                    {v.terms
                      ? `${v.terms.quantity.toLocaleString("en-US")} units · ${formatMicros(
                          (BigInt(v.terms.unitPriceMicros) * BigInt(v.terms.quantity)).toString(),
                        )}`
                      : `Commitment ${shortHash(v.commitment, 6)}`}
                  </p>
                  <p className="text-[11.5px] text-ink-secondary">
                    {v.version === 1
                      ? "Original commitment"
                      : `Amended commitment · supersedes v${v.version - 1}`}
                  </p>
                </div>
              </div>
              <div className="flex flex-col items-end gap-1.5">
                {v.isCurrent ? (
                  <span className="border border-line-strong bg-accent px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-ink">
                    Current
                  </span>
                ) : (
                  <span className="border border-line bg-canvas px-1.5 py-0.5 text-[9.5px] font-medium uppercase tracking-wider text-ink-faint">
                    Superseded
                  </span>
                )}
                <ApprovalProgress
                  version={v}
                  participants={agreement.participants.map((p) => ({
                    address: p.address,
                    role: p.role,
                  }))}
                />
              </div>
            </div>

            </button>

            {selected && (
              <div className="px-4 pb-3">
                <VersionDetail version={v} fullyApproved={fullyApproved} agreement={agreement} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function VersionDetail({
  version,
  fullyApproved,
  agreement,
}: {
  version: AgreementVersionView;
  fullyApproved: boolean;
  agreement: AgreementView;
}) {
  return (
    <div className="border-t border-line pt-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
          Commitment (SHAKE-256)
        </p>
        <div className="flex items-center gap-1.5">
          <code className="font-mono text-[10.5px] text-ink-secondary">
            {shortHash(version.commitment, 10)}
          </code>
          <CopyButton value={version.commitment} label="Copy commitment hash" className="h-5 w-5" />
        </div>
      </div>

      <p className="mt-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
        Approvals recorded for THIS version
      </p>
      <ul className="mt-1.5 space-y-1">
        {agreement.participants.map((p) => {
          const ok = version.approvals.some(
            (a) => a.approved && a.participant.toLowerCase() === p.address.toLowerCase(),
          );
          return (
            <li key={p.address} className="flex items-center justify-between gap-2 text-[12px]">
              <span className="flex items-center gap-1.5 text-ink-secondary">
                {ok ? (
                  <Check className="h-3.5 w-3.5 text-accent-deep" strokeWidth={2.6} aria-hidden />
                ) : (
                  <CircleDashed className="h-3.5 w-3.5 text-ink-faint" strokeWidth={2} aria-hidden />
                )}
                {p.displayName ?? titleCaseSafe(p.role)}
              </span>
              <span className={ok ? "font-medium text-ink" : "text-ink-faint"}>
                {ok ? "Approved" : "Not approved"}
              </span>
            </li>
          );
        })}
      </ul>

      {version.completionConfirmations.length > 0 && (
        <>
          <p className="mt-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
            Completion confirmations for THIS version
          </p>
          <ul className="mt-1.5 space-y-1">
            {agreement.participants.map((p) => {
              const ok = version.completionConfirmations.some(
                (c) => c.toLowerCase() === p.address.toLowerCase(),
              );
              if (!ok) return null;
              return (
                <li key={p.address} className="flex items-center gap-1.5 text-[12px] text-ink">
                  <CircleCheck className="h-3.5 w-3.5 text-accent-deep" strokeWidth={2.2} aria-hidden />
                  {p.displayName ?? titleCaseSafe(p.role)} confirmed
                </li>
              );
            })}
          </ul>
        </>
      )}

      {fullyApproved && (
        <p className="mt-3 border border-accent-deep bg-accent/40 px-2.5 py-1.5 text-[11.5px] font-medium text-ink">
          All {version.requiredApprovals} participants approved this version.
        </p>
      )}
    </div>
  );
}

function titleCaseSafe(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
