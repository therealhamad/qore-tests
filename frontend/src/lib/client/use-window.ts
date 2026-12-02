"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchWindow, openWindow, type WindowStatus } from "./api";

/**
 * Live EVM authorization-window status for the connected demo participant.
 * The chain only admits EVM transactions inside such a window; the workspace
 * surfaces the real status instead of pretending writes always work.
 */
export function useWindow(address: string | null) {
  const [status, setStatus] = useState<WindowStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);

  const refresh = useCallback(async () => {
    if (!address) {
      setStatus(null);
      return;
    }
    try {
      setStatus(await fetchWindow(address));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Window status unavailable");
    }
  }, [address]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const open = useCallback(async () => {
    if (!address) return null;
    setOpening(true);
    try {
      const res = await openWindow(address);
      await refresh();
      return res;
    } finally {
      setOpening(false);
    }
  }, [address, refresh]);

  return { status, error, opening, open, refresh };
}
