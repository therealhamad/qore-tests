"use client";

/** Agreement data hook: fetch, poll, refetch after actions. */
import { useCallback, useEffect, useState } from "react";
import { fetchAgreement } from "./api";
import type { AgreementView } from "../types";

interface UseAgreementResult {
  agreement: AgreementView | null;
  error: string | null;
  loading: boolean;
  refresh: () => Promise<void>;
}

export function useAgreement(
  key: string,
  connectedAddress: string | null,
  pollMs = 15000,
): UseAgreementResult {
  const [agreement, setAgreement] = useState<AgreementView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const a = await fetchAgreement(key, connectedAddress);
      setAgreement(a);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to read agreement");
    } finally {
      setLoading(false);
    }
  }, [key, connectedAddress]);

  useEffect(() => {
    setLoading(true);
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!pollMs) return;
    const t = setInterval(() => void refresh(), pollMs);
    return () => clearInterval(t);
  }, [refresh, pollMs]);

  return { agreement, error, loading, refresh };
}
