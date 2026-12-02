"use client";

/**
 * QoreX wallet connection — separate from participant authorization.
 *
 * Connecting establishes which account the user controls (native qor1…
 * address + EVM 0x… address) and nothing more. Whether that account may
 * authorize agreement actions is decided by matching it against the
 * configured participant directory and the keys registered on-chain — never
 * by a dropdown selection or a URL parameter.
 *
 * No private material is ever held or persisted here; only public addresses
 * of the active session are kept in memory.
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

/** Minimal typed surface of the QoreX provider (window.qorex). */
interface QorexNative {
  isQoreX?: true;
  capabilities?: readonly string[];
  enable(chainId: string): Promise<void | null>;
  getKey(chainId: string): Promise<{
    bech32Address: string;
    algo: string;
  }>;
  signArbitrary?(chainId: string, signer: string, data: string | Uint8Array): Promise<unknown>;
}

interface QorexEvm {
  isQoreX?: true;
  on?(event: string, handler: (...args: unknown[]) => void): void;
  removeListener?(event: string, handler: (...args: unknown[]) => void): void;
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}

interface QorexProvider {
  native?: QorexNative;
  evm?: QorexEvm;
}

declare global {
  interface Window {
    qorex?: QorexProvider;
  }
}

export const DIANA_CHAIN_ID = "qorechain-diana";

export type WalletStatus =
  | "detecting" // initial probe
  | "not-installed" // no window.qorex in this browser
  | "disconnected"
  | "connecting"
  | "connected"; // address known; participant match is a separate field

export interface WalletParticipantMatch {
  /** The configured participant this wallet account matches, if any. */
  role: string | null;
  displayName: string | null;
  evmAddress: string | null;
  /** On-chain ML-DSA-87 key status for the matched participant. */
  keyRegistered: boolean | null;
  keyPossessionProven: boolean | null;
}

export interface WalletState {
  status: WalletStatus;
  /** qor1… native address (the ML-DSA signer). */
  qorAddress: string | null;
  /** 0x… EVM address (the agreement party on-chain). */
  evmAddress: string | null;
  error: string | null;
  /** Capability truth for this wallet build. */
  canSignArbitrary: boolean;
  canSendEvmTransactions: boolean;
  match: WalletParticipantMatch | null;
}

interface WalletContextValue extends WalletState {
  connect: () => Promise<void>;
  disconnect: () => void;
  /** Re-check participant match (e.g. after the directory reloads). */
  refreshMatch: () => Promise<void>;
}

const WalletContext = createContext<WalletContextValue | null>(null);

