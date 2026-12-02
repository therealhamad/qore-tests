"use client";

import { ArrowDownRight } from "lucide-react";
import { formatMicros } from "@/lib/format";
import type { AgreementView } from "@/lib/types";

/**
 * Commercial summary: the current obligation at a glance, with the original
 * commitment for context. This is the commercial obligation value — NOT a
 * payment or escrow balance; the registry holds commitments only.
 */
export function CommercialSummary({ agreement }: { agreement: AgreementView }) {
  const current = agreement.versions[agreement.versions.length - 1];
  const original = agreement.versions[0];
  const terms = current?.terms ?? null;
  const originalTerms = original?.terms ?? null;

  if (!terms) {
    return (
      <section className="border border-line bg-surface px-5 py-5">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
          Commercial summary
        </p>
        <p className="mt-2 text-[13px] text-ink-secondary">
          Terms for version {agreement.currentVersion} are not held by this
          application. The on-chain commitment is{" "}
          <code className="font-mono text-[11.5px] text-ink">{current?.commitment}</code>.
        </p>
      </section>
    );
  }

  const total = BigInt(terms.unitPriceMicros) * BigInt(terms.quantity);
  const originalTotal = originalTerms
    ? BigInt(originalTerms.unitPriceMicros) * BigInt(originalTerms.quantity)
    : null;
  const amended = originalTerms && originalTotal !== null && originalTotal !== total;
  const delta = originalTotal !== null ? total - originalTotal : null;

  return (
    <section className="border border-line bg-surface">
      <div className="border-b border-line px-5 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
          Commercial summary · version {current.version}
        </p>
      </div>

      <div className="grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-5">
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-ink-secondary">
            Quantity
          </p>
          <p className="mt-1.5 text-[34px] font-semibold leading-none tracking-tight text-ink">
            {terms.quantity.toLocaleString("en-US")}
            <span className="ml-1.5 text-[14px] font-medium text-ink-secondary">units</span>
          </p>
          <p className="mt-1.5 text-[12px] text-ink-secondary">{terms.product}</p>
        </div>

        <div className="border-t border-line px-5 py-5 sm:border-t-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-ink-secondary">
            Unit price
          </p>
          <p className="mt-1.5 text-[34px] font-semibold leading-none tracking-tight text-ink">
            {formatMicros(terms.unitPriceMicros)}
          </p>
          <p className="mt-1.5 text-[12px] text-ink-secondary">per unit · {terms.currency}</p>
        </div>

        <div className="border-t border-line bg-canvas px-5 py-5 sm:border-t-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-ink-secondary">
            Total value
          </p>
          <p className="mt-1.5 text-[34px] font-semibold leading-none tracking-tight text-ink">
            {formatMicros(total.toString())}
          </p>
          <p className="mt-1.5 text-[12px] text-ink-secondary">
            committed obligation · {terms.currency}
          </p>
        </div>
      </div>

      {amended && originalTerms && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-5 py-3 text-[12px]">
          <span className="flex items-center gap-1 text-ink-secondary">
            <ArrowDownRight className="h-3.5 w-3.5 text-warning" strokeWidth={2} aria-hidden />
            Amended from {originalTerms.quantity.toLocaleString("en-US")} units ·{" "}
            {formatMicros(originalTotal!.toString())} original value
          </span>
          {delta !== null && delta !== 0n && (
            <span className="font-mono font-medium text-warning">
              {delta < 0n ? "−" : "+"}
              {formatMicros((delta < 0n ? -delta : delta).toString())}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
