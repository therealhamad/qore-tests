"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchAgreementSummaries } from "./api";
import type { AgreementSummary } from "../types";

/** Workspace agreement list, viewer-aware, with light polling. */
export function useAgreements(participant: string | null, autoRefresh = true) {
  const [agreements, setAgreements] = useState<AgreementSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const list = await fetchAgreementSummaries(participant);
      setAgreements(list);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load agreements");
    } finally {
      setLoading(false);
    }
  }, [participant]);

  useEffect(() => {
    setLoading(true);
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const t = setInterval(() => void refresh(), 30_000);
    return () => clearInterval(t);
  }, [refresh]);

  return { agreements, error, loading, refresh };
}
