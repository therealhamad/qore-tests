"use client";

/**
 * Workspace preferences — harmless presentation settings persisted in
 * localStorage. No account data, no server state, no database.
 */
import { useCallback, useEffect, useState } from "react";

export interface WorkspacePreferences {
  /** Cosmetic workspace label shown in the sidebar and overview header. */
  displayName: string;
  /** Which page the sidebar brand links to. */
  defaultLanding: "overview" | "agreements" | "approvals";
  /** Initial sort of the agreements table. */
  defaultSort: "updated" | "created" | "title" | "status";
  /** Whether list pages poll the chain automatically. */
  autoRefresh: boolean;
  /** Agreement table density. */
  density: "comfortable" | "compact";
}

export const DEFAULT_PREFERENCES: WorkspacePreferences = {
  displayName: "",
  defaultLanding: "overview",
  defaultSort: "updated",
  autoRefresh: true,
  density: "comfortable",
};

const STORAGE_KEY = "qore-workspace-preferences";

/** Pure load/save so persistence is testable without a browser. */
export function loadPreferences(storage: Storage | null): WorkspacePreferences {
  if (!storage) return DEFAULT_PREFERENCES;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<WorkspacePreferences>;
    return {
      displayName: typeof parsed.displayName === "string" ? parsed.displayName : DEFAULT_PREFERENCES.displayName,
      defaultLanding:
        parsed.defaultLanding === "agreements" || parsed.defaultLanding === "approvals"
          ? parsed.defaultLanding
          : "overview",
      defaultSort:
        parsed.defaultSort === "created" || parsed.defaultSort === "title" || parsed.defaultSort === "status"
          ? parsed.defaultSort
          : "updated",
      autoRefresh: typeof parsed.autoRefresh === "boolean" ? parsed.autoRefresh : true,
      density: parsed.density === "compact" ? "compact" : "comfortable",
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(storage: Storage | null, prefs: WorkspacePreferences): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // storage unavailable — preferences simply do not persist
  }
}

export function usePreferences() {
  const [prefs, setPrefs] = useState<WorkspacePreferences>(DEFAULT_PREFERENCES);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setPrefs(loadPreferences(window.localStorage));
    setReady(true);
  }, []);

  const update = useCallback((patch: Partial<WorkspacePreferences>) => {
    setPrefs((current) => {
      const next = { ...current, ...patch };
      savePreferences(window.localStorage, next);
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    savePreferences(window.localStorage, DEFAULT_PREFERENCES);
    setPrefs(DEFAULT_PREFERENCES);
  }, []);

  return { prefs, update, reset, ready };
}
