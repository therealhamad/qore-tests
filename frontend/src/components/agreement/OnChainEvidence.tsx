"use client";

import { Link2 } from "lucide-react";
import { CopyButton } from "@/components/shell/Breadcrumbs";
import { shortAddress, shortHash } from "@/lib/format";
import type { AgreementView } from "@/lib/types";

const PROVENANCE_STYLE: Record<string, string> = {
  "on-chain-log": "border-accent-deep text-ink",
  "indexed-run-record": "border-line text-ink-secondary",
};

/**
 * Technical evidence panel: contract addresses, chain identity and every
 * transaction reference actually held by the application. Only available data
 * is displayed; hashes link to an explorer only when a verified explorer
 * configuration exists.
 */
export function OnChainEvidence({ agreement }: { agreement: AgreementView }) {
  const explorer = agreement.network.explorerUrl;
  const current = agreement.versions[agreement.versions.length - 1];

  const contractRows = [
    { label: "CoordinationRegistry", value: agreement.network.registryAddress },
    { label: "PqcVerifier", value: agreement.network.verifierAddress },
  ];

  return (
    <div className="space-y-5">
      <div>
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
          Contracts & chain
        </p>
        <dl className="divide-y divide-line border border-line bg-surface">
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <dt className="text-[12px] text-ink-secondary">Network</dt>
            <dd className="font-mono text-[12px] font-medium text-ink">
              {agreement.network.chainName} · {agreement.network.chainId}
            </dd>
          </div>
          {contractRows.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <dt className="text-[12px] text-ink-secondary">{row.label}</dt>
              <dd className="flex items-center gap-1.5">
                <code className="font-mono text-[11.5px] text-ink">{shortHash(row.value, 8)}</code>
                <CopyButton value={row.value} label={`Copy ${row.label} address`} />
              </dd>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <dt className="text-[12px] text-ink-secondary">Current commitment</dt>
            <dd className="flex items-center gap-1.5">
              <code className="font-mono text-[11.5px] text-ink">
                {shortHash(current?.commitment ?? "", 8)}
              </code>
              {current && (
                <CopyButton value={current.commitment} label="Copy current commitment" />
              )}
            </dd>
          </div>
        </dl>
      </div>

      <div>
        <p className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
          <Link2 className="h-3 w-3" strokeWidth={2} aria-hidden />
          Transaction references
        </p>
        {!explorer && (
          <p className="mb-2 text-[10.5px] italic text-ink-faint">
            No verified explorer configured — hashes are copy-only.
          </p>
        )}
        {agreement.transactions.length === 0 ? (
          <p className="border border-dashed border-line bg-surface px-3.5 py-3 text-[12.5px] text-ink-secondary">
            No transaction references recorded yet.
          </p>
        ) : (
          <ul className="divide-y divide-line border border-line bg-surface">
            {agreement.transactions.map((tx, i) => (
              <li key={`${tx.txHash}-${i}`} className="px-3.5 py-2.5">
                <p className="truncate text-[12px] text-ink" title={tx.label}>
                  {tx.label}
                </p>
                <div className="mt-1 flex items-center gap-2">
                  {tx.actor && (
                    <span
                      className="shrink-0 font-mono text-[10.5px] text-ink-faint"
                      title={tx.actor}
                    >
                      {shortAddress(tx.actor, 4)}
                    </span>
                  )}
                <span
                  className={[
                    "shrink-0 border px-1.5 py-px text-[9px] font-semibold uppercase tracking-wider",
                    PROVENANCE_STYLE[tx.provenance] ?? "border-line text-ink-secondary",
                  ].join(" ")}
                >
                  {tx.provenance === "on-chain-log" ? "chain" : "record"}
                </span>
                {explorer ? (
                  <a
                    href={`${explorer}/tx/${tx.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 font-mono text-[11.5px] text-info underline-offset-2 hover:underline"
                  >
                    {shortHash(tx.txHash, 8)}
                  </a>
                ) : (
                  <code className="shrink-0 font-mono text-[11.5px] text-ink">
                    {shortHash(tx.txHash, 8)}
                  </code>
                )}
                <CopyButton value={tx.txHash} label="Copy transaction hash" />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
