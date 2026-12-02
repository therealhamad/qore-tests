"use client";

/** Network status hook — real state from the node, not hardcoded. */
import { useEffect, useState } from "react";
import { fetchNetwork, type NetworkState } from "./api";

export function useNetwork(pollMs = 20000): {
  network: NetworkState | null;
  error: string | null;
} {
  const [network, setNetwork] = useState<NetworkState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const n = await fetchNetwork();
        if (!alive) return;
        setNetwork(n);
        setError(n.reachable ? null : (n.error ?? "Network unreachable"));
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : "Network unreachable");
      }
    };
    void load();
    const t = setInterval(load, pollMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pollMs]);

  return { network, error };
}
