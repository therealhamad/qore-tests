"use client";

import { ArrowRight } from "lucide-react";
import { formatMicros } from "@/lib/format";
import type { AgreementVersionView } from "@/lib/types";

/**
 * Side-by-side terms comparison between two versions. Only displays fields
 * that come from commitment-verified terms records.
 */
export function TermsComparison({
  from,
  to,
}: {
  from: AgreementVersionView;
  to: AgreementVersionView;
}) {
  if (!from.terms || !to.terms) {
    return (
      <p className="px-1 py-4 text-[12.5px] text-ink-secondary">
        Terms comparison is available once both versions have commitment-verified
        terms records.
      </p>
    );
  }

  const rows: { label: string; from: string; to: string; changed: boolean }[] = [
    {
      label: "Quantity",
      from: `${from.terms.quantity.toLocaleString("en-US")} units`,
      to: `${to.terms.quantity.toLocaleString("en-US")} units`,
      changed: from.terms.quantity !== to.terms.quantity,
    },
    {
      label: "Unit price",
      from: formatMicros(from.terms.unitPriceMicros),
      to: formatMicros(to.terms.unitPriceMicros),
      changed: from.terms.unitPriceMicros !== to.terms.unitPriceMicros,
    },
    {
      label: "Total value",
      from: formatMicros(
        (BigInt(from.terms.unitPriceMicros) * BigInt(from.terms.quantity)).toString(),
      ),
      to: formatMicros(
        (BigInt(to.terms.unitPriceMicros) * BigInt(to.terms.quantity)).toString(),
      ),
      changed:
        BigInt(from.terms.unitPriceMicros) * BigInt(from.terms.quantity) !==
        BigInt(to.terms.unitPriceMicros) * BigInt(to.terms.quantity),
    },
    {
      label: "Delivery deadline",
      from: from.terms.deliveryDeadline,
      to: to.terms.deliveryDeadline,
      changed: from.terms.deliveryDeadline !== to.terms.deliveryDeadline,
    },
    {
      label: "Commitment",
      from: shortC(from.commitment),
      to: shortC(to.commitment),
      changed: from.commitment !== to.commitment,
    },
  ];

  return (
    <div className="overflow-hidden border border-line">
      <table className="w-full text-[12.5px]">
        <thead>
          <tr className="border-b border-line bg-canvas text-left">
            <th className="px-3.5 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Term
            </th>
            <th className="px-3.5 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Version {from.version}
            </th>
            <th className="w-6" aria-hidden />
            <th className="px-3.5 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Version {to.version}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-b border-line last:border-b-0">
              <td className="px-3.5 py-2 text-ink-secondary">{row.label}</td>
              <td
                className={[
                  "px-3.5 py-2 font-mono",
                  row.changed ? "text-ink-faint line-through" : "text-ink",
                ].join(" ")}
              >
                {row.from}
              </td>
              <td className="px-0.5 text-ink-faint">
                {row.changed && <ArrowRight className="h-3 w-3" strokeWidth={2} aria-label="changed" />}
              </td>
              <td
                className={[
                  "px-3.5 py-2 font-mono",
                  row.changed ? "font-semibold text-ink" : "text-ink",
                ].join(" ")}
              >
                {row.to}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function shortC(hash: string): string {
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`;
}