function readCapabilities(native: QorexNative | undefined) {
  const caps = native?.capabilities;
  return {
    canSignArbitrary:
      caps?.includes("signArbitrary") === true ||
      typeof native?.signArbitrary === "function",
    canSendEvmTransactions: true, // eth_sendTransaction is part of the EIP-1193 surface
  };
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<WalletStatus>("detecting");
  const [qorAddress, setQorAddress] = useState<string | null>(null);
  const [evmAddress, setEvmAddress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [caps, setCaps] = useState({ canSignArbitrary: false, canSendEvmTransactions: true });
  const [match, setMatch] = useState<WalletParticipantMatch | null>(null);

  // ---- detection -----------------------------------------------------------
  useEffect(() => {
    const t = setTimeout(() => {
      const native = window.qorex?.native;
      if (!native) {
        setStatus("not-installed");
        return;
      }
      setCaps(readCapabilities(native));
      setStatus("disconnected");
    }, 300);
    return () => clearTimeout(t);
  }, []);

  // ---- participant match ---------------------------------------------------
  const refreshMatch = useCallback(async () => {
    if (!evmAddress && !qorAddress) {
      setMatch(null);
      return;
    }
    try {
      const res = await fetch("/api/participants");
      if (!res.ok) throw new Error("directory unavailable");
      const payload = (await res.json()) as {
        participants?: {
          address: string;
          keystoreRole: string;
          pqc: { registered: boolean; possessionProven: boolean } | null;
        }[];
      };
      const directory = payload.participants ?? [];
      const hit = directory.find(
        (p) =>
          (evmAddress && p.address.toLowerCase() === evmAddress.toLowerCase()),
      );
      if (hit) {
        setMatch({
          role: hit.keystoreRole,
          displayName: hit.keystoreRole,
          evmAddress: hit.address,
          keyRegistered: hit.pqc?.registered ?? null,
          keyPossessionProven: hit.pqc?.possessionProven ?? null,
        });
      } else {
        setMatch({
          role: null,
          displayName: null,
          evmAddress: null,
          keyRegistered: null,
          keyPossessionProven: null,
        });
      }
    } catch {
      setMatch(null);
    }
  }, [evmAddress, qorAddress]);

  useEffect(() => {
    void refreshMatch();
  }, [refreshMatch]);

  // ---- account changes -----------------------------------------------------
  useEffect(() => {
    if (status !== "connected") return;
    const onKeystoreChange = () => {
      // The wallet's account or network changed: drop the session's addresses
      // and any derived authorization. The user reconnects explicitly.
      setQorAddress(null);
      setEvmAddress(null);
      setMatch(null);
      setStatus("disconnected");
      setError("The QoreX account changed — reconnect to continue.");
    };
    window.addEventListener("qorex_keystorechange", onKeystoreChange);
    const evm = window.qorex?.evm;
    const onAccountsChanged = (...args: unknown[]) => {
      const accounts = args[0] as string[] | undefined;
      if (!accounts || accounts.length === 0 || accounts[0] !== evmAddress) {
        onKeystoreChange();
      }
    };
    evm?.on?.("accountsChanged", onAccountsChanged);
    return () => {
      window.removeEventListener("qorex_keystorechange", onKeystoreChange);
      evm?.removeListener?.("accountsChanged", onAccountsChanged);
    };
  }, [status, evmAddress]);

  // ---- connect / disconnect ------------------------------------------------
  const connect = useCallback(async () => {
    const native = window.qorex?.native;
    const evm = window.qorex?.evm;
    if (!native || !evm) {
      setStatus("not-installed");
      setError(
        "QoreX is not available in this browser. Install the QoreX extension to connect a wallet.",
      );
      return;
    }
    setStatus("connecting");
    setError(null);
    try {
      await native.enable(DIANA_CHAIN_ID);
      const key = await native.getKey(DIANA_CHAIN_ID);
      setQorAddress(key.bech32Address);
      setCaps(readCapabilities(native));
      // The EVM lane holds the agreement-party address (0x…). QoreX derives
      // both address forms from the same account key.
      const accounts = (await evm.request({ method: "eth_requestAccounts" })) as string[];
      if (!accounts || accounts.length === 0) {
        throw new Error("No EVM account was returned by QoreX.");
      }
      setEvmAddress(accounts[0]);
      setStatus("connected");
    } catch (err) {
      setStatus("disconnected");
      setQorAddress(null);
      setEvmAddress(null);
      const message = err instanceof Error ? err.message : String(err);
      setError(
        /reject|denied|refus/i.test(message)
          ? "Connection request was rejected in QoreX."
          : `QoreX connection failed: ${message.slice(0, 160)}`,
      );
    }
  }, []);

  const disconnect = useCallback(() => {
    setQorAddress(null);
    setEvmAddress(null);
    setMatch(null);
    setError(null);
    setStatus("disconnected");
  }, []);

  const value = useMemo<WalletContextValue>(
    () => ({
      status,
      qorAddress,
      evmAddress,
      error,
      canSignArbitrary: caps.canSignArbitrary,
      canSendEvmTransactions: caps.canSendEvmTransactions,
      match,
      connect,
      disconnect,
      refreshMatch,
    }),
    [status, qorAddress, evmAddress, error, caps, match, connect, disconnect, refreshMatch],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used within WalletProvider");
  return ctx;
}

/** True when the connected wallet may authorize actions for a participant. */
export function walletCanAuthorize(w: WalletState): boolean {
  return (
    w.status === "connected" &&
    w.match?.role != null &&
    w.match.keyRegistered === true &&
    w.match.keyPossessionProven === true
  );
}
