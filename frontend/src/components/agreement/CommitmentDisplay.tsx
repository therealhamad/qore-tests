"use client";

import { FileLock2 } from "lucide-react";
import { CopyButton } from "@/components/shell/Breadcrumbs";

/**
 * Commitment display: the on-chain SHAKE-256 digest of the canonical terms.
 * The full hex is rendered in a scrollable mono block — it is the actual
 * evidence, not a decoration.
 */
export function CommitmentDisplay({
  commitment,
  label,
  verified,
}: {
  commitment: string;
  label: string;
  verified: boolean;
}) {
  return (
    <div className="border border-line bg-canvas px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
          <FileLock2 className="h-3 w-3" strokeWidth={2} aria-hidden />
          {label}
        </p>
        <div className="flex items-center gap-2">
          {verified != null && (
            <span
              className={[
                "border px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-wider",
                verified
                  ? "border-accent-deep bg-accent/50 text-ink"
                  : "border-warning/40 bg-warning-surface text-warning",
              ].join(" ")}
            >
              {verified ? "verified vs chain" : "unverified"}
            </span>
          )}
          <CopyButton value={commitment} label="Copy commitment" className="h-5 w-5" />
        </div>
      </div>
      <p className="mt-1.5 max-h-16 overflow-y-auto break-all font-mono text-[10.5px] leading-relaxed text-ink-secondary">
        {commitment}
      </p>
    </div>
  );
}
