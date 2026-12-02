"use client";

/**
 * Workspace identity context.
 *
 * The connected participant is real application state: it decides which
 * actions the UI offers and which participant the server acts as. Identity is
 * persisted in localStorage; a disconnected state is the default.
 *
 * POC note (labeled in the UI): identity here means "acting as one of the POC
 * demo participants", whose testnet keys are held server-side. There is no
 * browser wallet integration in this phase — the POC's signing path is
 * ML-DSA-87, which browser wallets do not provide.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { fetchIdentities } from "./api";
import type { IdentityOption } from "../types";

interface IdentityContextValue {
  /** All available demo identities (role + address). */
  identities: IdentityOption[];
  /** Address of the connected participant, or null when disconnected. */
  address: string | null;
  role: string | null;
  connected: IdentityOption | null;
  connect: (address: string) => void;
  disconnect: () => void;
  loading: boolean;
}

const IdentityContext = createContext<IdentityContextValue | null>(null);
const STORAGE_KEY = "qore-workspace-identity";

export function IdentityProvider({ children }: { children: ReactNode }) {
  const [identities, setIdentities] = useState<IdentityOption[]>([]);
  const [address, setAddress] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const list = await fetchIdentities();
        if (!alive) return;
        setIdentities(list);
        // Demo affordance: ?as=<role> connects that identity directly (used
        // for demos and testing the connected states).
        const asRole = new URLSearchParams(window.location.search).get("as");
        const saved = window.localStorage.getItem(STORAGE_KEY);
        const match = (candidate: string | null) =>
          candidate && list.some((i) => i.address === candidate) ? candidate : null;
        const byRole = asRole
          ? list.find((i) => i.role.toLowerCase() === asRole.toLowerCase())?.address ?? null
          : null;
        const initial = match(byRole) ?? match(saved);
        if (initial) {
          setAddress(initial);
          window.localStorage.setItem(STORAGE_KEY, initial);
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const connect = useCallback(
    (a: string) => {
      setAddress(a);
      window.localStorage.setItem(STORAGE_KEY, a);
    },
    [],
  );

  const disconnect = useCallback(() => {
    setAddress(null);
    window.localStorage.removeItem(STORAGE_KEY);
  }, []);

  const value = useMemo<IdentityContextValue>(
    () => ({
      identities,
      address,
      role: identities.find((i) => i.address === address)?.role ?? null,
      connected: identities.find((i) => i.address === address) ?? null,
      connect,
      disconnect,
      loading,
    }),
    [identities, address, connect, disconnect, loading],
  );

  return (
    <IdentityContext.Provider value={value}>{children}</IdentityContext.Provider>
  );
}

export function useIdentity(): IdentityContextValue {
  const ctx = useContext(IdentityContext);
  if (!ctx) throw new Error("useIdentity must be used inside IdentityProvider");
  return ctx;
}
