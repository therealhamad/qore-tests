"use client";

import { useNetwork } from "@/lib/client/use-network";

/**
 * Live network indicator. Reflects actual node state (chain id read via RPC,
 * registry code presence) — never a hardcoded success state.
 */
export function NetworkIndicator() {
  const { network, error } = useNetwork();

  if (!network) {
    return (
      <span className="flex items-center gap-1.5 rounded-[3px] border border-line bg-surface px-2 py-1 text-[11.5px] text-ink-secondary">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ink-faint" aria-hidden />
        checking network…
      </span>
    );
  }

  const ok = network.reachable && network.registryDeployed;
  return (
    <span
      className={[
        "flex items-center gap-1.5 rounded-[3px] border px-2 py-1 text-[11.5px]",
        ok
          ? "border-line bg-surface text-ink"
          : "border-danger/40 bg-danger-surface text-danger",
      ].join(" ")}
      title={
        ok
          ? `Chain ${network.chainName} (EVM ${network.chainId}) · registry deployed at ${network.registryAddress}`
          : (error ?? "Network unreachable")
      }
    >
      <span
        className={[
          "h-1.5 w-1.5 rounded-full",
          ok ? "bg-accent-deep" : "bg-danger",
        ].join(" ")}
        aria-hidden
      />
      <span className="font-medium">{network.chainName}</span>
      <span className="text-ink-faint">·</span>
      <span className="font-mono">{network.chainId}</span>
      {ok && network.latestBlock && (
        <>
          <span className="hidden text-ink-faint sm:inline">·</span>
          <span className="hidden font-mono text-ink-faint sm:inline">
            #{Number(network.latestBlock).toLocaleString("en-US")}
          </span>
        </>
      )}
    </span>
  );
}


